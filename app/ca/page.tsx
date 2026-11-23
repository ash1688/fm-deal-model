"use client";

import { useCallback, useEffect, useState } from "react";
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

export default function CaPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [samples, setSamples] = useState<SampleRow[]>([]);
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
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const note = (s: string) => setLog((l) => [s, ...l].slice(0, 40));

  /** One request per screenshot: a profile is one player, a database screenshot is one list. */
  async function upload(action: "attributes" | "list", files: File[]) {
    setError("");
    for (let i = 0; i < files.length; i++) {
      setBusy(`${action === "list" ? "Reading database list" : "Reading profile"} ${i + 1} of ${files.length}…`);
      const fd = new FormData();
      fd.append("action", action);
      fd.append("files", files[i]);
      try {
        const r = await fetch("/api/ca", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        if (action === "attributes") {
          const who = d.read?.name || files[i].name;
          note(d.estimate ? `${who}: CA ≈ ${d.estimate.ca} ±${d.estimate.error}` : `${who}: no estimate (${(d.missing || []).slice(0, 3).join(", ")})`);
        } else {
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
  }

  const rows = samples.filter((s) => showSeed || s.source !== "seed");
  const errs = rows.filter((s) => s.realCa !== null && s.estimate !== null).map((s) => (s.estimate as number) - (s.realCa as number));
  const rms = errs.length ? Math.sqrt(errs.reduce((a, x) => a + x * x, 0) / errs.length) : null;

  return (
    <div>
      <h1>CA model</h1>
      <p className="muted">
        Estimates current ability from a player&apos;s attributes: a weighted average of the attributes that matter for his position,
        then a straight line. It starts from a published weight table (probably FM24&apos;s) and the 125 FM27 players measured on
        2026-11-23, and learns FM27&apos;s own weights for each position from every real CA you give it. Every profile you read on the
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

      {(busy || log.length > 0) && (
        <div className="panel">
          {busy && <p className="status">{busy}</p>}
          <pre className="small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{log.join("\n")}</pre>
        </div>
      )}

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
                  No players read yet{showSeed ? "" : " (tick “include the starting set” to see the 125 it started from)"}.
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
