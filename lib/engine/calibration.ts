import { BidRecord, BidSnapshot, ModelConfig, normalisePlayer } from "../types";
import { clamp, median } from "./format";
import { CalibrationResult, rawAsking } from "./valuation";

export const MIN_BIDS = 3;

/**
 * Used until a save has MIN_BIDS answered bids. The default multipliers (key player ×1.6 and so on)
 * price well above what AI clubs take, so ×1 overpays. Two saves settled at ×0.70 (women's, 15 bids)
 * and ×0.59 (men's, 4 bids) on their own, so a fresh save starts between them.
 */
export const STARTING_CALIBRATION = 0.65;

export interface ScoredBid {
  bid: BidRecord;
  snapshot: BidSnapshot | null;
  /** Model asking price under the CURRENT config (re-priced from the snapshot). */
  currentRaw: number;
  /** offer perceived / currentRaw. Accepted = ceiling, rejected = floor. */
  ratio: number;
  /** For counters: counter / currentRaw, the AI telling you its price. */
  counterRatio: number | null;
}

export function parseSnapshot(s: string): BidSnapshot | null {
  try {
    const o = JSON.parse(s);
    if (!o || !o.player) return null;
    return { ...o, player: normalisePlayer(o.player) };
  } catch {
    return null;
  }
}

/** Re-price every bid with today's config so old bids stay comparable after tuning. */
export function scoreBids(bids: BidRecord[], cfg: ModelConfig): ScoredBid[] {
  return bids
    .map((bid) => {
      const snapshot = parseSnapshot(bid.snapshot);
      const currentRaw = snapshot ? rawAsking(snapshot.player, cfg).raw : bid.raw_asking;
      if (!currentRaw || currentRaw <= 0) return null;
      return {
        bid,
        snapshot,
        currentRaw,
        ratio: bid.perceived / currentRaw,
        // Prefer the counter's worth (same credits as our bids); older bids only have its headline total.
        counterRatio: (bid.counter_perceived ?? bid.counter_amount) ? (bid.counter_perceived ?? bid.counter_amount)! / currentRaw : null,
      };
    })
    .filter((x): x is ScoredBid => x !== null);
}

/**
 * Best guess at "what the AI actually wanted ÷ what the model said" for a set of bids.
 * Counters are the AI naming its price, so they count as-is. An accepted bid is a
 * ceiling (it might have taken less), so it counts slightly lower. A rejected bid is a
 * floor, so it counts slightly higher – as does a counter whose amount wasn't recorded. Median of the lot keeps one odd deal from
 * swinging everything. Bids the club is still considering add no evidence.
 */
export function estimateRatio(scored: ScoredBid[], opts: { clamp?: boolean } = {}): { estimate: number; n: number } | null {
  const evidence: number[] = [];
  for (const s of scored) {
    if (s.bid.outcome === "countered" && s.counterRatio) evidence.push(s.counterRatio);
    // A counter with no amount still says they wanted more than this bid – a floor, like a rejection.
    else if (s.bid.outcome === "countered") evidence.push(s.ratio * 1.1);
    else if (s.bid.outcome === "accepted") evidence.push(s.ratio * 0.95);
    else if (s.bid.outcome === "rejected") evidence.push(s.ratio * 1.1);
  }
  if (evidence.length < MIN_BIDS) return null;
  // Clamped by default so calibration can't run away. Comparisons between groups need the
  // raw median: a clamped one stops moving when the setting changes, and the same gap repeats.
  const m = median(evidence);
  return { estimate: opts.clamp === false ? m : clamp(m, 0.4, 2.5), n: evidence.length };
}

export function leagueCalibration(league: string, bids: BidRecord[], cfg: ModelConfig): CalibrationResult {
  const scored = scoreBids(bids, cfg);
  const inLeague = scored.filter((s) => s.bid.league.trim().toLowerCase() === league.trim().toLowerCase() && league.trim());
  const lg = estimateRatio(inLeague);
  if (lg) return { multiplier: lg.estimate, source: `${league}: ${lg.n} logged bids` };
  const all = estimateRatio(scored);
  if (all) return { multiplier: all.estimate, source: `All leagues: ${all.n} logged bids (not enough for ${league || "this league"} yet)` };
  return { multiplier: STARTING_CALIBRATION, source: `Starting estimate – log ${MIN_BIDS}+ bids to tune it to this save` };
}
