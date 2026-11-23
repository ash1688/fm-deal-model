import { readAttributes, readCaList } from "@/lib/ai/ca";
import { addReadSample, caSamples, caSummary, labelFromList, labelSample, refitCaModel } from "@/lib/caService";
import { deleteCaSample, getAISettings } from "@/lib/db";
import { fail, ok } from "@/lib/http";

/**
 * The learning CA estimate.
 * GET                                   → model summary per position + recent attribute reads
 * POST multipart action=attributes      → read profile screenshot(s), keep the player, estimate CA
 * POST multipart action=list            → read player-database screenshot(s) with CA and label matching players
 * POST json {action:"label", id, ca, pa} → give one player's real CA (null clears it)
 * POST json {action:"delete", id}        → remove a read
 * POST json {action:"refit"}             → refit from scratch
 */
export async function GET() {
  try {
    return ok({ summary: caSummary(), samples: caSamples() });
  } catch (e) {
    return fail(e);
  }
}

async function images(form: FormData) {
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!files.length) throw new Error("No screenshots attached");
  return Promise.all(files.map(async (f) => ({ mime: f.type || "image/png", base64: Buffer.from(await f.arrayBuffer()).toString("base64") })));
}

export async function POST(req: Request) {
  try {
    if ((req.headers.get("content-type") || "").includes("multipart/form-data")) {
      const form = await req.formData();
      const action = String(form.get("action"));
      if (action === "attributes") {
        const read = await readAttributes(getAISettings(), await images(form));
        const realCa = Number(form.get("realCa")) || null;
        return ok({ read: { name: read.name, club: read.club, position: read.position }, ...addReadSample(read, realCa), summary: caSummary() });
      }
      if (action === "list") {
        const entries = await readCaList(getAISettings(), await images(form));
        return ok({ read: entries.length, ...labelFromList(entries) });
      }
      throw new Error("Unknown action");
    }
    const body = await req.json();
    if (body.action === "label") {
      const ca = body.ca === null || body.ca === "" ? null : Number(body.ca);
      const pa = body.pa === null || body.pa === undefined || body.pa === "" ? null : Number(body.pa);
      return ok(labelSample(Number(body.id), ca, pa));
    }
    if (body.action === "delete") {
      deleteCaSample(Number(body.id));
      refitCaModel();
      return ok({ summary: caSummary() });
    }
    if (body.action === "refit") {
      refitCaModel();
      return ok({ summary: caSummary() });
    }
    throw new Error("Unknown action");
  } catch (e) {
    return fail(e);
  }
}
