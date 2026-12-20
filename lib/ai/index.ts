import { AISettings, CounterOffer, EMPTY_PLAYER, PlayerInput, ShotSection, normaliseCounter, normalisePlayer } from "../types";
import { AnthropicProvider } from "./anthropic";
import { OpenAICompatProvider } from "./openaiCompat";
import { COUNTER_PROMPT, DOF_PROMPT, EXTRACT_SYSTEM, SECTION_PROMPTS } from "./prompts";
import { AIProvider, ImageInput, ProviderError, ProviderFactory, extractJson } from "./provider";

export { COUNTER_PROMPT, DOF_PROMPT, EXTRACT_SYSTEM, SECTION_PROMPTS } from "./prompts";

const REGISTRY: Record<Exclude<AISettings["provider"], "none">, ProviderFactory> = {
  anthropic: (s) => new AnthropicProvider(s),
  "openai-compatible": (s) => new OpenAICompatProvider(s),
};

export function getProvider(s: AISettings): AIProvider {
  if (s.provider === "none") throw new ProviderError("No AI provider set – pick one on the Settings page, or enter the player by hand.");
  const f = REGISTRY[s.provider];
  if (!f) throw new ProviderError(`Unknown provider: ${s.provider}`);
  return f(s);
}

export type Gender = "female" | "male";

/** A profile read also says whether it's a women's or men's player, so the right save can be picked. */
export async function extractProfile(s: AISettings, images: ImageInput[]): Promise<{ fields: Partial<PlayerInput>; gender: Gender | null }> {
  const json = await visionJson(s, SECTION_PROMPTS.profile, images);
  const gender = json.gender === "female" || json.gender === "male" ? json.gender : null;
  return { fields: playerFields(json), gender };
}

export async function extractSection(s: AISettings, section: ShotSection, images: ImageInput[]): Promise<Partial<PlayerInput>> {
  return playerFields(await visionJson(s, SECTION_PROMPTS[section], images));
}

async function visionJson(s: AISettings, prompt: string, images: ImageInput[]) {
  return extractJson(await getProvider(s).vision(EXTRACT_SYSTEM, prompt, images));
}

function playerFields(json: Record<string, unknown>): Partial<PlayerInput> {
  // Keep only keys this section is allowed to set, and drop nulls so they don't wipe other sections.
  const allowed = new Set(Object.keys(EMPTY_PLAYER));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(json)) {
    if (v === null || v === "" || !allowed.has(k)) continue;
    out[k] = v;
  }
  // Coerce through the normaliser, then keep only what this section actually returned.
  const norm = normalisePlayer(out) as unknown as Record<string, unknown>;
  return Object.fromEntries(Object.keys(out).map((k) => [k, norm[k]])) as Partial<PlayerInput>;
}

export async function extractCounter(s: AISettings, images: ImageInput[]): Promise<CounterOffer> {
  const provider = getProvider(s);
  const text = await provider.vision(EXTRACT_SYSTEM, COUNTER_PROMPT, images);
  return normaliseCounter(extractJson(text));
}

export interface DofSuggestion extends CounterOffer {
  opening: number | null;
  ceiling: number | null;
  clauses: string;
  /** Read from the DOF's advice bubbles, or from the offer form when the bubbles report a result instead. */
  source: "advice" | "form" | null;
}

export async function extractDofSuggestion(s: AISettings, images: ImageInput[]): Promise<DofSuggestion> {
  const provider = getProvider(s);
  const json = extractJson(await provider.vision(EXTRACT_SYSTEM, DOF_PROMPT, images));
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  const clauses =
    typeof json.clauses === "string" && json.clauses.trim()
      ? json.clauses.trim()
      : Array.isArray(json.addons)
        ? json.addons.map((c) => `${(c as { label?: string }).label ?? ""}`.trim()).filter(Boolean).join("; ")
        : "";
  const source = json.source === "advice" || json.source === "form" ? json.source : null;
  return { ...normaliseCounter(json), opening: num(json.opening), ceiling: num(json.ceiling), clauses, source };
}

const REVIEW_SYSTEM =`You are reviewing a Football Manager transfer pricing model against a log of real bids and how the AI clubs responded. Be concrete and numbers-led. Short bullet points. British English.`;

export async function reviewBidLog(s: AISettings, payload: unknown): Promise<string> {
  const provider = getProvider(s);
  return provider.complete(
    REVIEW_SYSTEM,
    `Here is the current model config, the pricing assumptions, the deterministic suggestions already made, and the bid log (each with the player snapshot, the factors applied, the offer and the outcome).

${JSON.stringify(payload, null, 1)}

1. Which multipliers or assumptions look wrong, and what values would you try instead? Quote the bids that show it.
2. Any pattern the factor list misses entirely (a type of club, nationality, age band, position)? Suggest a new factor if so.
3. Anything about deal structure (up-front vs instalments vs add-ons vs sell-on) the outcomes suggest.
Keep it under 300 words.`,
  );
}
