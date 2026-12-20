import Database from "better-sqlite3";
import fs from "node:fs";
import { getProvider } from "./ai";
import { EXTRACT_SYSTEM } from "./ai/prompts";
import { extractJson, ImageInput } from "./ai/provider";
import { getAISettings, listBids, listPlayers } from "./db";
import { nameKey } from "./ingest";
import { dbPathFor, getActiveSave, SAVES, saveInfo } from "./saves";
import { BidOutcome, BidRecord, CounterOffer, normaliseCounter } from "./types";

/**
 * Transfer ingester: the fallback for anyone without the BepInEx bid logger. Each offer-screen
 * screenshot is read into a DRAFT – your bid or the club's counter, matched to a player already
 * saved – and nothing is written here. The page shows the drafts and the user confirms each one,
 * which then goes through the normal bid and counter endpoints.
 */

const TRANSFER_PROMPT = `This is a Football Manager screenshot. Work out if it is a TRANSFER OFFER screen and read it. Return:
{
  "kind": "bid"|"counter"|"other",
  //   bid: the offer form shows YOUR club's offer for the player (being drafted or already sent)
  //   counter: the form shows the SELLING club's counter-offer or demands (rows they changed are
  //            highlighted; the Director of Football says things like "These latest demands would mean…")
  //   other: not an offer screen
  "name": string|null,                // the player the offer is for
  "club": string|null,                // the selling club
  "outcome": "accepted"|"rejected"|"countered"|"considering"|null,
  //   from the DOF's bubbles or a result message: "offer has been accepted" -> accepted,
  //   "no deal to be done"/"rejected" -> rejected, new demands -> countered,
  //   "needs more time to consider" -> considering; null when nothing says
  "upfront": number|null,             // fee paid on signing
  "instalments": number|null,         // TOTAL paid in instalments, not each one
  "instalmentMonths": number|null,    // total months the instalments run over
  "addons": [ { "label": string, "amount": number } ],   // each add-on with its TOTAL fee
  "sellOnPct": number|null            // "Percentage Of (Profit From) Next Sale"
}
Reading FM's offer rows:
- "Instalments (12 monthly)" with "2 Instalments (£7.62M each)" and a £15.25M box -> instalments 15250000, instalmentMonths 24; "1 Instalment" -> 12.
- An add-on's amount is the TOTAL it could cost: "Per League Appearance" £3.1K for 10 games -> 31000; "After League Appearances" £80K for 20 games -> 80000.
Read the offer FORM, not the DOF's suggested figures.`;

export interface BidOption {
  id: number;
  createdAt: string;
  upfront: number;
  instalments: number;
  addons: number;
  sellOnPct: number;
  outcome: BidOutcome;
  test: boolean;
  hasCounter: boolean;
  /** The club's counter stored on this bid, if any. */
  counter: { upfront: number; instalments: number; addons: number; sellOnPct: number } | null;
}

export interface TransferDraft {
  kind: "bid" | "counter" | "other";
  name: string | null;
  club: string | null;
  outcome: BidOutcome | null;
  terms: CounterOffer;
  /** Saved player in the active save this matched, if any. */
  playerId: number | null;
  playerName: string | null;
  /** Set when the player isn't in the active save but is in the other one. */
  otherSave: string | null;
  /** That player's bids, newest first: a counter is attached to one of these. */
  bids: BidOption[];
  /** A bid (or a bid's stored counter) already matching these figures: probably logged before. */
  alreadyLogged: number | null;
}

const OUTCOMES: BidOutcome[] = ["accepted", "rejected", "countered", "considering"];

const close = (a: number, b: number) => Math.abs((a || 0) - (b || 0)) <= Math.max(1, 0.005 * Math.max(a || 0, b || 0));

function sameTerms(t: CounterOffer, b: { upfront: number; instalments: number; addons: number; sellOnPct: number }) {
  return close(t.upfront, b.upfront) && close(t.instalments, b.instalments) && close(t.addons, b.addons) && close(t.sellOnPct, b.sellOnPct);
}

function storedCounter(b: BidRecord): CounterOffer | null {
  if (!b.counter_detail) return null;
  try {
    return normaliseCounter(JSON.parse(b.counter_detail));
  } catch {
    return null;
  }
}

function otherSaveHolding(name: string): string | null {
  const key = nameKey(name);
  for (const s of SAVES) {
    if (s.id === getActiveSave()) continue;
    const file = dbPathFor(s.id);
    if (!fs.existsSync(file)) continue;
    const db = new Database(file, { readonly: true });
    try {
      const names = (db.prepare("SELECT name FROM players").all() as { name: string }[]).map((r) => nameKey(r.name));
      if (names.includes(key)) return saveInfo(s.id).label;
    } catch {
      // no players table yet
    } finally {
      db.close();
    }
  }
  return null;
}

/** Bids of a saved player in the shape the page needs. */
export function bidOptions(playerId: number): BidOption[] {
  return listBids(playerId, "all").map((b) => ({
    id: b.id,
    createdAt: b.created_at,
    upfront: b.upfront,
    instalments: b.instalments,
    addons: b.addons,
    sellOnPct: b.sell_on_pct,
    outcome: b.outcome,
    test: !!b.test,
    hasCounter: !!b.counter_detail || b.counter_amount !== null,
    counter: storedCounter(b),
  }));
}

export async function readTransferShot(image: ImageInput): Promise<TransferDraft> {
  const json = extractJson(await getProvider(getAISettings()).vision(EXTRACT_SYSTEM, TRANSFER_PROMPT, [image]));
  const kind = json.kind === "bid" || json.kind === "counter" ? json.kind : "other";
  const name = typeof json.name === "string" && json.name.trim() ? json.name.trim() : null;
  const club = typeof json.club === "string" && json.club.trim() ? json.club.trim() : null;
  const outcome = OUTCOMES.includes(json.outcome as BidOutcome) ? (json.outcome as BidOutcome) : null;
  const terms = normaliseCounter(json);
  const draft: TransferDraft = { kind, name, club, outcome, terms, playerId: null, playerName: null, otherSave: null, bids: [], alreadyLogged: null };
  if (kind === "other" || !name) return draft;

  const key = nameKey(name);
  const hits = listPlayers().filter((p) => nameKey(p.name) === key);
  const player = hits.length > 1 ? (hits.find((p) => club && nameKey(p.data.club) === nameKey(club)) ?? hits[0]) : hits[0];
  if (!player) {
    draft.otherSave = otherSaveHolding(name);
    return draft;
  }
  draft.playerId = player.id;
  draft.playerName = player.name;
  draft.bids = bidOptions(player.id);
  const all = listBids(player.id, "all");
  const dup =
    kind === "bid"
      ? all.find((b) => sameTerms(terms, { upfront: b.upfront, instalments: b.instalments, addons: b.addons, sellOnPct: b.sell_on_pct }))
      : all.find((b) => {
          const c = storedCounter(b);
          return c ? sameTerms(terms, c) : false;
        });
  draft.alreadyLogged = dup?.id ?? null;
  return draft;
}
