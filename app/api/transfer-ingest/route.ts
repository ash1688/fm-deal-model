import { listPlayers } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { bidOptions, readTransferShot } from "@/lib/transferIngest";

/** GET → saved players (to re-match a draft by hand); GET ?player=<id> → that player's bids. */
export async function GET(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("player"));
  if (id) return ok({ bids: bidOptions(id) });
  return ok({ players: listPlayers().map((p) => ({ id: p.id, name: p.name, club: p.data.club })) });
}

/** One screenshot in, one draft out. Reads only: nothing is saved until the page confirms it. */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("No screenshot attached");
    const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    return ok(await readTransferShot({ mime: file.type || "image/png", base64 }));
  } catch (e) {
    return fail(e);
  }
}
