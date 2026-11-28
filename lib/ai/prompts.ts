import { ShotSection } from "../types";

/**
 * The screenshot-reading prompts. Used by the app's own AI (lib/ai/index.ts) and served to
 * outside agents by /api/agent/guide, so both read FM screens into the same shape.
 */

export const EXTRACT_SYSTEM = `You read Football Manager screenshots and return structured JSON. Return ONLY a JSON object, no commentary. Use null for anything not visible – never guess. Money in full units: "£45K" -> 45000, "£1.2M" -> 1200000. Attribute ranges like "10-14" -> midpoint.`;

export const SECTION_PROMPTS: Record<ShotSection, string> = {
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
  "workRate": number|null, "determination": number|null,
  "gender": "female"|"male"|null      // from pronouns in the text (she/her vs he/his) or a women's club/league name; null if unsure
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

export const COUNTER_PROMPT = `This is the SELLING CLUB'S COUNTER-OFFER in a Football Manager transfer negotiation: the fee and terms they want. Return:
{
  "upfront": number|null,             // the fee paid on signing
  "instalments": number|null,         // TOTAL paid in instalments, not the monthly amount
  "instalmentMonths": number|null,    // how many months the instalments run over
  "addons": [ { "label": string, "amount": number } ],   // every add-on / clause with a fee: appearances, goals, caps, promotion...
  "sellOnPct": number|null            // sell-on percentage, e.g. 15
}
If the screen shows the original bid and the counter side by side, read ONLY the club's counter terms.`;

export const DOF_PROMPT = `This is Football Manager's TRANSFER OFFER screen with the DIRECTOR OF FOOTBALL'S ADVICE shown beside it (speech bubbles such as "£1M seems like a reasonable opening offer, but don't go above £1.1M", "My first approach would consist of £700K up front then £165K in installments", "In terms of clauses, I'd recommend: £180K after 20 league appearances"). Read the DOF's advice, not the offer form, unless the form has clearly been filled from his suggestion. Return:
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
