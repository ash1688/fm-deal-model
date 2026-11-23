import { Assumptions, PlayerInput } from "../types";

/** The CA the sell-on is valued from: your real figure if given, else the attribute estimate. */
export function sellOnCA(p: PlayerInput): number | null {
  return p.realCA ?? p.estimatedCA ?? null;
}

/**
 * Cash worth of 1% of sell-on to the selling club. In "ca" mode it follows current ability
 * (£50K at CA 119, +5% per point: Young £50K, Jeltsch ~£105K, Mitoma ~£470K, Díaz ~£635K), because
 * the offer-weight tests found it tracks ability, not price. Otherwise, or with no CA, the older
 * share of the player's expected value.
 */
export function sellOnPerPoint(p: PlayerInput, a: Assumptions, expected: number): number {
  const ca = sellOnCA(p);
  if (a.sellOnMode === "ca" && ca !== null) return a.sellOnCaBase * Math.pow(a.sellOnCaGrowth, ca - 119);
  return a.sellOnCreditPerPct * expected;
}

/**
 * Assumptions for pricing this player: the sell-on credit expressed as the share of `expected`
 * that gives sellOnPerPoint, so every existing sell-on calculation picks up the CA-based figure.
 */
export function assumptionsFor(p: PlayerInput, a: Assumptions, expected: number): Assumptions {
  if (a.sellOnMode !== "ca" || sellOnCA(p) === null || !(expected > 0)) return a;
  return { ...a, sellOnCreditPerPct: sellOnPerPoint(p, a, expected) / expected };
}
