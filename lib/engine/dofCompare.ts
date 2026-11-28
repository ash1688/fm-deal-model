import { parseSnapshot } from "./calibration";
import { median } from "./format";
import { ArmResult, armResult, costDiff, PairLike, parseArm, summariseViews, TrialSummary } from "./trial";
import { BidRecord, BidSnapshot, DofBidRecord, normaliseCounter, TrialArm, TrialBid } from "../types";

/**
 * DOF test, second run: the DOF's bid is recorded on its own page (dof_bids), and the model's side is
 * whatever the system actually bid on the player, read from the real bid log. Opening bids, replies and
 * an accepted counter all count; the deal closes on the last accepted bid or accepted counter.
 */

export interface ModelSide extends ArmResult {
  /** The player's real bids, oldest first. */
  bids: BidRecord[];
  /** Bids exist but the latest is still waiting on an answer (or on what you did with their counter). */
  pending: boolean;
}

export interface Comparison extends PairLike {
  key: string;
  playerId: number | null;
  playerName: string;
  league: string;
  dofRecord: DofBidRecord;
  model: ModelSide;
  /** Guaranteed saving as a share of the DOF's guaranteed cash: positive = model cheaper. */
  savingPct: number | null;
}

function bidOf(b: BidRecord): TrialBid {
  const snap = parseSnapshot(b.snapshot);
  return { upfront: b.upfront, instalments: b.instalments, instalmentMonths: snap?.offer?.instalmentMonths ?? null, addons: b.addons, sellOnPct: b.sell_on_pct };
}

function counterOf(b: BidRecord): TrialBid | null {
  if (!b.counter_detail) return null;
  try {
    return normaliseCounter(JSON.parse(b.counter_detail));
  } catch {
    return null;
  }
}

const NO_DOF_FIELDS = { opening: null, ceiling: null, clauses: "" };

/** The model's side from the bid log, shaped like a trial arm so the first run's maths applies unchanged. */
export function modelSide(playerBids: BidRecord[]): ModelSide {
  const bids = [...playerBids].sort((a, b) => (a.created_at === b.created_at ? a.id - b.id : a.created_at < b.created_at ? -1 : 1));
  const closing = [...bids].reverse().find((b) => b.outcome === "accepted" || (b.outcome === "countered" && b.counter_accepted === 1 && counterOf(b)));
  const last = bids[bids.length - 1];
  let arm: TrialArm;
  let snap: BidSnapshot | null = null;
  if (closing) {
    const accepted = closing.outcome === "accepted";
    arm = { ...NO_DOF_FIELDS, bid: bidOf(closing), outcome: accepted ? "accepted" : "countered", counter: accepted ? null : counterOf(closing), notes: closing.notes };
    snap = parseSnapshot(closing.snapshot);
  } else if (last && last.outcome === "rejected") {
    arm = { ...NO_DOF_FIELDS, bid: bidOf(last), outcome: "rejected", counter: null, notes: last.notes };
    snap = parseSnapshot(last.snapshot);
  } else {
    arm = { ...NO_DOF_FIELDS, bid: last ? bidOf(last) : null, outcome: null, counter: null, notes: "" };
    snap = last ? parseSnapshot(last.snapshot) : null;
  }
  const r = armResult(arm, snap);
  return { ...r, bids, pending: !!last && !r.done };
}

/** Pair each player's DOF bid with what the model bid on them. Only players with a DOF bid are compared. */
export function buildComparisons(dofBids: DofBidRecord[], bids: BidRecord[]): Comparison[] {
  return dofBids.map((d) => {
    const mine = bids.filter((b) => (d.player_id ? b.player_id === d.player_id : b.player_name === d.player_name));
    const model = modelSide(mine);
    // The DOF's package is costed with the same valuation as the model's latest bid, so "perceived" is like for like.
    const snapshot = model.bids.length ? parseSnapshot(model.bids[model.bids.length - 1].snapshot) : null;
    const dof = armResult(parseArm(d.data), snapshot);
    const diff = costDiff(dof, model);
    const savingPct = diff && dof.cost && dof.cost.guaranteed > 0 ? -diff.guaranteed / dof.cost.guaranteed : null;
    return { key: String(d.id), playerId: d.player_id, playerName: d.player_name, league: d.league, dofRecord: d, snapshot, dof, model, complete: dof.done && model.done, diff, savingPct };
  });
}

/** The pass mark set before the first run: close rate within one deal of the DOF, and a 10%+ median saving. */
export const PASS_MARK = { closeRateSlack: 1, medianSaving: 0.1 };

export interface Verdict {
  status: "pass" | "fail" | "pending";
  closeRateOk: boolean;
  /** Median guaranteed saving on players both sides closed, as a share of the DOF's price. Positive = model cheaper. */
  medianSavingPct: number | null;
  savingOk: boolean;
  headline: string;
  summary: TrialSummary;
  /** Players with a DOF bid whose comparison isn't finished yet. */
  outstanding: number;
}

export function verdictFor(comparisons: Comparison[]): Verdict {
  const summary = summariseViews(comparisons);
  const complete = comparisons.filter((c) => c.complete);
  const pcts = complete.map((c) => c.savingPct).filter((p): p is number => p !== null);
  const medianSavingPct = pcts.length ? median(pcts) : null;
  const closeRateOk = summary.model.closed >= summary.dof.closed - PASS_MARK.closeRateSlack;
  const savingOk = medianSavingPct !== null && medianSavingPct >= PASS_MARK.medianSaving;
  const outstanding = comparisons.length - complete.length;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  if (!complete.length) {
    return {
      status: "pending",
      closeRateOk,
      medianSavingPct,
      savingOk,
      headline: "Nothing to judge yet. Each player needs the DOF's answer and the model's answer recorded.",
      summary,
      outstanding,
    };
  }
  const status = closeRateOk && savingOk ? "pass" : "fail";
  const rate = `closed ${summary.model.closed} to the DOF's ${summary.dof.closed}${closeRateOk ? "" : " (more than one fewer)"}`;
  const save =
    medianSavingPct === null
      ? "no player both sides closed, so no saving to measure"
      : medianSavingPct >= 0
        ? `median saving ${pct(medianSavingPct)} on guaranteed cash${savingOk ? "" : ` (needs ${pct(PASS_MARK.medianSaving)}+)`}`
        : `median ${pct(-medianSavingPct)} dearer on guaranteed cash`;
  const headline = `${status === "pass" ? "Model passes" : "Model fails"}: ${rate}, ${save}.`;
  return { status, closeRateOk, medianSavingPct, savingOk, headline, summary, outstanding };
}
