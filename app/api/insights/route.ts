import { getAssumptions, getModelConfig, listBids } from "@/lib/db";
import { buildInsights } from "@/lib/engine/insights";
import { ok } from "@/lib/http";

export async function GET() {
  return ok(buildInsights(listBids(), getModelConfig(), getAssumptions()));
}
