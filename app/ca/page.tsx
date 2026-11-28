"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import SteamPicker from "@/components/SteamPicker";

/**
 * The learning CA estimate: how good it is per position, a way to read profiles and label them
 * from player-database screenshots in bulk, and every read with its estimate and real CA.
 */

interface ColumnSummary {
  column: string;
  label: string;
  labelled: number;
  source: "prior" | "learned";
  error: number | null;
  toLearn: number;
  topWeights: { attr: string; share: number }[];
}

interface Summary {
  fittedAt: string;
  total: number;
  labelled: number;
  lines: Record<"GK" | "OUT", { a: number; b: number; n: number; looRms: number | null }>;
  columns: ColumnSummary[];
}

interface SampleRow {
  id: number;
  name: string;
  club: string;
  position: string;
  column: string;
  realCa: number | null;
  realPa: number | null;
  estimate: number | null;
  source: string;
  createdAt: string;
}

interface TestSummary {
  id: string;
  at: string;
  kind: "list" | "manual";
  n: number;
  typical: number | null;
  bias: number | null;
  inside: number;
  byColumn: { column: string; label: string; n: number; bias: number; typical: number }[];
  worst: { name: string; column: string; estimate: number; ca: number; miss: number }[];
}

const signed = (x: number) => `${x > 0 ? "+" : ""}${x}`;

/** One blind test: how far the estimates were from the real CA the database then showed. */
function TestReport({ t }: { t: TestSummary }) {
  return (
    <div>
      <p style={{ margin: "0 0 8px" }}>
        <strong>
          {t.n} player{t.n === 1 ? "" : "s"}: typically off by ±{t.typical}, bias {signed(t.bias ?? 0)}
        </strong>
        <span className="muted"> · {t.inside} of {t.n} inside their own ±</span>
      </p>
      <div className="grid cols-2">
        <table>
          <thead>
            <tr>
              <th>Position</th>
              <th className="num">Players</th>
              <th className="num">Typically off by</th>
              <th className="num">Bias</th>
            </tr>
          </thead>
          <tbody>
            {t.byColumn.map((c) => (
              <tr key={c.column}>
                <td>{c.label}</td>
                <td className="num">{c.n}</td>
                <td className="num">±{c.typical}</td>
                <td className="num">{signed(c.bias)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table>
          <thead>
            <tr>
              <th>Biggest misses</th>
              <th className="num">Estimate</th>
              <th className="num">Real</th>
              <th className="num">Off by</th>
            </tr>
          </thead>
          <tbody>
            {t.worst.map((w) => (
              <tr key={w.name}>
                <td>
                  {w.name} <span className="muted small">({w.column})</span>
                </td>
                <td className="num">{w.estimate}</td>
                <td className="num">{w.ca}</td>
                <td className="num">{signed(w.miss)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CaPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [samples, setSamples] = useState<SampleRow[]>([]);
  const [tests, setTests] = useState<TestSummary[]>([]);
  const [latest, setLatest] = useState<TestSummary | null>(null);
  const [openTest, setOpenTest] = useState<string | null>(null);
  const [withSeed, setWithSeed] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [showSeed, setShowSeed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/ca", { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) return setError(d.error);
    setSummary(d.summary);
    setSamples(d.samples);
    setTests(d.tests ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const note = (s: string) => setLog((l) => [s, ...l].slice(0, 40));

  /** One request per screenshot: a profile is one player, a database screenshot is one list. */
  async function upload(action: "attributes" | "list", files: File[]) {
    setError("");
    // Every list screenshot in one go adds up to a single blind test.
    const run = `list-${Date.now()}`;
    if (action === "list") setLatest(null);
    for (let i = 0; i < files.length; i++) {
      setBusy(`${action === "list" ? "Reading database list" : "Reading profile"} ${i + 1} of ${files.length}…`);
      const fd = new FormData();
      fd.append("action", action);
      fd.append("files", files[i]);
      if (action === "list") fd.append("run", run);
      try {
        const r = await fetch("/api/ca", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        if (action === "attributes") {
          const who = d.read?.name || files[i].name;
          note(
            d.estimate
              ? `${who}: CA ≈ ${d.estimate.ca} ±${d.estimate.error}${d.estimate.filled?.length ? ` (hidden, filled: ${d.estimate.filled.join(", ")})` : ""}`
              : `${who}: no estimate, too many hidden (${(d.missing || []).slice(0, 3).join(", ")}…)`,
          );
        } else {
          if (d.test) setLatest(d.test);
          note(`List ${files[i].name}: ${d.matched.length} labelled${d.unmatched.length ? `, ${d.unmatched.length} not found (${d.unmatched.slice(0, 4).join(", ")}${d.unmatched.length > 4 ? "…" : ""})` : ""}`);
          for (const m of d.matched as { name: string; ca: number; previous: number | null }[])
            note(`   ${m.name}: real ${m.ca}${m.previous !== null ? `, estimate was ${m.previous} (${m.previous - m.ca >= 0 ? "+" : ""}${m.previous - m.ca})` : ""}`);
        }
      } catch (e) {
        note(`${files[i].name}: ${(e as Error).message}`);
      }
    }
    setBusy("");
    load();
  }

  async function post(body: object) {
    const r = await fetch("/api/ca", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) setError(d.error);
    load();
    return r.ok ? d : null;
  }

  async function importFile(f: File | undefined) {
    if (!f) return;
    setError("");
    let file: unknown;
    try {
      file = JSON.parse(await f.text());
    } catch {
      return setError(`${f.name} isn't a JSON file.`);
    }
    const d = await post({ action: "import", file });
    if (d) note(`Imported ${f.name}: ${d.added} added, ${d.skipped} already here${d.invalid ? `, ${d.invalid} unreadable` : ""}.`);
  }

  const rows = samples.filter((s) => showSeed || s.source !== "seed");
  const errs = rows.filter((s) => s.realCa !== null && s.estimate !== null).map((s) => (s.estimate as number) - (s.realCa as number));
  const rms = errs.length ? Math.sqrt(errs.reduce((a, x) => a + x * x, 0) / errs.length) : null;

  return (
    <div>
      <h1>CA model</h1>
      <p className="muted">
        Estimates current ability from a player&apos;s attributes: a weighted average of the attributes that matter for his position,
        then a straight line. It starts from a published weight table (probably FM24&apos;s) and 287 FM27 players (51 of them women) measured on
        2026-11-23 and 25 (CA 85–186; women follow the same formula), and learns FM27&apos;s own weights for each position from every real CA you give it. Every profile you read on the
        Evaluate page is kept here; enter its real CA there, or label many at once below from a player-database screenshot with the
        CA column showing.
      </p>
      {error && <div className="err-box">{error}</div>}

      <div className="panel">
        <div className="row" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>Accuracy by position</h2>
          <span className="spacer" />
          {summary && (
            <span className="muted small">
              {summary.labelled} labelled of {summary.total} read · refitted {summary.fittedAt ? new Date(summary.fittedAt).toLocaleString() : "–"}
            </span>
          )}
          <button onClick={() => post({ action: "refit" })}>Refit</button>
        </div>
        {summary && (
          <table>
            <thead>
              <tr>
                <th>Position</th>
                <th className="num">Labelled</th>
                <th>Weights</th>
                <th className="num">Typical error</th>
                <th>Biggest weights</th>
              </tr>
            </thead>
            <tbody>
              {summary.columns.map((c) => (
                <tr key={c.column}>
                  <td>{c.label}</td>
                  <td className="num">{c.labelled}</td>
                  <td>
                    {c.source === "learned" ? (
                      <span className="pill accepted">learned</span>
                    ) : (
                      <span className="pill" title="Using the weight table until this position has enough labelled players">
                        table{c.toLearn ? ` · ${c.toLearn} more to learn` : ""}
                      </span>
                    )}
                  </td>
                  <td className="num">{c.error !== null ? `±${c.error}` : "–"}</td>
                  <td className="small">
                    <button className="pill-btn pill" onClick={() => setOpen(open === c.column ? null : c.column)}>
                      {open === c.column ? "hide" : "show"}
                    </button>{" "}
                    {open === c.column
                      ? c.topWeights.map((w) => `${w.attr} ${w.share}%`).join(" · ")
                      : c.topWeights.slice(0, 3).map((w) => w.attr).join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted small" style={{ marginTop: 8 }}>
          Typical error is leave-one-out: each labelled player predicted by a model fitted without him. A position switches from the
          table to its own learned weights once it has 10 labelled players, and only if that predicts better.
        </p>
      </div>

      <div className="grid cols-2">
        <div className="panel">
          <h2>Read profiles</h2>
          <p className="muted small">One player per screenshot: the Overview page with the attribute grid. Adds them to the list below with an estimate.</p>
          <div className="row">
            <input type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => upload("attributes", Array.from(e.target.files || []))} />
            <SteamPicker multiple onPick={(files) => upload("attributes", files)} />
          </div>
        </div>
        <div className="panel">
          <h2>Label from the player database</h2>
          <p className="muted small">
            Screenshots of the player database / search with the CA column (in-game editor enabled). Matches players already read by name
            and refits.
          </p>
          <div className="row">
            <input type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => upload("list", Array.from(e.target.files || []))} />
            <SteamPicker multiple onPick={(files) => upload("list", files)} />
          </div>
        </div>
      </div>

      {latest && !busy && (
        <div className="panel">
          <h2>This blind test</h2>
          <TestReport t={latest} />
          <p className="muted small" style={{ marginTop: 8 }}>
            Each player&apos;s estimate was made before the model knew his CA, so this is how well it really predicts. The model has
            now learned from them too.
          </p>
        </div>
      )}

      {(busy || log.length > 0) && (
        <div className="panel">
          {busy && <p className="status">{busy}</p>}
          <pre className="small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{log.join("\n")}</pre>
        </div>
      )}

      <div className="panel">
        <h2>Blind tests</h2>
        <p className="muted small">
          The way to grow your own estimator: read a batch of profiles (any players in your database, the better scouted the better), then
          label them from a database screenshot with the CA column. Every player labelled that way is a test the model hadn&apos;t seen,
          and then a lesson. Pick players across the CA range: a list sorted by CA from the bottom of a filter gives you lots of the same
          number.
        </p>
        {tests.length ? (
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>How</th>
                <th className="num">Players</th>
                <th className="num">Typically off by</th>
                <th className="num">Bias</th>
                <th className="num">Inside ±</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tests.map((t) => (
                <Fragment key={t.id}>
                  <tr>
                    <td className="small">{new Date(t.at).toLocaleString()}</td>
                    <td className="small">{t.kind === "list" ? "database screenshots" : "typed in"}</td>
                    <td className="num">{t.n}</td>
                    <td className="num">±{t.typical}</td>
                    <td className="num">{signed(t.bias ?? 0)}</td>
                    <td className="num">
                      {t.inside} of {t.n}
                    </td>
                    <td>
                      <button className="pill-btn pill" onClick={() => setOpenTest(openTest === t.id ? null : t.id)}>
                        {openTest === t.id ? "hide" : "details"}
                      </button>
                    </td>
                  </tr>
                  {openTest === t.id && (
                    <tr>
                      <td colSpan={7}>
                        <TestReport t={t} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No blind tests yet.</p>
        )}
      </div>

      <div className="panel">
        <h2>Share labelled players</h2>
        <p className="muted small">
          Export every player you&apos;ve labelled (attributes, position, real CA) to a file, and import files from your other save or from
          other players of this app. Players already here are skipped; the model refits after an import.
        </p>
        <div className="row">
          <a className="btn" href={`/api/ca?export=1${withSeed ? "&seed=1" : ""}`} download>
            Export labelled players
          </a>
          <label className="row small">
            <input type="checkbox" checked={withSeed} onChange={(e) => setWithSeed(e.target.checked)} /> include the starting set
          </label>
          <span className="spacer" />
          <label className="small">
            Import a file{" "}
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                importFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>

      <div className="panel">
        <div className="row" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>Players read</h2>
          <span className="spacer" />
          {rms !== null && <span className="muted small">shown with a real CA: {errs.length}, estimate vs real ±{rms.toFixed(1)} (in-sample)</span>}
          <label className="row small">
            <input type="checkbox" checked={showSeed} onChange={(e) => setShowSeed(e.target.checked)} /> include the starting set
          </label>
        </div>
        <table>
          <thead>
            <tr>
              <th>Player</th>
              <th>Club</th>
              <th>Position</th>
              <th className="num">Estimate</th>
              <th className="num">Real CA</th>
              <th className="num">Off by</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.name}
                  {s.source === "seed" && <span className="pill" style={{ marginLeft: 6 }}>start set</span>}
                </td>
                <td className="small">{s.club}</td>
                <td className="small">
                  {s.position} <span className="muted">({s.column || "?"})</span>
                </td>
                <td className="num">{s.estimate ?? "–"}</td>
                <td className="num">
                  <RealCa value={s.realCa} onSave={(v) => post({ action: "label", id: s.id, ca: v })} />
                </td>
                <td className="num">{s.estimate !== null && s.realCa !== null ? `${s.estimate - s.realCa >= 0 ? "+" : ""}${s.estimate - s.realCa}` : ""}</td>
                <td>
                  <button className="pill-btn pill" title="Remove this read" onClick={() => post({ action: "delete", id: s.id })}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="muted">
                  No players read yet{showSeed ? "" : " (tick “include the starting set” to see the players it started from)"}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Real CA cell: type a number and leave the box (or press Enter) to save it. */
function RealCa({ value, onSave }: { value: number | null; onSave: (v: number | null) => void }) {
  const [v, setV] = useState(value === null ? "" : String(value));
  useEffect(() => setV(value === null ? "" : String(value)), [value]);
  const commit = () => {
    const n = v.trim() === "" ? null : Number(v);
    if (n === value || (n !== null && !(n >= 1 && n <= 200))) return;
    onSave(n);
  };
  return (
    <input
      style={{ width: 64, textAlign: "right" }}
      inputMode="numeric"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}
