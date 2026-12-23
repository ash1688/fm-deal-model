import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import { extractProfile, extractSection, getProvider } from "./ai";
import { readAttributes } from "./ai/ca";
import { EXTRACT_SYSTEM } from "./ai/prompts";
import { extractJson, ImageInput } from "./ai/provider";
import { addReadSample } from "./caService";
import { getAISettings, getDb, listPlayers, savePlayer } from "./db";
import { dbPathFor, getActiveSave, SaveId, SAVES, saveForPlayer, saveInfo, setActiveSave } from "./saves";
import { EMPTY_PLAYER, PlayerInput, ShotSection, normalisePlayer } from "./types";

/**
 * Bulk ingest: hand over a pile of FM screenshots and each one is read on its own. The AI says which
 * screen it is and whose, the matching section prompt reads it, and the fields go into that player's
 * record. Nothing already stored is overwritten: a shot that adds nothing new is rejected, and so is
 * the exact same image a second time (its hash is remembered per save).
 */

const SECTIONS: ShotSection[] = ["profile", "career", "eligibility", "agent"];

const CLASSIFY_PROMPT = `Which Football Manager screen is this, and whose? Return:
{
  "screen": "profile"|"career"|"eligibility"|"agent"|"offer"|"other",
  //   offer: ANY screen about a bid: the transfer/loan offer form (Fee, Instalments, Additional
  //          Fees, Make Offer), a club's counter-offer or demands, the Director of Football's
  //          advice on what to bid, an offer accepted/rejected message, or another club's bid
  //          for a player. Check this first: an offer screen often has a player panel beside it,
  //          and it is still "offer".
  //   profile: player overview / contract / transfer status / scout report / attributes
  //   career: season-by-season history table of apps, goals, ratings
  //   eligibility: registration, work permit, homegrown status, international details
  //   agent: a conversation with the player's agent or the selling club about availability,
  //          interest or wage demands (not about a fee offer)
  //   other: anything else (squad lists, match screens, menus, news)
  "name": string|null,   // the player's full name as shown in the header
  "club": string|null
}`;

export type IngestStatus = "added" | "updated" | "rejected";

export interface IngestResult {
  status: IngestStatus;
  reason: string;
  screen: ShotSection | "offer" | "other" | null;
  playerId: number | null;
  name: string | null;
  /** Fields this shot filled in. */
  filled: string[];
  /** Fields the shot read differently from what is stored; left alone. */
  differs: string[];
  save: string;
}

function ensureTable() {
  getDb().exec(`CREATE TABLE IF NOT EXISTS ingested_shots (
    hash TEXT PRIMARY KEY,
    player_id INTEGER,
    screen TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
}

/** Read-only look into a save that isn't active, without switching to it. Null if it has no database yet. */
function peek<T>(save: SaveId, fn: (db: Database.Database) => T): T | null {
  const file = dbPathFor(save);
  if (!fs.existsSync(file)) return null;
  const db = new Database(file, { readonly: true });
  try {
    return fn(db);
  } catch {
    return null; // e.g. no ingested_shots table yet
  } finally {
    db.close();
  }
}

/** A shot is a repeat if either save has it: the save it belongs in may not be the active one. */
function seenBefore(hash: string): { save: SaveId; player_id: number | null; screen: string; name: string | null } | undefined {
  ensureTable();
  const sql = "SELECT i.player_id, i.screen, p.name FROM ingested_shots i LEFT JOIN players p ON p.id = i.player_id WHERE i.hash = ?";
  type Row = { player_id: number | null; screen: string; name: string | null };
  const active = getActiveSave();
  const here = getDb().prepare(sql).get(hash) as Row | undefined;
  if (here) return { save: active, ...here };
  for (const s of SAVES) {
    if (s.id === active) continue;
    const there = peek(s.id, (db) => db.prepare(sql).get(hash) as Row | undefined);
    if (there) return { save: s.id, ...there };
  }
  return undefined;
}

/** The other save holding a player of this name, when the active one doesn't. */
function saveHolding(name: string): SaveId | null {
  const key = nameKey(name);
  for (const s of SAVES) {
    if (s.id === getActiveSave()) continue;
    const names = peek(s.id, (db) => (db.prepare("SELECT name FROM players").all() as { name: string }[]).map((r) => nameKey(r.name)));
    if (names?.includes(key)) return s.id;
  }
  return null;
}

function remember(hash: string, playerId: number | null, screen: string) {
  ensureTable();
  getDb().prepare("INSERT OR IGNORE INTO ingested_shots (hash, player_id, screen) VALUES (?, ?, ?)").run(hash, playerId, screen);
}

/** "Lucía García" and "lucia garcia " are the same player. */
export function nameKey(s: string | null | undefined): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** "P. Kalulu" (or "P Kalulu", "J.P. Mateta") split into its initial and surname; null for a full name. */
function shortName(name: string): { initial: string; surname: string } | null {
  const m = nameKey(name).match(/^(\p{L})(?:\.(?:\s?\p{L}\.)*\s?|\s)(\p{L}{2}.*)$/u);
  return m ? { initial: m[1], surname: m[2] } : null;
}

/** FM shortens names on the career and eligibility screens: does `short` ("P. Kalulu") fit `full` ("Pierre Kalulu")? */
export function shortNameFits(short: string, full: string): boolean {
  const s = shortName(short);
  if (!s || shortName(full)) return false;
  const f = nameKey(full);
  return f.startsWith(s.initial) && f.endsWith(` ${s.surname}`);
}

function sameClub(a: string | null, b: string | null): boolean {
  const x = nameKey(a);
  return !!x && x === nameKey(b);
}

/**
 * The saved player a shot belongs to. A shortened name only counts as the full one at the same club,
 * and only when a single player fits; two possible players is no match rather than a guess.
 */
function findPlayer(name: string, club: string | null) {
  const key = nameKey(name);
  const players = listPlayers();
  const atClub = players.filter((p) => sameClub(p.data.club, club));
  // Full name first, so a leftover "P. Kalulu" record doesn't keep taking Pierre Kalulu's shots.
  const full = atClub.filter((p) => shortNameFits(name, p.name));
  if (full.length === 1) return full[0];
  const hits = players.filter((p) => nameKey(p.name) === key);
  if (!hits.length) {
    const short = atClub.filter((p) => shortNameFits(p.name, name));
    return short.length === 1 ? short[0] : null;
  }
  if (hits.length <= 1) return hits[0] ?? null;
  return hits.find((p) => club && nameKey(p.data.club) === nameKey(club)) ?? hits[0];
}

function isEmpty(k: keyof PlayerInput, v: unknown): boolean {
  return v === null || v === undefined || v === "" || v === EMPTY_PLAYER[k];
}

/** Fill only the blanks of `stored` from `read`; report what was filled and what disagreed. */
function mergeBlanks(stored: PlayerInput, read: Partial<PlayerInput>) {
  const next = { ...stored } as Record<string, unknown>;
  const filled: string[] = [];
  const differs: string[] = [];
  for (const [k, v] of Object.entries(read) as [keyof PlayerInput, unknown][]) {
    if (isEmpty(k, v)) continue;
    const cur = stored[k];
    if (isEmpty(k, cur)) {
      next[k] = v;
      filled.push(k);
    } else if (typeof cur === "string" ? nameKey(cur) !== nameKey(String(v)) : cur !== v) {
      differs.push(k);
    }
  }
  return { next: normalisePlayer(next), filled, differs };
}

export function hashImage(base64: string): string {
  return crypto.createHash("sha256").update(base64).digest("hex");
}

export async function ingestShot(image: ImageInput): Promise<IngestResult> {
  const ai = getAISettings();
  const hash = hashImage(image.base64);
  const base = { filled: [] as string[], differs: [] as string[] };
  const result = (r: Omit<IngestResult, "filled" | "differs" | "save"> & Partial<IngestResult>): IngestResult => ({
    ...base,
    save: saveInfo(getActiveSave()).label,
    ...r,
  });

  const prior = seenBefore(hash);
  if (prior) {
    const other = prior.save !== getActiveSave() ? ` in the ${saveInfo(prior.save).label} save` : "";
    return result({
      status: "rejected",
      reason: `Already ingested${other}${prior.name ? ` (${prior.name}, ${prior.screen})` : ""}.`,
      screen: (prior.screen as ShotSection) ?? null,
      // A link only works for the active save.
      playerId: other ? null : prior.player_id,
      name: prior.name,
    });
  }

  const cls = extractJson(await getProvider(ai).vision(EXTRACT_SYSTEM, CLASSIFY_PROMPT, [image]));
  const clsName = typeof cls.name === "string" ? cls.name : null;
  if (cls.screen === "offer") {
    // Bids and counters are left out on purpose: log them on the Evaluate page, where the deal is.
    return result({ status: "rejected", reason: "Bid or counter screen – left out. Use the Transfer ingester or the Evaluate page.", screen: "offer", playerId: null, name: clsName });
  }
  const screen = SECTIONS.includes(cls.screen as ShotSection) ? (cls.screen as ShotSection) : "other";
  if (screen === "other") {
    // Not remembered: if the reading improves, the same shot can be tried again.
    return result({ status: "rejected", reason: "Not a player screen the app reads.", screen, playerId: null, name: typeof cls.name === "string" ? cls.name : null });
  }

  let fields: Partial<PlayerInput>;
  let switched = "";
  if (screen === "profile") {
    const attrs = readAttributes(ai, [image]).then(
      (read) => ({ read }),
      () => null,
    );
    const got = await extractProfile(ai, [image]);
    fields = got.fields;
    // Same rule as a single read: a women's player goes into the women's save and vice versa.
    const to = saveForPlayer({ league: fields.league, club: fields.club, gender: got.gender });
    if (to && to !== getActiveSave()) {
      setActiveSave(to);
      switched = ` Switched to the ${saveInfo(to).label} save.`;
    }
    const a = await attrs;
    // Offer screens and plain overviews have no attribute grid: an all-blank read is no CA sample.
    if (a && Object.values(a.read.attrs).some((v) => v !== null)) {
      try {
        const ca = addReadSample(a.read);
        fields = { ...fields, caSampleId: ca.sampleId, caColumn: ca.column ?? "", estimatedCA: ca.estimate?.ca ?? null, caError: ca.estimate?.error ?? null };
      } catch {
        // CA estimate is a bonus; the profile still goes in.
      }
    }
  } else {
    fields = await extractSection(ai, screen, [image]);
  }

  const name = (fields.name || (typeof cls.name === "string" ? cls.name : "") || "").trim();
  const club = (fields.club || (typeof cls.club === "string" ? cls.club : "") || "").trim() || null;
  if (!name) return result({ status: "rejected", reason: `Couldn't read a player name on this ${screen} screen.`, screen, playerId: null, name: null });

  let existing = findPlayer(name, club);
  if (!existing) {
    // The gender read can miss, and career/agent screens have none: a player already saved in the
    // other save belongs there, not as a second copy here.
    const other = saveHolding(name);
    if (other) {
      setActiveSave(other);
      switched = ` Switched to the ${saveInfo(other).label} save.`;
      existing = findPlayer(name, club);
    }
  }
  if (!existing) {
    const player = normalisePlayer({ ...fields, name, club: club ?? fields.club ?? "" });
    const id = savePlayer(player);
    remember(hash, id, screen);
    const filled = Object.keys(fields).filter((k) => !isEmpty(k as keyof PlayerInput, (fields as Record<string, unknown>)[k]));
    return result({ status: "added", reason: `New player added from the ${screen} screen.${switched}`, screen, playerId: id, name, filled });
  }

  // The two forms of one name are not a disagreement, and the full one is the one to keep.
  const { name: _, ...rest } = fields;
  const { next, filled, differs } = mergeBlanks(existing.data, shortNameFits(name, existing.name) ? rest : fields);
  if (shortNameFits(existing.name, name)) {
    next.name = name;
    filled.push("name");
    if (differs.includes("name")) differs.splice(differs.indexOf("name"), 1);
  }
  if (!filled.length) {
    remember(hash, existing.id, screen);
    return result({
      status: "rejected",
      reason: `${existing.name}'s ${screen} details are already in.${differs.length ? ` ${differs.length} field${differs.length === 1 ? "" : "s"} read differently – left as stored.` : ""}${switched}`,
      screen,
      playerId: existing.id,
      name: existing.name,
      differs,
    });
  }
  savePlayer(next, existing.id);
  remember(hash, existing.id, screen);
  return result({
    status: "updated",
    reason: `Filled ${filled.length} blank field${filled.length === 1 ? "" : "s"} from the ${screen} screen.${switched}`,
    screen,
    playerId: existing.id,
    name: next.name,
    filled,
    differs,
  });
}
