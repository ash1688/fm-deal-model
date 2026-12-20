#!/usr/bin/env node
/**
 * FM Deal Maker MCP server.
 *
 * Lets Claude Desktop, Claude Code, Cursor and other MCP apps read FM screenshots with the
 * user's own subscription and save the results here. The chat app's model does the vision
 * work; this server only hands it the reading rules and screenshots, and forwards what it
 * reads to the running app's HTTP API. Nothing is stored here and no AI key is needed.
 *
 * Runs over stdio, started by the chat app. Talks to the app at FM_DEAL_URL
 * (default http://localhost:3000, the port run.cmd / run.sh use).
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE = (process.env.FM_DEAL_URL || "http://localhost:3000").replace(/\/+$/, "");

// ---------- HTTP helpers ----------

async function call(path, init = {}) {
  let res;
  try {
    res = await fetch(BASE + path, { ...init, headers: { "content-type": "application/json", ...init.headers } });
  } catch {
    throw new Error(`Can't reach FM Deal Maker at ${BASE}. Start the app (run.cmd / run.sh), or set FM_DEAL_URL if it runs on another port.`);
  }
  return res;
}

async function api(path, init) {
  const res = await call(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `FM Deal Maker returned HTTP ${res.status} for ${path}`);
  return body;
}

const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body) });

// ---------- MCP result helpers ----------

const text = (data) => ({ content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 1) }] });

/** Turn thrown errors into a tool error the model can read and relay, instead of a protocol failure. */
const safe = (fn) => async (args) => {
  try {
    return await fn(args);
  } catch (e) {
    return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
  }
};

// ---------- Player helpers ----------

/** Drop nulls, empty strings and unknown keys so a partial read never wipes fields set from another screen. */
function cleanFields(fields, defaults) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if (v === null || v === undefined || v === "" || !(k in defaults)) continue;
    out[k] = v;
  }
  return out;
}

let guideCache = null;
async function guide() {
  guideCache ??= await api("/api/agent/guide");
  return guideCache;
}

async function loadPlayer(id) {
  return api(`/api/players/${id}`);
}

/** Downscale very large screenshots so a batch stays inside chat apps' tool-result limits. Falls back to the original bytes. */
async function shrink(bytes, mime) {
  if (bytes.length < 700_000) return { bytes, mime };
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(bytes).resize({ width: 1920, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    return { bytes: out, mime: "image/jpeg" };
  } catch {
    return { bytes, mime };
  }
}

// ---------- Server ----------

const server = new McpServer(
  { name: "fm-deal-maker", version: "0.1.0" },
  {
    instructions: `FM Deal Maker prices Football Manager transfers. Use these tools to turn FM screenshots into player records and get offer advice.

Workflow:
1. Call reading_guide once before reading any screenshots. It has the exact JSON shape and rules (money in full units, null when not visible, never guess).
2. Get the screenshots: the user may attach them, or call recent_screenshots to fetch the newest ones from their Steam / Windows screenshot folders.
3. Work out which screen each one is (profile, career, eligibility, agent) and read it with that section's rules.
4. Call save_player with the combined fields. To add a later screen to an existing player, pass their id – fields merge, nothing is wiped.
5. Call evaluate_player for the valuation and the opening / target / max offers. Report figures exactly as returned; the app has already rounded them to FM's own steps.

Money is in the save's currency (usually £). The app says "she/her" in the women's save and "he/him" in the men's save. list_saves shows which save is active.`,
  },
);

server.registerTool(
  "reading_guide",
  {
    title: "Screenshot reading guide",
    description:
      "The rules and JSON shape for reading FM screenshots into player fields. Call before reading any screenshots. Optionally limit to one screen type.",
    inputSchema: {
      section: z
        .enum(["profile", "career", "eligibility", "agent", "counter", "dof"])
        .optional()
        .describe("profile / career / eligibility / agent are player screens; counter is the club's counter-offer; dof is the Director of Football's advice on the offer screen. Omit for all."),
    },
    annotations: { readOnlyHint: true },
  },
  safe(async ({ section }) => {
    const g = await guide();
    const parts = [`RULES: ${g.rules}`];
    const player = ["profile", "career", "eligibility", "agent"];
    for (const s of section ? [section] : [...player, "counter", "dof"]) {
      const body = player.includes(s) ? g.sections[s] : g[s];
      parts.push(`--- ${s.toUpperCase()} ---\n${body}`);
    }
    if (!section || player.includes(section)) {
      parts.push(`--- THE USER'S SIDE ---\n${g.yourSide}`);
      parts.push(
        "Pass the fields you read to save_player (counter and dof readings are for the user to compare against evaluate_player's offers – they are not saved as player fields).",
      );
    }
    return text(parts.join("\n\n"));
  }),
);

server.registerTool(
  "recent_screenshots",
  {
    title: "Recent FM screenshots",
    description:
      "Fetch the newest screenshots from the user's Steam and Windows screenshot folders (the same folders the app's import page reads), newest first. Use when the user says they've just taken screenshots instead of attaching them.",
    inputSchema: {
      count: z.number().int().min(1).max(6).default(4).describe("How many to fetch. One player is usually 1–4 screens."),
      skip: z.number().int().min(0).default(0).describe("Skip this many of the newest first, to page back."),
    },
    annotations: { readOnlyHint: true },
  },
  safe(async ({ count, skip }) => {
    const info = await api("/api/steam-shots");
    if (!info.available) throw new Error("No screenshot folders found. Set one on the app's Settings page, or attach the screenshots to the chat instead.");
    const picked = info.shots.slice(skip, skip + count);
    if (!picked.length) return text("No screenshots found in those folders.");
    const content = [];
    for (const shot of picked) {
      const res = await call(`/api/steam-shots?file=${encodeURIComponent(shot.key)}`);
      if (!res.ok) continue;
      const img = await shrink(Buffer.from(await res.arrayBuffer()), res.headers.get("content-type") || "image/jpeg");
      content.push({ type: "text", text: `${shot.name} – taken ${shot.takenAt}` });
      content.push({ type: "image", data: img.bytes.toString("base64"), mimeType: img.mime });
    }
    return { content };
  }),
);

server.registerTool(
  "list_players",
  {
    title: "List players",
    description: "Players saved in the active save, most recently updated first. Use to find a player's id before updating or evaluating them.",
    inputSchema: { search: z.string().optional().describe("Filter by name, club or league (case-insensitive).") },
    annotations: { readOnlyHint: true },
  },
  safe(async ({ search }) => {
    const rows = await api("/api/players");
    const q = (search || "").toLowerCase();
    const list = rows
      .map((r) => ({ id: r.id, name: r.name, age: r.data.age, position: r.data.position, club: r.data.club, league: r.league, updated: r.updated_at }))
      .filter((r) => !q || [r.name, r.club, r.league].some((v) => String(v || "").toLowerCase().includes(q)));
    return text(list.length ? list : "No players match.");
  }),
);

server.registerTool(
  "get_player",
  {
    title: "Get player",
    description: "One saved player's full record and any bids logged against them.",
    inputSchema: { id: z.number().int().describe("Player id from list_players.") },
    annotations: { readOnlyHint: true },
  },
  safe(async ({ id }) => text(await loadPlayer(id))),
);

server.registerTool(
  "save_player",
  {
    title: "Save player",
    description:
      "Create a player record, or merge fields into an existing one by passing id. Field names and formats are in reading_guide. Null or empty values are ignored, so a later screenshot never wipes what an earlier one set.",
    inputSchema: {
      id: z.number().int().optional().describe("Existing player to update. Omit to create a new record."),
      fields: z
        .record(z.string(), z.any())
        .describe("Player fields as read from the screenshots, e.g. { name, age, club, league, position, positionGroup, valueLow, valueHigh, wage, contractMonthsLeft, squadStatus, ... }."),
      createNew: z.boolean().optional().describe("Set true to create a new record even though a player with the same name already exists."),
    },
  },
  safe(async ({ id, fields, createNew }) => {
    const g = await guide();
    const incoming = cleanFields(fields, g.playerDefaults);
    const ignored = Object.keys(fields || {}).filter((k) => !(k in g.playerDefaults));
    let base = {};
    if (id) {
      base = (await loadPlayer(id)).data;
    } else {
      if (!incoming.name) throw new Error("A new player needs at least a name.");
      if (!createNew) {
        const rows = await api("/api/players");
        const dupe = rows.find((r) => r.name.trim().toLowerCase() === String(incoming.name).trim().toLowerCase());
        if (dupe)
          throw new Error(
            `${dupe.name} is already saved (id ${dupe.id}, ${dupe.data.club || "unknown club"}). Pass id: ${dupe.id} to update them, or createNew: true if this is a different player.`,
          );
      }
    }
    const saved = await post("/api/players", { id, player: { ...base, ...incoming } });
    const player = (await loadPlayer(saved.id)).data;
    return text({
      id: saved.id,
      action: id ? "updated" : "created",
      fieldsSet: Object.keys(incoming),
      ...(ignored.length ? { ignoredUnknownFields: ignored } : {}),
      player,
    });
  }),
);

server.registerTool(
  "evaluate_player",
  {
    title: "Evaluate player",
    description:
      "Run the pricing model: expected fee, negotiating band, walk-away price, the factors applied, and the opening / target / max offers with up-front, instalments, clauses and sell-on. Pass a saved player's id, or unsaved fields for a quick what-if.",
    inputSchema: {
      id: z.number().int().optional().describe("Saved player id."),
      fields: z.record(z.string(), z.any()).optional().describe("Player fields to evaluate without saving, or overrides on top of the saved player when id is also given."),
      includePerApp: z.boolean().default(false).describe("Include a per-league-appearance fee clause."),
      includePadder: z.boolean().default(false).describe("Include an unreachable 'padder' clause that inflates the headline figure."),
      maxThresholds: z.boolean().default(true).describe("Push add-on thresholds to the highest options FM allows."),
    },
    annotations: { readOnlyHint: true },
  },
  safe(async ({ id, fields, includePerApp, includePadder, maxThresholds }) => {
    if (!id && !fields) throw new Error("Pass a player id or some fields.");
    const g = await guide();
    const base = id ? (await loadPlayer(id)).data : {};
    const player = { ...base, ...cleanFields(fields, g.playerDefaults) };
    const { player: _echo, ...result } = await post("/api/evaluate", { player, includePerApp, includePadder, maxThresholds });
    return text({ name: player.name || "Unnamed", ...result });
  }),
);

server.registerTool(
  "log_bid",
  {
    title: "Log a bid",
    description:
      "Record a bid the user made in FM and how the club responded. Logged bids calibrate the model per league, so only log real bids the user tells you about.",
    inputSchema: {
      playerId: z.number().int().describe("Saved player id."),
      outcome: z.enum(["accepted", "rejected", "countered", "considering"]),
      upfront: z.number().min(0).describe("Fee paid on signing."),
      instalments: z.number().min(0).default(0).describe("Total paid in instalments (not the monthly amount)."),
      addons: z.number().min(0).default(0).describe("Total of add-on clauses."),
      sellOnPct: z.number().min(0).max(100).default(0),
      tier: z.enum(["opening", "target", "max", "custom"]).default("custom").describe("Which suggested offer this was, if the user used one."),
      counterAmount: z.number().optional().describe("The club's counter fee, if they countered."),
      notes: z.string().optional(),
      test: z.boolean().default(false).describe("True for a DOF-vs-model test bid rather than a real one."),
    },
  },
  safe(async ({ playerId, outcome, upfront, instalments, addons, sellOnPct, tier, counterAmount, notes, test }) => {
    const p = await loadPlayer(playerId);
    const res = await post("/api/bids", {
      playerId,
      player: p.data,
      tier,
      outcome,
      counterAmount,
      notes,
      test,
      custom: { upfront, instalments, addons, sellOnPct },
    });
    return text({ bidId: res.id, player: p.name, outcome });
  }),
);

server.registerTool(
  "list_saves",
  {
    title: "List saves",
    description: "The FM saves the app keeps separate databases for, and which one is active. Players and bids always go to the active save.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  safe(async () => text(await api("/api/save"))),
);

server.registerTool(
  "switch_save",
  {
    title: "Switch save",
    description: "Change the active save. This also changes what the app shows in the browser, so only do it when the user asks.",
    inputSchema: { save: z.enum(["women", "mens"]) },
  },
  safe(async ({ save }) => text(await api("/api/save", { method: "PUT", body: JSON.stringify({ save }) }))),
);

await server.connect(new StdioServerTransport());
