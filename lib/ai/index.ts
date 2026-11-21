import { AISettings, CounterOffer, EMPTY_PLAYER, PlayerInput, ShotSection, normaliseCounter, normalisePlayer } from "../types";
import { AnthropicProvider } from "./anthropic";
import { OpenAICompatProvider } from "./openaiCompat";
import { AIProvider, ImageInput, ProviderError, ProviderFactory, extractJson } from "./provider";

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

const EXTRACT_SYSTEM = `You read Football Manager screenshots and return structured JSON. Return ONLY a JSON object, no commentary. Use null for anything not visible – never guess. Money in full units: "£45K" -> 45000, "£1.2M" -> 1200000. Attribute ranges like "10-14" -> midpoint.`;

const SECTION_PROMPTS: Record<ShotSection, string> = {
  profile: `This is the player's PROFILE / overview / contract / transfer screen (may include a scout report). Return:
{
  "name": string, "age": number|null, "nationality": string, "club": string, "league": string,
  "position": string,                 // as shown, e.g. "D (C)", "AM (RL), ST (C)"
  "positionGroup": "GK"|"DEF"|"MID"|"ATT",
  "valueLow": number|null, "valueHigh": number|null,   // transfer value range
  "releaseClause": number|null, "wage": number|null,   // wage per week
  "loanOptionFee": number|null,       // "future fee" / option to buy if this is a loan offer screen
  "contractMonthsLeft": number|null,  // contract expiry vs the in-game date, if both visible
  "squadStatus": "key"|"first"|"hot_prospect"|"rotation"|"backup"|"youngster"|"not_needed"|null,
  "transferListed": boolean|null, "wantsToLeave": boolean|null,
  "scoutKnowledge": number|null,      // 0-100
  "currentStars": number|null, "potentialStars": number|null,   // 0-5, halves allowed
  "workRate": number|null, "determination": number|null
}`,
  career: `This is the player's CAREER / history screen: a season-by-season table of apps, goals and average rating. Return:
{
  "lastSeasonApps": number|null,      // most recent completed or current season, all competitions
  "lastSeasonGoals": number|null,
  "lastSeasonRating": number|null,    // average rating, e.g. 7.05
  "careerApps": number|null,          // career totals row if shown, else sum the rows
  "careerGoals": number|null,
  "careerRating": number|null,        // career average rating
  "intlCaps": number|null, "intlGoals": number|null
}`,
  eligibility: `This is the player's ELIGIBILITY / registration / international screen. Return:
{
  "nationality": string|null,
  "workPermit": "ok"|"needs"|"unknown",   // "ok" if eligible to play / no permit needed, "needs" if a work permit or GBE is required
  "homegrown": string|null,               // e.g. "Trained at club (0-21)", "Trained in nation", "None"
  "intlCaps": number|null, "intlGoals": number|null,
  "eligibilityNotes": string|null         // one line: second nationality, EU status, anything that affects registration
}`,
  agent: `This is a conversation with the player's AGENT or the selling club (availability, interest, demands). Return:
{
  "interest": "yes"|"maybe"|"no"|"unknown",   // is she open to the move
  "clubPriceHint": number|null,               // any fee the club "would accept" / "would consider offers around"
  "agentWageDemand": number|null,             // per week
  "agentFee": number|null,
  "contractYearsWanted": number|null,
  "releaseClause": number|null,
  "loanOptionFee": number|null,               // future fee / option to buy mentioned for a loan
  "notes": string|null                        // one line summary of anything else said (squad status promises etc.)
}`,
};

export async function extractSection(s: AISettings, section: ShotSection, images: ImageInput[]): Promise<Partial<PlayerInput>> {
  const provider = getProvider(s);
  const text = await provider.vision(EXTRACT_SYSTEM, SECTION_PROMPTS[section], images);
  const json = extractJson(text);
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

const COUNTER_PROMPT = `This is the SELLING CLUB'S COUNTER-OFFER in a Football Manager transfer negotiation: the fee and terms they want. Return:
{
  "upfront": number|null,             // the fee paid on signing
  "instalments": number|null,         // TOTAL paid in instalments, not the monthly amount
  "instalmentMonths": number|null,    // how many months the instalments run over
  "addons": [ { "label": string, "amount": number } ],   // every add-on / clause with a fee: appearances, goals, caps, promotion...
  "sellOnPct": number|null            // sell-on percentage, e.g. 15
}
If the screen shows the original bid and the counter side by side, read ONLY the club's counter terms.`;

export async function extractCounter(s: AISettings, images: ImageInput[]): Promise<CounterOffer> {
  const provider = getProvider(s);
  const text = await provider.vision(EXTRACT_SYSTEM, COUNTER_PROMPT, images);
  return normaliseCounter(extractJson(text));
}

const DOF_PROMPT = `This is Football Manager's TRANSFER OFFER screen with the DIRECTOR OF FOOTBALL'S ADVICE shown beside it (speech bubbles such as "£1M seems like a reasonable opening offer, but don't go above £1.1M", "My first approach would consist of £700K up front then £165K in installments", "In terms of clauses, I'd recommend: £180K after 20 league appearances"). Read the DOF's advice, not the offer form, unless the form has clearly been filled from his suggestion. Return:
{
  "opening": number|null,             // the opening figure he calls reasonable
  "ceiling": number|null,             // the "don't go above" figure
  "upfront": number|null,             // his first approach: fee up front
  "instalments": number|null,         // his first approach: TOTAL in instalments
  "instalmentMonths": number|null,    // months the instalments run over, if stated
  "addons": [ { "label": string, "amount": number } ],   // each clause he recommends with its fee
  "sellOnPct": number|null,           // sell-on percentage if he mentions one
  "clauses": string|null              // his clause recommendations in his own words, one line
}`;

export interface DofSuggestion extends CounterOffer {
  opening: number | null;
  ceiling: number | null;
  clauses: string;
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
  return { ...normaliseCounter(json), opening: num(json.opening), ceiling: num(json.ceiling), clauses };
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
