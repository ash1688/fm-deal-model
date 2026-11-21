"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { clauseDetail, money, parseMoney } from "@/lib/engine/format";
import { BidRecord, CounterAdvice, CounterOffer, DealOffer } from "@/lib/types";
import { imagesFromClipboard, readClipboardImages, useIsFirefox } from "./ShotSlot";
import SteamPicker from "./SteamPicker";

type Fields = Record<"upfront" | "instalments" | "instalmentMonths" | "addons" | "sellOnPct", string>;

const EMPTY: Fields = { upfront: "", instalments: "", instalmentMonths: "", addons: "", sellOnPct: "" };

function fromCounter(c: CounterOffer): Fields {
  const s = (n: number | null) => (n ? String(n) : "");
  return {
    upfront: s(c.upfront),
    instalments: s(c.instalments),
    instalmentMonths: s(c.instalmentMonths),
    addons: s(c.addons),
    sellOnPct: s(c.sellOnPct),
  };
}

function initialFields(bid: BidRecord): Fields {
  if (bid.counter_detail) {
    try {
      return fromCounter(JSON.parse(bid.counter_detail));
    } catch {
      // fall through to the headline total
    }
  }
  // Older counters were logged as one total – start from that as the fee.
  return bid.counter_amount ? { ...EMPTY, upfront: String(bid.counter_amount) } : EMPTY;
}

const VERDICT: Record<CounterAdvice["verdict"], { label: string; pill: string }> = {
  accept: { label: "Accept", pill: "accepted" },
  meet: { label: "Meet halfway", pill: "countered" },
  max: { label: "Final offer", pill: "rejected" },
  walk: { label: "Walk away", pill: "rejected" },
};

export default function CounterPanel({ bid, cur, onClose }: { bid: BidRecord; cur: string; onClose: () => void }) {
  const router = useRouter();
  const [fields, setFields] = useState<Fields>(() => initialFields(bid));
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "busy"; text: string } | null>(null);
  const firefox = useIsFirefox();
  const [advice, setAdvice] = useState<CounterAdvice | null>(null);
  const [adviceErr, setAdviceErr] = useState("");
  const [saving, setSaving] = useState(false);

  const amt = (s: string) => (s.trim() ? parseMoney(s) ?? 0 : 0);
  const hasAmount = amt(fields.upfront) + amt(fields.instalments) + amt(fields.addons) > 0;

  async function read(file: File) {
    setStatus({ kind: "busy", text: "Reading their counter…" });
    try {
      const fd = new FormData();
      fd.append("section", "counter");
      fd.append("files", file);
      const r = await fetch("/api/extract", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setFields(fromCounter(d.counter));
      setStatus({ kind: "ok", text: "Counter read – check the figures below." });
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

  // While the panel is open, an image paste is their counter – catch it before the evaluator's paste slots do.
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const imgs = imagesFromClipboard(e.clipboardData);
      if (!imgs.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      takeRef.current(imgs[0]);
    }
    window.addEventListener("paste", onPaste, { capture: true });
    return () => window.removeEventListener("paste", onPaste, { capture: true });
  }, []);

  // Re-price whenever the figures change.
  useEffect(() => {
    if (!hasAmount) {
      setAdvice(null);
      setAdviceErr("");
      return;
    }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/bids/${bid.id}/counter`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ counter: fields }),
      });
      const d = await r.json();
      if (!r.ok) {
        setAdvice(null);
        setAdviceErr(d.error);
      } else {
        setAdvice(d.advice);
        setAdviceErr("");
      }
    }, 300);
    return () => clearTimeout(t);
  }, [fields, bid.id, hasAmount]);

  async function saveCounter(accepted = false): Promise<boolean> {
    const r = await fetch(`/api/bids/${bid.id}/counter`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ counter: fields, save: true, accepted }),
    });
    const d = await r.json();
    if (!r.ok) {
      setStatus({ kind: "err", text: d.error });
      return false;
    }
    return true;
  }

  async function save(accepted = false) {
    setSaving(true);
    if (await saveCounter(accepted)) {
      router.refresh();
      onClose();
    }
    setSaving(false);
  }

  async function saveAndLog(next: DealOffer) {
    setSaving(true);
    try {
      if (!(await saveCounter())) return;
      const player = JSON.parse(bid.snapshot).player;
      const r = await fetch("/api/bids", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          playerId: bid.player_id,
          player,
          offer: next,
          tier: "counter",
          outcome: "considering",
          notes: `Reply to their counter on the ${bid.tier} bid`,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      router.refresh();
      onClose();
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const field = (k: keyof Fields, label: string, placeholder: string) => (
    <div className="field">
      <label>{label}</label>
      <input inputMode="decimal" placeholder={placeholder} value={fields[k]} onChange={(e) => setFields((f) => ({ ...f, [k]: e.target.value }))} />
    </div>
  );

  return (
    <div className="counter-panel">
      <div className="row">
        <b>Their counter to your {bid.tier} bid</b>
        <span className="muted small">Snip FM&apos;s counter screen and press Ctrl+V. It lands here while this panel is open.</span>
        <span className="spacer" />
        {!firefox && (
          <button
            className="small"
            onClick={async () => {
              try {
                const imgs = await readClipboardImages();
                if (!imgs.length) return setStatus({ kind: "err", text: "No image on the clipboard." });
                take(imgs[0]);
              } catch (e) {
                setStatus({ kind: "err", text: (e as Error).message });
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
        <button className="small" onClick={onClose}>
          Close
        </button>
      </div>

      {shot && (
        <div className="thumbs">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot.url} alt="Their counter" />
        </div>
      )}
      {status && <div className={`status ${status.kind}`}>{status.text}</div>}

      <div className="fields">
        {field("upfront", `Fee up front (${cur})`, "e.g. 1.2M")}
        {field("instalments", `Instalments total (${cur})`, "e.g. 300K")}
        {field("instalmentMonths", "Over months", "e.g. 24")}
        {field("addons", `Add-ons total (${cur})`, "e.g. 250K")}
        {field("sellOnPct", "Sell-on %", "e.g. 10")}
      </div>

      {adviceErr && <div className="status err">{adviceErr}</div>}
      {advice && (
        <div className="counter-advice">
          <div className="row">
            <span className={`pill ${VERDICT[advice.verdict].pill}`}>{VERDICT[advice.verdict].label}</span>
            <span className="small muted">
              Worth {money(advice.perceived, cur)} · {Math.round(advice.vsTarget * 100)}% of your target
            </span>
          </div>
          <p style={{ margin: "6px 0" }}>{advice.summary}</p>
          {advice.next && <NextBid o={advice.next} cur={cur} />}
          <div className="row">
            <button className="primary" disabled={saving} onClick={() => save(true)} title="You took their counter as it stood">
              I accepted their counter
            </button>
            <button disabled={saving} onClick={() => save(false)}>
              Save their counter
            </button>
            {advice.next && (
              <button disabled={saving} onClick={() => saveAndLog(advice.next!)}>
                Save counter and log this bid as pending
              </button>
            )}
          </div>
        </div>
      )}
      {!advice && hasAmount && !adviceErr && <div className="status busy">Pricing their counter…</div>}
    </div>
  );
}

function NextBid({ o, cur }: { o: DealOffer; cur: string }) {
  return (
    <div className="counter-next">
      <div className="small muted">Bid to send back · worth {money(o.perceived, cur)} to them</div>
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
      {o.sellOnPct > 0 && (
        <div className="line">
          <span>Sell-on</span>
          <span>{o.sellOnPct}%</span>
        </div>
      )}
    </div>
  );
}
