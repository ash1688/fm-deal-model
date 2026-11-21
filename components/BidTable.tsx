"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { money } from "@/lib/engine/format";
import { BidRecord, OUTCOME_LABELS } from "@/lib/types";
import CounterPanel from "./CounterPanel";

export default function BidTable({
  bids: all,
  showPlayer = true,
  cur = "£",
  testFilter = false,
}: {
  bids: BidRecord[];
  showPlayer?: boolean;
  cur?: string;
  /** Show the real / test / everything switch. */
  testFilter?: boolean;
}) {
  const router = useRouter();
  const [counterFor, setCounterFor] = useState<number | null>(null);
  const [scope, setScope] = useState<"real" | "test" | "all">("real");
  const cols = showPlayer ? 13 : 12;
  const testCount = all.filter((b) => b.test).length;
  const bids = !testFilter || scope === "all" ? all : all.filter((b) => (scope === "test" ? b.test : !b.test));

  async function toggleTest(b: BidRecord) {
    const r = await fetch(`/api/bids/${b.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ test: !b.test }),
    });
    if (!r.ok) return alert((await r.json()).error);
    router.refresh();
  }

  if (!all.length) return <p className="muted">No bids logged yet.</p>;
  return (
    <>
    {testFilter && testCount > 0 && (
      <div className="row" style={{ marginBottom: 8 }}>
        {(["real", "test", "all"] as const).map((s) => (
          <button key={s} className={`small ${scope === s ? "primary" : ""}`} onClick={() => setScope(s)}>
            {s === "real" ? `Real bids (${all.length - testCount})` : s === "test" ? `DOF test (${testCount})` : `All (${all.length})`}
          </button>
        ))}
      </div>
    )}
    {!bids.length && <p className="muted">Nothing in this view.</p>}
    {bids.length > 0 && (
    <table>
      <thead>
        <tr>
          <th>When</th>
          {showPlayer && <th>Player</th>}
          <th>League</th>
          <th>Tier</th>
          <th className="num">Up front</th>
          <th className="num">Instalments</th>
          <th className="num">Add-ons</th>
          <th className="num">Sell-on</th>
          <th className="num">Model asking</th>
          <th className="num">Perceived</th>
          <th>Outcome</th>
          <th>Notes</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {bids.map((b) => (
          <Fragment key={b.id}>
          <tr>
            <td className="small muted">{b.created_at.slice(0, 16)}</td>
            {showPlayer && <td>{b.player_id ? <Link href={`/players/${b.player_id}`}>{b.player_name}</Link> : b.player_name}</td>}
            <td>{b.league}</td>
            <td>
              {b.tier}
              <button
                className={`pill ${b.test ? "test" : ""} pill-btn`}
                title={b.test ? "Part of the DOF test. Click to move it back to the real log." : "Click to mark as part of the DOF test."}
                onClick={() => toggleTest(b)}
              >
                {b.test ? "Test" : "+ test"}
              </button>
            </td>
            <td className="num">{money(b.upfront, cur)}</td>
            <td className="num">{money(b.instalments, cur)}</td>
            <td className="num">{money(b.addons, cur)}</td>
            <td className="num">{b.sell_on_pct}%</td>
            <td className="num">{money(b.raw_asking, cur)}</td>
            <td className="num">{money(b.perceived, cur)}</td>
            <td>
              <span className={`pill ${b.outcome}`}>{OUTCOME_LABELS[b.outcome] ?? b.outcome}</span>
              {b.counter_amount ? <span className="small muted"> {money(b.counter_amount, cur)}</span> : null}
              {b.counter_perceived ? <span className="small muted"> (worth {money(b.counter_perceived, cur)})</span> : null}
              {b.outcome === "countered" && b.counter_accepted ? <span className="pill accepted" style={{ marginLeft: 6 }}>You accepted</span> : null}
              {b.outcome === "countered" && (
                <button className="small" style={{ marginLeft: 6 }} onClick={() => setCounterFor(counterFor === b.id ? null : b.id)}>
                  {b.counter_detail ? "Counter" : "Add counter details"}
                </button>
              )}
              {b.outcome === "considering" && (
                <select
                  className="small"
                  style={{ marginLeft: 6 }}
                  value=""
                  title="Record the club's answer"
                  onChange={async (e) => {
                    const outcome = e.target.value;
                    if (!outcome) return;
                    if (outcome === "countered") return setCounterFor(b.id);
                    const r = await fetch(`/api/bids/${b.id}`, {
                      method: "PATCH",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ outcome }),
                    });
                    if (!r.ok) return alert((await r.json()).error);
                    router.refresh();
                  }}
                >
                  <option value="">Their answer…</option>
                  <option value="accepted">Accepted</option>
                  <option value="rejected">Rejected</option>
                  <option value="countered">Countered</option>
                </select>
              )}
            </td>
            <td className="small">{b.notes}</td>
            <td>
              <button
                className="small danger"
                onClick={async () => {
                  if (!confirm("Delete this bid from the log?")) return;
                  await fetch(`/api/bids/${b.id}`, { method: "DELETE" });
                  router.refresh();
                }}
              >
                ✕
              </button>
            </td>
          </tr>
          {counterFor === b.id && (
            <tr>
              <td colSpan={cols}>
                <CounterPanel bid={b} cur={cur} onClose={() => setCounterFor(null)} />
              </td>
            </tr>
          )}
          </Fragment>
        ))}
      </tbody>
    </table>
    )}
    </>
  );
}
