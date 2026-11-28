import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import {
  AIProviderName,
  AISettings,
  CounterOffer,
  Assumptions,
  DEFAULT_MODEL,
  ModelConfig,
  BidOutcome,
  BidRecord,
  DEFAULT_ASSUMPTIONS,
  PlayerInput,
  normalisePlayer,
  TrialArm,
  TrialArmId,
  TrialRecord,
  DofBidRecord,
  ClauseTestRecord,
  ClauseOfferRecord,
  CounterOffer as ClauseCounter,
} from "./types";

import { dbPathFor, getActiveSave, SaveId, saveInfo, SAVES } from "./saves";

/** One open connection per save. Every query goes through the save that is active right now. */
const dbs = new Map<SaveId, Database.Database>();

/** DOF vs model head-to-head trials: one row per player, both arms as JSON. */
/**
 * Players whose attributes were read for the CA estimate. `real_ca` is filled in when you give
 * the real figure (editor or player database); those rows teach the model (lib/engine/caModel.ts).
 */
const CA_SAMPLES_TABLE = `
    CREATE TABLE IF NOT EXISTS ca_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      club TEXT NOT NULL DEFAULT '',
      position TEXT NOT NULL DEFAULT '',
      col TEXT NOT NULL,
      attrs TEXT NOT NULL,
      weak_foot REAL,
      real_ca INTEGER,
      real_pa INTEGER,
      estimate INTEGER,
      source TEXT NOT NULL DEFAULT 'screenshot',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`;

const TRIALS_TABLE = `
    CREATE TABLE IF NOT EXISTS trials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
      player_name TEXT NOT NULL,
      league TEXT NOT NULL DEFAULT '',
      model_snapshot TEXT NOT NULL DEFAULT '{}',
      dof TEXT NOT NULL DEFAULT '{}',
      model TEXT NOT NULL DEFAULT '{}',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`;

/**
 * The DOF's suggested bid and the club's answer, one row per player. Kept in its own table so it never
 * reaches the bid log, calibration or Insights: the DOF test page is the only thing that reads it.
 */
const DOF_BIDS_TABLE = `
    CREATE TABLE IF NOT EXISTS dof_bids (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id INTEGER UNIQUE REFERENCES players(id) ON DELETE SET NULL,
      player_name TEXT NOT NULL,
      league TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`;

/**
 * Release clause test (La Liga): one row per player slot, plus every offer sent on that player.
 * Own tables, so none of it reaches the bid log or calibration.
 */
const CLAUSE_TEST_TABLES = `
    CREATE TABLE IF NOT EXISTS clause_tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot INTEGER NOT NULL,
      club TEXT NOT NULL DEFAULT '',
      position TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      player_name TEXT NOT NULL DEFAULT '',
      value_text TEXT NOT NULL DEFAULT '',
      clause REAL,
      clause_type TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS clause_offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER NOT NULL REFERENCES clause_tests(id) ON DELETE CASCADE,
      step TEXT NOT NULL,
      upfront REAL NOT NULL DEFAULT 0,
      instalments REAL NOT NULL DEFAULT 0,
      addons REAL NOT NULL DEFAULT 0,
      answer TEXT NOT NULL CHECK (answer IN ('accepted','countered','rejected')),
      counter TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`;

export function getDb(): Database.Database {
  const save = getActiveSave();
  const open = dbs.get(save);
  if (open) return open;
  const dbPath = dbPathFor(save);
  const fresh = !fs.existsSync(dbPath);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      league TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS bids (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
      player_name TEXT NOT NULL,
      league TEXT NOT NULL DEFAULT '',
      raw_asking REAL NOT NULL,
      upfront REAL NOT NULL DEFAULT 0,
      instalments REAL NOT NULL DEFAULT 0,
      addons REAL NOT NULL DEFAULT 0,
      sell_on_pct REAL NOT NULL DEFAULT 0,
      perceived REAL NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('accepted','rejected','countered','considering')),
      counter_amount REAL,
      notes TEXT NOT NULL DEFAULT '',
      counter_perceived REAL,
      counter_detail TEXT,
      tier TEXT NOT NULL DEFAULT 'custom',
      snapshot TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    ${TRIALS_TABLE}
    ${CA_SAMPLES_TABLE}
    ${DOF_BIDS_TABLE}
    ${CLAUSE_TEST_TABLES}
  `);
  migrateBidOutcomes(db);
  addCounterColumns(db);
  addTestColumn(db);
  dbs.set(save, db);
  if (fresh) copyAISettings(save, db);
  return db;
}

/** A brand-new save starts with the AI provider and model already chosen for the other one. */
function copyAISettings(into: SaveId, db: Database.Database) {
  const other = into === "mens" ? "women" : "mens";
  const otherPath = dbPathFor(other);
  if (!fs.existsSync(otherPath)) return;
  try {
    const src = new Database(otherPath, { readonly: true });
    const row = src.prepare("SELECT value FROM settings WHERE key = 'ai'").get() as { value: string } | undefined;
    src.close();
    if (row) db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('ai', ?)").run(row.value);
  } catch {
    // Nothing copied – the new save just uses the env defaults.
  }
}

/** Bids made as part of the DOF vs model test are flagged, so they never tune the real save and vice versa. */
function addTestColumn(d: Database.Database) {
  const cols = new Set((d.prepare("PRAGMA table_info(bids)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("test")) d.exec("ALTER TABLE bids ADD COLUMN test INTEGER NOT NULL DEFAULT 0");
}

/** Older databases have no columns for a counter's breakdown. */
function addCounterColumns(d: Database.Database) {
  const cols = new Set((d.prepare("PRAGMA table_info(bids)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("counter_perceived")) d.exec("ALTER TABLE bids ADD COLUMN counter_perceived REAL");
  if (!cols.has("counter_detail")) d.exec("ALTER TABLE bids ADD COLUMN counter_detail TEXT");
  // 1 when you took their counter as it stood. The outcome stays 'countered' so calibration still reads it as their price.
  if (!cols.has("counter_accepted")) d.exec("ALTER TABLE bids ADD COLUMN counter_accepted INTEGER NOT NULL DEFAULT 0");
}

/**
 * Older databases only allow accepted/rejected/countered. SQLite can't change a CHECK
 * rule in place, so copy the bids into a table with the new rule and swap it in.
 */
function migrateBidOutcomes(d: Database.Database) {
  const row = d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bids'").get() as
    | { sql: string }
    | undefined;
  if (!row || row.sql.includes("'considering'")) return;
  const newSql = row.sql
    .replace(/CREATE TABLE\s+(IF NOT EXISTS\s+)?"?bids"?/i, "CREATE TABLE bids_new")
    .replace("'countered')", "'countered','considering')");
  d.transaction(() => {
    d.exec(newSql);
    d.exec("INSERT INTO bids_new SELECT * FROM bids");
    d.exec("DROP TABLE bids");
    d.exec("ALTER TABLE bids_new RENAME TO bids");
  })();
}

// ---------- settings ----------

function getSetting<T>(key: string, fallback: T): T {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  if (!row) return fallback;
  try {
    return { ...fallback, ...JSON.parse(row.value) };
  } catch {
    return fallback;
  }
}

function setSetting(key: string, value: unknown) {
  getDb()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, JSON.stringify(value));
}

export function getAISettings(): AISettings {
  const envProvider = (process.env.AI_PROVIDER as AISettings["provider"]) || "none";
  const fallback: AISettings = {
    provider: envProvider,
    model:
      envProvider === "anthropic"
        ? process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5"
        : process.env.OPENAI_COMPAT_MODEL || "qwen2.5vl",
    baseUrl: process.env.OPENAI_COMPAT_BASE_URL || "http://localhost:11434/v1",
  };
  const stored = getSetting("ai", fallback);
  // A model saved under a different provider (e.g. an Ollama name after switching to Anthropic) can't be used –
  // use what was last saved for this provider, else the env/default model.
  const remembered = stored.perProvider?.[stored.provider as AIProviderName];
  if (stored.provider === "anthropic" && !/^claude/i.test(stored.model || "")) {
    stored.model = remembered && /^claude/i.test(remembered.model) ? remembered.model : process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
  }
  if (stored.provider === "openai-compatible" && /^claude/i.test(stored.model || "")) {
    stored.model = remembered && !/^claude/i.test(remembered.model) ? remembered.model : process.env.OPENAI_COMPAT_MODEL || "qwen2.5vl";
    if (remembered?.baseUrl) stored.baseUrl = remembered.baseUrl;
  }
  return stored;
}

export function saveAISettings(s: AISettings) {
  const prev = getSetting<AISettings>("ai", { provider: "none", model: "", baseUrl: "" });
  const perProvider = { ...(prev.perProvider || {}), ...(s.perProvider || {}) };
  // Only remember a model that belongs to the provider, so a stale name can't overwrite the good one.
  const fits = s.provider === "anthropic" ? /^claude/i.test(s.model) : !/^claude/i.test(s.model);
  if (s.provider !== "none" && s.model && fits) perProvider[s.provider] = { model: s.model, baseUrl: s.baseUrl };
  setSetting("ai", { provider: s.provider, model: s.model, baseUrl: s.baseUrl, perProvider });
}

/** Defaults differ per save: a men's season has far more games than a women's. */
export function defaultAssumptions(): Assumptions {
  const save = getActiveSave();
  return {
    ...DEFAULT_ASSUMPTIONS,
    leagueGamesPerSeason: saveInfo(save).leagueGamesPerSeason,
    // The CA-based sell-on figures were measured in the men's save; the women's market is priced
    // on a different scale, so it keeps the value-based sell-on until it has its own measurements.
    sellOnMode: save === "mens" ? "ca" : "value",
  };
}

export function getAssumptions(): Assumptions {
  // Merge over the defaults so a save stored before a field existed still gets its per-save value.
  const stored = getSetting<Partial<Assumptions> & { gamesPerSeason?: number }>("assumptions", {});
  const { gamesPerSeason: _old, ...rest } = stored;
  return { ...defaultAssumptions(), ...rest };
}

export function saveAssumptions(a: Assumptions) {
  setSetting("assumptions", a);
}

export function getModelConfig(): ModelConfig {
  const stored = getSetting<Partial<ModelConfig>>("model", {});
  return {
    ...DEFAULT_MODEL,
    ...stored,
    squadStatus: { ...DEFAULT_MODEL.squadStatus, ...(stored.squadStatus || {}) },
    finances: { ...DEFAULT_MODEL.finances, ...(stored.finances || {}) },
    contract: stored.contract && stored.contract.length ? stored.contract : DEFAULT_MODEL.contract,
  };
}

export function saveModelConfig(m: ModelConfig) {
  setSetting("model", m);
}

// ---------- players ----------

export interface PlayerRow {
  id: number;
  name: string;
  league: string;
  data: PlayerInput;
  created_at: string;
  updated_at: string;
}

function toPlayerRow(r: { id: number; name: string; league: string; data: string; created_at: string; updated_at: string }): PlayerRow {
  return { ...r, data: normalisePlayer(JSON.parse(r.data)) };
}

export function listPlayers(): PlayerRow[] {
  const rows = getDb().prepare("SELECT * FROM players ORDER BY updated_at DESC").all() as Parameters<typeof toPlayerRow>[0][];
  return rows.map(toPlayerRow);
}

export function getPlayer(id: number): PlayerRow | null {
  const r = getDb().prepare("SELECT * FROM players WHERE id = ?").get(id) as Parameters<typeof toPlayerRow>[0] | undefined;
  return r ? toPlayerRow(r) : null;
}

export function savePlayer(p: PlayerInput, id?: number): number {
  const d = getDb();
  if (id) {
    d.prepare("UPDATE players SET name = ?, league = ?, data = ?, updated_at = datetime('now') WHERE id = ?").run(
      p.name || "Unnamed",
      p.league,
      JSON.stringify(p),
      id,
    );
    return id;
  }
  const res = d
    .prepare("INSERT INTO players (name, league, data) VALUES (?, ?, ?)")
    .run(p.name || "Unnamed", p.league, JSON.stringify(p));
  return Number(res.lastInsertRowid);
}

export function deletePlayer(id: number) {
  getDb().prepare("DELETE FROM players WHERE id = ?").run(id);
}

// ---------- bids ----------

export interface NewBid {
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
  counter_amount: number | null;
  notes: string;
  tier: string;
  snapshot: string;
  /** Part of the DOF vs model test. Test bids and real bids never calibrate each other. */
  test?: boolean;
  counter_perceived?: number | null;
  counter_detail?: string | null;
}

export function addBid(b: NewBid): number {
  const res = getDb()
    .prepare(
      `INSERT INTO bids (player_id, player_name, league, raw_asking, upfront, instalments, addons, sell_on_pct, perceived, outcome, counter_amount, notes, tier, snapshot, test)
       VALUES (@player_id, @player_name, @league, @raw_asking, @upfront, @instalments, @addons, @sell_on_pct, @perceived, @outcome, @counter_amount, @notes, @tier, @snapshot, @test)`,
    )
    .run({ ...b, test: b.test ? 1 : 0 });
  return Number(res.lastInsertRowid);
}

/** "real" (the default) leaves the DOF test's bids out; "test" is only those; "all" is everything. */
export type BidScope = "real" | "test" | "all";

export function listBids(playerId?: number, scope: BidScope = "real"): BidRecord[] {
  const d = getDb();
  const where: string[] = [];
  const args: number[] = [];
  if (playerId) {
    where.push("player_id = ?");
    args.push(playerId);
  }
  if (scope !== "all") where.push(`test = ${scope === "test" ? 1 : 0}`);
  const sql = `SELECT * FROM bids ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC, id DESC`;
  return d.prepare(sql).all(...args) as BidRecord[];
}

export function setBidTest(id: number, test: boolean) {
  getDb().prepare("UPDATE bids SET test = ? WHERE id = ?").run(test ? 1 : 0, id);
}

/** Rewrite a bid's money, answer and snapshot in place: the test page edits its logged bids rather than adding more. */
export function rewriteBid(id: number, b: NewBid) {
  getDb()
    .prepare(
      `UPDATE bids SET player_id = @player_id, player_name = @player_name, league = @league, raw_asking = @raw_asking, upfront = @upfront,
         instalments = @instalments, addons = @addons, sell_on_pct = @sell_on_pct, perceived = @perceived, outcome = @outcome,
         counter_amount = @counter_amount, notes = @notes, tier = @tier, snapshot = @snapshot, test = @test,
         counter_perceived = @counter_perceived, counter_detail = @counter_detail
       WHERE id = @id`,
    )
    .run({ ...b, id, test: b.test ? 1 : 0, counter_perceived: b.counter_perceived ?? null, counter_detail: b.counter_detail ?? null });
}

export function getBid(id: number): BidRecord | undefined {
  return getDb().prepare("SELECT * FROM bids WHERE id = ?").get(id) as BidRecord | undefined;
}

export function updateBidOutcome(id: number, outcome: BidOutcome, counterAmount: number | null) {
  const countered = outcome === "countered";
  getDb()
    .prepare(
      `UPDATE bids SET outcome = ?, counter_amount = ?,
         counter_perceived = CASE WHEN ? THEN counter_perceived ELSE NULL END,
         counter_detail = CASE WHEN ? THEN counter_detail ELSE NULL END
       WHERE id = ?`,
    )
    .run(outcome, countered ? counterAmount : null, countered ? 1 : 0, countered ? 1 : 0, id);
}

/** Record the club's counter with its full breakdown. Marks the bid as countered. */
export function saveCounter(id: number, counter: CounterOffer, headline: number, perceived: number, accepted = false) {
  getDb()
    .prepare(
      "UPDATE bids SET outcome = 'countered', counter_amount = ?, counter_perceived = ?, counter_detail = ?, counter_accepted = ? WHERE id = ?",
    )
    .run(headline, perceived, JSON.stringify(counter), accepted ? 1 : 0, id);
}

export function deleteBid(id: number) {
  getDb().prepare("DELETE FROM bids WHERE id = ?").run(id);
}

// ---------- trials (DOF vs model) ----------

export interface NewTrial {
  player_id: number | null;
  player_name: string;
  league: string;
  model_snapshot: string;
}

export function addTrial(t: NewTrial): number {
  const res = getDb()
    .prepare("INSERT INTO trials (player_id, player_name, league, model_snapshot) VALUES (@player_id, @player_name, @league, @model_snapshot)")
    .run(t);
  return Number(res.lastInsertRowid);
}

export function listTrials(): TrialRecord[] {
  return getDb().prepare("SELECT * FROM trials ORDER BY created_at DESC, id DESC").all() as TrialRecord[];
}

export function getTrial(id: number): TrialRecord | undefined {
  return getDb().prepare("SELECT * FROM trials WHERE id = ?").get(id) as TrialRecord | undefined;
}

export function updateTrialArm(id: number, arm: TrialArmId, data: TrialArm) {
  const col = arm === "dof" ? "dof" : "model";
  getDb().prepare(`UPDATE trials SET ${col} = ? WHERE id = ?`).run(JSON.stringify(data), id);
}

export function updateTrialNotes(id: number, notes: string) {
  getDb().prepare("UPDATE trials SET notes = ? WHERE id = ?").run(notes, id);
}

/** Removes the pair and the test bid it logged for the model arm, if any. */
export function deleteTrial(id: number) {
  const t = getTrial(id);
  if (t) {
    try {
      const bidId = (JSON.parse(t.model) as { bidId?: number }).bidId;
      if (bidId) deleteBid(bidId);
    } catch {
      // nothing linked
    }
  }
  getDb().prepare("DELETE FROM trials WHERE id = ?").run(id);
}

/**
 * Every save's trials, for the combined numbers. The other save's file is opened read-only,
 * so looking at the totals never creates or migrates a database.
 */
export function listTrialsAcrossSaves(): { save: SaveId; label: string; currency: string; trials: TrialRecord[] }[] {
  const active = getActiveSave();
  return SAVES.map((s) => {
    if (s.id === active) return { save: s.id, label: s.label, currency: getAssumptions().currency, trials: listTrials() };
    const file = dbPathFor(s.id);
    if (!fs.existsSync(file)) return { save: s.id, label: s.label, currency: "£", trials: [] };
    try {
      const other = new Database(file, { readonly: true });
      const hasTable = other.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'trials'").get();
      const trials = hasTable ? (other.prepare("SELECT * FROM trials ORDER BY created_at DESC, id DESC").all() as TrialRecord[]) : [];
      const row = other.prepare("SELECT value FROM settings WHERE key = 'assumptions'").get() as { value: string } | undefined;
      other.close();
      let currency = "£";
      try {
        currency = (row && JSON.parse(row.value).currency) || "£";
      } catch {
        // keep the default
      }
      return { save: s.id, label: s.label, currency, trials };
    } catch {
      return { save: s.id, label: s.label, currency: "£", trials: [] };
    }
  });
}

// ---------- CA samples (attributes + real CA, for the learning CA estimate; see lib/caService.ts) ----------

export interface CaSampleRecord {
  id: number;
  name: string;
  club: string;
  position: string;
  col: string;
  attrs: string; // JSON: { attribute: [low, high] | null }
  weak_foot: number | null;
  real_ca: number | null;
  real_pa: number | null;
  estimate: number | null;
  source: string;
  created_at: string;
  updated_at: string;
}

export function addCaSample(s: {
  name: string;
  club: string;
  position: string;
  col: string;
  attrs: Record<string, [number, number] | null>;
  weakFoot: number | null;
  realCa?: number | null;
  realPa?: number | null;
  estimate?: number | null;
  source?: string;
}): number {
  const r = getDb()
    .prepare(
      `INSERT INTO ca_samples (name, club, position, col, attrs, weak_foot, real_ca, real_pa, estimate, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      s.name,
      s.club,
      s.position,
      s.col,
      JSON.stringify(s.attrs),
      s.weakFoot,
      s.realCa ?? null,
      s.realPa ?? null,
      s.estimate ?? null,
      s.source ?? "screenshot",
    );
  return Number(r.lastInsertRowid);
}

export function listCaSamples(): CaSampleRecord[] {
  return getDb().prepare("SELECT * FROM ca_samples ORDER BY id DESC").all() as CaSampleRecord[];
}

export function getCaSample(id: number): CaSampleRecord | undefined {
  return getDb().prepare("SELECT * FROM ca_samples WHERE id = ?").get(id) as CaSampleRecord | undefined;
}

export function countCaSamples(): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM ca_samples").get() as { n: number }).n;
}

export function setCaSampleLabel(id: number, realCa: number | null, realPa: number | null) {
  getDb()
    .prepare("UPDATE ca_samples SET real_ca = ?, real_pa = COALESCE(?, real_pa), updated_at = datetime('now') WHERE id = ?")
    .run(realCa, realPa, id);
}

export function setCaSampleEstimate(id: number, estimate: number | null) {
  getDb().prepare("UPDATE ca_samples SET estimate = ? WHERE id = ?").run(estimate, id);
}

export function deleteCaSample(id: number) {
  getDb().prepare("DELETE FROM ca_samples WHERE id = ?").run(id);
}

export function getStoredCaModel<T>(): T | null {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'caModel'").get() as { value: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export function saveCaModel(model: unknown) {
  setSetting("caModel", model);
}

/** Newest batch of the starting set (lib/engine/caSeed.json) this save has taken in. */
/** A setting stored as-is (getSetting merges into an object, which breaks numbers and arrays). */
function getPlainSetting(key: string): unknown {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  if (!row) return undefined;
  try {
    return JSON.parse(row.value);
  } catch {
    return undefined;
  }
}

export function getCaSeedBatch(): number {
  const v = getPlainSetting("caSeedBatch");
  return typeof v === "number" ? v : 1;
}

export function setCaSeedBatch(batch: number) {
  setSetting("caSeedBatch", batch);
}

/** Blind tests of the CA estimate (lib/caService.ts), newest last. */
export function getCaTests<T>(): T[] {
  const v = getPlainSetting("caTests");
  return Array.isArray(v) ? (v as T[]) : [];
}

export function saveCaTests(tests: unknown[]) {
  setSetting("caTests", tests);
}

// ---------- DOF bids (DOF test, own table) ----------

export function listDofBids(): DofBidRecord[] {
  return getDb().prepare("SELECT * FROM dof_bids ORDER BY updated_at DESC, id DESC").all() as DofBidRecord[];
}

export function getDofBidForPlayer(playerId: number): DofBidRecord | undefined {
  return getDb().prepare("SELECT * FROM dof_bids WHERE player_id = ?").get(playerId) as DofBidRecord | undefined;
}

/** One DOF bid per player: a second save for the same player replaces the first. */
export function saveDofBid(b: { player_id: number; player_name: string; league: string; data: TrialArm }): number {
  const d = getDb();
  d.prepare(
    `INSERT INTO dof_bids (player_id, player_name, league, data) VALUES (@player_id, @player_name, @league, @data)
     ON CONFLICT(player_id) DO UPDATE SET player_name = excluded.player_name, league = excluded.league, data = excluded.data, updated_at = datetime('now')`,
  ).run({ ...b, data: JSON.stringify(b.data) });
  return (d.prepare("SELECT id FROM dof_bids WHERE player_id = ?").get(b.player_id) as { id: number }).id;
}

export function deleteDofBid(id: number) {
  getDb().prepare("DELETE FROM dof_bids WHERE id = ?").run(id);
}

export interface DofTestSave {
  save: SaveId;
  label: string;
  currency: string;
  dofBids: DofBidRecord[];
  /** Real bids only: the model's side is what the system actually bid. */
  bids: BidRecord[];
}

/**
 * Every save's DOF bids and real bid log, for the comparison across saves. The other save's file is
 * opened read-only, so looking at the totals never creates or migrates a database.
 */
export function listDofTestAcrossSaves(): DofTestSave[] {
  const active = getActiveSave();
  return SAVES.map((s) => {
    const empty: DofTestSave = { save: s.id, label: s.label, currency: "£", dofBids: [], bids: [] };
    if (s.id === active) return { ...empty, currency: getAssumptions().currency, dofBids: listDofBids(), bids: listBids() };
    const file = dbPathFor(s.id);
    if (!fs.existsSync(file)) return empty;
    try {
      const other = new Database(file, { readonly: true });
      const has = (t: string) => !!other.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
      const dofBids = has("dof_bids") ? (other.prepare("SELECT * FROM dof_bids ORDER BY updated_at DESC, id DESC").all() as DofBidRecord[]) : [];
      const testCol = has("bids") && (other.prepare("PRAGMA table_info(bids)").all() as { name: string }[]).some((c) => c.name === "test");
      const bids = has("bids") ? (other.prepare(`SELECT * FROM bids ${testCol ? "WHERE test = 0" : ""} ORDER BY created_at DESC, id DESC`).all() as BidRecord[]) : [];
      const row = other.prepare("SELECT value FROM settings WHERE key = 'assumptions'").get() as { value: string } | undefined;
      other.close();
      let currency = "£";
      try {
        currency = (row && JSON.parse(row.value).currency) || "£";
      } catch {
        // keep the default
      }
      return { ...empty, currency, dofBids, bids };
    } catch {
      return empty;
    }
  });
}

// ---------- release clause test (own tables) ----------

export function listClauseTests(): ClauseTestRecord[] {
  return getDb().prepare("SELECT * FROM clause_tests ORDER BY slot, id").all() as ClauseTestRecord[];
}

export function listClauseOffers(): ClauseOfferRecord[] {
  return getDb().prepare("SELECT * FROM clause_offers ORDER BY created_at, id").all() as ClauseOfferRecord[];
}

export function addClauseTest(t: { slot: number; position: string; status: string }): number {
  const r = getDb().prepare("INSERT INTO clause_tests (slot, position, status) VALUES (@slot, @position, @status)").run(t);
  return Number(r.lastInsertRowid);
}

const CLAUSE_TEST_FIELDS = ["club", "position", "status", "player_name", "value_text", "clause", "clause_type", "notes"] as const;
export type ClauseTestField = (typeof CLAUSE_TEST_FIELDS)[number];

export function updateClauseTest(id: number, fields: Partial<Record<ClauseTestField, string | number | null>>) {
  const keys = CLAUSE_TEST_FIELDS.filter((k) => k in fields);
  if (!keys.length) return;
  getDb()
    .prepare(`UPDATE clause_tests SET ${keys.map((k) => `${k} = @${k}`).join(", ")} WHERE id = @id`)
    .run({ ...Object.fromEntries(keys.map((k) => [k, fields[k] ?? null])), id });
}

export function deleteClauseTest(id: number) {
  const d = getDb();
  d.transaction(() => {
    d.prepare("DELETE FROM clause_offers WHERE test_id = ?").run(id);
    d.prepare("DELETE FROM clause_tests WHERE id = ?").run(id);
  })();
}

export interface NewClauseOffer {
  test_id: number;
  step: string;
  upfront: number;
  instalments: number;
  addons: number;
  answer: "accepted" | "countered" | "rejected";
  counter: ClauseCounter | null;
  notes: string;
}

export function saveClauseOffer(o: NewClauseOffer, id?: number): number {
  const row = { ...o, counter: o.counter ? JSON.stringify(o.counter) : null };
  const d = getDb();
  if (id) {
    d.prepare(
      "UPDATE clause_offers SET step = @step, upfront = @upfront, instalments = @instalments, addons = @addons, answer = @answer, counter = @counter, notes = @notes WHERE id = @id",
    ).run({ ...row, id });
    return id;
  }
  const r = d
    .prepare(
      "INSERT INTO clause_offers (test_id, step, upfront, instalments, addons, answer, counter, notes) VALUES (@test_id, @step, @upfront, @instalments, @addons, @answer, @counter, @notes)",
    )
    .run(row);
  return Number(r.lastInsertRowid);
}

export function deleteClauseOffer(id: number) {
  getDb().prepare("DELETE FROM clause_offers WHERE id = ?").run(id);
}
