import { extractCounter, extractDofSuggestion, extractProfile, extractSection } from "@/lib/ai";
import { getActiveSave, saveForPlayer, saveInfo, setActiveSave } from "@/lib/saves";
import { readAttributes } from "@/lib/ai/ca";
import { addReadSample } from "@/lib/caService";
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
    if (section !== "profile") return ok({ section, fields: await extractSection(getAISettings(), section, images) });
    // A profile also feeds the CA estimate: read the attribute grid alongside, and never let a
    // failed CA read cost you the profile fields.
    const ai = getAISettings();
    const attrs = readAttributes(ai, images).then(
      (read) => ({ read }),
      (e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }),
    );
    const { fields, gender } = await extractProfile(ai, images);
    // A women's player read in the men's save (or the other way round): switch save first, so the
    // CA sample and everything after it lands in the right database.
    const from = getActiveSave();
    const to = saveForPlayer({ league: fields.league, club: fields.club, gender });
    const switchedSave = to && to !== from ? { from, to, label: saveInfo(to).label } : null;
    if (switchedSave) setActiveSave(switchedSave.to);
    const got = await attrs;
    let ca;
    try {
      // Offer screens and plain overviews have no attribute grid: an all-blank read is no CA sample.
      ca =
        "error" in got
          ? got
          : Object.values(got.read.attrs).some((v) => v !== null)
            ? addReadSample(got.read)
            : { error: "No attributes on this screenshot – add the attributes screen for a CA estimate." };
    } catch (e) {
      ca = { error: e instanceof Error ? e.message : String(e) };
    }
    return ok({ section, fields, ca, switchedSave });
  } catch (e) {
    return fail(e);
  }
}
