import { fail, ok } from "@/lib/http";
import { ingestShot } from "@/lib/ingest";

/** One screenshot per call, so the page can show each result as it lands. */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("No screenshot attached");
    const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    return ok(await ingestShot({ mime: file.type || "image/png", base64 }));
  } catch (e) {
    return fail(e);
  }
}
