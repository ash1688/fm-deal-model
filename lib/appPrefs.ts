import fs from "node:fs";
import path from "node:path";
import { dbPathFor } from "./saves";

/**
 * App-wide preferences (not per save), kept in a small file next to the databases.
 * testPages: show the DOF evaluate, DOF test and Clause test pages. Off by default:
 * they were built for the YouTube experiments, not everyday use.
 */
export interface AppPrefs {
  testPages: boolean;
}

const DEFAULTS: AppPrefs = { testPages: false };
const PREFS_PATH = path.join(path.dirname(dbPathFor("women")), "app-prefs.json");

export function getAppPrefs(): AppPrefs {
  try {
    const raw = JSON.parse(fs.readFileSync(PREFS_PATH, "utf8"));
    return { ...DEFAULTS, testPages: raw.testPages === true };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveAppPrefs(p: Partial<AppPrefs>): AppPrefs {
  const next = { ...getAppPrefs(), ...p };
  fs.writeFileSync(PREFS_PATH, JSON.stringify(next, null, 2));
  return next;
}
