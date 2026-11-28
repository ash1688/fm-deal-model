import { deleteDofBid } from "@/lib/db";
import { ok } from "@/lib/http";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  deleteDofBid(Number(id));
  return ok({ deleted: true });
}
