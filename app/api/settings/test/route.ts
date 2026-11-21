import { getProvider } from "@/lib/ai";
import { fail, ok } from "@/lib/http";
import { AISettings } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const s = (await req.json()) as AISettings;
    const reply = await getProvider(s).complete("Reply with one word.", "Say OK.");
    return ok({ reply: reply.trim().slice(0, 100) });
  } catch (e) {
    return fail(e);
  }
}
