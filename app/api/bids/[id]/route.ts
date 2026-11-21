import { deleteBid, setBidTest, updateBidOutcome } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { BID_OUTCOMES, BidOutcome } from "@/lib/types";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  deleteBid(Number(id));
  return ok({ deleted: true });
}

/**
 * Body: { outcome, counterAmount? } to settle a bid the club was still considering,
 * or { test: boolean } to move a bid into or out of the DOF vs model test.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const b = await req.json();
    if (typeof b.test === "boolean" && b.outcome === undefined) {
      setBidTest(Number(id), b.test);
      return ok({ updated: true });
    }
    const outcome = b.outcome as BidOutcome;
    if (!BID_OUTCOMES.includes(outcome)) throw new Error(`Outcome must be one of: ${BID_OUTCOMES.join(", ")}`);
    const counter = b.counterAmount ? Number(b.counterAmount) : null;
    if (outcome === "countered" && !(counter && counter > 0)) throw new Error("A countered bid needs their counter amount.");
    updateBidOutcome(Number(id), outcome, counter);
    return ok({ updated: true });
  } catch (e) {
    return fail(e);
  }
}
