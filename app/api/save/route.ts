import { fail, ok } from "@/lib/http";
import { getActiveSave, isSaveId, SAVES, setActiveSave } from "@/lib/saves";

export async function GET() {
  return ok({ active: getActiveSave(), saves: SAVES });
}

export async function PUT(req: Request) {
  try {
    const b = await req.json();
    if (!isSaveId(b.save)) throw new Error("Unknown save");
    setActiveSave(b.save);
    return ok({ active: b.save });
  } catch (e) {
    return fail(e);
  }
}
