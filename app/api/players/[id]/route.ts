import { deletePlayer, getPlayer, listBids } from "@/lib/db";
import { fail, ok } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const p = getPlayer(Number(id));
  if (!p) return fail("Not found", 404);
  return ok({ ...p, bids: listBids(p.id) });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  deletePlayer(Number(id));
  return ok({ deleted: true });
}
