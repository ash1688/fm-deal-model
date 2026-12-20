import { BidScope, getAssumptions, getModelConfig, listBids } from "./db";
import { leagueCalibration } from "./engine/calibration";
import { adviseDeal, DealOptions } from "./engine/deal";
import { assumptionsFor } from "./engine/sellOn";
import { valuePlayer } from "./engine/valuation";
import { pronounsFor } from "./pronouns";
import { getActiveSave } from "./saves";
import { Assumptions, DealAdvice, PlayerInput, Valuation } from "./types";

export interface Evaluation {
  valuation: Valuation;
  deal: DealAdvice;
  currency: string;
  /** The assumptions this player was priced with (sell-on credit adjusted for his CA in "ca" mode). */
  assumptions: Assumptions;
}

/**
 * Price a player and build the offers. `scope` picks which bids calibrate the league multiplier:
 * the real log by default, or only the DOF test's own bids when pricing for the test, so what
 * was bid before the test never leaks into it and the test never tunes the real save.
 */
export function evaluate(
  p: PlayerInput,
  opts: DealOptions = { includePadder: false, includePerApp: false, maxThresholds: false },
  scope: BidScope = "real",
): Evaluation {
  const cfg = getModelConfig();
  const a = getAssumptions();
  const cal = leagueCalibration(p.league, listBids(undefined, scope), cfg);
  const who = pronounsFor(getActiveSave());
  const valuation = valuePlayer(p, cfg, cal, who);
  const priced = assumptionsFor(p, a, valuation.expected);
  const deal = adviseDeal(p, valuation, priced, opts, who);
  return { valuation, deal, currency: a.currency, assumptions: priced };
}
