import fs from "node:fs";
import path from "node:path";

/**
 * Each FM save gets its own database, so bids and calibration from one game never
 * tune the other. The women's save keeps the original file (and FM_DB_PATH).
 */
export type SaveId = "women" | "mens";

export interface SaveInfo {
  id: SaveId;
  label: string;
  /** League games + cups a season in this game, used until the save's own assumptions are saved. */
  leagueGamesPerSeason: number; // league games only, no cups
}

export const SAVES: SaveInfo[] = [
  { id: "women", label: "Women's Game", leagueGamesPerSeason: 22 },
  { id: "mens", label: "Men's Game", leagueGamesPerSeason: 38 },
];

export const DEFAULT_SAVE: SaveId = "women";

export function isSaveId(x: unknown): x is SaveId {
  return SAVES.some((s) => s.id === x);
}

export function saveInfo(id: SaveId): SaveInfo {
  return SAVES.find((s) => s.id === id) ?? SAVES[0];
}

const WOMEN_DB_PATH = process.env.FM_DB_PATH || path.join(process.cwd(), "data", "fm.db");
const MENS_DB_PATH = process.env.FM_MENS_DB_PATH || path.join(path.dirname(WOMEN_DB_PATH), "fm-mens.db");

export function dbPathFor(id: SaveId): string {
  return id === "mens" ? MENS_DB_PATH : WOMEN_DB_PATH;
}

/** The active save lives in a small file next to the databases, so every request agrees on it. */
const ACTIVE_PATH = path.join(path.dirname(WOMEN_DB_PATH), "active-save.json");

let cached: { mtimeMs: number; id: SaveId } | null = null;

export function getActiveSave(): SaveId {
  try {
    const mtimeMs = fs.statSync(ACTIVE_PATH).mtimeMs;
    if (cached && cached.mtimeMs === mtimeMs) return cached.id;
    const parsed = JSON.parse(fs.readFileSync(ACTIVE_PATH, "utf8")) as { save?: unknown };
    const id = isSaveId(parsed.save) ? parsed.save : DEFAULT_SAVE;
    cached = { mtimeMs, id };
    return id;
  } catch {
    return DEFAULT_SAVE;
  }
}

export function setActiveSave(id: SaveId) {
  fs.mkdirSync(path.dirname(ACTIVE_PATH), { recursive: true });
  fs.writeFileSync(ACTIVE_PATH, JSON.stringify({ save: id }));
  cached = null;
}
