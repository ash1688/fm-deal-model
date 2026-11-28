import { CA_COLUMNS, CaColumn, FOOT_VALUE, GK_ATTRS, OUTFIELD_ATTRS, caColumnFor } from "../engine/caModel";
import { AISettings } from "../types";
import { getProvider } from "./index";
import { ImageInput, extractJson } from "./provider";

/**
 * Screenshot reading for the CA estimate: the attribute grid on a player's profile, and a
 * player-database list showing CA/PA (in-game editor enabled) to label players in bulk.
 */

const CA_SYSTEM = `You read Football Manager screenshots and return structured JSON. Return ONLY a JSON object, no commentary. Use null for anything not visible – never guess a number.`;

export const ATTRIBUTES_PROMPT = `This is a player's PROFILE / overview screen with his attribute grid. Return:
{
  "name": string, "club": string,
  "position": string,          // the Positions text exactly, e.g. "D (C)", "D/WB (R), DM"
  "highlighted": "GK"|"DRL"|"DC"|"WBRL"|"DMC"|"MRL"|"MC"|"AMRL"|"AMC"|"ST"|null,
      // the position highlighted on the pitch graphic / named under it:
      // Goalkeeper GK; Defender (Centre) DC; Defender (Left/Right) DRL; Wing-Back WBRL;
      // Defensive Midfielder DMC; Midfielder (Centre) MC; Midfielder (Left/Right) MRL;
      // Attacking Midfielder (Centre) AMC; Attacking Midfielder (Left/Right) or winger AMRL; Striker ST
  "isGoalkeeper": boolean,
  "attributes": { "<attribute name>": "14" | "12-14" | "-" },
      // EVERY attribute in the grid, names exactly as listed below. Copy each value as shown:
      // an exact number "14", a scouted range "12-14", or "-" if hidden. Do NOT average ranges.
  "leftFoot": "Very Weak"|"Weak"|"Reasonable"|"Fairly Strong"|"Strong"|"Very Strong"|null,
  "rightFoot": "Very Weak"|"Weak"|"Reasonable"|"Fairly Strong"|"Strong"|"Very Strong"|null
}
Outfield attribute names: ${OUTFIELD_ATTRS.join(", ")}.
Goalkeeper attribute names: ${GK_ATTRS.join(", ")} ("Punching (Tendency)" -> "Punching", "Rushing Out (Tendency)" -> "Rushing Out").
Set pieces (Corners, Free Kick Taking, Long Throws, Penalty Taking) belong to the outfield list. Map by name, not by position on screen.`;

export const CA_LIST_PROMPT = `This is Football Manager's PLAYER DATABASE / search table with CA and PA columns. Return every fully visible row:
{ "players": [ { "name": string, "club": string, "ca": number, "pa": number|null } ] }
Copy names exactly as shown, including accents. Skip a row cut off at the bottom edge. A club shown as "-" is "".`;

export interface AttributeRead {
  name: string;
  club: string;
  position: string;
  column: CaColumn | null;
  attrs: Record<string, [number, number] | null>;
  weakFoot: number | null;
}

function parseRange(v: unknown): [number, number] | null {
  if (typeof v === "number" && Number.isFinite(v)) return [v, v];
  const s = String(v ?? "").trim();
  const m = s.match(/^(\d{1,2})\s*[-–]\s*(\d{1,2})$/);
  if (m) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    return lo <= hi ? [lo, hi] : [hi, lo];
  }
  const n = Number(s);
  return /^\d{1,2}$/.test(s) && n >= 1 && n <= 20 ? [n, n] : null;
}

function footValue(v: unknown): number | null {
  return FOOT_VALUE[String(v ?? "").trim().toLowerCase()] ?? null;
}

export async function readAttributes(s: AISettings, images: ImageInput[]): Promise<AttributeRead> {
  const json = extractJson(await getProvider(s).vision(CA_SYSTEM, ATTRIBUTES_PROMPT, images));
  const isGk = json.isGoalkeeper === true || String(json.highlighted ?? "").toUpperCase() === "GK";
  const names = (isGk ? GK_ATTRS : OUTFIELD_ATTRS) as readonly string[];
  const raw = (json.attributes && typeof json.attributes === "object" ? json.attributes : {}) as Record<string, unknown>;
  const attrs: Record<string, [number, number] | null> = {};
  for (const n of names) attrs[n] = parseRange(raw[n]);
  const position = String(json.position ?? "");
  const highlighted = String(json.highlighted ?? "");
  const column = isGk ? "GK" : caColumnFor(position, (CA_COLUMNS as readonly string[]).includes(highlighted) ? highlighted : null);
  const feet = [footValue(json.leftFoot), footValue(json.rightFoot)].filter((x): x is number => x !== null);
  return {
    name: String(json.name ?? "").trim(),
    club: String(json.club ?? "").trim(),
    position: isGk && !position ? "GK" : position,
    column,
    attrs,
    weakFoot: feet.length === 2 ? Math.min(...feet) : null,
  };
}

export interface CaListEntry {
  name: string;
  club: string;
  ca: number;
  pa: number | null;
}

export async function readCaList(s: AISettings, images: ImageInput[]): Promise<CaListEntry[]> {
  const json = extractJson(await getProvider(s).vision(CA_SYSTEM, CA_LIST_PROMPT, images));
  const rows = Array.isArray(json.players) ? json.players : [];
  return rows
    .map((r) => r as Record<string, unknown>)
    .map((r) => ({
      name: String(r.name ?? "").trim(),
      club: String(r.club ?? "").trim(),
      ca: Number(r.ca),
      pa: r.pa === null || r.pa === undefined || r.pa === "" ? null : Number(r.pa),
    }))
    .filter((r) => r.name && Number.isFinite(r.ca) && r.ca >= 1 && r.ca <= 200);
}
