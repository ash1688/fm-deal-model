import { fail, ok } from "@/lib/http";
import { parseFmHtml } from "@/lib/import/fmHtml";
import { evaluate } from "@/lib/service";

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("Attach the HTML file FM exported");
    const gd = String(form.get("gameDate") || "");
    const gameDate = gd ? new Date(gd) : null;
    const res = parseFmHtml(await file.text(), gameDate && !isNaN(gameDate.getTime()) ? gameDate : null, String(form.get("league") || ""));
    const rows = res.players.map((p) => {
      const ev = evaluate(p);
      return { player: p, expected: ev.valuation.expected, walkAway: ev.valuation.walkAway, flags: ev.valuation.flags };
    });
    return ok({ rows, columns: res.columns, unmapped: res.unmapped });
  } catch (e) {
    return fail(e);
  }
}
