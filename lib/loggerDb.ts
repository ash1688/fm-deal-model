import type Database from "better-sqlite3";
import { getDb } from "./db";

/**
 * Offers read from the FM bid logger's CSVs (lib/loggerImport.ts): your bid, the club's counter,
 * whether it was sent. Kept whether or not they go into the bid log: they're what the counter
 * learner studies. `status`: new | added (in the bid log as bid_id) | ignored. Each save's database
 * gets the table the first time it's used.
 */

const ready = new WeakSet<Database.Database>();

function db(): Database.Database {
  const d = getDb();
  if (!ready.has(d)) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS logged_offers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        file TEXT NOT NULL,
        toes TEXT NOT NULL,
        at TEXT NOT NULL,
        player TEXT NOT NULL,
        club TEXT NOT NULL DEFAULT '',
        data TEXT NOT NULL,
        outcome_guess TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new',
        outcome TEXT,
        bid_id INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (file, toes)
      );
    `);
    ready.add(d);
  }
  return d;
}

export interface LoggedOfferRecord {
  id: number;
  file: string;
  toes: string;
  at: string;
  player: string;
  club: string;
  data: string; // JSON LoggedOffer
  outcome_guess: string;
  status: "new" | "added" | "ignored";
  outcome: string | null;
  bid_id: number | null;
  created_at: string;
}

/** Store offers not seen before (same file + offer screen = same offer). Returns how many were new. */
export function insertLoggedOffers(
  offers: { file: string; toes: string; at: string; player: string; club: string; outcomeGuess: string; data: unknown }[],
): number {
  const d = db();
  const stmt = d.prepare(`INSERT OR IGNORE INTO logged_offers (file, toes, at, player, club, data, outcome_guess) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  let added = 0;
  d.transaction(() => {
    for (const o of offers) added += stmt.run(o.file, o.toes, o.at, o.player, o.club, JSON.stringify(o.data), o.outcomeGuess).changes;
  })();
  return added;
}

/** Re-read offers still marked new, so a change in how the logger is read reaches rows already stored. Returns how many changed. */
export function refreshLoggedOffers(offers: { file: string; toes: string; outcomeGuess: string; data: unknown }[]): number {
  const d = db();
  const stmt = d.prepare(
    `UPDATE logged_offers SET data = ?, outcome_guess = ? WHERE file = ? AND toes = ? AND status = 'new' AND (data <> ? OR outcome_guess <> ?)`,
  );
  let changed = 0;
  d.transaction(() => {
    for (const o of offers) {
      const data = JSON.stringify(o.data);
      changed += stmt.run(data, o.outcomeGuess, o.file, o.toes, data, o.outcomeGuess).changes;
    }
  })();
  return changed;
}

export function listLoggedOffers(): LoggedOfferRecord[] {
  return db().prepare("SELECT * FROM logged_offers ORDER BY at DESC, id DESC").all() as LoggedOfferRecord[];
}

export function getLoggedOffer(id: number): LoggedOfferRecord | undefined {
  return db().prepare("SELECT * FROM logged_offers WHERE id = ?").get(id) as LoggedOfferRecord | undefined;
}

export function setLoggedOfferStatus(id: number, status: LoggedOfferRecord["status"], outcome: string | null, bidId: number | null) {
  db().prepare("UPDATE logged_offers SET status = ?, outcome = ?, bid_id = ? WHERE id = ?").run(status, outcome, bidId, id);
}
