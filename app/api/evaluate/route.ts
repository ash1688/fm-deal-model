import { fail, ok } from "@/lib/http";
import { evaluate } from "@/lib/service";
import { normalisePlayer } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const player = normalisePlayer(body.player || {});
    return ok({ player, ...evaluate(player, { includePadder: !!body.includePadder, includePerApp: body.includePerApp !== false, maxThresholds: body.maxThresholds !== false }) });
  } catch (e) {
    return fail(e);
  }
}
