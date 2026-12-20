"use client";

import { useState } from "react";
import Link from "next/link";
import { money } from "@/lib/engine/format";
import { CompareRow, CompareSet } from "@/lib/engine/dofCompareView";
import { TrialBid } from "@/lib/types";
import { Summary } from "./TrialBoard";

const pkg = (b: TrialBid, cur: string) =>
  [
    money(b.upfront, cur) + " up front",
    b.instalments ? `${money(b.instalments, cur)} instalments${b.instalmentMonths ? ` over ${b.instalmentMonths}m` : ""}` : "",
    b.addons ? `${money(b.addons, cur)} add-ons` : "",
    b.sellOnPct ? `${b.sellOnPct}% sell-on` : "",
  ]
    .filter(Boolean)
    .join(" · ");

const ALL = "all";

/** DOF test page: pick a player or all of them, run the comparison, read the verdict. */
export default function DofCompare({ sets }: { sets: CompareSet[] }) {
  const [setKey, setSetKey] = useState(sets[0].key);
  const [player, setPlayer] = useState(ALL);
  const [ran, setRan] = useState<{ setKey: string; player: string } | null>(null);
  const set = sets.find((s) => s.key === setKey) ?? sets[0];
  const complete = set.rows.filter((r) => r.complete).length;

  const shown = ran ? sets.find((s) => s.key === ran.setKey) : null;
  const shownRow = shown && ran!.player !== ALL ? shown.rows.find((r) => r.key === ran!.player) : null;

  return (
    <>
      <div className="panel">
        <div className="row">
          <h2 style={{ margin: 0 }}>Run the comparison</h2>
          {sets.length > 1 && (
            <div className="row" style={{ gap: 4 }}>
              {sets.map((s) => (
                <button
                  key={s.key}
                  className={`small ${s.key === setKey ? "primary" : ""}`}
                  onClick={() => {
                    setSetKey(s.key);
                    setPlayer(ALL);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
          <select value={player} onChange={(e) => setPlayer(e.target.value)} style={{ minWidth: 240 }} disabled={!set.rows.length}>
            <option value={ALL}>All players ({set.rows.length})</option>
            {set.rows.map((r) => (
              <option key={r.key} value={r.key}>
                {r.playerName}
                {r.complete ? "" : " (not finished)"}
              </option>
            ))}
          </select>
          <button className="primary" disabled={!set.rows.length} onClick={() => setRan({ setKey: set.key, player })}>
            Run comparison
          </button>
          <span className="spacer" />
          <span className="muted small">
            {set.rows.length ? `${set.rows.length} DOF bid${set.rows.length === 1 ? "" : "s"} recorded · ${complete} with both answers in` : "No DOF bids yet."}
          </span>
        </div>
        {!set.rows.length && (
          <p className="muted small" style={{ margin: "8px 0 0" }}>
            Record the DOF&apos;s bids on <Link href="/dof-evaluate">DOF evaluate</Link> first.
          </p>
        )}
      </div>

      {shown && !shownRow && <AllResult set={shown} />}
      {shown && shownRow && <PlayerResult row={shownRow} cur={shown.currency} />}
    </>
  );
}

function AllResult({ set }: { set: CompareSet }) {
  const v = set.verdict;
  const cur = set.currency;
  const s = v.summary;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return (
    <>
      <div className="panel">
        <div className="row" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>Verdict · {set.label}</h2>
          <span className={`pill ${v.status === "pass" ? "accepted" : v.status === "fail" ? "rejected" : "considering"}`}>
            {v.status === "pass" ? "Pass" : v.status === "fail" ? "Fail" : "Not ready"}
          </span>
        </div>
        <div className={`verdict big ${v.status === "pass" ? "good" : v.status === "fail" ? "bad" : ""}`} style={{ marginTop: 0 }}>
          {v.headline}
        </div>
        {v.status !== "pending" && (
          <div className="checks">
            <div className={v.closeRateOk ? "good" : "bad"}>
              {v.closeRateOk ? "✓" : "✗"} Close rate within one of the DOF: model {s.model.closed}/{s.model.sent}, DOF {s.dof.closed}/{s.dof.sent}
            </div>
            <div className={v.savingOk ? "good" : "bad"}>
              {v.savingOk ? "✓" : "✗"} Median guaranteed saving of 10% or more:{" "}
              {v.medianSavingPct === null ? "no matched deals" : v.medianSavingPct >= 0 ? `${pct(v.medianSavingPct)} cheaper` : `${pct(-v.medianSavingPct)} dearer`}
              {s.matched.guaranteed.n ? ` across ${s.matched.guaranteed.n} player${s.matched.guaranteed.n === 1 ? "" : "s"} both closed` : ""}
            </div>
          </div>
        )}
        {v.outstanding > 0 && (
          <div className="muted small" style={{ marginTop: 6 }}>
            {v.outstanding} player{v.outstanding === 1 ? " isn't" : "s aren't"} finished yet and {v.outstanding === 1 ? "is" : "are"} left out of the verdict.
          </div>
        )}
      </div>

      <Summary blocks={[{ key: set.key, label: set.label, summary: s }]} cur={cur} />

      <div className="panel">
        <h2>Player by player</h2>
        <table>
          <thead>
            <tr>
              <th>Player</th>
              <th className="num">DOF paid</th>
              <th className="num">Model paid</th>
              <th className="num">Model vs DOF</th>
              <th>Verdict</th>
            </tr>
          </thead>
          <tbody>
            {set.rows.map((r) => (
              <tr key={r.key}>
                <td>{r.playerId ? <Link href={`/players/${r.playerId}`}>{r.playerName}</Link> : r.playerName}</td>
                <td className="num">{r.dof.cost ? money(r.dof.cost.guaranteed, cur) : r.dof.done ? "No deal" : "–"}</td>
                <td className="num">{r.model.cost ? money(r.model.cost.guaranteed, cur) : r.model.done ? "No deal" : "–"}</td>
                <td className={`num ${r.diff ? (r.diff.guaranteed < 0 ? "good" : r.diff.guaranteed > 0 ? "bad" : "") : ""}`}>
                  {r.diff
                    ? r.diff.guaranteed === 0
                      ? "Same"
                      : `${money(Math.abs(r.diff.guaranteed), cur)}${r.savingPct !== null ? ` (${Math.round(Math.abs(r.savingPct) * 100)}%)` : ""} ${r.diff.guaranteed < 0 ? "cheaper" : "dearer"}`
                    : "–"}
                </td>
                <td className={`small ${r.tone}`}>{r.line}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="small muted" style={{ marginTop: 8 }}>
          Guaranteed cash = up front + instalments on the package the deal closed on. Green = the model paid less than the DOF, red = the model paid more.
        </div>
      </div>
    </>
  );
}

function PlayerResult({ row: r, cur }: { row: CompareRow; cur: string }) {
  return (
    <div className="panel trial">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>{r.playerId ? <Link href={`/players/${r.playerId}`}>{r.playerName}</Link> : r.playerName}</h2>
        <span className="muted">{r.league}</span>
        <span className="spacer" />
        <span className={`pill ${r.complete ? "accepted" : "considering"}`}>{r.complete ? "Both answers in" : "Not finished"}</span>
      </div>
      <div className="trial-grid">
        <div className="arm dof">
          <div className="row">
            <b>DOF&apos;s suggestion</b>
            {r.dof.outcome && <span className={`pill ${r.dof.outcome}`}>{r.dof.outcome}</span>}
            <span className="spacer" />
            {r.playerId && (
              <Link className="small" href={`/dof-evaluate?player=${r.playerId}`}>
                Edit
              </Link>
            )}
          </div>
          <div className="arm-outcome small">
            {r.dof.opening ? (
              <div className="muted">
                DOF said open at {money(r.dof.opening, cur)}
                {r.dof.ceiling ? `, don't go above ${money(r.dof.ceiling, cur)}` : ""}
                {r.dof.clauses ? ` · ${r.dof.clauses}` : ""}
              </div>
            ) : null}
            {r.dof.bid && <div>Sent: {pkg(r.dof.bid, cur)}</div>}
            {r.dof.outcome === "countered" && r.dof.counter && <div>Their counter, accepted: {pkg(r.dof.counter, cur)}</div>}
            <Closed cost={r.dof.cost} done={r.dof.done} cur={cur} waiting="Waiting on their answer." />
          </div>
        </div>
        <div className="arm model">
          <div className="row">
            <b>Model&apos;s bids</b>
            {r.model.outcome && <span className={`pill ${r.model.outcome}`}>{r.model.outcome}</span>}
            <span className="spacer" />
            {r.playerId && (
              <Link className="small" href={`/players/${r.playerId}`}>
                Evaluate
              </Link>
            )}
          </div>
          <div className="arm-outcome small">
            {r.model.bids.length === 0 && <div className="muted">No bids on this player in the bid log yet.</div>}
            {r.model.bids.map((b, i) => (
              <div key={b.id}>
                <span className="muted">
                  {i + 1}. {b.tier} ·{" "}
                </span>
                {pkg(b.bid, cur)} → <span className={`pill ${b.outcome}`}>{b.outcome}</span>
                {b.counter && (
                  <div className="muted" style={{ marginLeft: 14 }}>
                    Their counter{b.counterAccepted ? ", accepted" : ""}: {pkg(b.counter, cur)}
                  </div>
                )}
              </div>
            ))}
            {r.model.bids.length > 0 && <Closed cost={r.model.cost} done={r.model.done} cur={cur} waiting="Latest bid still waiting on an answer." />}
          </div>
        </div>
      </div>
      <div className={`verdict big ${r.tone}`}>{r.line}</div>
      {r.diff && (
        <div className="small muted" style={{ marginTop: 6 }}>
          Headline {money(Math.abs(r.diff.headline), cur)} {r.diff.headline < 0 ? "cheaper" : r.diff.headline > 0 ? "dearer" : "the same"} · what the model thinks they
          credited {money(Math.abs(r.diff.perceived), cur)} {r.diff.perceived < 0 ? "cheaper" : r.diff.perceived > 0 ? "dearer" : "the same"}.
        </div>
      )}
    </div>
  );
}

function Closed({ cost, done, cur, waiting }: { cost: CompareRow["dof"]["cost"]; done: boolean; cur: string; waiting: string }) {
  if (cost)
    return (
      <div className="closed">
        Closed at <b>{money(cost.guaranteed, cur)}</b> guaranteed · {money(cost.headline, cur)} headline
      </div>
    );
  if (done) return <div className="failed">No deal.</div>;
  return <div className="muted">{waiting}</div>;
}
