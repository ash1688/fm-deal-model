"use client";

import { useCallback, useEffect, useState } from "react";
import type { Insights } from "@/lib/engine/insights";

export default function InsightsPage() {
  const [data, setData] = useState<Insights | null>(null);
  const [review, setReview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [applied, setApplied] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/insights");
    setData(await r.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function apply(path: string, value: number, label: string) {
    const r = await fetch("/api/insights/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path, value }),
    });
    const d = await r.json();
    if (!r.ok) return setError(d.error);
    setApplied(`${label} set to ${value}. Old bids are re-priced with the new value.`);
    load();
  }

  async function askAI() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/insights/review", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setReview(d.review);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <p className="muted">Loading…</p>;

  return (
    <>
      <h1>Insights</h1>
      {error && <div className="err-box">{error}</div>}
      {applied && <div className="ok-box">{applied}</div>}

      <div className="grid cols-4" style={{ marginBottom: 16 }}>
        <div className="panel stat">
          <span className="k">Bids logged</span>
          <span className="v">{data.totalBids}</span>
        </div>
        <div className="panel stat">
          <span className="k">Overall calibration</span>
          <span className="v">{data.overall ? `×${data.overall.estimate.toFixed(2)}` : "–"}</span>
        </div>
        {data.tiers.map((t) => (
          <div className="panel stat" key={t.tier}>
            <span className="k">{t.tier} acceptance</span>
            <span className="v">
              {Math.round(t.acceptRate * 100)}% <span className="muted small">of {t.n}</span>
            </span>
          </div>
        ))}
      </div>

      {data.messages.length > 0 && (
        <div className="panel">
          <ul className="notes">
            {data.messages.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel">
        <h2>Suggested changes</h2>
        {data.suggestions.length === 0 ? (
          <p className="muted">Nothing to change yet. Suggestions appear once at least 3 bids share a factor and it's clearly off.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Setting</th>
                <th className="num">Now</th>
                <th className="num">Suggested</th>
                <th>Evidence</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.suggestions.map((s) => (
                <tr key={s.id}>
                  <td>{s.label}</td>
                  <td className="num">{s.current}</td>
                  <td className="num" style={{ color: "var(--accent-2)" }}>
                    {s.suggested}
                  </td>
                  <td className="small">{s.evidence}</td>
                  <td>
                    <button className="small primary" onClick={() => apply(s.path, s.suggested, s.label)}>
                      Apply
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>By league</h2>
        {data.leagues.length === 0 ? (
          <p className="muted">No bids yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>League</th>
                <th className="num">Bids</th>
                <th className="num">Accepted</th>
                <th className="num">Countered</th>
                <th className="num">Rejected</th>
                <th className="num">Calibration</th>
              </tr>
            </thead>
            <tbody>
              {data.leagues.map((l) => (
                <tr key={l.league}>
                  <td>{l.league}</td>
                  <td className="num">{l.n}</td>
                  <td className="num">{l.accepted}</td>
                  <td className="num">{l.countered}</td>
                  <td className="num">{l.rejected}</td>
                  <td className="num">{l.multiplier ? `×${l.multiplier.toFixed(2)}` : "needs 3+"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>AI review</h2>
          <span className="spacer" />
          <button className="primary" disabled={busy || data.totalBids < 3} onClick={askAI}>
            {busy ? "Thinking…" : "Ask the AI to review the log"}
          </button>
        </div>
        <p className="muted small">
          Sends the model config, the suggestions above and up to 60 recent bids (with their snapshots) to whichever provider is set in
          Settings – Claude or your local model. It suggests; you decide what to change.
        </p>
        {review && <pre className="review">{review}</pre>}
      </div>
    </>
  );
}
