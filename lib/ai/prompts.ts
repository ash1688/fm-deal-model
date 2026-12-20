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

/** How FM's offer rows map to totals; shared by the counter and DOF reads. */
const OFFER_ROWS = `Reading FM's offer rows:
- "Instalments (12 monthly)" with "2 Instalments (£7.62M each)" and a £15.25M box -> instalments 15250000, instalmentMonths 24 (number of instalments x the interval); "1 Instalment" -> 12.
- An add-on's amount is the TOTAL it could cost: "Per League Appearance" £3.1K for 10 games -> 31000; "After League Appearances" £80K for 20 games -> 80000.
- "Percentage Of (Profit From) Next Sale" 20% -> sellOnPct 20.`;

export const COUNTER_PROMPT = `This is the SELLING CLUB'S COUNTER-OFFER in a Football Manager transfer negotiation: the fee and terms they want. On FM's offer screen their demands are the offer form itself (the rows they changed are highlighted). Return:
{
  "upfront": number|null,             // the fee paid on signing
  "instalments": number|null,         // TOTAL paid in instalments, not the amount of each one
  "instalmentMonths": number|null,    // total months the instalments run over
  "addons": [ { "label": string, "amount": number } ],   // every add-on with a fee: appearances, goals, caps, promotion...
  "sellOnPct": number|null            // sell-on percentage, e.g. 15
}
${OFFER_ROWS}
If the screen shows the original bid and the counter side by side, read ONLY the club's counter terms.`;

export const DOF_PROMPT = `This is Football Manager's TRANSFER OFFER screen with the DIRECTOR OF FOOTBALL'S speech bubbles beside it.

If the DOF's bubbles give ADVICE on what to bid, read the advice, not the offer form. Wordings vary, e.g.:
- opening/ceiling: "£1M seems like a reasonable opening offer, but don't go above £1.1M"; "I'd open with £185K but keep it under £230K"; "I don't think we should go above £60M, maybe open up with an offer of £54M"
- first approach: "My first approach would consist of £700K up front then £165K in installments"; "My starting point would be £48.5M up front, followed by £13.5M in installments"; "To begin with, I'd propose £95K up front, forget about installments"
- clauses: "In terms of clauses, I'd recommend: / I'd suggest including these clauses: / For clauses, I'd recommend the following:" then a list such as "£180K after 20 league appearances", "£1.1K per league appearance up to 10 games" (-> 11000), "20% of profit from next sale clause" (-> sellOnPct 20)

If the DOF's bubbles DON'T give that advice (they report a result instead, e.g. "Our offer has been accepted", "These latest demands would mean…", "There's no deal to be done"), read the OFFER FORM instead: that is the bid on the screen.

${OFFER_ROWS}

Return:
{
  "source": "advice"|"form",          // which one you read the bid from
  "opening": number|null,             // the opening figure the DOF suggests (advice only)
  "ceiling": number|null,             // the "don't go above / keep it under" figure (advice only)
  "upfront": number|null,             // fee up front
  "instalments": number|null,         // TOTAL in instalments
  "instalmentMonths": number|null,    // total months the instalments run over, if shown
  "addons": [ { "label": string, "amount": number } ],   // each clause with its total fee
  "sellOnPct": number|null,           // sell-on percentage
  "clauses": string|null              // the clauses in the DOF's words (or as the form lists them), one line
}`;
