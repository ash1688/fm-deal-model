"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

/**
 * Offers recorded in game by the bid logger (BepInEx plugin): your bid, the club's counter and
 * whether you sent it. Confirm the outcome and add them to the bid log. Every offer is kept here
 * either way; the counters are what the app will learn each club's habits from.
 */

interface Clause {
  kind: string;
  label: string;
  threshold: number | null;
  amount: number;
  perGame?: number;
}
interface Terms {
  fee: number;
  instalments: number;
  instalmentCount: number | null;
  instalmentMonths: number | null;
  clauses: Clause[];
  sellOnPct: number;
  profitSellOnPct: number;
}
interface Offer {
  id: number;
  at: string;
  player: string;
  club: string;
  status: "new" | "added" | "ignored";
  outcome: string | null;
  outcomeGuess: "countered" | "accepted?" | "rejected" | "unknown";
  bidId: number | null;
  submitted: boolean;
  bid: Terms;
  counter: Terms | null;
  bidHeadline: number;
  counterHeadline: number | null;
  match: { id: number; name: string } | null;
}

const OUTCOMES = ["accepted", "rejected", "countered", "considering"] as const;

function m(n: number): string {
  if (n >= 1e6) return `£${+(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `£${+(n / 1e3).toFixed(1)}K`;
  return `£${Math.round(n)}`;
}

function TermsText({ t }: { t: Terms }) {
  const parts = [`${m(t.fee)} up front`];
  if (t.instalments) parts.push(`${m(t.instalments)} instalments${t.instalmentCount ? ` (${t.instalmentCount})` : ""}`);
  for (const c of t.clauses)
    parts.push(
      c.kind === "perApp"
        ? `${m(c.perGame ?? 0)} per league app (${c.threshold})`
        : `${m(c.amount)} ${c.label.replace(/^Bonus upon /, "if ").toLowerCase()}${c.threshold ? ` ${c.threshold}` : ""}`,
    );
  if (t.sellOnPct) parts.push(`${t.sellOnPct}% of next sale`);
  if (t.profitSellOnPct) parts.push(`${t.profitSellOnPct}% of profit on next sale`);
  return <span>{parts.join(" · ")}</span>;
}

export default function LoggerPage() {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [folders, setFolders] = useState<string[] | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState<"new" | "added" | "ignored" | "all">("new");
  const [choice, setChoice] = useState<Record<number, { outcome: string; test: boolean }>>({});

  const load = useCallback(async () => {
    const r = await fetch("/api/logger", { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) return setError(d.error);
    setOffers(d.offers);
    setFolders(d.folders);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function post(body: object) {
    setError("");
    const r = await fetch("/api/logger", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) {
      setError(d.error);
      return null;
    }
    return d;
  }

  async function scan() {
    setBusy(true);
    const d = await post({ action: "scan" });
    setBusy(false);
    if (d) setMsg(`Read ${d.found} offers from the logger; ${d.added} new.`);
    load();
  }

  const pick = (o: Offer) => choice[o.id] ?? { outcome: o.outcomeGuess === "countered" ? "countered" : o.outcomeGuess === "accepted?" ? "accepted" : o.outcomeGuess === "rejected" ? "rejected" : "", test: false };

  async function add(o: Offer) {
    const c = pick(o);
    if (!c.outcome) return setError(`Choose an outcome for ${o.player} first.`);
    const d = await post({ action: "add", id: o.id, outcome: c.outcome, test: c.test });
    if (d) setMsg(`${o.player}: added to the bid log as ${c.outcome}${c.test ? " (test)" : ""}.`);
    load();
  }

  const rows = useMemo(() => offers.filter((o) => show === "all" || o.status === show), [offers, show]);
  const counts = useMemo(
    () => ({ new: offers.filter((o) => o.status === "new").length, added: offers.filter((o) => o.status === "added").length, ignored: offers.filter((o) => o.status === "ignored").length }),
    [offers],
  );

  return (
    <div>
      <h1>Logger import</h1>
      <p className="muted">
        Offers the in-game bid logger recorded: what you bid, what the club countered, and whether you sent it. A counter
        (Suggest Terms then Accept Demands, no offer sent) is filled in for you. An offer you sent after Suggest Terms is
        usually an accept, but rejections arrive in your inbox, which the logger can&apos;t see, so check those. Each offer goes
        into the bid log against the saved player of the same name; save him on the Evaluate page first if he isn&apos;t there.
      </p>
      {error && <div className="err-box">{error}</div>}
      {msg && <div className="ok-box">{msg}</div>}

      <div className="panel">
        <div className="row">
          <button className="primary" onClick={scan} disabled={busy}>
            {busy ? "Reading…" : "Read the logger's files"}
          </button>
          <span className="muted small">
            {folders === null ? "" : folders.length ? `From ${folders.join(", ")}` : "No logger folder found (BepInEx/fm-event-log in your FM install). Set FM_LOGGER_DIR to point at it."}
          </span>
          <span className="spacer" />
          {(["new", "added", "ignored", "all"] as const).map((k) => (
            <button key={k} className={show === k ? "primary" : ""} onClick={() => setShow(k)}>
              {k === "all" ? `All (${offers.length})` : `${k[0].toUpperCase() + k.slice(1)} (${counts[k]})`}
            </button>
          ))}
        </div>
      </div>

      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Player</th>
              <th>Your bid</th>
              <th>Club&apos;s counter</th>
              <th>Outcome</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => {
              const c = pick(o);
              return (
                <tr key={o.id}>
                  <td className="small">{o.at.replace("T", " ")}</td>
                  <td>
                    {o.player}
                    <div className="muted small">{o.club}</div>
                    {!o.match && o.status === "new" && <div className="small" style={{ color: "var(--warn)" }}>not saved in Players</div>}
                  </td>
                  <td className="small">
                    <TermsText t={o.bid} />
                    <div className="muted">
                      {m(o.bidHeadline)} total{o.submitted ? " · offer sent" : " · not sent"}
                    </div>
                  </td>
                  <td className="small">
                    {o.counter ? (
                      <>
                        <TermsText t={o.counter} />
                        <div className="muted">{m(o.counterHeadline ?? 0)} total</div>
                      </>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                  <td className="small">
                    {o.status === "added" ? (
                      <span className={`pill ${o.outcome ?? ""}`}>{o.outcome}</span>
                    ) : o.status === "ignored" ? (
                      <span className="pill">ignored</span>
                    ) : (
                      <>
                        <select value={c.outcome} onChange={(e) => setChoice((x) => ({ ...x, [o.id]: { ...c, outcome: e.target.value } }))}>
                          <option value="">choose…</option>
                          {OUTCOMES.map((k) => (
                            <option key={k} value={k} disabled={k === "countered" && !o.counter}>
                              {k}
                            </option>
                          ))}
                        </select>
                        {o.outcomeGuess === "accepted?" && <div className="muted">guessed: check it</div>}
                        <label className="row small" style={{ marginTop: 4 }}>
                          <input type="checkbox" checked={c.test} onChange={(e) => setChoice((x) => ({ ...x, [o.id]: { ...c, test: e.target.checked } }))} /> test bid
                        </label>
                      </>
                    )}
                  </td>
                  <td className="small">
                    {o.status === "new" && (
                      <>
                        <button className="primary" disabled={!o.match || !c.outcome} title={o.match ? `Log against ${o.match.name}` : "Save this player first"} onClick={() => add(o)}>
                          Add to bid log
                        </button>{" "}
                        <button onClick={() => post({ action: "ignore", id: o.id }).then(load)}>Ignore</button>
                      </>
                    )}
                    {o.status === "ignored" && <button onClick={() => post({ action: "ignore", id: o.id, undo: true }).then(load)}>Bring back</button>}
                    {o.status === "added" && o.bidId && <a href="/bids">In the bid log</a>}
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="muted">
                  {offers.length ? "Nothing here." : "No offers yet: press “Read the logger's files”."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="muted small" style={{ marginTop: 8 }}>
          Tick “test bid” for experiments (reloaded bids, the offer-weight tests) so they never tune the real save&apos;s pricing.
          Every offer stays here whatever you choose; the counters feed the club-habits learner.
        </p>
      </div>
    </div>
  );
}
