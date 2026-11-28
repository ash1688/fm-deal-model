import { money } from "./format";
import { Comparison, Verdict, verdictFor } from "./dofCompare";
import { PackageCost } from "./trial";
import { normaliseCounter, TrialBid, TrialOutcome } from "../types";

/** What the DOF test page shows for one player: lean, so the bid snapshots stay on the server. */
export interface CompareRow {
  key: string;
  playerId: number | null;
  playerName: string;
  league: string;
  dof: { bid: TrialBid | null; outcome: TrialOutcome | null; counter: TrialBid | null; opening: number | null; ceiling: number | null; clauses: string; cost: PackageCost | null; done: boolean };
  model: {
    bids: { id: number; date: string; tier: string; bid: TrialBid; outcome: string; counter: TrialBid | null; counterAccepted: boolean }[];
    outcome: TrialOutcome | null;
    cost: PackageCost | null;
    done: boolean;
    pending: boolean;
  };
  complete: boolean;
  diff: PackageCost | null;
  savingPct: number | null;
  line: string;
  tone: "good" | "bad" | "";
}

export interface CompareSet {
  key: string;
  label: string;
  currency: string;
  rows: CompareRow[];
  verdict: Verdict;
}

/** One player's verdict, in a sentence. */
function playerLine(c: Comparison, cur: string): { line: string; tone: CompareRow["tone"] } {
  if (!c.dof.done && !c.model.bids.length) return { line: "Waiting on both answers.", tone: "" };
  if (!c.dof.done) return { line: "Waiting on the club's answer to the DOF's bid.", tone: "" };
  if (!c.model.bids.length) return { line: "No model bid yet. Bid from the player's Evaluate page.", tone: "" };
  if (!c.model.done) return { line: "The model's bid is still waiting on an answer.", tone: "" };
  if (c.diff) {
    const g = c.diff.guaranteed;
    const pct = c.savingPct !== null ? ` (${Math.round(Math.abs(c.savingPct) * 100)}%)` : "";
    if (g === 0) return { line: "Both closed at the same guaranteed cash.", tone: "" };
    return g < 0
      ? { line: `Both closed. Model saved ${money(-g, cur)}${pct} on guaranteed cash.`, tone: "good" }
      : { line: `Both closed. Model paid ${money(g, cur)}${pct} more in guaranteed cash.`, tone: "bad" };
  }
  if (c.dof.closed && !c.model.closed) return { line: "Only the DOF closed. The model's bid failed.", tone: "bad" };
  if (c.model.closed && !c.dof.closed) return { line: "Only the model closed. The DOF's bid failed.", tone: "good" };
  return { line: "Neither bid closed.", tone: "" };
}

function counterOf(s: string | null): TrialBid | null {
  if (!s) return null;
  try {
    return normaliseCounter(JSON.parse(s));
  } catch {
    return null;
  }
}

export function toRow(c: Comparison, cur: string): CompareRow {
  const a = c.dof.arm;
  return {
    key: c.key,
    playerId: c.playerId,
    playerName: c.playerName,
    league: c.league,
    dof: { bid: a.bid, outcome: a.outcome, counter: a.counter, opening: a.opening, ceiling: a.ceiling, clauses: a.clauses, cost: c.dof.cost, done: c.dof.done },
    model: {
      bids: c.model.bids.map((b) => ({
        id: b.id,
        date: b.created_at,
        tier: b.tier,
        bid: { upfront: b.upfront, instalments: b.instalments, instalmentMonths: null, addons: b.addons, sellOnPct: b.sell_on_pct },
        outcome: b.outcome,
        counter: counterOf(b.counter_detail),
        counterAccepted: b.counter_accepted === 1,
      })),
      outcome: c.model.arm.outcome,
      cost: c.model.cost,
      done: c.model.done,
      pending: c.model.pending,
    },
    complete: c.complete,
    diff: c.diff,
    savingPct: c.savingPct,
    ...playerLine(c, cur),
  };
}

export function toSet(key: string, label: string, currency: string, comparisons: Comparison[]): CompareSet {
  return { key, label, currency, rows: comparisons.map((c) => toRow(c, currency)), verdict: verdictFor(comparisons) };
}
