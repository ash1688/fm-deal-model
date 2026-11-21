import { reviewBidLog } from "@/lib/ai";
import { getAISettings, getAssumptions, getModelConfig, listBids } from "@/lib/db";
import { parseSnapshot } from "@/lib/engine/calibration";
import { buildInsights } from "@/lib/engine/insights";
import { fail, ok } from "@/lib/http";

export async function POST() {
  try {
    const cfg = getModelConfig();
    const a = getAssumptions();
    const bids = listBids();
    if (bids.length < 3) throw new Error("Log at least 3 bids first.");
    // Trim the snapshots so a local model with a small context window can cope.
    const log = bids.slice(0, 60).map((b) => {
      const snap = parseSnapshot(b.snapshot);
      const p = snap?.player;
      return {
        player: b.player_name,
        league: b.league,
        tier: b.tier,
        outcome: b.outcome,
        counter: b.counter_amount,
        counterWorth: b.counter_perceived,
        counterDetail: b.counter_detail ? JSON.parse(b.counter_detail) : null,
        offer: { upfront: b.upfront, instalments: b.instalments, addons: b.addons, sellOnPct: b.sell_on_pct, perceived: Math.round(b.perceived) },
        modelAsking: Math.round(b.raw_asking),
        factors: snap?.valuation.factors.map((f) => `${f.label} x${f.multiplier}`),
        profile: p && {
          age: p.age, pos: p.positionGroup, value: [p.valueLow, p.valueHigh], contractMonths: p.contractMonthsLeft,
          status: p.squadStatus, finances: p.clubFinances, rating: p.lastSeasonRating ?? p.careerRating,
          hint: p.clubPriceHint, interest: p.interest, nationality: p.nationality,
        },
        notes: b.notes,
      };
    });
    const review = await reviewBidLog(getAISettings(), {
      model: cfg,
      assumptions: a,
      deterministicSuggestions: buildInsights(bids, cfg, a).suggestions,
      bids: log,
    });
    return ok({ review });
  } catch (e) {
    return fail(e);
  }
}
