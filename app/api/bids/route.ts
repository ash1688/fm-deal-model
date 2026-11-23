import { addBid, listBids, listPlayers } from "@/lib/db";
import { perceivedValue } from "@/lib/engine/deal";
import { parseMoney } from "@/lib/engine/format";
import { fail, ok } from "@/lib/http";
import { evaluate } from "@/lib/service";
import { BID_OUTCOMES, BidOutcome, BidSnapshot, DealOffer, normalisePlayer } from "@/lib/types";

export async function GET() {
  return ok({ bids: listBids(), players: listPlayers().map((p) => ({ id: p.id, name: p.name })) });
}

/**
 * Body: { playerId?, player, tier: "opening"|"target"|"max"|"custom", outcome, counterAmount?, notes?,
 *         offer?: DealOffer, custom?: { upfront, instalments, addons, sellOnPct }, test?: boolean }
 */
export async function POST(req: Request) {
  try {
    const b = await req.json();
    const outcome = b.outcome as BidOutcome;
    if (!BID_OUTCOMES.includes(outcome)) throw new Error(`Outcome must be one of: ${BID_OUTCOMES.join(", ")}`);
    const player = normalisePlayer(b.player || {});
    const test = b.test === true || b.test === "true";
    // A test bid is priced against the test's own calibration, like the DOF test page does.
    const ev = evaluate(player, { includePadder: false, includePerApp: false, maxThresholds: false }, test ? "test" : "real");
    // Priced with this player's assumptions (CA-based sell-on credit where it applies).
    const a = ev.assumptions;

    let offer: DealOffer | null = b.offer ?? null;
    let upfront: number, instalments: number, addons: number, sellOn: number, perceived: number;
    if (offer) {
      upfront = offer.upfront;
      instalments = offer.instalments;
      addons = offer.clauses.filter((c) => c.kind !== "padder").reduce((s, c) => s + c.amount, 0);
      sellOn = offer.sellOnPct;
      perceived = offer.perceived;
    } else {
      const c = b.custom || {};
      upfront = Number(c.upfront) || 0;
      instalments = Number(c.instalments) || 0;
      addons = Number(c.addons) || 0;
      sellOn = Number(c.sellOnPct) || 0;
      perceived = perceivedValue({ upfront, instalments, addons, sellOnPct: sellOn }, a, ev.valuation.expected);
      offer = null;
    }

    const snapshot: BidSnapshot = { player, valuation: ev.valuation, offer, assumptions: a };
    const id = addBid({
      player_id: b.playerId ? Number(b.playerId) : null,
      player_name: player.name || "Unnamed",
      league: player.league,
      raw_asking: ev.valuation.rawAsking,
      upfront,
      instalments,
      addons,
      sell_on_pct: sellOn,
      perceived,
      outcome,
      counter_amount: b.counterAmount ? parseMoney(String(b.counterAmount)) : null,
      notes: String(b.notes || ""),
      tier: String(b.tier || (offer ? offer.tier : "custom")),
      snapshot: JSON.stringify(snapshot),
      test,
    });
    return ok({ id });
  } catch (e) {
    return fail(e);
  }
}
