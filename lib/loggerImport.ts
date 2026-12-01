import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { parseMoney } from "./engine/format";

/**
 * Reads the FM bid logger's CSVs (BepInEx plugin in mod/fm-event-logger, v0.4+) and turns its
 * offer snapshots into offers: what you bid, what the club countered, whether you sent it.
 *
 * A snapshot is written when you press a button in the talks dialog. Within one offer screen (TOES):
 *   Suggest Terms → Accept Demands, no Make Offer  = the club countered; the Accept Demands
 *                                                     snapshot shows their terms
 *   Suggest Terms → Withdraw, same terms           = the club said "not enough" and you withdrew
 *                                                     (FM's button code ngcn, read as cancel)
 *   Suggest Terms → Withdraw, different terms      = the club countered and you walked away; the
 *                                                     Withdraw snapshot shows their terms
 *   Suggest Terms → Make Offer                     = usually accepted (how every accepted test bid
 *                                                     looked), but a rejection arrives in the inbox,
 *                                                     which the logger can't see: check it
 *   Make Offer alone                               = outcome unknown
 * The club answers in the DOF chat as soon as Suggest Terms is pressed, so a turned-down bid only
 * shows in the log if you withdraw it rather than pressing Make Offer anyway.
 */

export type LoggedClauseKind = "apps" | "goals" | "caps" | "perApp" | "award" | "other";

export interface LoggedClause {
  kind: LoggedClauseKind;
  label: string;
  threshold: number | null;
  amount: number;
  perGame?: number;
}

export interface OfferTerms {
  fee: number;
  instalments: number;
  instalmentCount: number | null;
  instalmentMonths: number | null; // gap between instalments, from "Instalments (12 monthly)"
  clauses: LoggedClause[];
  sellOnPct: number; // percentage of next sale (whole fee)
  profitSellOnPct: number; // percentage of profit from next sale
  potentialTotal: number | null; // FM's own total, rounded for display
}

export interface LoggedPress {
  time: string; // HH:MM:SS.mmm from the row
  button: string; // "Suggest Terms" | "Make Offer" | "Accept Demands" | "Withdraw" | other code
  terms: OfferTerms;
  summary: string;
}

export interface LoggedOffer {
  file: string;
  toes: string;
  /** ISO date-time: file date + the first snapshot's time. */
  at: string;
  player: string;
  club: string;
  bid: OfferTerms;
  counter: OfferTerms | null;
  submitted: boolean;
  outcomeGuess: "countered" | "accepted?" | "rejected" | "unknown";
  presses: LoggedPress[];
}

// ---------- CSV ----------

/** Minimal RFC 4180 reader: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0] !== "");
}

// ---------- terms ----------

const money = (s: string) => {
  const m = s.match(/[£€$]?\s*-?\d[\d,.]*\s*[kKmMbB]?/g);
  if (!m) return 0;
  return parseMoney(m[m.length - 1]) ?? 0; // the last money token is the clause's amount
};
const firstInt = (s: string) => {
  const m = s.match(/(\d+)/);
  return m ? Number(m[1]) : null;
};

function emptyTerms(): OfferTerms {
  return { fee: 0, instalments: 0, instalmentCount: null, instalmentMonths: null, clauses: [], sellOnPct: 0, profitSellOnPct: 0, potentialTotal: null };
}

/**
 * "club=FC Bayern; player=Kim Min-Jae; Fee=£20M; Instalments (12 monthly)=2 Instalments (£6.87M each) £13.75M;
 *  After League Appearances=30 games £9M; Per League Appearance=10 games £300K; ..." → terms.
 */
export function parseSummary(summary: string): { player: string; club: string; terms: OfferTerms } {
  const t = emptyTerms();
  let player = "";
  let club = "";
  for (const raw of summary.split(/;\s*/)) {
    const eq = raw.indexOf("=");
    if (eq < 0) continue;
    let label = raw.slice(0, eq).trim().replace(/:$/, "");
    let value = raw.slice(eq + 1).trim();
    // v0.4.0 wrote the instalments row under the "Add" button's label.
    if (label === "Add" && /^Instalments\s*\(/.test(value)) {
      const m = value.match(/^(Instalments\s*\([^)]*\))\s*(.*)$/);
      if (m) [label, value] = [m[1], m[2]];
    }
    const L = label.toLowerCase();
    if (L === "club" || L === "to") club = value.replace(/<[^>]+>/g, "").trim();
    else if (L === "player") player = value;
    else if (L === "fee") t.fee = money(value);
    else if (L.startsWith("instalments")) {
      t.instalments = money(value);
      t.instalmentCount = firstInt(value);
      t.instalmentMonths = firstInt(label);
    } else if (L.includes("profit") && L.includes("next sale")) t.profitSellOnPct = firstInt(value) ?? 0;
    else if (L.includes("next sale")) t.sellOnPct = firstInt(value) ?? 0;
    else if (L.startsWith("future & potential")) t.potentialTotal = money(value);
    else if (L.startsWith("current transfer budget") || L === "transfer date") continue;
    else if (L.startsWith("after league appearances")) t.clauses.push({ kind: "apps", label, threshold: firstInt(value), amount: money(value) });
    else if (L.startsWith("after international")) t.clauses.push({ kind: "caps", label, threshold: firstInt(value), amount: money(value) });
    else if (L.startsWith("minimum league goals")) t.clauses.push({ kind: "goals", label, threshold: firstInt(value), amount: money(value) });
    else if (L.startsWith("per league appearance")) {
      const games = firstInt(value);
      const perGame = money(value);
      t.clauses.push({ kind: "perApp", label, threshold: games, perGame, amount: games ? perGame * games : perGame });
    } else if (L.startsWith("bonus upon")) t.clauses.push({ kind: "award", label, threshold: null, amount: money(value) });
    else if (/[£€$]\s*\d/.test(value)) t.clauses.push({ kind: "other", label, threshold: firstInt(value.replace(/[£€$][\d.,]+[kKmMbB]?/g, "")), amount: money(value) });
  }
  return { player, club, terms: t };
}

/** Headline face value: fee + instalments + every clause at face value (sell-ons excluded). */
export function headline(t: OfferTerms): number {
  return t.fee + t.instalments + t.clauses.reduce((s, c) => s + c.amount, 0);
}

// ---------- files ----------

const BUTTONS: Record<string, string> = { ngts: "Suggest Terms", ngsu: "Make Offer", ngad: "Accept Demands", ngcn: "Withdraw" };

/** "events-20261123-193720.csv" → "2026-11-23". */
function fileDate(file: string): string | null {
  const m = file.match(/(\d{4})(\d{2})(\d{2})-\d{6}/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function parseLogFile(text: string, file: string): LoggedOffer[] {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0];
  const ix = (k: string) => head.indexOf(k);
  const [iTime, iKind, iId, iName, iRef, iVal] = ["time", "kind", "id", "name", "ref_type", "value"].map(ix);
  if (iKind < 0 || iVal < 0) return []; // pre-v0.2 logs have no offer rows

  const byToes = new Map<string, { presses: LoggedPress[]; player: string; club: string }>();
  for (const r of rows.slice(1)) {
    if (r[iKind] !== "offer") continue;
    const toes = r[iId] || "";
    const entry = byToes.get(toes) ?? { presses: [], player: "", club: "" };
    byToes.set(toes, entry);
    if (r[iRef] === "screen") {
      // Older summaries lacked the player: the screen row has "To | <club> | (<player>)".
      const parts = (r[iVal] || "").split(" | ").map((s) => s.replace(/<[^>]+>/g, "").trim());
      const to = parts.indexOf("To");
      if (to >= 0 && /^\(.+\)$/.test(parts[to + 2] || "")) {
        entry.club ||= parts[to + 1];
        entry.player ||= parts[to + 2].slice(1, -1);
      }
      continue;
    }
    if (r[iRef] !== "summary") continue;
    const { player, club, terms } = parseSummary(r[iVal] || "");
    entry.player ||= player;
    entry.club ||= club;
    entry.presses.push({ time: r[iTime], button: BUTTONS[r[iName]] ?? r[iName], terms, summary: r[iVal] });
  }

  const date = fileDate(file);
  const out: LoggedOffer[] = [];
  for (const [toes, e] of byToes) {
    const presses = e.presses;
    if (!presses.length || !e.player) continue;
    const ad = [...presses].reverse().find((p) => p.button === "Accept Demands");
    const submitted = presses.some((p) => p.button === "Make Offer");
    const wd = !ad && !submitted ? [...presses].reverse().find((p) => p.button === "Withdraw") : undefined;
    // The bid is what you last had on screen before the club's terms replaced it.
    const cut = ad ?? wd;
    const before = cut ? presses.slice(0, presses.indexOf(cut)) : presses;
    const bidPress = [...before].reverse().find((p) => p.button === "Make Offer" || p.button === "Suggest Terms") ?? presses[0];
    const suggested = presses.some((p) => p.button === "Suggest Terms");
    // Withdrawn with the club's own terms on screen = they countered; with your terms still there = "not enough".
    const wdCounter = wd && wd !== bidPress && Math.abs(headline(wd.terms) - headline(bidPress.terms)) > 0.5 ? wd : undefined;
    const counterPress = ad ?? wdCounter;
    out.push({
      file,
      toes,
      at: date ? `${date}T${presses[0].time.slice(0, 8)}` : presses[0].time,
      player: e.player,
      club: e.club,
      bid: bidPress.terms,
      counter: counterPress && counterPress !== bidPress ? counterPress.terms : null,
      submitted,
      outcomeGuess:
        ad && !submitted ? "countered" : wdCounter ? "countered" : wd && suggested ? "rejected" : submitted && suggested ? "accepted?" : "unknown",
      presses,
    });
  }
  return out;
}

/** Football Manager install folders in every Steam library found (newest release first by name). */
function fmInstallFolders(): string[] {
  const roots = [
    process.env.STEAM_PATH,
    process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Steam"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Steam"),
    "C:\\Program Files (x86)\\Steam",
    "D:\\Steam",
    "D:\\SteamLibrary",
    path.join(os.homedir(), "Library", "Application Support", "Steam"),
    path.join(os.homedir(), ".steam", "steam"),
    path.join(os.homedir(), ".local", "share", "Steam"),
  ].filter((p): p is string => !!p);
  const libs = new Set<string>();
  for (const root of roots) {
    libs.add(path.join(root, "steamapps"));
    try {
      const vdf = fs.readFileSync(path.join(root, "steamapps", "libraryfolders.vdf"), "utf8");
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.join(m[1].replace(/\\\\/g, "\\"), "steamapps")); // VDF doubles backslashes
    } catch {
      // No Steam here, or no extra libraries.
    }
  }
  const out = new Set<string>();
  for (const lib of libs) {
    try {
      for (const d of fs.readdirSync(path.join(lib, "common")))
        if (/^football manager/i.test(d) && !/editor/i.test(d)) out.add(path.join(lib, "common", d));
    } catch {
      // No common folder in this library.
    }
  }
  return Array.from(out).sort().reverse();
}

/** The logger's folders: FM_LOGGER_DIR if set, else BepInEx/fm-event-log in each FM install found. */
export function loggerFolders(): string[] {
  const env = process.env.FM_LOGGER_DIR;
  const candidates = env ? [env] : fmInstallFolders().map((d) => path.join(d, "BepInEx", "fm-event-log"));
  return candidates.filter((d) => {
    try {
      return fs.statSync(d).isDirectory();
    } catch {
      return false;
    }
  });
}

/** Every offer in every logger CSV, oldest first. */
export function readAllLoggedOffers(): { folders: string[]; offers: LoggedOffer[] } {
  const folders = loggerFolders();
  const offers: LoggedOffer[] = [];
  for (const dir of folders) {
    for (const f of fs.readdirSync(dir).filter((n) => /\.csv$/i.test(n)).sort()) {
      try {
        offers.push(...parseLogFile(fs.readFileSync(path.join(dir, f), "utf8"), f));
      } catch {
        // A file being written by the game, or damaged: skip it.
      }
    }
  }
  offers.sort((a, b) => a.at.localeCompare(b.at));
  return { folders, offers };
}
