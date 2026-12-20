import { getBid, saveCounter } from "@/lib/db";
import { parseSnapshot } from "@/lib/engine/calibration";
import { adviseCounter } from "@/lib/engine/deal";
import { fail, ok } from "@/lib/http";
import { pronounsFor } from "@/lib/pronouns";
import { getActiveSave } from "@/lib/saves";
import { normaliseCounter } from "@/lib/types";

/**
 * Body: { counter: CounterOffer, save?: boolean, accepted?: boolean }
 * Prices the club's counter against the bands the bid was made with and says what to do next.
 * With save, the bid is marked countered and the breakdown is stored.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const bid = getBid(Number(id));
    if (!bid) throw new Error("Bid not found.");
    const snap = parseSnapshot(bid.snapshot);
    if (!snap) throw new Error("This bid has no saved valuation, so a counter can't be priced against it.");
    const b = await req.json();
    const counter = normaliseCounter(b.counter || {});
    if (counter.upfront + counter.instalments + counter.addons <= 0) throw new Error("Enter at least the fee from their counter.");
    const prev = { upfront: bid.upfront, instalments: bid.instalments, addons: bid.addons, sellOnPct: bid.sell_on_pct, offer: snap.offer };
    const advice = adviseCounter(counter, snap, prev, pronounsFor(getActiveSave()));
    if (b.save) saveCounter(bid.id, counter, advice.headline, advice.perceived, b.accepted === true);
    return ok({ counter, advice });
  } catch (e) {
    return fail(e);
  }
}
