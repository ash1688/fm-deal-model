import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dbPathFor } from "./saves";

/**
 * Steam keeps every in-game screenshot on disk under
 *   <Steam>/userdata/<account>/760/remote/<app id>/screenshots/<timestamp>_1.jpg
 * with a ready-made thumbnail in a thumbnails/ folder beside it. When the app runs on the same
 * PC as Steam the server can read that folder directly, so the user picks shots from a strip of
 * thumbnails inside the app instead of hunting through Explorer. A browser file dialog can't be
 * pointed at a folder, which is why this lives on the server.
 */

/** Football Manager releases, newest first. Any of them found on the machine is listed. */
const FM_APP_IDS = ["3551340", "2252570", "1904540", "1569040", "1263850"]; // FM26, FM24, FM23, FM22, FM21

/** A folder override lives next to the databases, like the active save, so it survives restarts and applies to both saves. */
const CONFIG_PATH = path.join(path.dirname(dbPathFor("women")), "steam-shots.json");

export interface SteamShot {
  /** Opaque handle the API accepts back: "<folder index>/<file name>". */
  key: string;
  name: string;
  /** When the shot was taken, ISO string. From the file name when it is Steam's timestamp, else the file's mtime. */
  takenAt: string;
  size: number;
}

export interface SteamShotsInfo {
  /** Folder the user typed in Settings, "" when detection is used. */
  configured: string;
  /** Folders being read right now. */
  folders: string[];
  /** Folders detection found, whether or not an override is set. */
  detected: string[];
}

export function getConfiguredFolder(): string {
  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as { folder?: unknown };
    return typeof parsed.folder === "string" ? parsed.folder : "";
  } catch {
    return "";
  }
}

/** Empty string goes back to automatic detection. Anything else must be a folder that exists. */
export function setConfiguredFolder(folder: string) {
  const trimmed = folder.trim().replace(/^["']|["']$/g, "");
  if (trimmed) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(trimmed);
    } catch {
      throw new Error(`Can't find a folder at ${trimmed}. Paste the path from Explorer's address bar.`);
    }
    if (!stat.isDirectory()) throw new Error(`${trimmed} is a file, not a folder.`);
  }
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify({ folder: trimmed }));
}

/** Where Steam might be installed on this machine. Missing ones are skipped. */
function steamRoots(): string[] {
  const home = os.homedir();
  const roots = [
    process.env.STEAM_PATH,
    process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Steam"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Steam"),
    "C:\\Program Files (x86)\\Steam",
    "D:\\Steam",
    "D:\\SteamLibrary",
    path.join(home, "Library", "Application Support", "Steam"), // macOS
    path.join(home, ".steam", "steam"), // Linux
    path.join(home, ".local", "share", "Steam"),
    path.join(home, ".var", "app", "com.valvesoftware.Steam", ".local", "share", "Steam"), // Flatpak
  ].filter((p): p is string => !!p);
  return Array.from(new Set(roots)).filter((p) => exists(p));
}

function exists(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Every Football Manager screenshot folder under every Steam account on this machine. */
export function detectFolders(): string[] {
  const out: string[] = [];
  for (const root of steamRoots()) {
    const userdata = path.join(root, "userdata");
    let accounts: string[] = [];
    try {
      accounts = fs.readdirSync(userdata).filter((n) => /^\d+$/.test(n));
    } catch {
      continue;
    }
    for (const account of accounts) {
      for (const appId of FM_APP_IDS) {
        const dir = path.join(userdata, account, "760", "remote", appId, "screenshots");
        if (exists(dir)) out.push(dir);
      }
    }
  }
  return out;
}

export function getInfo(): SteamShotsInfo {
  const configured = getConfiguredFolder();
  const detected = detectFolders();
  const folders = configured ? (exists(configured) ? [configured] : []) : detected;
  return { configured, folders, detected };
}

const IMAGE_NAME = /^[\w.\- ()]+\.(jpe?g|png)$/i;

/** Newest first, across every folder being read. */
export function listShots(limit = 30): SteamShot[] {
  const folders = getInfo().folders;
  const all: SteamShot[] = [];
  folders.forEach((dir, idx) => {
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (!IMAGE_NAME.test(name)) continue;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(path.join(dir, name));
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      all.push({ key: `${idx}/${name}`, name, takenAt: takenAt(name, stat), size: stat.size });
    }
  });
  all.sort((a, b) => (a.takenAt < b.takenAt ? 1 : a.takenAt > b.takenAt ? -1 : 0));
  return all.slice(0, limit);
}

/** Steam names shots 20260116014645_1.jpg: local time, down to the second. */
function takenAt(name: string, stat: fs.Stats): string {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})_/.exec(name);
  if (m) {
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (!isNaN(d.getTime())) return d.toISOString();
  }
  return stat.mtime.toISOString();
}

/**
 * Resolve a key the API was handed back to a real file, refusing anything that isn't a plain image
 * name inside one of the folders being read. `thumb` prefers Steam's own small copy when it exists.
 */
export function resolveShot(key: string, thumb: boolean): { file: string; type: string } | null {
  const slash = key.indexOf("/");
  if (slash < 0) return null;
  const idx = Number(key.slice(0, slash));
  const name = key.slice(slash + 1);
  if (!Number.isInteger(idx) || !IMAGE_NAME.test(name) || name.includes("/") || name.includes("\\") || name.includes("..")) return null;
  const dir = getInfo().folders[idx];
  if (!dir) return null;
  const type = /\.png$/i.test(name) ? "image/png" : "image/jpeg";
  if (thumb) {
    const small = path.join(dir, "thumbnails", name);
    if (fs.existsSync(small)) return { file: small, type };
  }
  const full = path.join(dir, name);
  return fs.existsSync(full) ? { file: full, type } : null;
}
