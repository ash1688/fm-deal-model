"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clauseDetail, money, parseMoney } from "@/lib/engine/format";
import { ArmResult, TrialSummary, TrialView, viewTrial } from "@/lib/engine/trial";
import { BidSnapshot, DealOffer, TrialArmId, TrialBid, TrialOutcome, TrialRecord } from "@/lib/types";
import { imagesFromClipboard, readClipboardImages, useIsFirefox } from "./ShotSlot";

interface PlayerPick {
  id: number;
  name: string;
  club: string;
  league: string;
}

interface SummaryBlock {
  key: string;
  label: string;
  summary: TrialSummary;
}

type BidFields = Record<"upfront" | "instalments" | "instalmentMonths" | "addons" | "sellOnPct", string>;

const EMPTY_BID: BidFields = { upfront: "", instalments: "", instalmentMonths: "", addons: "", sellOnPct: "" };

const ARM_TITLE: Record<TrialArmId, string> = { dof: "DOF's suggestion", model: "Model's target" };

function fieldsFromBid(b: TrialBid | null, cur: string): BidFields {
  if (!b) return EMPTY_BID;
  const m = (n: number) => (n > 0 ? money(n, cur).replace(cur, "") : "");
  return {
    upfront: m(b.upfront),
    instalments: m(b.instalments),
    instalmentMonths: b.instalmentMonths ? String(b.instalmentMonths) : "",
    addons: m(b.addons),
    sellOnPct: b.sellOnPct ? String(b.sellOnPct) : "",
  };
}

function fieldsFromOffer(o: DealOffer | null, cur: string): BidFields {
  if (!o) return EMPTY_BID;
  const addons = o.clauses.filter((c) => c.kind !== "padder").reduce((s, c) => s + c.amount, 0);
  return fieldsFromBid({ upfront: o.upfront, instalments: o.instalments, instalmentMonths: o.instalmentMonths, addons, sellOnPct: o.sellOnPct }, cur);
}

function hasMoney(f: BidFields): boolean {
  const n = (s: string) => (s.trim() ? parseMoney(s) ?? 0 : 0);
  return n(f.upfront) + n(f.instalments) + n(f.addons) > 0;
}

async function patchTrial(id: number, body: unknown) {
  const r = await fetch(`/api/trials/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
}

export default function TrialBoard({ players, trials, cur, summaries }: { players: PlayerPick[]; trials: TrialRecord[]; cur: string; summaries: SummaryBlock[] }) {
  const router = useRouter();
  const views = trials.map(viewTrial);
  const inTrial = new Set(trials.map((t) => t.player_id));
  const free = players.filter((p) => !inTrial.has(p.id));
  const [pick, setPick] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // Which counter box an image paste lands in, so two open arms never both grab it.
  const [capture, setCapture] = useState<string | null>(null);

  async function start() {
    if (!pick) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/trials", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ playerId: pick }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setPick("");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Summary blocks={summaries} cur={cur} />

      <div className="panel">
        <div className="row">
          <h2 style={{ margin: 0 }}>Start a pair</h2>
          <select value={pick} onChange={(e) => setPick(e.target.value)} style={{ minWidth: 260 }}>
            <option value="">Saved player…</option>
            {free.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.club}
              </option>
            ))}
          </select>
          <button className="primary" disabled={!pick || busy} onClick={start}>
            Freeze model offer and start
          </button>
          {err && <span className="status err">{err}</span>}
          <span className="spacer" />
          <span className="muted small">
            {free.length ? "Players already in a pair are left out." : "Every saved player is in a pair. Evaluate and save another."}
          </span>
        </div>
      </div>

      {views.length === 0 ? (
        <p className="muted">No pairs yet.</p>
      ) : (
        views.map((v) => <TrialCard key={v.trial.id} v={v} cur={cur} capture={capture} setCapture={setCapture} />)
      )}
    </>
  );
}

// ---------- one player ----------

function TrialCard({ v, cur, capture, setCapture }: { v: TrialView; cur: string; capture: string | null; setCapture: (k: string | null) => void }) {
  const router = useRouter();
  const t = v.trial;
  const snap = v.snapshot;
  const [notes, setNotes] = useState(t.notes);
  const val = snap?.valuation;

  return (
    <div className="panel trial">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>{t.player_id ? <Link href={`/players/${t.player_id}`}>{t.player_name}</Link> : t.player_name}</h2>
        <span className="muted">
          {snap?.player.club} · {t.league}
        </span>
        {val && (
          <span className="small muted">
            FM value {money(snap!.valuation.baseValue, cur)} · model opening {money(val.expected * 0.8, cur)} · target {money(val.expected, cur)} · max{" "}
            {money(val.walkAway, cur)}
          </span>
        )}
        <span className="spacer" />
        <span className={`pill ${v.complete ? "accepted" : "considering"}`}>{v.complete ? "Pair complete" : "In progress"}</span>
        <button
          className="small danger"
          onClick={async () => {
            if (!confirm(`Delete the ${t.player_name} pair?`)) return;
            await fetch(`/api/trials/${t.id}`, { method: "DELETE" });
            router.refresh();
          }}
        >
          ✕
        </button>
      </div>

      <div className="trial-grid">
        <ArmPanel trialId={t.id} arm="dof" result={v.dof} snap={snap} cur={cur} capture={capture} setCapture={setCapture} />
        <ArmPanel trialId={t.id} arm="model" result={v.model} snap={snap} cur={cur} capture={capture} setCapture={setCapture} />
      </div>

      <PairVerdict v={v} cur={cur} />

      <div className="row" style={{ marginTop: 10 }}>
        <input
          placeholder="Notes on this pair (club mood, anything odd)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== t.notes && patchTrial(t.id, { notes }).then(() => router.refresh()).catch(() => undefined)}
          style={{ flex: 1 }}
        />
      </div>
    </div>
  );
}

function PairVerdict({ v, cur }: { v: TrialView; cur: string }) {
  if (!v.complete) return null;
  if (v.diff) {
    const d = v.diff;
    const word = (n: number) => (n < 0 ? "cheaper" : n > 0 ? "dearer" : "the same");
    return (
      <div className={`verdict ${d.guaranteed < 0 ? "good" : d.guaranteed > 0 ? "bad" : ""}`}>
        Both closed. Model was <b>{money(Math.abs(d.guaranteed), cur)} {word(d.guaranteed)}</b> on guaranteed cash · {money(Math.abs(d.headline), cur)}{" "}
        {word(d.headline)} on headline · {money(Math.abs(d.perceived), cur)} {word(d.perceived)} on what the model thinks they credited.
      </div>
    );
  }
  if (v.dof.closed && !v.model.closed) return <div className="verdict bad">Only the DOF closed. The model&apos;s bid failed, so there is no saving here.</div>;
  if (v.model.closed && !v.dof.closed) return <div className="verdict good">Only the model closed. The DOF&apos;s bid failed.</div>;
  return <div className="verdict">Neither bid closed.</div>;
}

// ---------- one arm ----------

function ArmPanel({
  trialId,
  arm,
  result,
  snap,
  cur,
  capture,
  setCapture,
}: {
  trialId: number;
  arm: TrialArmId;
  result: ArmResult;
  snap: BidSnapshot | null;
  cur: string;
  capture: string | null;
  setCapture: (k: string | null) => void;
}) {
  const router = useRouter();
  const a = result.arm;
  const offer = arm === "model" ? snap?.offer ?? null : null;
  const [open, setOpen] = useState(!result.done);
  const [bid, setBid] = useState<BidFields>(() => (a.bid ? fieldsFromBid(a.bid, cur) : fieldsFromOffer(offer, cur)));
  const [outcome, setOutcome] = useState<TrialOutcome | "">(a.outcome ?? "");
  const [counter, setCounter] = useState<BidFields>(() => fieldsFromBid(a.counter, cur));
  const [opening, setOpening] = useState(a.opening ? money(a.opening, cur).replace(cur, "") : "");
  const [ceiling, setCeiling] = useState(a.ceiling ? money(a.ceiling, cur).replace(cur, "") : "");
  const [clauses, setClauses] = useState(a.clauses);
  const [notes, setNotes] = useState(a.notes);
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "busy"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!hasMoney(bid)) return setStatus({ kind: "err", text: "Enter the bid that was sent (at least the fee)." });
    if (!outcome) return setStatus({ kind: "err", text: "Record their answer." });
    if (outcome === "countered" && !hasMoney(counter)) return setStatus({ kind: "err", text: "Enter the figures from their counter." });
    setSaving(true);
    setStatus(null);
    try {
      // Money goes over as typed ("700K", "1.2M"); the server parses it.
      const data: Record<string, unknown> = {
        bid,
        outcome,
        counter: outcome === "countered" ? counter : null,
        opening: arm === "dof" ? (parseMoney(opening) ?? null) : null,
        ceiling: arm === "dof" ? (parseMoney(ceiling) ?? null) : null,
        clauses: arm === "dof" ? clauses : "",
        notes,
      };
      await patchTrial(trialId, { arm, data });
      setStatus({ kind: "ok", text: "Saved." });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const field = (f: BidFields, set: (f: BidFields) => void, k: keyof BidFields, label: string, placeholder: string) => (
    <div className="field">
      <label>{label}</label>
      <input inputMode="decimal" placeholder={placeholder} value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} />
    </div>
  );
  const bidFields = (f: BidFields, set: (f: BidFields) => void) => (
    <div className="fields">
      {field(f, set, "upfront", `Fee up front (${cur})`, "e.g. 700K")}
      {field(f, set, "instalments", `Instalments total (${cur})`, "e.g. 165K")}
      {field(f, set, "instalmentMonths", "Over months", "e.g. 24")}
      {field(f, set, "addons", `Add-ons total (${cur})`, "e.g. 180K")}
      {field(f, set, "sellOnPct", "Sell-on %", "e.g. 15")}
    </div>
  );

  return (
    <div className={`arm ${arm} ${result.done ? "done" : ""}`}>
      <div className="row">
        <b>{ARM_TITLE[arm]}</b>
        {result.done && a.outcome && <span className={`pill ${a.outcome}`}>{a.outcome}</span>}
        <span className="spacer" />
        {!open && (
          <button className="small" onClick={() => setOpen(true)}>
            Edit
          </button>
        )}
      </div>

      {arm === "model" && offer && <ModelOffer o={offer} cur={cur} />}

      {result.done && !open && <ArmOutcome result={result} cur={cur} />}

      {open && (
        <>
          {arm === "dof" && (
            <div className="fields">
              <div className="field">
                <label>His opening figure ({cur})</label>
                <input inputMode="decimal" placeholder="e.g. 1M" value={opening} onChange={(e) => setOpening(e.target.value)} />
              </div>
              <div className="field">
                <label>Don&apos;t go above ({cur})</label>
                <input inputMode="decimal" placeholder="e.g. 1.1M" value={ceiling} onChange={(e) => setCeiling(e.target.value)} />
              </div>
              <div className="field wide">
                <label>His clauses, as worded</label>
                <input placeholder="e.g. 180K after 20 league appearances" value={clauses} onChange={(e) => setClauses(e.target.value)} />
              </div>
            </div>
          )}
          <div className="small muted" style={{ marginTop: 8 }}>
            {arm === "dof" ? "The bid you sent on his advice (Use Hudson's Suggestion):" : "The bid you sent. Prefilled from the frozen offer, change it only if FM made you."}
          </div>
          {bidFields(bid, setBid)}

          <div className="row" style={{ marginTop: 8 }}>
            <span className="small muted">Their answer:</span>
            {(["accepted", "countered", "rejected"] as TrialOutcome[]).map((o) => (
              <button key={o} className={`small ${outcome === o ? "primary" : ""}`} onClick={() => setOutcome(o)}>
                {o}
              </button>
            ))}
          </div>

          {outcome === "countered" && (
            <CounterCapture
              id={`${trialId}:${arm}`}
              active={capture === `${trialId}:${arm}`}
              activate={() => setCapture(`${trialId}:${arm}`)}
              onRead={(c) => setCounter(c)}
              setStatus={setStatus}
            >
              {bidFields(counter, setCounter)}
            </CounterCapture>
          )}

          <input placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ marginTop: 8 }} />
          {status && <div className={`status ${status.kind}`}>{status.text}</div>}
          <div className="row" style={{ marginTop: 8 }}>
            <button className="primary small" disabled={saving} onClick={save}>
              Save {ARM_TITLE[arm].split("'")[0]} result
            </button>
            {result.done && (
              <button className="small" onClick={() => setOpen(false)}>
                Cancel
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ModelOffer({ o, cur }: { o: DealOffer; cur: string }) {
  return (
    <div className="counter-next" style={{ marginTop: 6 }}>
      <div className="small muted">Send this in FM · {money(o.headline, cur)} headline · {money(o.guaranteed, cur)} guaranteed · worth {money(o.perceived, cur)} to them</div>
      <div className="line">
        <span>Up front</span>
        <span>{money(o.upfront, cur)}</span>
      </div>
      {o.instalments > 0 && (
        <div className="line">
          <span>Instalments ({o.instalmentMonths}m)</span>
          <span>{money(o.instalments, cur)}</span>
        </div>
      )}
      {o.clauses.map((c, i) => (
        <div className="line" key={i}>
          <span>
            {c.label}
            {clauseDetail(c, cur)}
          </span>
          <span>{money(c.amount, cur)}</span>
        </div>
      ))}
      <div className="line">
        <span>Sell-on</span>
        <span>{o.sellOnPct}%</span>
      </div>
    </div>
  );
}

function ArmOutcome({ result, cur }: { result: ArmResult; cur: string }) {
  const a = result.arm;
  const pkg = (b: TrialBid) =>
    [money(b.upfront, cur) + " up front", b.instalments ? `${money(b.instalments, cur)} over ${b.instalmentMonths ?? "?"}m` : "", b.addons ? `${money(b.addons, cur)} add-ons` : "", b.sellOnPct ? `${b.sellOnPct}% sell-on` : ""]
      .filter(Boolean)
      .join(" · ");
  return (
    <div className="arm-outcome small">
      {a.opening ? (
        <div className="muted">
          He said open at {money(a.opening, cur)}
          {a.ceiling ? `, don't go above ${money(a.ceiling, cur)}` : ""}
          {a.clauses ? ` · ${a.clauses}` : ""}
        </div>
      ) : null}
      {a.bid && <div>Sent: {pkg(a.bid)}</div>}
      {a.outcome === "countered" && a.counter && <div>Their counter, accepted: {pkg(a.counter)}</div>}
      {result.cost ? (
        <div className="closed">
          Closed at <b>{money(result.cost.guaranteed, cur)}</b> guaranteed · {money(result.cost.headline, cur)} headline · worth {money(result.cost.perceived, cur)}
        </div>
      ) : (
        <div className="failed">No deal.</div>
      )}
      {a.notes && <div className="muted">{a.notes}</div>}
    </div>
  );
}

/** Screenshot drop for the club's counter: paste lands here while this box is the active one. */
function CounterCapture({
  id,
  active,
  activate,
  onRead,
  setStatus,
  children,
}: {
  id: string;
  active: boolean;
  activate: () => void;
  onRead: (f: BidFields) => void;
  setStatus: (s: { kind: "ok" | "err" | "busy"; text: string } | null) => void;
  children: React.ReactNode;
}) {
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const firefox = useIsFirefox();

  async function read(file: File) {
    setStatus({ kind: "busy", text: "Reading their counter…" });
    try {
      const fd = new FormData();
      fd.append("section", "counter");
      fd.append("files", file);
      const r = await fetch("/api/extract", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      const c = d.counter as TrialBid;
      onRead({
        upfront: c.upfront ? String(c.upfront) : "",
        instalments: c.instalments ? String(c.instalments) : "",
        instalmentMonths: c.instalmentMonths ? String(c.instalmentMonths) : "",
        addons: c.addons ? String(c.addons) : "",
        sellOnPct: c.sellOnPct ? String(c.sellOnPct) : "",
      });
      setStatus({ kind: "ok", text: "Counter read – check the figures." });
    } catch (e) {
      setStatus({ kind: "err", text: `${(e as Error).message} You can type the figures in instead.` });
    }
  }

  function take(file: File) {
    setShot((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return { file, url: URL.createObjectURL(file) };
    });
    read(file);
  }
  const takeRef = useRef(take);
  takeRef.current = take;

  // The newest open counter box takes pastes until another is clicked.
  const activateRef = useRef(activate);
  activateRef.current = activate;
  useEffect(() => {
    activateRef.current();
  }, [id]);

  useEffect(() => {
    if (!active) return;
    function onPaste(e: ClipboardEvent) {
      const imgs = imagesFromClipboard(e.clipboardData);
      if (!imgs.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      takeRef.current(imgs[0]);
    }
    window.addEventListener("paste", onPaste, { capture: true });
    return () => window.removeEventListener("paste", onPaste, { capture: true });
  }, [active]);

  return (
    <div className={`counter-panel ${active ? "" : "idle"}`} style={{ marginTop: 8 }} onClick={activate}>
      <div className="row">
        <b className="small">Their counter</b>
        <span className="muted small">{active ? "Snip FM's counter screen and press Ctrl+V. It lands here." : "Click here to make this the paste target."}</span>
        <span className="spacer" />
        {!firefox && (
          <button
            className="small"
            onClick={async (e) => {
              e.stopPropagation();
              try {
                const imgs = await readClipboardImages();
                if (!imgs.length) return setStatus({ kind: "err", text: "No image on the clipboard." });
                take(imgs[0]);
              } catch (err) {
                setStatus({ kind: "err", text: (err as Error).message });
              }
            }}
          >
            Paste
          </button>
        )}
        <label className="btn small" style={{ fontSize: 12, padding: "4px 8px" }}>
          Pick
          <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && take(e.target.files[0])} />
        </label>
        {shot && (
          <button className="small" onClick={() => read(shot.file)}>
            Read again
          </button>
        )}
      </div>
      {shot && (
        <div className="thumbs">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot.url} alt="Their counter" />
        </div>
      )}
      {children}
    </div>
  );
}

// ---------- the numbers ----------

function Summary({ blocks, cur }: { blocks: SummaryBlock[]; cur: string }) {
  const [key, setKey] = useState(blocks[0]?.key ?? "this");
  const block = blocks.find((b) => b.key === key) ?? blocks[0];
  if (!block) return null;
  const s = block.summary;
  if (!s.pairs) return null;
  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "–");

  const savingRow = (label: string, sv: { n: number; median: number; total: number; pct: number | null }) => (
    <tr key={label}>
      <td>{label}</td>
      <td className="num">{sv.n}</td>
      <td className={`num ${sv.median < 0 ? "good" : sv.median > 0 ? "bad" : ""}`}>{sv.n ? money(-sv.median, cur) : "–"}</td>
      <td className={`num ${sv.total < 0 ? "good" : sv.total > 0 ? "bad" : ""}`}>{sv.n ? money(-sv.total, cur) : "–"}</td>
      <td className="num">{sv.pct !== null && sv.n ? `${Math.round(-sv.pct * 100)}%` : "–"}</td>
    </tr>
  );

  return (
    <div className="panel">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>The numbers</h2>
        {blocks.length > 1 && (
          <div className="row" style={{ gap: 4 }}>
            {blocks.map((b) => (
              <button key={b.key} className={`small ${b.key === key ? "primary" : ""}`} onClick={() => setKey(b.key)}>
                {b.label}
              </button>
            ))}
          </div>
        )}
        <span className="spacer" />
        <span className="muted small">
          {s.pairs} pair{s.pairs === 1 ? "" : "s"} started · {s.complete} complete
        </span>
      </div>

      <div className="grid cols-2">
        <table>
          <thead>
            <tr>
              <th />
              <th className="num">DOF</th>
              <th className="num">Model</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Bids recorded</td>
              <td className="num">{s.dof.sent}</td>
              <td className="num">{s.model.sent}</td>
            </tr>
            <tr>
              <td>Deals closed</td>
              <td className="num">
                {s.dof.closed} <span className="muted small">({pct(s.dof.closed, s.dof.sent)})</span>
              </td>
              <td className="num">
                {s.model.closed} <span className="muted small">({pct(s.model.closed, s.model.sent)})</span>
              </td>
            </tr>
            <tr>
              <td className="muted">accepted outright / countered / rejected</td>
              <td className="num muted">
                {s.dof.acceptedOutright} / {s.dof.countered} / {s.dof.rejected}
              </td>
              <td className="num muted">
                {s.model.acceptedOutright} / {s.model.countered} / {s.model.rejected}
              </td>
            </tr>
            <tr>
              <td>Guaranteed cash spent</td>
              <td className="num">{money(s.dof.totalGuaranteed, cur)}</td>
              <td className="num">{money(s.model.totalGuaranteed, cur)}</td>
            </tr>
            <tr>
              <td>Cost per signing</td>
              <td className="num">{s.dof.costPerSigning !== null ? money(s.dof.costPerSigning, cur) : "–"}</td>
              <td className="num">{s.model.costPerSigning !== null ? money(s.model.costPerSigning, cur) : "–"}</td>
            </tr>
          </tbody>
        </table>

        <div>
          <table>
            <thead>
              <tr>
                <th>Model saving, players both closed</th>
                <th className="num">Pairs</th>
                <th className="num">Median</th>
                <th className="num">Total</th>
                <th className="num">vs DOF</th>
              </tr>
            </thead>
            <tbody>
              {savingRow("Guaranteed cash", s.matched.guaranteed)}
              {savingRow("Headline", s.matched.headline)}
              {savingRow("Perceived (model's credits)", s.matched.perceived)}
            </tbody>
          </table>
          <div className="small muted" style={{ marginTop: 8 }}>
            Of {s.complete} complete pair{s.complete === 1 ? "" : "s"}: {s.matched.guaranteed.n} both closed · {s.onlyDof} only the DOF closed · {s.onlyModel} only the model
            closed · {s.neither} neither.
          </div>
          {s.dofOpening.n > 0 && (
            <div className="small muted" style={{ marginTop: 4 }}>
              DOF&apos;s opening figure sat above the model&apos;s max {s.dofOpening.aboveMax}×, inside its bands {s.dofOpening.inBand}×, below its opening{" "}
              {s.dofOpening.belowOpening}×{s.ceilingVsMax !== null ? ` · his ceiling was ${Math.round(s.ceilingVsMax * 100)}% of the model's walk-away (median)` : ""}.
            </div>
          )}
          <div className="small muted" style={{ marginTop: 4 }}>
            Negative savings are shown as a cost. Guaranteed cash is the fair comparison; perceived uses the model&apos;s own add-on and instalment credits.
          </div>
        </div>
      </div>
    </div>
  );
}
