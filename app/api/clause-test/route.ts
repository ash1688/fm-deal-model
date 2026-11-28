import {
  addClauseTest,
  ClauseTestField,
  deleteClauseOffer,
  deleteClauseTest,
  listClauseOffers,
  listClauseTests,
  saveClauseOffer,
  updateClauseTest,
} from "@/lib/db";
import { CLAUSE_DRAW } from "@/lib/engine/clauseTest";
import { parseMoney } from "@/lib/engine/format";
import { fail, ok } from "@/lib/http";
import { normaliseCounter } from "@/lib/types";

/**
 * Release clause test log. Own tables, so nothing here reaches the bid log or calibration.
 * POST { kind: "seed" }                        – add the 10 slots from the draw (only when there are none)
 * POST { kind: "player" }                      – add one more player slot
 * POST { kind: "offer", testId, id?, step, upfront, instalments, addons, answer, counter?, notes }
 * PATCH { id, fields }                         – edit a player's details
 * DELETE ?kind=player|offer&id=
 */
export async function GET() {
  return ok({ tests: listClauseTests(), offers: listClauseOffers() });
}

const money = (v: unknown) => {
  const n = typeof v === "number" ? v : parseMoney(String(v ?? ""));
  return n !== null && Number.isFinite(n) && n > 0 ? n : 0;
};

export async function POST(req: Request) {
  try {
    const b = await req.json();
    if (b.kind === "seed") {
      if (listClauseTests().length) throw new Error("The slots are already set up.");
      for (const d of CLAUSE_DRAW) addClauseTest(d);
      return ok({ seeded: CLAUSE_DRAW.length });
    }
    if (b.kind === "player") {
      const slot = Math.max(0, ...listClauseTests().map((t) => t.slot)) + 1;
      return ok({ id: addClauseTest({ slot, position: "", status: "" }) });
    }
    if (b.kind === "offer") {
      const testId = Number(b.testId);
      if (!listClauseTests().some((t) => t.id === testId)) throw new Error("Player not found.");
      const answer = b.answer;
      if (!["accepted", "countered", "rejected"].includes(answer)) throw new Error("Record their answer.");
      const upfront = money(b.upfront);
      const instalments = money(b.instalments);
      const addons = money(b.addons);
      if (upfront + instalments + addons <= 0) throw new Error("Enter the offer that was sent.");
      let counter = null;
      if (answer === "countered" && b.counter) {
        const c = normaliseCounter(b.counter);
        if (c.upfront + c.instalments + c.addons > 0) counter = c;
      }
      const id = saveClauseOffer(
        { test_id: testId, step: String(b.step || "2A"), upfront, instalments, addons, answer, counter, notes: String(b.notes ?? "") },
        b.id ? Number(b.id) : undefined,
      );
      return ok({ id });
    }
    throw new Error("Unknown request.");
  } catch (e) {
    return fail(e);
  }
}

export async function PATCH(req: Request) {
  try {
    const b = await req.json();
    const f = (b.fields ?? {}) as Record<string, unknown>;
    const fields: Partial<Record<ClauseTestField, string | number | null>> = {};
    for (const k of ["club", "position", "status", "player_name", "value_text", "clause_type", "notes"] as const) if (k in f) fields[k] = String(f[k] ?? "");
    if ("clause" in f) fields.clause = money(f.clause) || null;
    updateClauseTest(Number(b.id), fields);
    return ok({ updated: true });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  const u = new URL(req.url);
  const id = Number(u.searchParams.get("id"));
  if (u.searchParams.get("kind") === "offer") deleteClauseOffer(id);
  else deleteClauseTest(id);
  return ok({ deleted: true });
}
