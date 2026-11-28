import { getPlayer, listDofBids, saveDofBid } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { normaliseArm } from "@/lib/types";

export async function GET() {
  return ok({ dofBids: listDofBids() });
}

/**
 * Body: { playerId, data: TrialArm }
 * Records the DOF's suggested bid on a saved player and the club's answer. Lives in its own table:
 * it never goes in the bid log, so it can't touch calibration, Insights or the model's prices.
 */
export async function POST(req: Request) {
  try {
    const b = await req.json();
    const player = getPlayer(Number(b.playerId));
    if (!player) throw new Error("Pick a saved player first.");
    const data = normaliseArm(b.data);
    if (!data.bid) throw new Error("Enter the bid that was sent (at least the fee).");
    if (data.outcome === "countered" && !data.counter) throw new Error("A countered bid needs the figures from their counter.");
    const id = saveDofBid({ player_id: player.id, player_name: player.name, league: player.league, data });
    return ok({ id });
  } catch (e) {
    return fail(e);
  }
}
