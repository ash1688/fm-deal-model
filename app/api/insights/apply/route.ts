import { getAssumptions, getModelConfig, saveAssumptions, saveModelConfig } from "@/lib/db";
import { applySuggestion } from "@/lib/engine/insights";
import { fail, ok } from "@/lib/http";

export async function POST(req: Request) {
  try {
    const { path, value } = await req.json();
    const v = Number(value);
    if (!Number.isFinite(v)) throw new Error("Value must be a number");
    const next = applySuggestion(String(path), v, getModelConfig(), getAssumptions());
    saveModelConfig(next.cfg);
    saveAssumptions(next.a);
    return ok({ applied: true });
  } catch (e) {
    return fail(e);
  }
}
