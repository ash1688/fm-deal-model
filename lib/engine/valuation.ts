import { Factor, ModelConfig, PlayerInput, Valuation } from "../types";

/** Fee + agent fee + wages over the contract she wants (default 3 years). */
export function totalCost(p: PlayerInput, fee: number): { total: number; wages: number; years: number } | null {
  const wage = p.agentWageDemand ?? p.wage;
  if (!wage) return null;
  const years = p.contractYearsWanted ?? 3;
  const wages = wage * 52 * years;
  return { total: fee + wages + (p.agentFee ?? 0), wages, years };
}
import { money, round2 } from "./format";
import { Pronouns, SHE } from "../pronouns";

export interface CalibrationResult {
  multiplier: number;
  source: string;
}

/**
 * Model of what the selling AI will want, before league calibration.
 * Deterministic: same input + same config = same number. That's what lets the
 * bid log trace misses back to a specific factor.
 */
export function rawAsking(p: PlayerInput, cfg: ModelConfig): { raw: number; base: number; factors: Factor[] } {
  const low = p.valueLow ?? p.valueHigh ?? 0;
  const high = p.valueHigh ?? p.valueLow ?? 0;
  const base = (low + high) / 2;
  const factors: Factor[] = [];

  factors.push({ label: `Squad status: ${p.squadStatus.replace("_", " ")}`, multiplier: cfg.squadStatus[p.squadStatus] });

  if (p.contractMonthsLeft !== null) {
    const bucket = cfg.contract.find((c) => p.contractMonthsLeft! <= c.maxMonths) ?? cfg.contract[cfg.contract.length - 1];
    factors.push({ label: `Contract: ${p.contractMonthsLeft} months left`, multiplier: bucket.mult });
  }

  factors.push({ label: `Club finances: ${p.clubFinances.replace("_", " ")}`, multiplier: cfg.finances[p.clubFinances] });

  if (p.transferListed) factors.push({ label: "Transfer listed", multiplier: cfg.transferListed });
  if (p.wantsToLeave) factors.push({ label: "Wants to leave", multiplier: cfg.wantsToLeave });

  if (p.age !== null) {
    const gap = (p.potentialStars ?? 0) - (p.currentStars ?? 0);
    if (p.age <= 21 && gap >= 1.5) factors.push({ label: "Young with big potential gap", multiplier: cfg.youngHighPotential });
    else if (p.age >= 33) factors.push({ label: "Age 33+", multiplier: cfg.age33 });
    else if (p.age >= 30) factors.push({ label: "Age 30-32", multiplier: cfg.age30 });
  }

  const rating = p.lastSeasonRating ?? p.careerRating;
  if (rating !== null) {
    if (rating >= cfg.ratingHigh) factors.push({ label: `In form (avg rating ${rating})`, multiplier: cfg.inForm });
    else if (rating <= cfg.ratingLow) factors.push({ label: `Poor form (avg rating ${rating})`, multiplier: cfg.outOfForm });
  }

  if ((p.intlCaps ?? 0) >= 20) factors.push({ label: "Established international (20+ caps)", multiplier: cfg.capped20 });

  const raw = factors.reduce((acc, f) => acc * f.multiplier, base);
  return { raw, base, factors };
}

export function valuePlayer(p: PlayerInput, cfg: ModelConfig, cal: CalibrationResult, who: Pronouns = SHE): Valuation {
  const { raw, base, factors } = rawAsking(p, cfg);
  const flags: string[] = [];
  const modelled = raw * cal.multiplier;
  // A price hint from the club/agent is the AI telling you its number – anchor on it.
  const hint = p.clubPriceHint && p.clubPriceHint > 0 ? p.clubPriceHint : null;
  let expected = hint ? (modelled > 0 ? hint * cfg.hintWeight + modelled * (1 - cfg.hintWeight) : hint) : modelled;
  if (hint && modelled > 0) {
    const gap = Math.round((hint / modelled - 1) * 100);
    flags.push(
      `Club price hint used as the anchor (${Math.round(cfg.hintWeight * 100)}% weight). The hint is ${gap >= 0 ? gap + "% above" : -gap + "% below"} the model on its own.`,
    );
  } else if (hint) {
    flags.push(`Priced from the club's hint alone – add ${who.their} FM value so the model can check it.`);
  }

  // Uncertainty widens as scout knowledge drops (masked attributes, fuzzy value).
  const knowledge = p.scoutKnowledge ?? 50;
  let spread = 0.15 + ((100 - knowledge) / 100) * 0.35;
  if (p.clubPriceHint && p.clubPriceHint > 0) spread = Math.min(spread, 0.15);
  let bandLow = expected * (1 - spread);
  let bandHigh = expected * (1 + spread);
  let walkAway = Math.max(expected, Math.min(bandHigh, expected * 1.3));

  if (base <= 0 && !hint) flags.push("No transfer value entered – the model has nothing to price from.");
  if (p.scoutKnowledge !== null && p.scoutKnowledge < 50)
    flags.push(`Scout knowledge ${p.scoutKnowledge}% – value and attributes are fuzzy, band is ±${Math.round(spread * 100)}%.`);

  // Release clause test (La Liga, 2026-11-28): clubs sell at their own valuation and the clause only caps it.
  // A clause above the value range was ignored every time (floors 6%–64% of it); one inside the range was
  // usually the price, and those clubs wouldn't take less.
  if (p.releaseClause !== null && p.releaseClause > 0) {
    const clause = p.releaseClause;
    const top = p.valueHigh ?? p.valueLow ?? 0;
    if (clause <= walkAway) {
      flags.push(`Release clause (${money(clause)}) is within reach – trigger it directly instead of negotiating.`);
      walkAway = clause;
    } else if (top > 0 && clause > top) {
      flags.push(
        `Release clause (${money(clause)}) is above the player's value range (top ${money(top)}) – ignore it and negotiate from value. In the La Liga test every club with a clause like this sold at its own valuation, inside the value range, for 6%–64% of the clause.`,
      );
    } else {
      flags.push(`Release clause (${money(clause)}) is above the walk-away price – negotiate instead. If they won't go under it, the clause is their price.`);
    }
  }

  // A loan with a future fee is an option to buy at that price, so a permanent deal should never cost more.
  if (p.loanOptionFee !== null && p.loanOptionFee > 0) {
    const fee = p.loanOptionFee;
    if (fee <= walkAway) {
      flags.push(`Loan option to buy at ${money(fee)} – that is the most to pay. If the club wants more, take the loan and buy at the option.`);
      walkAway = fee;
      if (expected > fee) expected = fee;
    } else {
      flags.push(`Loan option to buy at ${money(fee)} is above the walk-away price – a straight transfer should come cheaper.`);
    }
  }

  // If an option fee pulled the price down, the band comes down with it.
  bandLow = Math.min(bandLow, expected * (1 - spread));
  bandHigh = Math.min(bandHigh, Math.max(walkAway, expected));

  if (p.contractMonthsLeft !== null && p.contractMonthsLeft <= 6)
    flags.push(`6 months or less left – a pre-contract from a foreign club may get ${who.them} for free.`);
  if (p.interest === "no") flags.push(`Agent says ${who.they} isn't interested – a bid may be accepted but ${who.they}'ll likely refuse terms.`);
  if (p.interest === "maybe") flags.push("Agent is lukewarm – expect to pay up on wages or playing time.");
  if (p.homegrown && /club|nation|association/i.test(p.homegrown)) flags.push(`Homegrown status: ${p.homegrown}.`);
  if (p.workPermit === "needs") flags.push("Needs a work permit – check eligibility before bidding.");
  if (p.workRate !== null && p.workRate < 13 && p.plan === "keeper")
    flags.push(`Work Rate ${p.workRate} – below the Gegenpress floor for a squad player.`);
  if (p.age !== null && p.age >= 22 && p.intendedRole === "youth")
    flags.push(`22+ and pencilled in as youth – past the age ${who.they}'s likely to break through.`);

  return {
    baseValue: base,
    rawAsking: raw,
    calibration: round2(cal.multiplier),
    calibrationSource: cal.source,
    expected,
    bandLow,
    bandHigh,
    walkAway,
    factors,
    flags,
  };
}
