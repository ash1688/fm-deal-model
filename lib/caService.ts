import seed from "./engine/caSeed.json";
import {
  CA_COLUMNS,
  CA_COLUMN_LABEL,
  CaColumn,
  CaEstimate,
  CaModel,
  CaSample,
  FIT_REV,
  MIN_TO_LEARN,
  estimateCA,
  fitCaModel,
  weightShares,
} from "./engine/caModel";
import {
  CaSampleRecord,
  addCaSample,
  countCaSamples,
  getCaSample,
  getCaSeedBatch,
  getCaTests,
  saveCaTests,
  setCaSeedBatch,
  getStoredCaModel,
  listCaSamples,
  saveCaModel,
  setCaSampleEstimate,
  setCaSampleLabel,
} from "./db";
import type { AttributeRead, CaListEntry } from "./ai/ca";

/**
 * The learning CA estimate: every player whose attributes are read is kept, and every real CA
 * you give (editor, player database) refits the per-position weights. Starts from a labelled set
 * of FM27 players (caSeed.json: 125 from 2026-11-23, then 162 more on 2026-11-25 incl. 51 women) so it is useful from the first read.
 */

interface SeedRow {
  name: string;
  club: string;
  position: string;
  column: CaColumn;
  attrs: Record<string, [number, number] | null>;
  ca: number;
  pa: number | null;
  /** 1 = the 2026-11-23 set (125); 2 = League Two, 2026-11-25 (21, CA 85–95); 3 = 2026-11-25 men at CA 120 (21), well-scouted men CA 135–143 (14) and women CA 118–149 (51); 4 = 2026-11-25 full-backs and wing-backs, CA 142–155 (19); 5 = 2026-11-25 defensive mids (18) and wide players (18), CA 139–155. */
  batch?: number;
  /** A women's player: CA follows the same formula (blind test ±5.8, bias −1.3), so they train the same model. */
  women?: boolean;
}

const SEED = seed as unknown as SeedRow[];
const SEED_BATCH = Math.max(...SEED.map((r) => r.batch ?? 1));

/**
 * A new save takes the whole starting set; an existing one takes only batches added since it last
 * looked (so a seed row you deleted doesn't come back), skipping players it already has.
 */
function ensureSeeded(): boolean {
  const fresh = countCaSamples() === 0;
  const from = fresh ? 0 : getCaSeedBatch();
  if (from >= SEED_BATCH) return false;
  const have = new Set(listCaSamples().map((r) => `${r.name}|${r.club}`));
  for (const r of SEED) {
    if ((r.batch ?? 1) <= from || have.has(`${r.name}|${r.club}`)) continue;
    addCaSample({
      name: r.name,
      club: r.club,
      position: r.position,
      col: r.column,
      attrs: r.attrs,
      weakFoot: null,
      realCa: r.ca,
      realPa: r.pa,
      source: "seed",
    });
  }
  setCaSeedBatch(SEED_BATCH);
  return true;
}

const isColumn = (c: string): c is CaColumn => (CA_COLUMNS as readonly string[]).includes(c);

function toSample(r: CaSampleRecord): CaSample {
  let attrs: Record<string, [number, number] | null> = {};
  try {
    attrs = JSON.parse(r.attrs);
  } catch {
    // leave empty: the sample is skipped as "hidden attributes"
  }
  return { column: r.col as CaColumn, attrs, weakFoot: r.weak_foot, ca: r.real_ca };
}

/** Refit from every labelled player, store the model and refresh every row's estimate. */
export function refitCaModel(): CaModel {
  ensureSeeded();
  const rows = listCaSamples().filter((r) => isColumn(r.col));
  const model = fitCaModel(rows.map(toSample));
  saveCaModel(model);
  for (const r of rows) {
    const e = estimateCA(model, toSample(r));
    setCaSampleEstimate(r.id, "ca" in e ? e.ca : null);
  }
  return model;
}

export function getCaModel(): CaModel {
  const seeded = ensureSeeded();
  const stored = getStoredCaModel<CaModel>();
  // Refit when new starting players arrived or the fitting itself has changed since this was stored.
  return !seeded && stored && stored.version === 1 && stored.columns && stored.rev === FIT_REV ? stored : refitCaModel();
}

export type CaResult =
  | { sampleId: number; column: CaColumn; estimate: CaEstimate; missing?: undefined }
  | { sampleId: number; column: CaColumn | null; estimate: null; missing: string[] };

/** Keep a freshly read player and estimate his CA. */
export function addReadSample(read: AttributeRead, realCa: number | null = null): CaResult {
  const model = getCaModel();
  const column = read.column;
  if (!column) {
    const id = addCaSample({ name: read.name, club: read.club, position: read.position, col: "", attrs: read.attrs, weakFoot: read.weakFoot, realCa });
    return { sampleId: id, column: null, estimate: null, missing: ["position not recognised"] };
  }
  const sample: CaSample = { column, attrs: read.attrs, weakFoot: read.weakFoot, ca: realCa };
  const e = estimateCA(model, sample);
  const id = addCaSample({
    name: read.name,
    club: read.club,
    position: read.position,
    col: column,
    attrs: read.attrs,
    weakFoot: read.weakFoot,
    realCa,
    estimate: "ca" in e ? e.ca : null,
  });
  if (realCa) refitCaModel();
  return "ca" in e ? { sampleId: id, column, estimate: e } : { sampleId: id, column, estimate: null, missing: e.missing };
}

/** Estimate (with the current model) for a stored sample. */
export function estimateSample(id: number): CaEstimate | { missing: string[] } | null {
  const r = getCaSample(id);
  if (!r) return null;
  if (!isColumn(r.col)) return { missing: ["position not recognised"] };
  return estimateCA(getCaModel(), toSample(r));
}

// ---------------------------------------------------------------------------------------------
// Blind tests: an unlabelled player's estimate has never seen his CA, so labelling one is a test.

export interface CaTestItem {
  sampleId: number;
  name: string;
  column: string;
  estimate: number;
  /** The estimate's own ± at the time. */
  band: number;
  ca: number;
}

export interface CaTest {
  id: string;
  at: string;
  /** "list" = labelled from database screenshots, "manual" = typed in (one per day). */
  kind: "list" | "manual";
  items: CaTestItem[];
}

export interface CaTestSummary {
  id: string;
  at: string;
  kind: CaTest["kind"];
  n: number;
  /** Root-mean-square miss: the "typically off by" figure. */
  typical: number | null;
  bias: number | null;
  inside: number;
  byColumn: { column: string; label: string; n: number; bias: number; typical: number }[];
  worst: { name: string; column: string; estimate: number; ca: number; miss: number }[];
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function summariseTest(t: CaTest): CaTestSummary {
  const miss = t.items.map((i) => i.estimate - i.ca);
  const stats = (xs: number[]) => ({ bias: round1(xs.reduce((a, b) => a + b, 0) / xs.length), typical: round1(Math.sqrt(xs.reduce((a, b) => a + b * b, 0) / xs.length)) });
  const cols = [...new Set(t.items.map((i) => i.column))];
  return {
    id: t.id,
    at: t.at,
    kind: t.kind,
    n: t.items.length,
    typical: miss.length ? stats(miss).typical : null,
    bias: miss.length ? stats(miss).bias : null,
    inside: t.items.filter((i) => Math.abs(i.estimate - i.ca) <= i.band).length,
    byColumn: cols
      .map((c) => {
        const xs = t.items.filter((i) => i.column === c).map((i) => i.estimate - i.ca);
        return { column: c, label: isColumn(c) ? CA_COLUMN_LABEL[c] : c, n: xs.length, ...stats(xs) };
      })
      .sort((a, b) => CA_COLUMNS.indexOf(a.column as CaColumn) - CA_COLUMNS.indexOf(b.column as CaColumn)),
    worst: t.items
      .map((i) => ({ name: i.name, column: i.column, estimate: i.estimate, ca: i.ca, miss: i.estimate - i.ca }))
      .sort((a, b) => Math.abs(b.miss) - Math.abs(a.miss))
      .slice(0, 5),
  };
}

/**
 * Before a player is labelled: if he has no real CA yet, his current estimate is blind, so note it
 * for the test. Returns the item (or null: already labelled, or no estimate possible).
 */
function blindItem(r: CaSampleRecord, ca: number): CaTestItem | null {
  if (r.real_ca !== null || !isColumn(r.col)) return null;
  const e = estimateCA(getCaModel(), toSample(r));
  if (!("ca" in e)) return null;
  return { sampleId: r.id, name: r.name, column: r.col, estimate: e.ca, band: e.error, ca };
}

function recordTest(id: string, kind: CaTest["kind"], items: CaTestItem[]): CaTestSummary | null {
  if (!items.length) return null;
  const tests = getCaTests<CaTest>();
  let t = tests.find((x) => x.id === id);
  if (!t) {
    t = { id, at: new Date().toISOString(), kind, items: [] };
    tests.push(t);
  }
  // A player labelled twice in one run counts once (his first, blind, estimate).
  for (const i of items) if (!t.items.some((x) => x.sampleId === i.sampleId)) t.items.push(i);
  saveCaTests(tests.slice(-50));
  return summariseTest(t);
}

/** Every blind test so far, newest first. */
export function caTests(): CaTestSummary[] {
  return getCaTests<CaTest>()
    .map(summariseTest)
    .filter((t) => t.n > 0)
    .reverse();
}

/** Give a player's real CA; the model refits straight away. A first label counts towards today's test. */
export function labelSample(id: number, realCa: number | null, realPa: number | null = null) {
  const r = getCaSample(id);
  if (!r) throw new Error("No such CA sample.");
  if (realCa !== null && (!Number.isFinite(realCa) || realCa < 1 || realCa > 200)) throw new Error("CA must be 1–200.");
  const item = realCa !== null && r.source !== "seed" ? blindItem(r, realCa) : null;
  setCaSampleLabel(id, realCa, realPa);
  refitCaModel();
  if (item) recordTest(`manual-${new Date().toISOString().slice(0, 10)}`, "manual", [item]);
  return { estimate: estimateSample(id), summary: caSummary() };
}

function nameKey(s: string) {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Label players from a player-database list. Matches by name (accents ignored), using the club to
 * break ties, and prefers the newest read of that player. Unmatched names are returned.
 */
export function labelFromList(entries: CaListEntry[], runId?: string) {
  const rows = listCaSamples().filter((r) => r.source !== "seed");
  const matched: { name: string; ca: number; sampleId: number; previous: number | null }[] = [];
  const blind: CaTestItem[] = [];
  const unmatched: string[] = [];
  for (const e of entries) {
    const k = nameKey(e.name);
    let hits = rows.filter((r) => nameKey(r.name) === k);
    if (!hits.length) {
      // Lists sometimes shorten names ("Á. Rodado"): fall back to surname + club.
      const surname = nameKey(e.name.split(/\s+/).pop() || "");
      hits = rows.filter((r) => nameKey(r.name).endsWith(surname) && (!e.club || nameKey(r.club).includes(nameKey(e.club))));
    }
    if (hits.length > 1 && e.club) {
      const byClub = hits.filter((r) => nameKey(r.club).includes(nameKey(e.club)) || nameKey(e.club).includes(nameKey(r.club)));
      if (byClub.length) hits = byClub;
    }
    if (!hits.length) {
      unmatched.push(e.name);
      continue;
    }
    const target = hits[0]; // newest first
    const item = blindItem(target, e.ca);
    if (item) blind.push(item);
    matched.push({ name: target.name, ca: e.ca, sampleId: target.id, previous: item ? item.estimate : target.estimate });
    setCaSampleLabel(target.id, e.ca, e.pa);
  }
  if (matched.length) refitCaModel();
  const test = recordTest(runId || `list-${Date.now()}`, "list", blind);
  return { matched, unmatched, test, summary: caSummary() };
}

// ---------------------------------------------------------------------------------------------
// Sharing labelled players between saves and users.

export const CA_EXPORT_FORMAT = "fm-deal-model/ca-players";

export interface CaExportPlayer {
  name: string;
  club: string;
  position: string;
  column: string;
  attrs: Record<string, [number, number] | null>;
  weakFoot: number | null;
  ca: number;
  pa: number | null;
}

/** Every labelled player you read (not the built-in starting set unless asked), as a shareable file. */
export function exportCaPlayers(includeSeed = false) {
  const players: CaExportPlayer[] = listCaSamples()
    .filter((r) => r.real_ca !== null && isColumn(r.col) && (includeSeed || r.source !== "seed"))
    .map((r) => ({
      name: r.name,
      club: r.club,
      position: r.position,
      column: r.col,
      attrs: toSample(r).attrs,
      weakFoot: r.weak_foot,
      ca: r.real_ca as number,
      pa: r.real_pa,
    }));
  return { format: CA_EXPORT_FORMAT, version: 1, game: "FM27", exportedAt: new Date().toISOString(), players };
}

function validAttrs(a: unknown): a is Record<string, [number, number] | null> {
  if (!a || typeof a !== "object") return false;
  return Object.values(a as Record<string, unknown>).every(
    (v) => v === null || (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(x) && x >= 1 && x <= 20) && v[0] <= v[1]),
  );
}

/** Add players from an export file. Skips anyone already here (same name and club) and anything malformed. */
export function importCaPlayers(file: unknown) {
  const f = file as { format?: string; version?: number; players?: unknown[] };
  if (!f || f.format !== CA_EXPORT_FORMAT || !Array.isArray(f.players)) throw new Error("Not a CA players file from this app.");
  if (f.version !== 1) throw new Error(`Unsupported CA players file version ${f.version}.`);
  ensureSeeded();
  const have = new Set(listCaSamples().map((r) => `${nameKey(r.name)}|${nameKey(r.club)}`));
  let added = 0;
  let skipped = 0;
  let invalid = 0;
  for (const raw of f.players) {
    const p = raw as Partial<CaExportPlayer>;
    if (
      typeof p.name !== "string" ||
      !p.name.trim() ||
      typeof p.column !== "string" ||
      !isColumn(p.column) ||
      !validAttrs(p.attrs) ||
      !Number.isFinite(p.ca) ||
      (p.ca as number) < 1 ||
      (p.ca as number) > 200
    ) {
      invalid++;
      continue;
    }
    const key = `${nameKey(p.name)}|${nameKey(p.club ?? "")}`;
    if (have.has(key)) {
      skipped++;
      continue;
    }
    have.add(key);
    addCaSample({
      name: p.name.trim(),
      club: String(p.club ?? ""),
      position: String(p.position ?? ""),
      col: p.column,
      attrs: p.attrs,
      weakFoot: Number.isFinite(p.weakFoot) ? (p.weakFoot as number) : null,
      realCa: p.ca as number,
      realPa: Number.isFinite(p.pa) ? (p.pa as number) : null,
      source: "import",
    });
    added++;
  }
  if (added) refitCaModel();
  return { added, skipped, invalid, summary: caSummary() };
}

export interface CaColumnSummary {
  column: CaColumn;
  label: string;
  labelled: number;
  source: "prior" | "learned";
  error: number | null;
  toLearn: number; // labelled players still needed before this position's own weights are learned
  topWeights: { attr: string; share: number }[];
}

export function caSummary() {
  const model = getCaModel();
  const rows = listCaSamples();
  const labelled = rows.filter((r) => r.real_ca !== null);
  const columns: CaColumnSummary[] = CA_COLUMNS.map((c) => {
    const m = model.columns[c];
    const n = labelled.filter((r) => r.col === c).length;
    return {
      column: c,
      label: CA_COLUMN_LABEL[c],
      labelled: n,
      source: m.source,
      error: m.looRms === null ? null : Math.round(m.looRms * 10) / 10,
      toLearn: Math.max(0, MIN_TO_LEARN - n),
      topWeights: weightShares(m).slice(0, 6),
    };
  });
  return {
    fittedAt: model.fittedAt,
    total: rows.length,
    labelled: labelled.length,
    lines: model.lines,
    columns,
  };
}

/** Recent reads, newest first, for the CA page. */
export function caSamples(limit = 300) {
  return listCaSamples()
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      name: r.name,
      club: r.club,
      position: r.position,
      column: r.col,
      realCa: r.real_ca,
      realPa: r.real_pa,
      estimate: r.estimate,
      source: r.source,
      createdAt: r.created_at,
    }));
}
