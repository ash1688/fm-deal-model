import { extractCounter, extractDofSuggestion, extractSection } from "@/lib/ai";
import { getAISettings } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { ShotSection } from "@/lib/types";

const SECTIONS: ShotSection[] = ["profile", "career", "eligibility", "agent"];

/** section: a player screenshot slot, "counter" for the club's counter-offer, or "dof" for the DOF's advice on the offer screen. */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const section = String(form.get("section")) as ShotSection | "counter" | "dof";
    if (section !== "counter" && section !== "dof" && !SECTIONS.includes(section)) throw new Error("Unknown section");
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    if (!files.length) throw new Error("No screenshots attached");
    const images = await Promise.all(
      files.map(async (f) => ({ mime: f.type || "image/png", base64: Buffer.from(await f.arrayBuffer()).toString("base64") })),
    );
    if (section === "counter") return ok({ section, counter: await extractCounter(getAISettings(), images) });
    if (section === "dof") return ok({ section, dof: await extractDofSuggestion(getAISettings(), images) });
    const fields = await extractSection(getAISettings(), section, images);
    return ok({ section, fields });
  } catch (e) {
    return fail(e);
  }
}
