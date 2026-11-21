import { listPlayers, savePlayer } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { normalisePlayer } from "@/lib/types";

export async function GET() {
  return ok(listPlayers());
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const id = savePlayer(normalisePlayer(body.player || {}), body.id ? Number(body.id) : undefined);
    return ok({ id });
  } catch (e) {
    return fail(e);
  }
}
