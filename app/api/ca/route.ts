import { readAttributes, readCaList } from "@/lib/ai/ca";
import { addReadSample, caSamples, caSummary, caTests, exportCaPlayers, importCaPlayers, labelFromList, labelSample, refitCaModel } from "@/lib/caService";
import { deleteCaSample, getAISettings } from "@/lib/db";
import { fail, ok } from "@/lib/http";

/**
 * The learning CA estimate.
 * GET                                   → model summary per position + recent attribute reads + blind tests
 * GET ?export=1[&seed=1]                → labelled players as a downloadable file (starting set only if seed=1)
 * POST multipart action=list [run]      → read player-database screenshot(s) with CA, label matching players;
 *                                         uploads sharing a `run` id add up to one blind test
 * POST multipart action=attributes      → read profile screenshot(s), keep the player, estimate CA
 * POST json {action:"label", id, ca, pa} → give one player's real CA (null clears it)
 * POST json {action:"import", file}      → add players from an export file
 * POST json {action:"delete", id}        → remove a read
 * POST json {action:"refit"}             → refit from scratch
 */
export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    if (q.get("export")) {
      const file = exportCaPlayers(q.get("seed") === "1");
      return new Response(JSON.stringify(file, null, 1), {
        headers: {
          "content-type": "application/json",
          "content-disposition": `attachment; filename="ca-players-${file.exportedAt.slice(0, 10)}.json"`,
        },
      });
    }
    return ok({ summary: caSummary(), samples: caSamples(), tests: caTests() });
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
        const run = form.get("run");
        return ok({ read: entries.length, ...labelFromList(entries, typeof run === "string" && run ? run : undefined) });
      }
      throw new Error("Unknown action");
    }
    const body = await req.json();
    if (body.action === "label") {
      const ca = body.ca === null || body.ca === "" ? null : Number(body.ca);
      const pa = body.pa === null || body.pa === undefined || body.pa === "" ? null : Number(body.pa);
      return ok(labelSample(Number(body.id), ca, pa));
    }
    if (body.action === "import") return ok(importCaPlayers(body.file));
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
