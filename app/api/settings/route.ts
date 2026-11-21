import { defaultAssumptions, getAISettings, getAssumptions, getModelConfig, saveAISettings, saveAssumptions, saveModelConfig } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { DEFAULT_MODEL } from "@/lib/types";

export async function GET() {
  return ok({
    ai: getAISettings(),
    assumptions: getAssumptions(),
    model: getModelConfig(),
    defaults: { assumptions: defaultAssumptions(), model: DEFAULT_MODEL },
    keys: {
      anthropic: !!process.env.ANTHROPIC_API_KEY,
      openaiCompat: !!process.env.OPENAI_COMPAT_API_KEY,
    },
  });
}

export async function PUT(req: Request) {
  try {
    const b = await req.json();
    if (b.ai) saveAISettings(b.ai);
    if (b.assumptions) saveAssumptions(b.assumptions);
    if (b.model) saveModelConfig(b.model);
    return ok({ saved: true });
  } catch (e) {
    return fail(e);
  }
}
