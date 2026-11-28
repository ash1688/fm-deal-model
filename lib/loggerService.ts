import { addBid, getPlayer, listPlayers, saveCounter } from "./db";
import { LoggedOfferRecord, getLoggedOffer, insertLoggedOffers, listLoggedOffers, refreshLoggedOffers, setLoggedOfferStatus } from "./loggerDb";
import { perceivedValue } from "./engine/deal";
import { LoggedOffer, OfferTerms, headline, readAllLoggedOffers } from "./loggerImport";
import { evaluate } from "./service";
import { BID_OUTCOMES, BidOutcome, BidSnapshot, CounterOffer } from "./types";

/**
 * Bid logger → app. Scans the logger's CSVs for offers, keeps them (for the counter learner), and
 * puts the ones you confirm into the bid log with the club's counter broken down.
 */

export function scanLogger() {
  const { folders, offers } = readAllLoggedOffers();
  const rows = offers.map((o) => ({ file: o.file, toes: o.toes, at: o.at, player: o.player, club: o.club, outcomeGuess: o.outcomeGuess, data: o }));
  const added = insertLoggedOffers(rows);
  const updated = refreshLoggedOffers(rows);
  return { folders, found: offers.length, added, updated };
}

function nameKey(s: string) {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Saved players by name (accents ignored), so an offer can go into the bid log against them. */
function playerIndex() {
  const idx = new Map<string, { id: number; name: string }>();
  for (const p of listPlayers()) {
    const k = nameKey(p.name);
    if (!idx.has(k)) idx.set(k, { id: p.id, name: p.name }); // newest first
  }
  return idx;
}

export interface LoggedOfferView {
  id: number;
  at: string;
  player: string;
  club: string;
  status: LoggedOfferRecord["status"];
  outcome: string | null;
  outcomeGuess: string;
  bidId: number | null;
  submitted: boolean;
  bid: OfferTerms;
  counter: OfferTerms | null;
  bidHeadline: number;
  counterHeadline: number | null;
  /** Saved player this offer would be logged against, if one matches by name. */
  match: { id: number; name: string } | null;
}

export function loggedOffers(): LoggedOfferView[] {
  const idx = playerIndex();
  return listLoggedOffers().map((r) => {
    const o = JSON.parse(r.data) as LoggedOffer;
    return {
      id: r.id,
      at: r.at,
      player: r.player,
      club: r.club,
      status: r.status,
      outcome: r.outcome,
      outcomeGuess: r.outcome_guess,
      bidId: r.bid_id,
      submitted: o.submitted,
      bid: o.bid,
      counter: o.counter,
      bidHeadline: headline(o.bid),
      counterHeadline: o.counter ? headline(o.counter) : null,
      match: idx.get(nameKey(r.player)) ?? null,
    };
  });
}

/** The club's counter in the bid log's terms, with the full breakdown kept alongside. */
function toCounter(t: OfferTerms): CounterOffer & { clauses: OfferTerms["clauses"]; profitSellOnPct: number; source: "logger" } {
  return {
    upfront: t.fee,
    instalments: t.instalments,
    instalmentMonths: t.instalmentCount && t.instalmentMonths ? t.instalmentCount * t.instalmentMonths : null,
    addons: t.clauses.reduce((s, c) => s + c.amount, 0),
    sellOnPct: t.sellOnPct,
    clauses: t.clauses,
    profitSellOnPct: t.profitSellOnPct,
    source: "logger",
  };
}

/**
 * Put a logged offer into the bid log against a saved player. The player is priced as he is saved
 * now (the bid log needs a valuation to calibrate from); a countered offer gets the club's terms.
 */
export function addLoggedOfferToBidLog(id: number, outcome: BidOutcome, opts: { playerId?: number; test?: boolean } = {}) {
  if (!BID_OUTCOMES.includes(outcome)) throw new Error(`Outcome must be one of: ${BID_OUTCOMES.join(", ")}`);
  const rec = getLoggedOffer(id);
  if (!rec) throw new Error("No such logged offer.");
  if (rec.status === "added") throw new Error("Already in the bid log.");
  const o = JSON.parse(rec.data) as LoggedOffer;
  const pid = opts.playerId ?? playerIndex().get(nameKey(rec.player))?.id;
  const row = pid ? getPlayer(pid) : null;
  if (!row) throw new Error(`Save ${rec.player} on the Evaluate page first, so the bid can be priced.`);

  const player = row.data;
  const test = !!opts.test;
  const ev = evaluate(player, { includePadder: false, includePerApp: false, maxThresholds: false }, test ? "test" : "real");
  const a = ev.assumptions;
  const bid = o.bid;
  const addons = bid.clauses.reduce((s, c) => s + c.amount, 0);
  const perceived = perceivedValue({ upfront: bid.fee, instalments: bid.instalments, addons, sellOnPct: bid.sellOnPct }, a, ev.valuation.expected);
  const snapshot: BidSnapshot = { player, valuation: ev.valuation, offer: null, assumptions: a };
  const clauseNote = bid.clauses.map((c) => `${c.label}${c.threshold ? ` ${c.threshold}` : ""} ${Math.round(c.amount)}`).join("; ");
  const notes = [
    `From the bid logger (${rec.file}, ${rec.toes}, ${rec.at.replace("T", " ")}).`,
    clauseNote && `Clauses: ${clauseNote}.`,
    bid.profitSellOnPct ? `Plus ${bid.profitSellOnPct}% of profit on next sale.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const bidId = addBid({
    player_id: row.id,
    player_name: row.name,
    league: player.league,
    raw_asking: ev.valuation.rawAsking,
    upfront: bid.fee,
    instalments: bid.instalments,
    addons,
    sell_on_pct: bid.sellOnPct,
    perceived,
    outcome,
    counter_amount: null,
    notes,
    tier: "logged",
    snapshot: JSON.stringify(snapshot),
    test,
  });
  if (outcome === "countered" && o.counter) {
    const c = toCounter(o.counter);
    const cPerceived = perceivedValue({ upfront: c.upfront, instalments: c.instalments, addons: c.addons, sellOnPct: c.sellOnPct }, a, ev.valuation.expected);
    saveCounter(bidId, c, headline(o.counter), cPerceived);
  }
  setLoggedOfferStatus(id, "added", outcome, bidId);
  return { bidId };
}

export function ignoreLoggedOffer(id: number, ignore = true) {
  const rec = getLoggedOffer(id);
  if (!rec) throw new Error("No such logged offer.");
  if (rec.status === "added") throw new Error("Already in the bid log; delete it there instead.");
  setLoggedOfferStatus(id, ignore ? "ignored" : "new", null, null);
}
