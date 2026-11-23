import seed from "./engine/caSeed.json";
import {
  CA_COLUMNS,
  CA_COLUMN_LABEL,
  CaColumn,
  CaEstimate,
  CaModel,
  CaSample,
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
  getStoredCaModel,
  listCaSamples,
  saveCaModel,
  setCaSampleEstimate,
  setCaSampleLabel,
} from "./db";
import type { AttributeRead, CaListEntry } from "./ai/ca";

/**
 * The learning CA estimate: every player whose attributes are read is kept, and every real CA
 * you give (editor, player database) refits the per-position weights. Starts from the 2026-11-23
 * set of 125 labelled FM27 players so it is useful from the first read.
 */

interface SeedRow {
  name: string;
  club: string;
  position: string;
  column: CaColumn;
  attrs: Record<string, [number, number] | null>;
  ca: number;
  pa: number | null;
}

function ensureSeeded() {
  if (countCaSamples() > 0) return;
  for (const r of seed as unknown as SeedRow[]) {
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
  ensureSeeded();
  const stored = getStoredCaModel<CaModel>();
  return stored && stored.version === 1 && stored.columns ? stored : refitCaModel();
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

/** Give a player's real CA; the model refits straight away. */
export function labelSample(id: number, realCa: number | null, realPa: number | null = null) {
  if (!getCaSample(id)) throw new Error("No such CA sample.");
  if (realCa !== null && (!Number.isFinite(realCa) || realCa < 1 || realCa > 200)) throw new Error("CA must be 1–200.");
  setCaSampleLabel(id, realCa, realPa);
  refitCaModel();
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
export function labelFromList(entries: CaListEntry[]) {
  const rows = listCaSamples().filter((r) => r.source !== "seed");
  const matched: { name: string; ca: number; sampleId: number; previous: number | null }[] = [];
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
    matched.push({ name: target.name, ca: e.ca, sampleId: target.id, previous: target.estimate });
    setCaSampleLabel(target.id, e.ca, e.pa);
  }
  if (matched.length) refitCaModel();
  return { matched, unmatched, summary: caSummary() };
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
