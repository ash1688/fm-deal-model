import { Assumptions, BidRecord, ModelConfig, PlayerInput } from "../types";
import { estimateRatio, MIN_BIDS, ScoredBid, scoreBids } from "./calibration";
import { clamp, round05, round2 } from "./format";

export interface Suggestion {
  id: string;
  /** Dotted path the apply endpoint understands, e.g. "model.squadStatus.key". */
  path: string;
  label: string;
  current: number;
  suggested: number;
  evidence: string;
  n: number;
}

export interface LeagueRow {
  league: string;
  n: number;
  accepted: number;
  rejected: number;
  countered: number;
  multiplier: number | null;
}

export interface TierRow {
  tier: string;
  n: number;
  acceptRate: number;
}

export interface Insights {
  totalBids: number;
  scoredBids: number;
  overall: { estimate: number; n: number } | null;
  leagues: LeagueRow[];
  tiers: TierRow[];
  suggestions: Suggestion[];
  messages: string[];
}

type Dim = {
  key: string;
  label: (v: string) => string;
  group: (p: PlayerInput, cfg: ModelConfig) => string | null;
  path: (v: string) => string;
  current: (v: string, cfg: ModelConfig) => number;
};

const DIMS: Dim[] = [
  {
    key: "squadStatus",
    label: (v) => `Squad status: ${v.replace("_", " ")}`,
    group: (p) => p.squadStatus,
    path: (v) => `model.squadStatus.${v}`,
    current: (v, cfg) => cfg.squadStatus[v as PlayerInput["squadStatus"]],
  },
  {
    key: "finances",
    label: (v) => `Club finances: ${v.replace("_", " ")}`,
    group: (p) => p.clubFinances,
    path: (v) => `model.finances.${v}`,
    current: (v, cfg) => cfg.finances[v as PlayerInput["clubFinances"]],
  },
  {
    key: "contract",
    label: (v) => `Contract bucket ≤${v} months`,
    group: (p, cfg) => {
      if (p.contractMonthsLeft === null) return null;
      const b = cfg.contract.find((c) => p.contractMonthsLeft! <= c.maxMonths);
      return b ? String(b.maxMonths) : null;
    },
    path: (v) => `model.contract.${v}`,
    current: (v, cfg) => cfg.contract.find((c) => String(c.maxMonths) === v)?.mult ?? 1,
  },
  {
    key: "form",
    label: (v) => (v === "in" ? "In-form premium" : "Poor-form discount"),
    group: (p, cfg) => {
      const r = p.lastSeasonRating ?? p.careerRating;
      if (r === null) return null;
      return r >= cfg.ratingHigh ? "in" : r <= cfg.ratingLow ? "out" : null;
    },
    path: (v) => (v === "in" ? "model.inForm" : "model.outOfForm"),
    current: (v, cfg) => (v === "in" ? cfg.inForm : cfg.outOfForm),
  },
  {
    key: "transferListed",
    label: () => "Transfer listed discount",
    group: (p) => (p.transferListed ? "yes" : null),
    path: () => "model.transferListed",
    current: (_v, cfg) => cfg.transferListed,
  },
  {
    key: "wantsToLeave",
    label: () => "Wants-to-leave discount",
    group: (p) => (p.wantsToLeave ? "yes" : null),
    path: () => "model.wantsToLeave",
    current: (_v, cfg) => cfg.wantsToLeave,
  },
];

function addOnShare(s: ScoredBid): number {
  const total = s.bid.upfront + s.bid.instalments + s.bid.addons;
  return total > 0 ? s.bid.addons / total : 0;
}

export function buildInsights(bids: BidRecord[], cfg: ModelConfig, a: Assumptions): Insights {
  // A bid the club is still considering tells us nothing yet.
  const scored = scoreBids(bids.filter((b) => b.outcome !== "considering"), cfg);
  const overall = estimateRatio(scored);
  const suggestions: Suggestion[] = [];
  const messages: string[] = [];

  // League table
  const byLeague = new Map<string, ScoredBid[]>();
  for (const s of scored) {
    const k = s.bid.league.trim() || "(no league)";
    byLeague.set(k, [...(byLeague.get(k) || []), s]);
  }
  const leagues: LeagueRow[] = [...byLeague.entries()]
    .map(([league, xs]) => ({
      league,
      n: xs.length,
      accepted: xs.filter((x) => x.bid.outcome === "accepted").length,
      rejected: xs.filter((x) => x.bid.outcome === "rejected").length,
      countered: xs.filter((x) => x.bid.outcome === "countered").length,
      multiplier: estimateRatio(xs)?.estimate ?? null,
    }))
    .sort((x, y) => y.n - x.n);

  // Tier acceptance
  const tierMap = new Map<string, ScoredBid[]>();
  for (const s of scored) tierMap.set(s.bid.tier, [...(tierMap.get(s.bid.tier) || []), s]);
  const tiers: TierRow[] = [...tierMap.entries()].map(([tier, xs]) => ({
    tier,
    n: xs.length,
    acceptRate: xs.filter((x) => x.bid.outcome === "accepted").length / xs.length,
  }));

  if (!overall) {
    messages.push(`Log at least ${MIN_BIDS} bids before the model can suggest anything.`);
    return { totalBids: bids.length, scoredBids: scored.length, overall, leagues, tiers, suggestions, messages };
  }

  // Factor-level: if bids sharing a factor need a different ratio from bids WITHOUT it,
  // that factor's multiplier is off. League-wide bias stays in calibration.
  // Comparing against all bids (which include the group itself) never converges: applying
  // the change moves the group and the overall median together, so the same gap keeps
  // coming back and the multiplier ratchets one way forever.
  const withSnap = scored.filter((s) => s.snapshot);
  for (const dim of DIMS) {
    const groups = new Map<string, ScoredBid[]>();
    for (const s of withSnap) {
      const g = dim.group(s.snapshot!.player, cfg);
      if (g) groups.set(g, [...(groups.get(g) || []), s]);
    }
    for (const [value, xs] of groups) {
      const est = estimateRatio(xs, { clamp: false });
      const rest = estimateRatio(withSnap.filter((s) => dim.group(s.snapshot!.player, cfg) !== value), { clamp: false });
      if (!est || !rest) continue;
      const rel = est.estimate / rest.estimate;
      const current = dim.current(value, cfg);
      const suggested = round05(clamp(current * rel, 0.2, 3));
      if (Math.abs(suggested - current) < 0.049) continue;
      const dir = suggested > current ? "needed more" : "went for less";
      suggestions.push({
        id: `${dim.key}:${value}`,
        path: dim.path(value),
        label: dim.label(value),
        current,
        suggested,
        evidence: `${xs.length} bids with this factor ${dir} than the model expected (×${round2(rel)} vs ${rest.n} bids without it).`,
        n: xs.length,
      });
    }
  }

  // Add-on credit: are add-on-heavy bids rejected more often at the same price?
  const fair = scored.filter((s) => s.ratio >= overall.estimate * 0.95);
  const heavy = fair.filter((s) => addOnShare(s) >= 0.3);
  const light = fair.filter((s) => addOnShare(s) < 0.3);
  if (heavy.length >= MIN_BIDS && light.length >= MIN_BIDS) {
    const rejRate = (xs: ScoredBid[]) => xs.filter((x) => x.bid.outcome !== "accepted").length / xs.length;
    const diff = rejRate(heavy) - rejRate(light);
    if (Math.abs(diff) >= 0.25) {
      const suggested = round05(clamp(a.addOnCredit + (diff > 0 ? -0.1 : 0.1), 0.1, 1));
      if (suggested !== a.addOnCredit)
        suggestions.push({
          id: "addOnCredit",
          path: "assumptions.addOnCredit",
          label: "Add-on credit (how much the AI values add-ons)",
          current: a.addOnCredit,
          suggested,
          evidence: `Add-on-heavy bids failed ${Math.round(rejRate(heavy) * 100)}% of the time vs ${Math.round(
            rejRate(light) * 100,
          )}% for cash-heavy bids at a similar price.`,
          n: heavy.length + light.length,
        });
    }
  }

  // Club price hints: how close were they to what actually got the deal done?
  const hinted = scored.filter((s) => s.snapshot?.player.clubPriceHint && s.bid.outcome !== "rejected");
  if (hinted.length >= MIN_BIDS) {
    const ratios = hinted.map((s) => {
      const counter = s.bid.counter_perceived ?? s.bid.counter_amount;
      const paid = s.bid.outcome === "countered" && counter ? counter : s.bid.perceived;
      return paid / s.snapshot!.player.clubPriceHint!;
    });
    const avg = ratios.reduce((x, y) => x + y, 0) / ratios.length;
    messages.push(`Deals with a club price hint closed at ${Math.round(avg * 100)}% of the hint on average (${hinted.length} bids).`);
  }

  const opening = tiers.find((t) => t.tier === "opening");
  if (opening && opening.n >= MIN_BIDS && opening.acceptRate >= 0.6)
    messages.push(`Opening bids get accepted ${Math.round(opening.acceptRate * 100)}% of the time – you're probably overpaying. Try opening lower.`);
  const target = tiers.find((t) => t.tier === "target");
  if (target && target.n >= MIN_BIDS && target.acceptRate <= 0.3)
    messages.push(`Target bids only land ${Math.round(target.acceptRate * 100)}% of the time – calibration should catch this as you log more.`);

  suggestions.sort((x, y) => y.n - x.n);
  return { totalBids: bids.length, scoredBids: scored.length, overall, leagues, tiers, suggestions, messages };
}

/** Apply a dotted-path suggestion to the config objects. Returns copies. */
export function applySuggestion(path: string, value: number, cfg: ModelConfig, a: Assumptions): { cfg: ModelConfig; a: Assumptions } {
  const nextCfg: ModelConfig = JSON.parse(JSON.stringify(cfg));
  const nextA: Assumptions = { ...a };
  const parts = path.split(".");
  if (parts[0] === "assumptions" && parts[1] in nextA) {
    (nextA as unknown as Record<string, number>)[parts[1]] = value;
  } else if (parts[0] === "model") {
    if (parts[1] === "squadStatus" && parts[2] in nextCfg.squadStatus)
      nextCfg.squadStatus[parts[2] as keyof ModelConfig["squadStatus"]] = value;
    else if (parts[1] === "finances" && parts[2] in nextCfg.finances) nextCfg.finances[parts[2] as keyof ModelConfig["finances"]] = value;
    else if (parts[1] === "contract") {
      const b = nextCfg.contract.find((c) => String(c.maxMonths) === parts[2]);
      if (b) b.mult = value;
    } else if (["transferListed", "wantsToLeave", "youngHighPotential", "age30", "age33", "capped20", "inForm", "outOfForm", "hintWeight", "ratingHigh", "ratingLow"].includes(parts[1]))
      (nextCfg as unknown as Record<string, number>)[parts[1]] = value;
    else throw new Error(`Unknown path ${path}`);
  } else throw new Error(`Unknown path ${path}`);
  return { cfg: nextCfg, a: nextA };
}
