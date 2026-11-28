import { median } from "./format";
import { parseSnapshot } from "./calibration";
import { perceivedValue } from "./deal";
import { Assumptions, BidSnapshot, EMPTY_ARM, TrialArm, TrialArmId, TrialBid, TrialRecord } from "../types";

/** What a closed deal cost, three ways. Guaranteed is the honest one; perceived uses the model's own credits. */
export interface PackageCost {
  guaranteed: number; // up front + instalments
  headline: number; // guaranteed + add-on face value
  perceived: number; // what the model thinks the selling club credited it as
}

export interface ArmResult {
  arm: TrialArm;
  /** The package the deal closed on, or null if it failed or isn't finished. */
  closed: TrialBid | null;
  cost: PackageCost | null;
  /** Bid sent and outcome recorded (with the counter, if there was one). */
  done: boolean;
}

export interface TrialView {
  trial: TrialRecord;
  snapshot: BidSnapshot | null;
  dof: ArmResult;
  model: ArmResult;
  /** Both arms recorded. */
  complete: boolean;
  /** model minus DOF, when both closed. Negative means the model was cheaper. */
  diff: PackageCost | null;
}

export function parseArm(s: string): TrialArm {
  try {
    return { ...EMPTY_ARM, ...(JSON.parse(s) as Partial<TrialArm>) };
  } catch {
    return { ...EMPTY_ARM };
  }
}

export function packageCost(p: TrialBid, a: Assumptions, expected: number): PackageCost {
  return {
    guaranteed: p.upfront + p.instalments,
    headline: p.upfront + p.instalments + p.addons,
    perceived: perceivedValue(p, a, expected),
  };
}

/** The package an arm closed on under the one-bid, accept-the-counter policy. */
export function closedPackage(arm: TrialArm): TrialBid | null {
  if (!arm.bid || !arm.outcome) return null;
  if (arm.outcome === "accepted") return arm.bid;
  if (arm.outcome === "countered") return arm.counter;
  return null;
}

export function armResult(arm: TrialArm, snap: BidSnapshot | null): ArmResult {
  const closed = closedPackage(arm);
  const done = !!arm.bid && !!arm.outcome && (arm.outcome !== "countered" || !!arm.counter);
  const cost = closed && snap ? packageCost(closed, snap.assumptions, snap.valuation.expected) : null;
  return { arm, closed, cost, done };
}

/** model minus DOF, when both closed. Negative means the model was cheaper. */
export function costDiff(dof: ArmResult, model: ArmResult): PackageCost | null {
  return dof.cost && model.cost
    ? {
        guaranteed: model.cost.guaranteed - dof.cost.guaranteed,
        headline: model.cost.headline - dof.cost.headline,
        perceived: model.cost.perceived - dof.cost.perceived,
      }
    : null;
}

export function viewTrial(t: TrialRecord): TrialView {
  const snapshot = parseSnapshot(t.model_snapshot);
  const dof = armResult(parseArm(t.dof), snapshot);
  const model = armResult(parseArm(t.model), snapshot);
  return { trial: t, snapshot, dof, model, complete: dof.done && model.done, diff: costDiff(dof, model) };
}

/** What the summary needs from one player: both sides and the valuation they were costed with. */
export type PairLike = Pick<TrialView, "snapshot" | "dof" | "model" | "complete" | "diff">;

export interface ArmSummary {
  sent: number;
  closed: number;
  acceptedOutright: number;
  countered: number;
  rejected: number;
  /** Total guaranteed cash across closed deals ÷ closed deals. */
  costPerSigning: number | null;
  totalGuaranteed: number;
}

export interface Saving {
  n: number;
  median: number;
  total: number;
  /** Total saving as a share of what the DOF paid on the same players. */
  pct: number | null;
}

export interface TrialSummary {
  pairs: number;
  complete: number;
  dof: ArmSummary;
  model: ArmSummary;
  /** Players both arms closed: model minus DOF. Negative = model cheaper. */
  matched: { guaranteed: Saving; headline: Saving; perceived: Saving };
  onlyDof: number;
  onlyModel: number;
  neither: number;
  /** Where the DOF's opening suggestion sat against the model's bands. */
  dofOpening: { aboveMax: number; inBand: number; belowOpening: number; n: number };
  /** DOF ceiling ÷ model walk-away, median. */
  ceilingVsMax: number | null;
}

function armSummary(results: ArmResult[]): ArmSummary {
  const sent = results.filter((r) => r.arm.bid && r.arm.outcome).length;
  const closedCosts = results.filter((r) => r.cost).map((r) => r.cost!);
  const total = closedCosts.reduce((s, c) => s + c.guaranteed, 0);
  return {
    sent,
    closed: closedCosts.length,
    acceptedOutright: results.filter((r) => r.arm.outcome === "accepted" && r.arm.bid).length,
    countered: results.filter((r) => r.arm.outcome === "countered" && r.arm.bid).length,
    rejected: results.filter((r) => r.arm.outcome === "rejected" && r.arm.bid).length,
    costPerSigning: closedCosts.length ? total / closedCosts.length : null,
    totalGuaranteed: total,
  };
}

function saving(pairs: PairLike[], key: keyof PackageCost): Saving {
  const diffs = pairs.map((p) => p.diff![key]);
  const dofTotal = pairs.reduce((s, p) => s + p.dof.cost![key], 0);
  const total = diffs.reduce((s, d) => s + d, 0);
  return { n: diffs.length, median: diffs.length ? median(diffs) : 0, total, pct: dofTotal > 0 ? total / dofTotal : null };
}

export function summariseTrials(trials: TrialRecord[]): TrialSummary {
  return summariseViews(trials.map(viewTrial));
}

export function summariseViews(views: PairLike[]): TrialSummary {
  const complete = views.filter((v) => v.complete);
  const matched = complete.filter((v) => v.diff);
  const opening = { aboveMax: 0, inBand: 0, belowOpening: 0, n: 0 };
  const ceilingRatios: number[] = [];
  for (const v of views) {
    const o = v.dof.arm.opening;
    if (o && v.snapshot) {
      opening.n++;
      const { expected, walkAway } = v.snapshot.valuation;
      if (o > walkAway) opening.aboveMax++;
      else if (o < expected * 0.8) opening.belowOpening++;
      else opening.inBand++;
    }
    if (v.dof.arm.ceiling && v.snapshot && v.snapshot.valuation.walkAway > 0) ceilingRatios.push(v.dof.arm.ceiling / v.snapshot.valuation.walkAway);
  }
  return {
    pairs: views.length,
    complete: complete.length,
    dof: armSummary(views.map((v) => v.dof)),
    model: armSummary(views.map((v) => v.model)),
    matched: { guaranteed: saving(matched, "guaranteed"), headline: saving(matched, "headline"), perceived: saving(matched, "perceived") },
    onlyDof: complete.filter((v) => v.dof.closed && !v.model.closed).length,
    onlyModel: complete.filter((v) => v.model.closed && !v.dof.closed).length,
    neither: complete.filter((v) => !v.model.closed && !v.dof.closed).length,
    dofOpening: opening,
    ceilingVsMax: ceilingRatios.length ? median(ceilingRatios) : null,
  };
}

export const ARM_LABELS: Record<TrialArmId, string> = { dof: "DOF", model: "Model" };
