import { addTrial, getAssumptions, getPlayer, listTrials, listTrialsAcrossSaves } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { evaluate } from "@/lib/service";
import { BidSnapshot } from "@/lib/types";

/** ?scope=all returns every save's trials side by side, for the combined numbers. */
export async function GET(req: Request) {
  const scope = new URL(req.url).searchParams.get("scope");
  if (scope === "all") return ok({ saves: listTrialsAcrossSaves() });
  return ok({ trials: listTrials(), currency: getAssumptions().currency });
}

/**
 * Body: { playerId }
 * Starts a trial on a saved player. The model's target offer is priced now and frozen in the
 * snapshot, so what the model recommended is on record before the DOF's figures go in.
 */
export async function POST(req: Request) {
  try {
    const b = await req.json();
    const player = getPlayer(Number(b.playerId));
    if (!player) throw new Error("Pick a saved player first.");
    // Same options as the Evaluate page's defaults, so the frozen bid is the one you would have sent.
    // Calibrated from the test's own bids only: nothing bid before the test counts.
    const ev = evaluate(player.data, { includePadder: false, includePerApp: true, maxThresholds: true }, "test");
    const target = ev.deal.offers.find((o) => o.tier === "target") ?? ev.deal.offers[1];
    const snapshot: BidSnapshot = { player: player.data, valuation: ev.valuation, offer: target, assumptions: getAssumptions() };
    const id = addTrial({ player_id: player.id, player_name: player.name, league: player.league, model_snapshot: JSON.stringify(snapshot) });
    return ok({ id });
  } catch (e) {
    return fail(e);
  }
}
