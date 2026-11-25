/**
 * Current ability (CA) from visible attributes.
 *
 * FM works CA out as a straight line of a weighted average of the attributes, with weights that
 * depend on the position (FM Scout's CA guide; sortitoutsi's weight table). We start from that
 * table, which is probably FM24's, and the line our FM27 players fitted (all attributes 16 ≈ CA 199,
 * all 6 ≈ CA 1), then learn FM27's own weights per position from players whose real CA you enter.
 *
 * Measured on 111 FM27 players (CA 114–186, leave-one-out): keepers ±3.3, outfield ±5.7.
 */

export const CA_COLUMNS = ["GK", "DRL", "DC", "WBRL", "DMC", "MRL", "MC", "AMRL", "AMC", "ST"] as const;
export type CaColumn = (typeof CA_COLUMNS)[number];
export type CaType = "GK" | "OUT";

export const CA_COLUMN_LABEL: Record<CaColumn, string> = {
  GK: "Goalkeeper",
  DRL: "Full-back",
  DC: "Centre-back",
  WBRL: "Wing-back",
  DMC: "Defensive mid",
  MRL: "Wide mid",
  MC: "Central mid",
  AMRL: "Winger",
  AMC: "Attacking mid",
  ST: "Striker",
};

export const OUTFIELD_ATTRS = [
  "Corners", "Crossing", "Dribbling", "Finishing", "First Touch", "Free Kick Taking", "Heading", "Long Shots",
  "Long Throws", "Marking", "Passing", "Penalty Taking", "Tackling", "Technique",
  "Aggression", "Anticipation", "Bravery", "Composure", "Concentration", "Decisions", "Determination", "Flair",
  "Leadership", "Off The Ball", "Positioning", "Teamwork", "Vision", "Work Rate",
  "Acceleration", "Agility", "Balance", "Jumping Reach", "Natural Fitness", "Pace", "Stamina", "Strength",
] as const;

export const GK_ATTRS = [
  "Aerial Reach", "Command Of Area", "Communication", "Eccentricity", "First Touch", "Handling", "Kicking",
  "One On Ones", "Passing", "Punching", "Reflexes", "Rushing Out", "Throwing",
  "Aggression", "Anticipation", "Bravery", "Composure", "Concentration", "Decisions", "Determination", "Flair",
  "Leadership", "Off The Ball", "Positioning", "Teamwork", "Vision", "Work Rate",
  "Acceleration", "Agility", "Balance", "Jumping Reach", "Natural Fitness", "Pace", "Stamina", "Strength",
] as const;

/** Weaker-foot strength as a number (FM shows a word). "Reasonable" 10 and "Strong" 16 follow FM Scout's guide. */
export const FOOT_VALUE: Record<string, number> = {
  "very weak": 4, weak: 7, reasonable: 10, "fairly strong": 13, strong: 16, "very strong": 19,
};
export const WEAK_FOOT = "Weak Foot";
const WEAK_FOOT_DEFAULT = 10;

/**
 * Starting weights per position (sortitoutsi table, probably FM24). Columns follow CA_COLUMNS.
 * Attributes not listed (Aggression, Determination, Flair, Natural Fitness, and for keepers
 * Eccentricity and the punching/rushing-out tendencies) cost no CA.
 */
const W: Record<string, number[]> = {
  Corners: [0, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  Crossing: [0, 2, 1, 3, 1, 5, 1, 5, 1, 2],
  Dribbling: [0, 1, 1, 2, 2, 3, 2, 5, 3, 5],
  Finishing: [0, 1, 1, 1, 2, 2, 2, 2, 3, 8],
  "First Touch": [1, 3, 2, 3, 4, 4, 6, 5, 5, 6],
  "Free Kick Taking": [0, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  Heading: [1, 2, 5, 1, 1, 1, 1, 1, 1, 6],
  "Long Shots": [0, 1, 1, 1, 3, 2, 3, 2, 3, 2],
  "Long Throws": [0, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  Marking: [0, 3, 8, 2, 3, 1, 3, 1, 1, 1],
  Passing: [3, 2, 2, 3, 4, 3, 6, 2, 4, 2],
  "Penalty Taking": [0, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  Tackling: [0, 4, 5, 3, 7, 2, 3, 2, 2, 1],
  Technique: [1, 2, 1, 3, 3, 4, 4, 4, 5, 4],
  Anticipation: [3, 3, 5, 3, 5, 3, 3, 3, 3, 5],
  Bravery: [6, 2, 2, 1, 1, 1, 1, 1, 1, 1],
  Composure: [2, 2, 2, 2, 2, 3, 3, 3, 3, 6],
  Concentration: [6, 4, 4, 3, 3, 2, 2, 2, 2, 2],
  Decisions: [10, 7, 10, 5, 8, 5, 7, 5, 6, 5],
  Leadership: [2, 1, 2, 1, 1, 1, 1, 1, 1, 1],
  "Off The Ball": [0, 1, 1, 2, 1, 2, 3, 2, 3, 6],
  Positioning: [5, 4, 8, 3, 5, 1, 3, 1, 2, 2],
  Teamwork: [2, 2, 1, 2, 2, 2, 2, 2, 2, 1],
  Vision: [1, 2, 1, 2, 4, 3, 6, 3, 6, 2],
  "Work Rate": [1, 2, 2, 2, 4, 3, 3, 3, 3, 2],
  Acceleration: [6, 7, 6, 8, 6, 8, 6, 10, 9, 10],
  Agility: [8, 6, 6, 5, 6, 6, 6, 6, 6, 6],
  Balance: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  "Jumping Reach": [1, 2, 6, 1, 1, 1, 1, 1, 1, 5],
  Pace: [3, 5, 5, 6, 4, 6, 5, 10, 7, 7],
  Stamina: [1, 6, 3, 7, 4, 5, 6, 7, 6, 6],
  Strength: [4, 4, 6, 4, 5, 3, 4, 3, 3, 6],
  [WEAK_FOOT]: [3, 4, 4.5, 4, 5, 5, 6, 5.5, 7, 7.5],
};
const GK_ONLY: Record<string, number> = {
  "Aerial Reach": 6, "Command Of Area": 6, Communication: 5, Handling: 8, Kicking: 5, "One On Ones": 4,
  Reflexes: 8, Throwing: 3,
};

/** The prior weight of every CA-costing attribute for a position. */
export function priorWeights(col: CaColumn): Record<string, number> {
  const ci = CA_COLUMNS.indexOf(col);
  const out: Record<string, number> = {};
  for (const [a, ws] of Object.entries(W)) if (ws[ci] > 0) out[a] = ws[ci];
  if (col === "GK") {
    // A keeper's profile doesn't show Heading, and Technique sits apart from his main attributes;
    // the table gives each a weight of 1 out of ~106, so leave them out rather than lose every keeper.
    delete out.Heading;
    delete out.Technique;
    Object.assign(out, GK_ONLY);
  }
  return out;
}

export function typeOf(col: CaColumn): CaType {
  return col === "GK" ? "GK" : "OUT";
}

/** Starting line, fitted on our FM27 players with the table weights. */
const PRIOR_LINE: Record<CaType, { a: number; b: number }> = {
  GK: { a: 19.5, b: -115.7 },
  OUT: { a: 19.7, b: -116.0 },
};

/**
 * Which weight column a player uses. The highlighted role on the profile wins when the reader gave
 * one; otherwise the first listed position ("D/WB (R), DM" → full-back).
 */
export function caColumnFor(position: string, highlighted?: string | null): CaColumn | null {
  const h = (highlighted || "").toUpperCase().replace(/[^A-Z]/g, "");
  if ((CA_COLUMNS as readonly string[]).includes(h)) return h as CaColumn;
  const first = (position || "").split(",")[0].trim().toUpperCase();
  if (!first) return null;
  if (/^GK/.test(first)) return "GK";
  const sides = (first.match(/\(([^)]*)\)/)?.[1] || "C").replace(/[^RLC]/g, "");
  const lead = first.split("(")[0].trim().split("/")[0].trim();
  const central = sides.includes("C");
  if (lead === "D") return central ? "DC" : "DRL";
  if (lead === "WB") return "WBRL";
  if (lead === "DM") return "DMC";
  if (lead === "M") return central ? "MC" : "MRL";
  if (lead === "AM") return sides === "C" ? "AMC" : "AMRL";
  if (lead === "ST") return "ST";
  return null;
}

/** An attribute as read: exact value [v, v], scouted range [lo, hi], or null if hidden ("-"). */
export type AttrRange = [number, number] | null;

export interface CaSample {
  column: CaColumn;
  attrs: Record<string, AttrRange>;
  /** Weaker-foot value (FOOT_VALUE), if read. */
  weakFoot?: number | null;
  ca?: number | null;
}

export interface CaColumnModel {
  features: string[];
  coef: number[];
  intercept: number;
  /** "prior" = table weights on the fitted line; "learned" = weights refitted from your labelled players. */
  source: "prior" | "learned";
  lambda: number | null;
  n: number;
  looRms: number | null;
}

/** Bumped whenever fitting changes, so stored models refit (2: hidden attributes filled). */
export const FIT_REV = 2;

export interface CaModel {
  version: 1;
  /** FIT_REV the model was fitted with. */
  rev?: number;
  fittedAt: string;
  lines: Record<CaType, { a: number; b: number; n: number; looRms: number | null }>;
  columns: Record<CaColumn, CaColumnModel>;
}

export interface CaEstimate {
  ca: number;
  error: number;
  column: CaColumn;
  source: "prior" | "learned";
  /** Share of the used attributes that were scouted ranges (or hidden) rather than exact values. */
  rangedShare: number;
  /** Hidden attributes filled with the player's own average. */
  filled: string[];
}

const mid = (r: [number, number]) => (r[0] + r[1]) / 2;

/**
 * Hidden ("-") attributes are filled with the player's own average of the visible ones the position
 * uses (lower-league scouting always hides a few; on 21 League Two players with 2–3 hidden each this
 * estimated ±4.6). More hidden than this share of the position's attributes and we don't guess.
 */
export const MAX_HIDDEN_SHARE = 0.25;

/**
 * Feature vector for a column. Hidden attributes are filled (listed in `filled`, and counted as
 * ranged for the error); null with the missing names if too many are hidden.
 */
export function features(s: CaSample, names: string[]): { x: number[]; ranged: number; filled: string[] } | { missing: string[] } {
  const attrs = names.filter((n) => n !== WEAK_FOOT);
  const hidden = attrs.filter((n) => !s.attrs[n]);
  if (hidden.length > Math.floor(attrs.length * MAX_HIDDEN_SHARE) || hidden.length === attrs.length) return { missing: hidden };
  const seen = attrs.filter((n) => s.attrs[n]);
  const fill = seen.reduce((sum, n) => sum + mid(s.attrs[n] as [number, number]), 0) / seen.length;
  const x: number[] = [];
  let ranged = 0;
  for (const n of names) {
    if (n === WEAK_FOOT) {
      x.push(s.weakFoot ?? WEAK_FOOT_DEFAULT);
      continue;
    }
    const r = s.attrs[n];
    if (!r || r[0] !== r[1]) ranged++;
    x.push(r ? mid(r) : fill);
  }
  return { x, ranged: ranged / Math.max(1, attrs.length), filled: hidden };
}

function priorColumn(col: CaColumn, line: { a: number; b: number }): CaColumnModel {
  const w = priorWeights(col);
  const names = Object.keys(w);
  const total = names.reduce((s, n) => s + w[n], 0);
  return {
    features: names,
    coef: names.map((n) => (line.a * w[n]) / total),
    intercept: line.b,
    source: "prior",
    lambda: null,
    n: 0,
    looRms: null,
  };
}

export function defaultCaModel(): CaModel {
  const columns = {} as Record<CaColumn, CaColumnModel>;
  for (const c of CA_COLUMNS) columns[c] = priorColumn(c, PRIOR_LINE[typeOf(c)]);
  return {
    version: 1,
    fittedAt: "",
    lines: {
      GK: { ...PRIOR_LINE.GK, n: 0, looRms: null },
      OUT: { ...PRIOR_LINE.OUT, n: 0, looRms: null },
    },
    columns,
  };
}

export function estimateCA(model: CaModel, s: CaSample): CaEstimate | { missing: string[] } {
  const m = model.columns[s.column] ?? defaultCaModel().columns[s.column];
  const f = features(s, m.features);
  if ("missing" in f) return f;
  const raw = m.intercept + f.x.reduce((sum, v, i) => sum + v * m.coef[i], 0);
  const line = model.lines[typeOf(s.column)];
  const error = m.looRms ?? line.looRms ?? (typeOf(s.column) === "GK" ? 3.5 : 6);
  return {
    ca: Math.max(1, Math.min(200, Math.round(raw))),
    // Ranged attributes add noise on top of the model's own error.
    error: Math.round((error * (1 + 0.5 * f.ranged)) * 10) / 10,
    column: s.column,
    source: m.source,
    rangedShare: f.ranged,
    filled: f.filled,
  };
}

// ---------------------------------------------------------------------------------------------
// Learning

/** Solve A x = b (small dense systems) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

interface Row {
  x: number[];
  y: number;
  w: number; // sample weight: exact attributes count fully, ranges less
}

/**
 * Ridge regression pulled towards the prior coefficients (and, more loosely, the prior intercept).
 * Returns [coef..., intercept].
 */
function ridge(rows: Row[], prior: number[], priorB: number, lambda: number): number[] | null {
  const p = prior.length;
  const A = Array.from({ length: p + 1 }, () => new Array(p + 1).fill(0));
  const b = new Array(p + 1).fill(0);
  for (const r of rows) {
    const z = [...r.x, 1];
    for (let i = 0; i <= p; i++) {
      b[i] += r.w * z[i] * r.y;
      for (let j = 0; j <= p; j++) A[i][j] += r.w * z[i] * z[j];
    }
  }
  for (let i = 0; i < p; i++) {
    A[i][i] += lambda;
    b[i] += lambda * prior[i];
  }
  const lb = lambda / 400; // the intercept moves much more freely than single weights
  A[p][p] += lb;
  b[p] += lb * priorB;
  return solve(A, b);
}

function predictRow(params: number[], x: number[]) {
  return params[params.length - 1] + x.reduce((s, v, i) => s + v * params[i], 0);
}

function rms(xs: number[]) {
  return xs.length ? Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length) : null;
}

/** Weighted least-squares line through (weighted average, CA), anchored by FM Scout's two points. */
function fitLine(points: { m: number; y: number; w: number }[], prior: { a: number; b: number }) {
  // Pseudo-points: all attributes 16 → ~199, all 6 → ~1. Keeps a thin sample from wandering off.
  const pts = [...points, { m: 16, y: prior.a * 16 + prior.b, w: 3 }, { m: 6, y: prior.a * 6 + prior.b, w: 3 }];
  const W = pts.reduce((s, p) => s + p.w, 0);
  const mx = pts.reduce((s, p) => s + p.w * p.m, 0) / W;
  const my = pts.reduce((s, p) => s + p.w * p.y, 0) / W;
  const sxx = pts.reduce((s, p) => s + p.w * (p.m - mx) ** 2, 0);
  const sxy = pts.reduce((s, p) => s + p.w * (p.m - mx) * (p.y - my), 0);
  const a = sxx > 0 ? sxy / sxx : prior.a;
  return { a, b: my - a * mx };
}

const LAMBDAS = [1, 3, 10, 30, 100, 300, 1000, 3000];
/** A position needs this many labelled players before its own weights are learned. */
export const MIN_TO_LEARN = 10;

/**
 * Refit from labelled players. Step 1, per keeper/outfield: refit the line through the
 * table-weighted average. Step 2, per position with enough players: learn each attribute's weight,
 * pulled towards the table by an amount chosen by leave-one-out (so it only moves away from the
 * table when that genuinely predicts better). Errors are leave-one-out throughout.
 */
export function fitCaModel(samples: CaSample[]): CaModel {
  const model = defaultCaModel();
  model.fittedAt = new Date().toISOString();
  model.rev = FIT_REV;
  const labelled = samples.filter((s) => typeof s.ca === "number" && s.ca > 0);

  // Step 1: the line, per type.
  for (const t of ["GK", "OUT"] as CaType[]) {
    const pts: { m: number; y: number; w: number; col: CaColumn }[] = [];
    for (const s of labelled) {
      if (typeOf(s.column) !== t) continue;
      const w = priorWeights(s.column);
      const names = Object.keys(w);
      const f = features(s, names);
      if ("missing" in f) continue;
      const total = names.reduce((sum, n) => sum + w[n], 0);
      const m = names.reduce((sum, n, i) => sum + w[n] * f.x[i], 0) / total;
      pts.push({ m, y: s.ca as number, w: 1 - 0.5 * f.ranged, col: s.column });
    }
    const line = pts.length >= 5 ? fitLine(pts, PRIOR_LINE[t]) : PRIOR_LINE[t];
    const errs: number[] = [];
    if (pts.length >= 5)
      pts.forEach((p, i) => {
        const l = fitLine(pts.filter((_, j) => j !== i), PRIOR_LINE[t]);
        errs.push(l.a * p.m + l.b - p.y);
      });
    model.lines[t] = { ...line, n: pts.length, looRms: rms(errs) };
    for (const c of CA_COLUMNS) {
      if (typeOf(c) !== t) continue;
      const pc = priorColumn(c, line);
      const colErrs = errs.filter((_, i) => pts[i].col === c);
      model.columns[c] = { ...pc, n: colErrs.length, looRms: colErrs.length >= 3 ? rms(colErrs) : null };
    }
  }

  // Step 2: per-position weights where there's enough data.
  for (const c of CA_COLUMNS) {
    const base = model.columns[c];
    const rows: Row[] = [];
    for (const s of labelled) {
      if (s.column !== c) continue;
      const f = features(s, base.features);
      if ("missing" in f) continue;
      rows.push({ x: f.x, y: s.ca as number, w: 1 - 0.5 * f.ranged });
    }
    if (rows.length < MIN_TO_LEARN) continue;
    const baseErr = rows.map((r) => predictRow([...base.coef, base.intercept], r.x) - r.y);
    let best = { lambda: null as number | null, loo: rms(baseErr) ?? Infinity };
    for (const lambda of LAMBDAS) {
      const errs: number[] = [];
      for (let i = 0; i < rows.length; i++) {
        const params = ridge(rows.filter((_, j) => j !== i), base.coef, base.intercept, lambda);
        if (!params) break;
        errs.push(predictRow(params, rows[i].x) - rows[i].y);
      }
      const loo = errs.length === rows.length ? (rms(errs) as number) : Infinity;
      if (loo < best.loo - 0.05) best = { lambda, loo };
    }
    if (best.lambda === null) {
      model.columns[c] = { ...base, n: rows.length, looRms: best.loo };
      continue;
    }
    const params = ridge(rows, base.coef, base.intercept, best.lambda);
    if (!params) continue;
    model.columns[c] = {
      features: base.features,
      coef: params.slice(0, -1),
      intercept: params[params.length - 1],
      source: "learned",
      lambda: best.lambda,
      n: rows.length,
      looRms: best.loo,
    };
  }
  return model;
}

/**
 * Each attribute's share of CA for a position, as a percentage: the learned (or table) weight
 * relative to the position's total. Used to show which attributes the model thinks matter.
 */
export function weightShares(m: CaColumnModel): { attr: string; share: number }[] {
  const total = m.coef.reduce((s, c) => s + Math.max(0, c), 0) || 1;
  return m.features
    .map((attr, i) => ({ attr, share: Math.round((Math.max(0, m.coef[i]) / total) * 1000) / 10 }))
    .sort((a, b) => b.share - a.share);
}
