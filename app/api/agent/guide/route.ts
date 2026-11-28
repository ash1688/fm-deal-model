import { COUNTER_PROMPT, DOF_PROMPT, EXTRACT_SYSTEM, SECTION_PROMPTS } from "@/lib/ai/prompts";
import { ok } from "@/lib/http";
import { EMPTY_PLAYER } from "@/lib/types";

/**
 * GET /api/agent/guide – the same screenshot-reading rules the app's own AI uses, so an outside
 * agent (the MCP server in mcp/, Claude Code, Codex...) reads FM screens into exactly the shape
 * the app stores. One source of truth: these come straight from lib/ai/prompts.ts.
 */
export async function GET() {
  return ok({
    rules: EXTRACT_SYSTEM,
    sections: SECTION_PROMPTS,
    counter: COUNTER_PROMPT,
    dof: DOF_PROMPT,
    playerDefaults: EMPTY_PLAYER,
    yourSide: `These are the user's choices, not on any screenshot – leave them out unless the user says:
  "intendedRole": "starter"|"rotation"|"backup"|"cup"|"youth",
  "plan": "keeper"|"trading",
  "clubFinances": "rich"|"secure"|"okay"|"insecure"|"in_debt"   // the SELLING club's finances, if a screen shows it`,
  });
}
