import { parseMoney } from "./engine/format";

// Shared types for the deal model.

export type PositionGroup = "GK" | "DEF" | "MID" | "ATT";

export type SquadStatus =
  | "key"
  | "first"
  | "hot_prospect"
  | "rotation"
  | "backup"
  | "youngster"
  | "not_needed";

export type ClubFinances = "rich" | "secure" | "okay" | "insecure" | "in_debt";

/** The squad tier you'd give her if she signs. */
export type IntendedRole = "starter" | "rotation" | "backup" | "cup" | "youth";

/** Keeper = long-term squad player. Trading = buy to sell on. */
export type Plan = "keeper" | "trading";

export type WorkPermit = "ok" | "needs" | "unknown";

export type Interest = "yes" | "maybe" | "no" | "unknown";

/** The four screenshot slots on the submit form. */
export type ShotSection = "profile" | "career" | "eligibility" | "agent";

export interface PlayerInput {
  name: string;
  age: number | null;
  nationality: string;
  club: string;
  league: string;
  position: string; // as FM shows it, e.g. "D (C)", "AM (RL)", "ST (C)"
  positionGroup: PositionGroup;

  valueLow: number | null; // displayed transfer value range
  valueHigh: number | null;
  releaseClause: number | null; // if a clause applies to your club
  loanOptionFee: number | null; // "future fee" on a loan offer – the option to buy at this price
  wage: number | null; // per week

  contractMonthsLeft: number | null;
  squadStatus: SquadStatus;
  clubFinances: ClubFinances;
  transferListed: boolean;
  wantsToLeave: boolean;

  intlCaps: number | null;
  intlGoals: number | null;
  lastSeasonApps: number | null;
  lastSeasonGoals: number | null;
  lastSeasonRating: number | null;
  careerApps: number | null;
  careerGoals: number | null;
  careerRating: number | null; // average rating across her career

  // Eligibility
  homegrown: string; // e.g. "Trained at club", "Trained in nation", "None"
  /** Generated (newgen) player. Only matters for Germans: FM has no licence for real German players, so they never get called up, but German regens do. */
  regen: boolean;
  eligibilityNotes: string;

  // Agent talks
  clubPriceHint: number | null; // "the club would accept around £X"
  agentWageDemand: number | null; // per week
  agentFee: number | null;
  interest: Interest;
  contractYearsWanted: number | null;

  scoutKnowledge: number | null; // 0-100, drives how masked attributes are
  currentStars: number | null; // 0-5
  potentialStars: number | null; // 0-5
  /** Current ability estimated from the attribute grid (lib/engine/caModel.ts). */
  estimatedCA: number | null;
  /** Typical error of that estimate for this position (leave-one-out), in CA points. */
  caError: number | null;
  /** Position column the estimate used, e.g. "DC", "AMRL". */
  caColumn: string;
  /** The stored attribute read, so a real CA given later can teach the model. */
  caSampleId: number | null;
  /** Real CA if you know it (in-game editor / player database). Wins over the estimate. */
  realCA: number | null;
  workRate: number | null; // midpoint if masked
  determination: number | null;
  workPermit: WorkPermit;

  // Your side of the deal
  intendedRole: IntendedRole;
  plan: Plan;
  notes: string;
}

export interface Assumptions {
  /** How much the AI credits each £1 of instalments (0-1). */
  instalmentCredit: number;
  /** How much the AI credits each £1 of add-on face value (0-1). */
  addOnCredit: number;
  /** Perceived value of each 1% of sell-on, as a fraction of package value. Used when sellOnMode is "value". */
  sellOnCreditPerPct: number;
  /**
   * "ca": each 1% of sell-on is worth sellOnCaBase × sellOnCaGrowth^(CA − 119), measured in the men's
   * FM27 save (offer-weight tests, 2026-11-23). "value": the older share of the player's value.
   * Falls back to "value" for a player with no real or estimated CA.
   */
  sellOnMode: "ca" | "value";
  /** Cash worth of 1% of sell-on for a CA 119 player. */
  sellOnCaBase: number;
  /** Growth of that worth per CA point (1.05 = +5% per point, doubling about every 14). */
  sellOnCaGrowth: number;
  /** League games per season, no cups: FM's appearance clauses count league games only. */
  leagueGamesPerSeason: number;
  currency: string;
}

export const DEFAULT_ASSUMPTIONS: Assumptions = {
  instalmentCredit: 0.9,
  addOnCredit: 0.5,
  sellOnCreditPerPct: 0.004,
  sellOnMode: "value",
  sellOnCaBase: 50000,
  sellOnCaGrowth: 1.05,
  leagueGamesPerSeason: 22,
  currency: "£",
};

export interface Factor {
  label: string;
  multiplier: number;
}

export interface Valuation {
  baseValue: number; // midpoint of displayed range
  rawAsking: number; // model before calibration (stored with bids)
  calibration: number; // league multiplier from bid log
  calibrationSource: string;
  expected: number; // what the AI will likely want, perceived value
  bandLow: number;
  bandHigh: number;
  walkAway: number;
  factors: Factor[];
  flags: string[];
}

export type ClauseKind = "apps" | "goals" | "caps" | "perApp" | "padder";

export interface Clause {
  kind: ClauseKind;
  label: string;
  /** FM's option for the clause: games, goals or caps. For perApp, the number of games the fee is paid for. */
  threshold: number | null;
  /** Total face value of the clause. For perApp this is perGame × threshold. */
  amount: number;
  /** perApp only: the fee paid for each league appearance. */
  perGame?: number;
  likelihood: "likely" | "possible" | "unlikely" | "near-zero";
}

export interface DealOffer {
  tier: "opening" | "target" | "max" | "counter";
  upfront: number;
  instalments: number;
  instalmentMonths: number;
  clauses: Clause[];
  sellOnPct: number;
  guaranteed: number;
  headline: number;
  perceived: number; // what the model thinks the AI credits this as
}

export interface DealAdvice {
  offers: DealOffer[];
  notes: string[];
}

export type BidOutcome = "accepted" | "rejected" | "countered" | "considering";

export const BID_OUTCOMES: BidOutcome[] = ["accepted", "rejected", "countered", "considering"];

export const OUTCOME_LABELS: Record<BidOutcome, string> = {
  accepted: "Accepted",
  rejected: "Rejected",
  countered: "Countered",
  considering: "Needs more time to consider",
};

export interface BidRecord {
  id: number;
  player_id: number | null;
  player_name: string;
  league: string;
  raw_asking: number;
  upfront: number;
  instalments: number;
  addons: number;
  sell_on_pct: number;
  perceived: number;
  outcome: BidOutcome;
  counter_amount: number | null; // headline total of their counter
  counter_perceived: number | null; // what their counter is worth, same credits as our bids
  counter_detail: string | null; // JSON CounterOffer
  /** 1 when you accepted their counter as it stood. */
  counter_accepted?: number;
  notes: string;
  tier: string;
  snapshot: string; // JSON BidSnapshot
  created_at: string;
  /** 1 when the bid belongs to the DOF vs model test. */
  test: number;
}

/** The selling club's counter-offer, as FM shows it. Amounts are totals, not per month. */
export interface CounterOffer {
  upfront: number;
  instalments: number;
  instalmentMonths: number | null;
  addons: number; // face value of all add-on clauses together
  sellOnPct: number;
}

export const EMPTY_COUNTER: CounterOffer = { upfront: 0, instalments: 0, instalmentMonths: null, addons: 0, sellOnPct: 0 };

export function normaliseCounter(raw: Record<string, unknown>): CounterOffer {
  const n = (x: unknown) => {
    const v = typeof x === "string" ? (parseMoney(x) ?? NaN) : Number(x);
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  // The AI may list add-ons one by one; the model only needs their total.
  const addons = Array.isArray(raw.addons)
    ? raw.addons.reduce((s: number, c) => s + n((c as Record<string, unknown>)?.amount), 0)
    : n(raw.addons);
  const months = n(raw.instalmentMonths);
  return {
    upfront: n(raw.upfront),
    instalments: n(raw.instalments),
    instalmentMonths: months ? Math.round(months) : null,
    addons,
    sellOnPct: Math.min(100, n(raw.sellOnPct)),
  };
}

export type CounterVerdict = "accept" | "meet" | "max" | "walk";

export interface CounterAdvice {
  headline: number;
  perceived: number;
  /** perceived ÷ the model's target (expected) price. */
  vsTarget: number;
  verdict: CounterVerdict;
  summary: string;
  /** Suggested bid to send back, if any. */
  next: DealOffer | null;
}

/** Everything the model knew when a bid went in, so misses can be traced to a factor. */
export interface BidSnapshot {
  player: PlayerInput;
  valuation: Valuation;
  offer: DealOffer | null;
  assumptions: Assumptions;
}

/** Tunable pricing multipliers. Stored in settings so Insights can adjust them. */
export interface ModelConfig {
  squadStatus: Record<SquadStatus, number>;
  finances: Record<ClubFinances, number>;
  /** Ascending by maxMonths; first match wins. */
  contract: { maxMonths: number; mult: number }[];
  transferListed: number;
  wantsToLeave: number;
  youngHighPotential: number;
  age30: number;
  age33: number;
  capped20: number;
  /** Average rating at or above this gets the inForm multiplier. */
  ratingHigh: number;
  ratingLow: number;
  inForm: number;
  outOfForm: number;
  /** How much a "club would accept around £X" hint outweighs the model (0-1). */
  hintWeight: number;
}

export const DEFAULT_MODEL: ModelConfig = {
  squadStatus: {
    key: 1.6,
    first: 1.35,
    hot_prospect: 1.5,
    rotation: 1.1,
    backup: 0.95,
    youngster: 1.0,
    not_needed: 0.75,
  },
  finances: { rich: 1.15, secure: 1.05, okay: 1.0, insecure: 0.9, in_debt: 0.75 },
  contract: [
    { maxMonths: 6, mult: 0.35 },
    // No cut from 7 to 24 months: in the DOF test (Nov 2026) clubs took nothing off for 11 months
    // left. At x0.65 all six such players were countered above the walk-away.
    { maxMonths: 12, mult: 1.0 },
    { maxMonths: 18, mult: 1.0 },
    { maxMonths: 24, mult: 1.0 },
    { maxMonths: 36, mult: 1.0 },
    { maxMonths: 999, mult: 1.1 },
  ],
  transferListed: 0.8,
  wantsToLeave: 0.85,
  youngHighPotential: 1.2,
  age30: 0.8,
  age33: 0.6,
  capped20: 1.1,
  ratingHigh: 7.2,
  ratingLow: 6.6,
  inForm: 1.1,
  outOfForm: 0.9,
  hintWeight: 0.7,
};

export type AIProviderName = "anthropic" | "openai-compatible";

export interface AISettings {
  provider: "none" | AIProviderName;
  model: string;
  baseUrl: string;
  /** Last model/base URL used with each provider, so switching between Claude and Ollama keeps both. */
  perProvider?: Partial<Record<AIProviderName, { model: string; baseUrl: string }>>;
}

export const EMPTY_PLAYER: PlayerInput = {
  name: "",
  age: null,
  nationality: "",
  club: "",
  league: "",
  position: "",
  positionGroup: "MID",
  valueLow: null,
  valueHigh: null,
  releaseClause: null,
  loanOptionFee: null,
  wage: null,
  contractMonthsLeft: null,
  squadStatus: "rotation",
  clubFinances: "okay",
  transferListed: false,
  wantsToLeave: false,
  intlCaps: null,
  intlGoals: null,
  lastSeasonApps: null,
  lastSeasonGoals: null,
  lastSeasonRating: null,
  careerApps: null,
  careerGoals: null,
  careerRating: null,
  homegrown: "",
  regen: false,
  eligibilityNotes: "",
  clubPriceHint: null,
  agentWageDemand: null,
  agentFee: null,
  interest: "unknown",
  contractYearsWanted: null,
  scoutKnowledge: null,
  currentStars: null,
  potentialStars: null,
  estimatedCA: null,
  caError: null,
  caColumn: "",
  caSampleId: null,
  realCA: null,
  workRate: null,
  determination: null,
  workPermit: "unknown",
  intendedRole: "rotation",
  plan: "keeper",
  notes: "",
};

/** Fill gaps and coerce types for anything coming from AI, imports or forms. */
export function normalisePlayer(raw: Partial<Record<keyof PlayerInput, unknown>>): PlayerInput {
  const p: PlayerInput = { ...EMPTY_PLAYER };
  const num = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    const n = parseMoney(String(v)); // handles "£75K", "1.2M", "7.05", "1,100"
    return n !== null && Number.isFinite(n) ? n : null;
  };
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(v as T) ? (v as T) : fallback;

  p.name = str(raw.name);
  p.age = num(raw.age);
  p.nationality = str(raw.nationality);
  p.club = str(raw.club);
  p.league = str(raw.league);
  p.position = str(raw.position);
  p.positionGroup = pick(raw.positionGroup, ["GK", "DEF", "MID", "ATT"] as const, guessGroup(p.position));
  p.valueLow = num(raw.valueLow);
  p.valueHigh = num(raw.valueHigh);
  p.releaseClause = num(raw.releaseClause);
  p.loanOptionFee = num(raw.loanOptionFee);
  p.wage = num(raw.wage);
  p.contractMonthsLeft = num(raw.contractMonthsLeft);
  p.squadStatus = pick(
    raw.squadStatus,
    ["key", "first", "hot_prospect", "rotation", "backup", "youngster", "not_needed"] as const,
    "rotation",
  );
  p.clubFinances = pick(raw.clubFinances, ["rich", "secure", "okay", "insecure", "in_debt"] as const, "okay");
  p.transferListed = raw.transferListed === true || raw.transferListed === "true";
  p.wantsToLeave = raw.wantsToLeave === true || raw.wantsToLeave === "true";
  p.intlCaps = num(raw.intlCaps);
  p.intlGoals = num(raw.intlGoals);
  p.lastSeasonApps = num(raw.lastSeasonApps);
  p.lastSeasonGoals = num(raw.lastSeasonGoals);
  p.lastSeasonRating = num(raw.lastSeasonRating);
  p.careerApps = num(raw.careerApps);
  p.careerGoals = num(raw.careerGoals);
  p.careerRating = num(raw.careerRating);
  p.homegrown = str(raw.homegrown);
  p.regen = raw.regen === true || raw.regen === "true";
  p.eligibilityNotes = str(raw.eligibilityNotes);
  p.clubPriceHint = num(raw.clubPriceHint);
  p.agentWageDemand = num(raw.agentWageDemand);
  p.agentFee = num(raw.agentFee);
  p.interest = pick(raw.interest, ["yes", "maybe", "no", "unknown"] as const, "unknown");
  p.contractYearsWanted = num(raw.contractYearsWanted);
  p.scoutKnowledge = num(raw.scoutKnowledge);
  p.currentStars = num(raw.currentStars);
  p.potentialStars = num(raw.potentialStars);
  p.estimatedCA = num(raw.estimatedCA);
  p.caError = num(raw.caError);
  p.caColumn = str(raw.caColumn);
  p.caSampleId = num(raw.caSampleId);
  p.realCA = num(raw.realCA);
  p.workRate = num(raw.workRate);
  p.determination = num(raw.determination);
  p.workPermit = pick(raw.workPermit, ["ok", "needs", "unknown"] as const, "unknown");
  p.intendedRole = pick(raw.intendedRole, ["starter", "rotation", "backup", "cup", "youth"] as const, "rotation");
  p.plan = pick(raw.plan, ["keeper", "trading"] as const, "keeper");
  p.notes = str(raw.notes);
  if (p.valueLow !== null && p.valueHigh === null) p.valueHigh = p.valueLow;
  if (p.valueHigh !== null && p.valueLow === null) p.valueLow = p.valueHigh;
  return p;
}

export function guessGroup(position: string): PositionGroup {
  const s = position.toUpperCase();
  if (/\bGK\b/.test(s)) return "GK";
  if (/\bST\b|STRIKER|\bAM\b|AM \(|\bW\b/.test(s)) return "ATT";
  if (/\bDM\b|\bM\b|M \(|MID/.test(s)) return "MID";
  if (/\bD\b|D \(|WB|DEF/.test(s)) return "DEF";
  return "MID";
}

// ---------- DOF vs model head-to-head test ----------

/** One side's bid or final package in a trial: the money as FM shows it, totals not per month. */
export interface TrialBid {
  upfront: number;
  instalments: number;
  instalmentMonths: number | null;
  addons: number; // face value of all add-on clauses together
  sellOnPct: number;
}

export type TrialOutcome = "accepted" | "countered" | "rejected";

export const TRIAL_OUTCOMES: TrialOutcome[] = ["accepted", "countered", "rejected"];

/**
 * One arm of a trial. The policy is one bid; a counter is accepted as it stands, so the
 * final package is the bid if accepted, their counter if countered, and nothing if rejected.
 */
export interface TrialArm {
  bid: TrialBid | null;
  outcome: TrialOutcome | null;
  counter: TrialBid | null;
  /** DOF only: the opening fee the DOF suggested and the "don't go above" ceiling. */
  opening: number | null;
  ceiling: number | null;
  /** DOF only: their clauses as the DOF worded them, for the record. */
  clauses: string;
  notes: string;
  /** Model only: the test bid this arm logged in the bid log. */
  bidId?: number | null;
}

export const EMPTY_ARM: TrialArm = { bid: null, outcome: null, counter: null, opening: null, ceiling: null, clauses: "", notes: "", bidId: null };

export type TrialArmId = "dof" | "model";

export interface TrialRecord {
  id: number;
  player_id: number | null;
  player_name: string;
  league: string;
  /** JSON BidSnapshot: the model's target offer and valuation, frozen when the trial was created. */
  model_snapshot: string;
  dof: string; // JSON TrialArm
  model: string; // JSON TrialArm
  notes: string;
  created_at: string;
}

/** The DOF's suggested bid for one player and the club's answer (DOF evaluate page). `data` is a JSON TrialArm. */
export interface DofBidRecord {
  id: number;
  player_id: number | null;
  player_name: string;
  league: string;
  data: string;
  created_at: string;
  updated_at: string;
}

// ---------- release clause test ----------

/** One player in the release clause test. `clause` is R, the minimum fee release clause. */
export interface ClauseTestRecord {
  id: number;
  slot: number;
  club: string;
  position: string;
  status: string;
  player_name: string;
  value_text: string;
  clause: number | null;
  clause_type: string;
  notes: string;
  created_at: string;
}

/** One offer sent in the release clause test. `counter` is a JSON CounterOffer when they countered. */
export interface ClauseOfferRecord {
  id: number;
  test_id: number;
  step: string;
  upfront: number;
  instalments: number;
  addons: number;
  answer: "accepted" | "countered" | "rejected";
  counter: string | null;
  notes: string;
  created_at: string;
}

export function normaliseTrialBid(raw: unknown): TrialBid | null {
  if (!raw || typeof raw !== "object") return null;
  const c = normaliseCounter(raw as Record<string, unknown>);
  if (c.upfront + c.instalments + c.addons <= 0) return null;
  return c;
}

export function normaliseArm(raw: unknown): TrialArm {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : parseMoney(String(v));
    return n !== null && Number.isFinite(n) && n > 0 ? n : null;
  };
  const outcome = TRIAL_OUTCOMES.includes(r.outcome as TrialOutcome) ? (r.outcome as TrialOutcome) : null;
  return {
    bid: normaliseTrialBid(r.bid),
    outcome,
    counter: outcome === "countered" ? normaliseTrialBid(r.counter) : null,
    opening: num(r.opening),
    ceiling: num(r.ceiling),
    clauses: r.clauses ? String(r.clauses) : "",
    notes: r.notes ? String(r.notes) : "",
  };
}
