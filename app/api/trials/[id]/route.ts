import { addBid, deleteBid, deleteTrial, getBid, getTrial, NewBid, rewriteBid, updateTrialArm, updateTrialNotes } from "@/lib/db";
import { parseSnapshot } from "@/lib/engine/calibration";
import { perceivedValue } from "@/lib/engine/deal";
import { parseArm } from "@/lib/engine/trial";
import { fail, ok } from "@/lib/http";
import { normaliseArm, TrialArm, TrialArmId, TrialRecord } from "@/lib/types";

/**
 * Body: { arm: "dof" | "model", data: TrialArm } to record one side, or { notes } for the pair.
 * A countered arm needs its counter before it counts as finished; the page enforces that too.
 * The model arm's bid is also written to the bid log as a test bid, so the test's own
 * calibration can learn from it while the real log stays untouched.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const trial = getTrial(Number(id));
    if (!trial) throw new Error("Trial not found.");
    const b = await req.json();
    if (b.arm !== undefined) {
      const arm = b.arm as TrialArmId;
      if (arm !== "dof" && arm !== "model") throw new Error("Arm must be dof or model.");
      const data = normaliseArm(b.data);
      if (data.outcome && !data.bid) throw new Error("Enter the bid that was sent before recording the answer.");
      if (data.outcome === "countered" && !data.counter) throw new Error("A countered bid needs the figures from their counter.");
      if (arm === "model") data.bidId = logModelBid(trial, data);
      updateTrialArm(trial.id, arm, data);
    }
    if (b.notes !== undefined) updateTrialNotes(trial.id, String(b.notes));
    return ok({ updated: true });
  } catch (e) {
    return fail(e);
  }
}

/** Keep one test bid in the bid log per pair: add it the first time, rewrite it on later edits. */
function logModelBid(trial: TrialRecord, data: TrialArm): number | null {
  const existing = parseArm(trial.model).bidId ?? null;
  const snap = parseSnapshot(trial.model_snapshot);
  if (!data.bid || !data.outcome || !snap) {
    if (existing && getBid(existing)) deleteBid(existing);
    return null;
  }
  const expected = snap.valuation.expected;
  const counter = data.outcome === "countered" ? data.counter : null;
  const bid: NewBid = {
    player_id: trial.player_id,
    player_name: trial.player_name,
    league: trial.league,
    raw_asking: snap.valuation.rawAsking,
    upfront: data.bid.upfront,
    instalments: data.bid.instalments,
    addons: data.bid.addons,
    sell_on_pct: data.bid.sellOnPct,
    perceived: perceivedValue(data.bid, snap.assumptions, expected),
    outcome: data.outcome,
    counter_amount: counter ? counter.upfront + counter.instalments + counter.addons : null,
    counter_perceived: counter ? perceivedValue(counter, snap.assumptions, expected) : null,
    counter_detail: counter ? JSON.stringify(counter) : null,
    notes: ["DOF test", data.notes].filter(Boolean).join(" · "),
    tier: "target",
    snapshot: JSON.stringify(snap),
    test: true,
  };
  if (existing && getBid(existing)) {
    rewriteBid(existing, bid);
    return existing;
  }
  return addBid(bid);
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  deleteTrial(Number(id));
  return ok({ deleted: true });
}
