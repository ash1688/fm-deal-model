import { deleteTrial, getTrial, updateTrialArm, updateTrialNotes } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { normaliseArm, TrialArmId } from "@/lib/types";

/**
 * Body: { arm: "dof" | "model", data: TrialArm } to record one side, or { notes } for the pair.
 * A countered arm needs its counter before it counts as finished; the page enforces that too.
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
      updateTrialArm(trial.id, arm, data);
    }
    if (b.notes !== undefined) updateTrialNotes(trial.id, String(b.notes));
    return ok({ updated: true });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  deleteTrial(Number(id));
  return ok({ deleted: true });
}
