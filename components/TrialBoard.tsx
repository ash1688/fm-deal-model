"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clauseDetail, money, parseMoney } from "@/lib/engine/format";
import { ArmResult, TrialSummary, TrialView, viewTrial } from "@/lib/engine/trial";
import { BidSnapshot, DealOffer, TrialArmId, TrialBid, TrialOutcome, TrialRecord } from "@/lib/types";
import { imagesFromClipboard, readClipboardImages, useIsFirefox, usePasteFocus } from "./ShotSlot";
import SteamPicker from "./SteamPicker";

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
  // Every screenshot box on the page registers here, and one window listener routes each paste
  // to the chosen box – or, if none is chosen (or the chosen one has gone), to the top-most box still open.
  const [capture, setCapture] = useState<string | null>(null);
  const pasteArea = usePasteFocus<HTMLDivElement>();
  const captureRef = useRef(capture);
  captureRef.current = capture;
  const boxes = useRef(new Map<string, ShotBox>());
  const register = useCallback((id: string, box: ShotBox) => {
    boxes.current.set(id, box);
    // A box that goes away is simply no longer in the map; the chosen id is left alone so the same box
    // is the target again if it comes back (and so StrictMode's rehearsal unmount can't wipe a fresh choice).
    return () => void boxes.current.delete(id);
  }, []);
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const imgs = imagesFromClipboard(e.clipboardData);
      if (!imgs.length) return; // text paste into a field – leave it alone
      const map = boxes.current;
      let id = captureRef.current;
      let fallback = false;
      if (!id || !map.has(id)) {
        const top = [...map.entries()].sort(([, a], [, b]) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0];
        if (!top) return;
        id = top[0];
        fallback = true;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      const box = map.get(id)!;
      setCapture(id);
      if (fallback) box.el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      box.take(imgs[0]);
    }
    window.addEventListener("paste", onPaste, { capture: true });
    return () => window.removeEventListener("paste", onPaste, { capture: true });
  }, []);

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
        <ShotTargets.Provider value={{ active: capture, activate: setCapture, register }}>
          <div ref={pasteArea} tabIndex={-1} style={{ outline: "none" }}>
            {views.map((v) => (
              <TrialCard key={v.trial.id} v={v} cur={cur} />
            ))}
          </div>
        </ShotTargets.Provider>
      )}
    </>
  );
}

// ---------- one player ----------

function TrialCard({ v, cur }: { v: TrialView; cur: string }) {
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
          <span className="small muted" title={`Calibration when frozen: ${val.calibrationSource}`}>
            FM value {money(snap!.valuation.baseValue, cur)} · model opening {money(val.expected * 0.8, cur)} · target {money(val.expected, cur)} · max{" "}
            {money(val.walkAway, cur)} · ×{val.calibration} test calibration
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
        <ArmPanel trialId={t.id} arm="dof" result={v.dof} snap={snap} cur={cur} />
        <ArmPanel trialId={t.id} arm="model" result={v.model} snap={snap} cur={cur} />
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
}: {
  trialId: number;
  arm: TrialArmId;
  result: ArmResult;
  snap: BidSnapshot | null;
  cur: string;
}) {
  const router = useRouter();
  const { activate } = useContext(ShotTargets);
  const dofBox = `${trialId}:dof`;
  const counterBox = `${trialId}:${arm}:counter`;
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
          <button
            className="small"
            onClick={() => {
              setOpen(true);
              // The box this click brings back takes the next paste.
              if (arm === "dof") activate(dofBox);
              else if (outcome === "countered") activate(counterBox);
            }}
          >
            Edit
          </button>
        )}
      </div>

      {arm === "model" && offer && <ModelOffer o={offer} cur={cur} />}

      {result.done && !open && <ArmOutcome result={result} cur={cur} />}

      {open && (
        <>
          {arm === "dof" && (
            <ShotCapture
              id={dofBox}
              section="dof"
              title="His suggestion"
              hint="Snip the offer screen with Hudson's bubbles and press Ctrl+V. It fills the fields below."
              onRead={(d) => {
                const s = d as { opening?: number | null; ceiling?: number | null; clauses?: string } & TrialBid;
                if (s.opening) setOpening(money(s.opening, cur).replace(cur, ""));
                if (s.ceiling) setCeiling(money(s.ceiling, cur).replace(cur, ""));
                if (s.clauses) setClauses(s.clauses);
                if (s.upfront || s.instalments || s.addons) setBid(fieldsFromBid(s, cur));
              }}
              setStatus={setStatus}
            />
          )}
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
            {arm === "dof"
              ? "The bid you sent on his advice (Use Hudson's Suggestion). Filled from the paste, or type it:"
              : "The bid you sent. Prefilled from the frozen offer, change it only if FM made you."}
          </div>
          {bidFields(bid, setBid)}

          <div className="row" style={{ marginTop: 8 }}>
            <span className="small muted">Their answer:</span>
            {(["accepted", "countered", "rejected"] as TrialOutcome[]).map((o) => (
              <button
                key={o}
                className={`small ${outcome === o ? "primary" : ""}`}
                onClick={() => {
                  setOutcome(o);
                  if (o === "countered") activate(counterBox); // their counter is the next thing to paste
                }}
              >
                {o}
              </button>
            ))}
          </div>

          {outcome === "countered" && (
            <ShotCapture
              id={counterBox}
              section="counter"
              title="Their counter"
              hint="Snip FM's counter screen and press Ctrl+V. It lands here."
              onRead={(c) => setCounter(fieldsFromBid(c as TrialBid, cur))}
              setStatus={setStatus}
            >
              {bidFields(counter, setCounter)}
            </ShotCapture>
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

type ShotBox = { el: HTMLElement; take: (file: File) => void };

/** The board's paste routing: which box is the target, and every box that is currently on the page. */
const ShotTargets = createContext<{
  active: string | null;
  activate: (id: string) => void;
  register: (id: string, box: ShotBox) => () => void;
}>({ active: null, activate: () => undefined, register: () => () => undefined });

/** Screenshot drop: a paste lands in whichever box is the target, and the AI reads it into the fields. */
function ShotCapture({
  id,
  section,
  title,
  hint,
  onRead,
  setStatus,
  children,
}: {
  id: string;
  section: "counter" | "dof";
  title: string;
  hint: string;
  onRead: (data: unknown) => void;
  setStatus: (s: { kind: "ok" | "err" | "busy"; text: string } | null) => void;
  children?: React.ReactNode;
}) {
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const firefox = useIsFirefox();
  const { active: activeId, activate, register } = useContext(ShotTargets);
  const active = activeId === id;
  const el = useRef<HTMLDivElement>(null);

  async function read(file: File) {
    setStatus({ kind: "busy", text: section === "dof" ? "Reading his suggestion…" : "Reading their counter…" });
    try {
      const fd = new FormData();
      fd.append("section", section);
      fd.append("files", file);
      const r = await fetch("/api/extract", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      onRead(section === "dof" ? d.dof : d.counter);
      setStatus({ kind: "ok", text: section === "dof" ? "Suggestion read – check the figures." : "Counter read – check the figures." });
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

  // On the page = reachable by paste. Which box gets it is the board's call (see TrialBoard).
  useEffect(() => register(id, { el: el.current!, take: (f) => takeRef.current(f) }), [id, register]);

  return (
    <div ref={el} className={`counter-panel ${active ? "" : "idle"}`} style={{ marginTop: 8 }} onClick={() => activate(id)}>
      <div className="row">
        <b className="small">{title}</b>
        <span className="muted small">{active ? hint : "Click here to make this the paste target."}</span>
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
        <SteamPicker multiple={false} onPick={(files) => files[0] && take(files[0])} />
        {shot && (
          <button className="small" onClick={() => read(shot.file)}>
            Read again
          </button>
        )}
      </div>
      {shot && (
        <div className="thumbs">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot.url} alt={title} />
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
