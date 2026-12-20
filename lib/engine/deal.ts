import { Assumptions, BidSnapshot, Clause, ClauseKind, CounterAdvice, CounterOffer, DealAdvice, DealOffer, PlayerInput, Valuation } from "../types";
import { money, nice } from "./format";
import { Pronouns, SHE } from "../pronouns";

export interface DealOptions {
  includePadder: boolean; // unreachable kicker to inflate the headline figure
  includePerApp: boolean; // small per-league-appearance fee, the kind small clubs ask for on youngsters
  maxThresholds: boolean; // put appearance and goal clauses at FM's max of 50, so they rarely trigger
}

type Weights = { apps: number; goals: number; caps: number };

const WEIGHTS: Record<PlayerInput["positionGroup"], Weights> = {
  ATT: { apps: 0.4, goals: 0.4, caps: 0.2 },
  MID: { apps: 0.5, goals: 0.25, caps: 0.25 },
  DEF: { apps: 0.65, goals: 0, caps: 0.35 }, // no clean-sheet clause in FM, so apps + caps
  GK: { apps: 0.65, goals: 0, caps: 0.35 },
};

/**
 * The options FM's offer screen gives for each clause (checked in FM, Nov 2026).
 * Amounts can be typed freely, but the game/goal/cap counts are fixed lists.
 */
export const FM_CLAUSE_OPTIONS = {
  /** "After League Appearances". FM also offers 1 and 5, but those are guaranteed money in disguise, so the model never picks them. */
  apps: [10, 20, 30, 40, 50],
  /** "Minimum League Goals". */
  goals: [10, 20, 30, 40, 50],
  /** "After International Appearances". */
  caps: [1, 5, 10, 20],
  /** "Per League Appearance": how many games the fee is paid for. */
  perApp: [10, 15, 20, 25, 30, 35, 40, 45, 50],
} as const;

export const FM_CLAUSE_LABELS: Record<Exclude<ClauseKind, "padder">, string> = {
  apps: "After league appearances",
  goals: "Minimum league goals",
  caps: "After international appearances",
  perApp: "Per league appearance",
};

/** FM's per-appearance fee box allows 1K to 1M a game (men's and women's, checked in game). */
const PER_APP_MIN = 1_000;
const PER_APP_MAX = 1_000_000;
const PER_APP_SHARE = 0.1; // slice of the add-on budget that goes on the per-appearance fee

/** The top of FM's list for a clause. */
export function fmMaxThreshold(kind: Exclude<ClauseKind, "padder">): number {
  const opts = FM_CLAUSE_OPTIONS[kind];
  return opts[opts.length - 1];
}

/** How likely a clause is to pay out, from how many seasons it takes to reach at her expected rate. */
function likelihoodFromSeasons(perSeason: number | null, threshold: number): Clause["likelihood"] {
  if (perSeason === null || perSeason <= 0) return "near-zero";
  const seasons = threshold / perSeason;
  return seasons <= 1.2 ? "likely" : seasons <= 2 ? "possible" : seasons <= 3.5 ? "unlikely" : "near-zero";
}

/** League appearances a season her role should give her. */
function expectedAppsPerSeason(p: PlayerInput, a: Assumptions): number {
  const share = p.intendedRole === "starter" ? 0.8 : p.intendedRole === "rotation" ? 0.5 : p.intendedRole === "backup" ? 0.3 : 0.15;
  return a.leagueGamesPerSeason * share;
}

/** Snap a wanted threshold to the nearest option FM actually offers for that clause. */
export function fmThreshold(kind: Exclude<ClauseKind, "padder">, n: number): number {
  const opts = FM_CLAUSE_OPTIONS[kind];
  let best: number = opts[0];
  for (const o of opts) if (Math.abs(o - n) < Math.abs(best - n)) best = o;
  return best;
}

/** Kept for callers that still use it: FM's "after league appearances" options are 10–50. */
export function fmAppsThreshold(n: number): number {
  return fmThreshold("apps", n);
}

function appsClause(p: PlayerInput, a: Assumptions, maxed = false): Pick<Clause, "threshold" | "likelihood"> {
  if (maxed) {
    const threshold = fmMaxThreshold("apps");
    return { threshold, likelihood: likelihoodFromSeasons(expectedAppsPerSeason(p, a), threshold) };
  }
  const g = a.leagueGamesPerSeason;
  switch (p.intendedRole) {
    case "starter":
      return { threshold: fmThreshold("apps", g * 0.8), likelihood: "likely" };
    case "rotation":
      return { threshold: fmThreshold("apps", g * 1.5), likelihood: "possible" };
    case "backup":
      return { threshold: fmThreshold("apps", g * 2), likelihood: "unlikely" };
    default:
      return { threshold: fmThreshold("apps", g * 3), likelihood: "near-zero" };
  }
}

/** Goals she can be expected to score in a season in the role we'd give her. */
function expectedGoalsPerSeason(p: PlayerInput): number | null {
  // Prefer last season; fall back to career goals-per-season (approx 30 apps a season).
  const careerPerSeason =
    p.careerGoals !== null && p.careerApps ? Math.round((p.careerGoals / p.careerApps) * 30) : null;
  const last = p.lastSeasonGoals ?? careerPerSeason;
  if (last === null) return null;
  const roleShare = p.intendedRole === "starter" ? 1 : p.intendedRole === "rotation" ? 0.6 : 0.35;
  return last * roleShare;
}

function goalsClause(p: PlayerInput, maxed = false): Pick<Clause, "threshold" | "likelihood"> {
  const perSeason = expectedGoalsPerSeason(p);
  if (maxed) {
    const threshold = fmMaxThreshold("goals");
    return { threshold, likelihood: likelihoodFromSeasons(perSeason, threshold) };
  }
  // Aim about a season and a half of goals ahead, then snap to FM's 10/20/30/40/50 list.
  const wanted = perSeason !== null ? perSeason * 1.5 : p.positionGroup === "ATT" ? 15 : 10;
  const threshold = fmThreshold("goals", wanted);
  const pace = perSeason !== null ? perSeason / threshold : p.positionGroup === "ATT" ? 0.6 : 0.3;
  const likelihood: Clause["likelihood"] = pace >= 0.8 ? "likely" : pace >= 0.45 ? "possible" : pace >= 0.2 ? "unlikely" : "near-zero";
  return { threshold, likelihood };
}

function capsClause(p: PlayerInput): Pick<Clause, "threshold" | "likelihood"> {
  const caps = p.intlCaps ?? 0;
  if (caps >= 10) return { threshold: fmThreshold("caps", 10), likelihood: "likely" };
  if (caps > 0) return { threshold: fmThreshold("caps", 5), likelihood: "possible" };
  return { threshold: fmThreshold("caps", 5), likelihood: "unlikely" };
}

/** Round a per-game fee to FM's steps, inside the box's 1K–1M limits. */
function nicePerGame(n: number): number {
  return Math.min(PER_APP_MAX, Math.max(PER_APP_MIN, nice(n)));
}

/** A per-league-appearance fee: a few thousand a game for the games her role will give her. */
function perAppClause(p: PlayerInput, a: Assumptions, addOnFace: number): Clause {
  const apps = appsClause(p, a);
  const games = fmThreshold("perApp", apps.threshold ?? 10);
  const perGame = nicePerGame((addOnFace * PER_APP_SHARE) / games);
  return {
    kind: "perApp",
    label: FM_CLAUSE_LABELS.perApp,
    threshold: games,
    perGame,
    amount: perGame * games,
    likelihood: apps.likelihood,
  };
}

/** FM has no licence for real German players, so they are never called up. German regens are. */
export function cannotBeCapped(p: PlayerInput): boolean {
  return !p.regen && /^(german|germany|ger|deutschland)$/i.test(p.nationality.trim());
}

/** Clause split for her position, with the caps share moved onto apps and goals if she can't be capped. */
function clauseWeights(p: PlayerInput): Weights {
  const w = WEIGHTS[p.positionGroup];
  if (!cannotBeCapped(p)) return w;
  const rest = w.apps + w.goals;
  return { apps: w.apps / rest, goals: w.goals / rest, caps: 0 };
}

function guaranteedShare(p: PlayerInput): number {
  let g = 0.7;
  if (p.clubFinances === "in_debt" || p.clubFinances === "insecure") g += 0.1;
  if (p.clubFinances === "rich") g -= 0.05;
  if (p.transferListed) g += 0.05;
  return Math.min(g, 0.9);
}

function upfrontShare(p: PlayerInput): number {
  if (p.clubFinances === "in_debt") return 0.85;
  if (p.clubFinances === "insecure") return 0.75;
  return 0.6;
}

function buildOffer(
  tier: DealOffer["tier"],
  target: number,
  p: PlayerInput,
  v: Valuation,
  a: Assumptions,
  opts: DealOptions,
): DealOffer {
  const sellOnPct = p.plan === "keeper" ? 15 : 0;
  const sellOnPerceived = sellOnPct * a.sellOnCreditPerPct * v.expected;

  const guaranteedPerceived = target * guaranteedShare(p);
  const upfront = nice(guaranteedPerceived * upfrontShare(p));
  const instalmentsPerceived = Math.max(0, guaranteedPerceived - upfront);
  const instalments = nice(instalmentsPerceived / a.instalmentCredit);

  const remaining = Math.max(0, target - upfront - instalments * a.instalmentCredit - sellOnPerceived);
  const addOnFace = remaining / a.addOnCredit;

  const w = clauseWeights(p);
  const clauses: Clause[] = [];
  if (addOnFace > 0) {
    // The per-appearance fee comes off the top, so the package is still worth the same to them.
    let rest = addOnFace;
    if (opts.includePerApp) {
      const perApp = perAppClause(p, a, addOnFace);
      if (perApp.amount < addOnFace) {
        clauses.push(perApp);
        rest = addOnFace - perApp.amount;
      }
    }
    const apps = appsClause(p, a, opts.maxThresholds);
    clauses.push({ kind: "apps", label: FM_CLAUSE_LABELS.apps, ...apps, amount: nice(rest * w.apps) });
    if (w.goals > 0) {
      const goals = goalsClause(p, opts.maxThresholds);
      clauses.push({ kind: "goals", label: FM_CLAUSE_LABELS.goals, ...goals, amount: nice(rest * w.goals) });
    }
    if (w.caps > 0) {
      const caps = capsClause(p);
      clauses.push({ kind: "caps", label: FM_CLAUSE_LABELS.caps, ...caps, amount: nice(rest * w.caps) });
    }
  }
  if (opts.includePadder) {
    clauses.push({
      kind: "padder",
      label: "If wins Ballon d'Or / World Player of the Year",
      threshold: null,
      likelihood: "near-zero",
      amount: nice(target * 0.5),
    });
  }

  const realClauses = clauses.filter((c) => c.kind !== "padder" && c.amount > 0);
  const addOnTotal = realClauses.reduce((s, c) => s + c.amount, 0);
  const padderTotal = clauses.filter((c) => c.kind === "padder").reduce((s, c) => s + c.amount, 0);
  const instalmentMonths = instalments >= 10_000 ? 24 : 12;

  return {
    tier,
    upfront,
    instalments,
    instalmentMonths,
    clauses: clauses.filter((c) => c.amount > 0),
    sellOnPct,
    guaranteed: upfront + instalments,
    headline: upfront + instalments + addOnTotal + padderTotal,
    perceived: upfront + instalments * a.instalmentCredit + addOnTotal * a.addOnCredit + sellOnPerceived,
  };
}

export function adviseDeal(p: PlayerInput, v: Valuation, a: Assumptions, opts: DealOptions, who: Pronouns = SHE): DealAdvice {
  const notes: string[] = [];
  const clauseTrigger = p.releaseClause !== null && p.releaseClause > 0 && p.releaseClause <= v.walkAway;

  const offers: DealOffer[] = [
    buildOffer("opening", v.expected * 0.8, p, v, a, opts),
    buildOffer("target", v.expected, p, v, a, opts),
    buildOffer("max", v.walkAway, p, v, a, opts),
  ];

  if (clauseTrigger) notes.unshift("Release clause is cheaper than negotiating – just trigger it.");
  if (p.loanOptionFee !== null && p.loanOptionFee > 0 && p.loanOptionFee <= v.walkAway)
    notes.unshift(`Loan option to buy at ${money(p.loanOptionFee, a.currency)} caps the deal – the max offer is the option fee.`);
  if (p.plan === "trading")
    notes.push("Trading asset: no sell-on offered. If they insist, concede bigger add-ons before any sell-on – it comes straight out of your profit.");
  else notes.push(`Squad player: 15% sell-on is cheap – it only costs you if you sell ${who.them} for a profit.`);
  if (p.clubFinances === "in_debt" || p.clubFinances === "insecure")
    notes.push("Selling club is short of money – cash up front carries extra weight, so the structure leans on it.");
  if (cannotBeCapped(p))
    notes.push(`Real German player: FM can't call them up (licensing), so there's no international appearances clause. Tick Regen if ${who.they}'s a newgen.`);
  if (p.positionGroup === "DEF" || p.positionGroup === "GK")
    notes.push("No clean-sheet clause exists, so performance money sits on appearances and caps.");
  if (p.intendedRole === "backup" || p.intendedRole === "cup" || p.intendedRole === "youth")
    notes.push(`Appearance threshold is set above what ${who.their} role will give ${who.them} – mostly headline money.`);
  if (opts.maxThresholds)
    notes.push("Appearance and goal clauses are at FM's max of 50, so they either never trigger or take two seasons or more to hit.");
  if (opts.includePadder) notes.push("Padder clause inflates the headline figure only – the model credits it at zero.");
  if (opts.includePerApp && offers.some((o) => o.clauses.some((c) => c.kind === "perApp")))
    notes.push("Per-appearance fee is the small sweetener small clubs ask for on youngsters – untick it if they don't.");

  return { offers, notes };
}

/** What a deal is worth to the selling club: cash in full, instalments, add-ons and sell-on at their credits. */
export function perceivedValue(
  o: { upfront: number; instalments: number; addons: number; sellOnPct: number },
  a: Assumptions,
  expected: number,
): number {
  return o.upfront + o.instalments * a.instalmentCredit + o.addons * a.addOnCredit + o.sellOnPct * a.sellOnCreditPerPct * expected;
}

/** A full bid structure worth `target` to the selling club. */
export function offerAt(target: number, p: PlayerInput, v: Valuation, a: Assumptions): DealOffer {
  return buildOffer("counter", target, p, v, a, { includePadder: false, includePerApp: false, maxThresholds: false });
}

/** The bid a counter is replying to: its money as logged, plus the clause breakdown if the model built it. */
export interface PreviousBid {
  upfront: number;
  instalments: number;
  addons: number;
  sellOnPct: number;
  offer: DealOffer | null;
}

/**
 * Raise a previous bid until it is worth `target` to the selling club. Every part of the bid
 * scales up together, so the reply never offers less cash than the bid before it. Sell-on stays put.
 */
export function replyOffer(prev: PreviousBid, target: number, p: PlayerInput, v: Valuation, a: Assumptions): DealOffer {
  const sellOnPerceived = prev.sellOnPct * a.sellOnCreditPerPct * v.expected;
  const prevPerceived = perceivedValue(prev, a, v.expected);
  const base = prevPerceived - sellOnPerceived;
  if (base <= 0 || target <= prevPerceived) return offerAt(target, p, v, a);
  const k = (target - sellOnPerceived) / base;

  let clauses: Clause[] = [];
  const prevClauses = (prev.offer?.clauses || []).filter((c) => c.kind !== "padder" && c.amount > 0);
  if (prevClauses.length) {
    // Older bids may carry thresholds FM doesn't offer (45 games, 8 goals) – snap them to FM's lists.
    clauses = prevClauses.map((c) => {
      const threshold = c.kind !== "padder" && c.threshold !== null ? fmThreshold(c.kind, c.threshold) : c.threshold;
      if (c.kind === "perApp" && threshold) {
        const perGame = nicePerGame((c.amount * k) / threshold);
        return { ...c, threshold, perGame, amount: perGame * threshold };
      }
      return { ...c, threshold, amount: nice(c.amount * k) };
    });
  } else if (prev.addons > 0) {
    // A hand-entered bid only has an add-on total – split it the way the model would.
    const template = offerAt(v.expected, p, v, a).clauses.filter((c) => c.kind !== "padder" && c.amount > 0);
    const total = template.reduce((s, c) => s + c.amount, 0);
    if (total > 0) clauses = template.map((c) => ({ ...c, amount: nice((prev.addons * k * c.amount) / total) }));
  }

  const upfront = nice(prev.upfront * k);
  const instalments = nice(prev.instalments * k);
  const addOnTotal = clauses.reduce((s, c) => s + c.amount, 0);
  return {
    tier: "counter",
    upfront,
    instalments,
    instalmentMonths: prev.offer?.instalmentMonths ?? (instalments >= 10_000 ? 24 : 12),
    clauses,
    sellOnPct: prev.sellOnPct,
    guaranteed: upfront + instalments,
    headline: upfront + instalments + addOnTotal,
    perceived: perceivedValue({ upfront, instalments, addons: addOnTotal, sellOnPct: prev.sellOnPct }, a, v.expected),
  };
}

/**
 * Read the club's counter against the price bands the bid was made with.
 * Under target: take it. Between target and walk-away: meet halfway.
 * Over walk-away: one last bid at the max, then walk.
 */
export function adviseCounter(counter: CounterOffer, snap: BidSnapshot, prev: PreviousBid, who: Pronouns = SHE): CounterAdvice {
  const { valuation: v, assumptions: a, player: p } = snap;
  const ourPerceived = perceivedValue(prev, a, v.expected);
  const cur = a.currency;
  const headline = counter.upfront + counter.instalments + counter.addons;
  const perceived = perceivedValue(counter, a, v.expected);
  const vsTarget = v.expected > 0 ? perceived / v.expected : 1;
  const pct = (x: number) => `${Math.abs(Math.round((x - 1) * 100))}%`;
  const worth = `Their counter is worth ${money(perceived, cur)} to them (${money(headline, cur)} headline)`;

  if (perceived <= v.expected) {
    const close = perceived <= ourPerceived * 1.05;
    return {
      headline,
      perceived,
      vsTarget,
      verdict: "accept",
      summary: close
        ? `${worth}, within 5% of your own bid. Accept it.`
        : `${worth}, ${pct(vsTarget)} under your target of ${money(v.expected, cur)}. Accept it. Bidding lower again risks them pulling out.`,
      next: null,
    };
  }

  if (perceived <= v.walkAway) {
    const mid = Math.max(ourPerceived, v.expected * 0.9, (perceived + ourPerceived) / 2);
    const next = replyOffer(prev, Math.min(mid, perceived), p, v, a);
    return {
      headline,
      perceived,
      vsTarget,
      verdict: "meet",
      summary: `${worth}, ${pct(vsTarget)} over your target but under your walk-away of ${money(v.walkAway, cur)}. Bid again around ${money(
        next.perceived,
        cur,
      )}, halfway between you. If they hold firm, accepting theirs still fits your walk-away.`,
      next,
    };
  }

  if (ourPerceived < v.walkAway * 0.98) {
    const next = replyOffer(prev, v.walkAway, p, v, a);
    return {
      headline,
      perceived,
      vsTarget,
      verdict: "max",
      summary: `${worth}, above your walk-away of ${money(v.walkAway, cur)}. Send your max bid as a final offer. If they won't move, walk away.`,
      next,
    };
  }

  return {
    headline,
    perceived,
    vsTarget,
    verdict: "walk",
    summary: `${worth}, above your walk-away of ${money(v.walkAway, cur)}, and you've already bid close to it. Walk away, or re-check the valuation if you rate ${who.them} higher than the model does.`,
    next: null,
  };
}
