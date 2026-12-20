"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import SteamPicker from "@/components/SteamPicker";
import { money, parseMoney } from "@/lib/engine/format";
import type { BidOption, TransferDraft } from "@/lib/transferIngest";
import { BID_OUTCOMES, BidOutcome, OUTCOME_LABELS } from "@/lib/types";

/**
 * Transfer ingester: the fallback for anyone without the BepInEx bid logger. Screenshots of FM's
 * offer screen are read into drafts – your bid, or the club's counter – matched to a player you've
 * already saved. Nothing goes into the bid log until you confirm a draft.
 */

type Status = "queued" | "reading" | "draft" | "saving" | "confirmed" | "discarded" | "error";
type Kind = "bid" | "counter";
/** What you did with their counter, as on the bid log's counter panel. */
type Reply = "pending" | "accepted" | "recountered";

interface Row {
  id: number;
  file: File;
  url: string;
  status: Status;
  message: string;
  draft?: TransferDraft;
  // Editable copy of the draft
  kind: Kind;
  playerId: number | null;
  bids: BidOption[];
  bidId: number | null;
  outcome: BidOutcome;
  test: boolean;
  /** Counter drafts: what you did next. */
  reply: Reply;
  /** Bid drafts: this bid is your reply to their counter. */
  isReply: boolean;
  upfront: string;
  instalments: string;
  months: string;
  addons: string;
  sellOn: string;
}

interface PlayerLite {
  id: number;
  name: string;
  club: string;
}

let nextId = 1;

const m = (n: number) => (n ? money(n) : "");

/** The bid a counter most likely answers: the newest one without a counter yet, else the newest. */
function defaultBid(bids: BidOption[]): number | null {
  return (bids.find((b) => !b.hasCounter) ?? bids[0])?.id ?? null;
}

/** A bid draft is most likely your reply to a counter when the newest bid already has one. */
function looksLikeReply(bids: BidOption[]): boolean {
  return !!bids[0]?.hasCounter;
}

type Terms = { upfront: number; instalments: number; addons: number; sellOnPct: number };
const near = (a: number, b: number) => Math.abs((a || 0) - (b || 0)) <= Math.max(1, 0.005 * Math.max(a || 0, b || 0));
/** Same figures, within FM's rounding. */
function sameOffer(a: Terms, b: Terms): boolean {
  return near(a.upfront, b.upfront) && near(a.instalments, b.instalments) && near(a.addons, b.addons) && near(a.sellOnPct, b.sellOnPct);
}

const total = (t: Terms) => (t.upfront || 0) + (t.instalments || 0) + (t.addons || 0);

/**
 * What confirming this counter does to the bid it answers, when that bid already has one:
 * the same counter or a higher one is ignored; a lower one replaces it. Compared on total cost.
 */
type Effect = "add" | "same" | "higher" | "lower";
function counterEffect(row: Row): { effect: Effect; bidId: number | null; old: number } {
  const bid = row.bids.find((b) => b.id === row.bidId);
  if (!bid?.counter) return { effect: "add", bidId: bid?.id ?? null, old: 0 };
  const n = (s: string) => parseMoney(s) ?? 0;
  const t = { upfront: n(row.upfront), instalments: n(row.instalments), addons: n(row.addons), sellOnPct: Number(row.sellOn) || 0 };
  const old = total(bid.counter);
  if (sameOffer(t, bid.counter)) return { effect: "same", bidId: bid.id, old };
  return { effect: total(t) < old ? "lower" : "higher", bidId: bid.id, old };
}

function bidLabel(b: BidOption): string {
  const parts = [money(b.upfront)];
  if (b.instalments) parts.push(`+ ${money(b.instalments)} inst`);
  if (b.addons) parts.push(`+ ${money(b.addons)} add-ons`);
  if (b.sellOnPct) parts.push(`${b.sellOnPct}% sell-on`);
  return `#${b.id} ${b.createdAt.slice(0, 10)} · ${parts.join(" ")} · ${OUTCOME_LABELS[b.outcome]}${b.test ? " · test" : ""}${b.hasCounter ? " · has counter" : ""}`;
}

export default function TransferIngestPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [players, setPlayers] = useState<PlayerLite[]>([]);
  const [running, setRunning] = useState(false);
  const [drag, setDrag] = useState(false);
  const queue = useRef<Row[]>([]);
  const runningRef = useRef(false);

  useEffect(() => {
    fetch("/api/transfer-ingest")
      .then((r) => r.json())
      .then((d) => setPlayers(d.players ?? []))
      .catch(() => undefined);
  }, []);

  function patch(id: number, p: Partial<Row>) {
    setRows((all) => all.map((r) => (r.id === id ? { ...r, ...p } : r)));
  }

  async function loadBids(playerId: number): Promise<BidOption[]> {
    const r = await fetch(`/api/transfer-ingest?player=${playerId}`, { cache: "no-store" });
    const d = await r.json();
    return d.bids ?? [];
  }

  async function run() {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    try {
      while (queue.current.length) {
        const row = queue.current.shift()!;
        patch(row.id, { status: "reading", message: "Reading…" });
        try {
          const fd = new FormData();
          fd.append("file", row.file);
          const r = await fetch("/api/transfer-ingest", { method: "POST", body: fd });
          const d = (await r.json()) as TransferDraft & { error?: string };
          if (!r.ok) throw new Error(d.error);
          if (d.kind === "other") {
            patch(row.id, { status: "error", message: "Not an offer screen.", draft: d });
            continue;
          }
          const t = d.terms;
          patch(row.id, {
            status: "draft",
            draft: d,
            kind: d.kind,
            playerId: d.playerId,
            bids: d.bids,
            bidId: defaultBid(d.bids),
            isReply: d.kind === "bid" && looksLikeReply(d.bids),
            outcome: d.outcome ?? (d.kind === "counter" ? "countered" : "considering"),
            upfront: m(t.upfront),
            instalments: m(t.instalments),
            months: t.instalmentMonths ? String(t.instalmentMonths) : "",
            addons: m(t.addons),
            sellOn: t.sellOnPct ? String(t.sellOnPct) : "",
            message: d.alreadyLogged
              ? `Looks already logged (bid #${d.alreadyLogged}).`
              : d.playerId
                ? "Check the figures, then confirm."
                : d.otherSave
                  ? `${d.name} is in the ${d.otherSave} save – switch save, then read again.`
                  : `${d.name ?? "This player"} isn't saved yet – add them with the Player ingester, or pick a player.`,
          });
        } catch (e) {
          patch(row.id, { status: "error", message: (e as Error).message });
        }
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }

  function add(files: File[]) {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    const fresh: Row[] = imgs.map((file) => ({
      id: nextId++,
      file,
      url: URL.createObjectURL(file),
      status: "queued",
      message: "Waiting…",
      kind: "bid",
      playerId: null,
      bids: [],
      bidId: null,
      outcome: "considering",
      test: false,
      reply: "pending",
      isReply: false,
      upfront: "",
      instalments: "",
      months: "",
      addons: "",
      sellOn: "",
    }));
    setRows((all) => [...all, ...fresh]);
    queue.current.push(...fresh);
    run();
  }

  async function pickPlayer(row: Row, playerId: number | null) {
    patch(row.id, { playerId, bids: [], bidId: null });
    if (!playerId) return;
    const bids = await loadBids(playerId);
    patch(row.id, { bids, bidId: defaultBid(bids), isReply: row.kind === "bid" && looksLikeReply(bids), message: "Check the figures, then confirm." });
  }

  async function confirm(row: Row) {
    if (!row.playerId) return patch(row.id, { message: "Pick the player first." });
    const n = (s: string) => parseMoney(s) ?? 0;
    const terms = {
      upfront: n(row.upfront),
      instalments: n(row.instalments),
      instalmentMonths: Number(row.months) || null,
      addons: n(row.addons),
      sellOnPct: Number(row.sellOn) || 0,
    };
    if (terms.upfront + terms.instalments + terms.addons <= 0) return patch(row.id, { message: "Enter at least the fee." });
    patch(row.id, { status: "saving", message: "Saving…" });
    try {
      if (row.kind === "bid") {
        const pr = await fetch(`/api/players/${row.playerId}`);
        const pd = await pr.json();
        if (!pr.ok) throw new Error(pd.error);
        const r = await fetch("/api/bids", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            playerId: row.playerId,
            player: pd.data,
            tier: row.isReply ? "counter" : "custom",
            outcome: row.outcome,
            custom: { upfront: terms.upfront, instalments: terms.instalments, addons: terms.addons, sellOnPct: terms.sellOnPct },
            notes: row.isReply ? "Reply to their counter – from screenshot (Transfer ingester)" : "From screenshot (Transfer ingester)",
            test: row.test,
          }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        patch(row.id, { status: "confirmed", message: `Logged as bid #${d.id}.` });
      } else {
        if (!row.bidId) throw new Error("A counter needs the bid it answers – log the bid first.");
        // That bid already has a counter: keep the same or a higher one as it is; a lower one replaces it.
        const fx = counterEffect(row);
        if (fx.effect === "same" || fx.effect === "higher") {
          patch(row.id, {
            status: "discarded",
            message:
              fx.effect === "same"
                ? `That counter is already on bid #${row.bidId} – nothing changed.`
                : `Bid #${row.bidId} already has a lower counter (${money(fx.old)}) – kept it, nothing changed.`,
          });
          return;
        }
        const r = await fetch(`/api/bids/${row.bidId}/counter`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ counter: terms, save: true, accepted: row.reply === "accepted" }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        const next =
          row.reply === "accepted"
            ? " Marked as accepted by you."
            : row.reply === "recountered"
              ? " Now add your reply's screenshot as a My bid draft (Reply to their counter ticked)."
              : "";
        patch(row.id, { status: "confirmed", message: `Counter saved on bid #${row.bidId}.${next}` });
      }
      // Other drafts for this player (a counter after this bid) need the fresh bid list.
      const bids = await loadBids(row.playerId);
      setRows((all) =>
        all.map((r) => (r.playerId === row.playerId && r.status === "draft" ? { ...r, bids, bidId: r.bidId && bids.some((b) => b.id === r.bidId) ? r.bidId : defaultBid(bids) } : r)),
      );
    } catch (e) {
      patch(row.id, { status: "draft", message: (e as Error).message });
    }
  }

  async function confirmAll() {
    // Top to bottom, so a bid is in the log before the counter below it is attached.
    for (const r of rows) if (r.status === "draft" && r.playerId && !r.draft?.alreadyLogged) await confirm(r);
  }

  function clearDone() {
    setRows((all) => {
      const keep = all.filter((r) => !["confirmed", "discarded", "error"].includes(r.status));
      all.filter((r) => !keep.includes(r)).forEach((r) => URL.revokeObjectURL(r.url));
      return keep;
    });
  }

  const count = (s: Status) => rows.filter((r) => r.status === s).length;
  const ready = rows.filter((r) => r.status === "draft" && r.playerId && !r.draft?.alreadyLogged).length;

  return (
    <>
      <h1>Transfer ingester</h1>
      <div
        className="panel"
        style={{ borderStyle: "dashed", borderColor: drag ? "var(--accent)" : undefined }}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          add(Array.from(e.dataTransfer.files));
        }}
      >
        <p className="muted small" style={{ marginTop: 0 }}>
          For when the bid logger mod isn&apos;t installed. Drop in screenshots of FM&apos;s offer screen – your bids and the clubs&apos;
          counters. Each is read into a draft and matched to a player you&apos;ve already saved (add new players with the{" "}
          <Link href="/ingest/players">Player ingester</Link> first). Nothing goes into the <Link href="/bids">bid log</Link> until you
          confirm it. Your own bids only – never the DOF&apos;s (Use DOF&apos;s Bid).
        </p>
        <div className="row">
          <label className="btn primary">
            Choose screenshots
            <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && add(Array.from(e.target.files))} />
          </label>
          <SteamPicker multiple onPick={add} />
          <span className="spacer" />
          {rows.length > 0 && (
            <span className="small muted">
              {count("draft")} draft{count("draft") === 1 ? "" : "s"} ({ready} ready) · {count("confirmed")} confirmed · {count("discarded")} discarded · {count("error")} not read
              {running && ` · ${count("queued") + count("reading")} to go`}
            </span>
          )}
          {ready > 0 && (
            <button className="primary small" onClick={confirmAll} disabled={running}>
              Confirm all ({ready})
            </button>
          )}
          {rows.length > 0 && (
            <button className="small" onClick={clearDone}>
              Clear finished
            </button>
          )}
        </div>
      </div>

      {rows.map((row) => {
        const open = row.status === "draft" || row.status === "saving";
        return (
          <div key={row.id} className="panel" style={{ opacity: row.status === "discarded" ? 0.5 : 1 }}>
            <div className="row" style={{ alignItems: "flex-start" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={row.url} alt={row.file.name} title={row.file.name} style={{ width: 160, borderRadius: 4 }} />
              <div style={{ flex: 1, minWidth: 320 }}>
                <div className="row">
                  <b>{row.draft?.name ?? row.file.name}</b>
                  {row.draft?.club && <span className="muted small">{row.draft.club}</span>}
                  <span className={`pill ${row.status === "confirmed" ? "accepted" : row.status === "error" ? "rejected" : row.status === "draft" ? "considering" : ""}`}>
                    {row.status}
                  </span>
                  <span className={`status ${row.draft?.alreadyLogged || row.status === "error" ? "err" : row.status === "confirmed" ? "ok" : ""} small`}>{row.message}</span>
                </div>
                {open && (
                  <>
                    <div className="row" style={{ marginTop: 8 }}>
                      <label className="small">
                        Screen{" "}
                        <select value={row.kind} onChange={(e) => patch(row.id, { kind: e.target.value as Kind })}>
                          <option value="bid">My bid</option>
                          <option value="counter">Their counter</option>
                        </select>
                      </label>
                      <label className="small">
                        Player{" "}
                        <select value={row.playerId ?? ""} onChange={(e) => pickPlayer(row, e.target.value ? Number(e.target.value) : null)}>
                          <option value="">– pick –</option>
                          {players.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                              {p.club ? ` (${p.club})` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      {row.kind === "bid" ? (
                        <>
                          <label className="small">
                            Outcome{" "}
                            <select value={row.outcome} onChange={(e) => patch(row.id, { outcome: e.target.value as BidOutcome })}>
                              {BID_OUTCOMES.map((o) => (
                                <option key={o} value={o}>
                                  {OUTCOME_LABELS[o]}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="small">
                            <input type="checkbox" checked={row.test} onChange={(e) => patch(row.id, { test: e.target.checked })} /> DOF test bid
                          </label>
                          <label className="small" title="Logs this bid as your reply to the club's counter, like Log reply on the bid log.">
                            <input type="checkbox" checked={row.isReply} onChange={(e) => patch(row.id, { isReply: e.target.checked })} /> Reply to their counter
                          </label>
                        </>
                      ) : (
                        <>
                        <label className="small">
                          Answers bid{" "}
                          <select value={row.bidId ?? ""} onChange={(e) => patch(row.id, { bidId: e.target.value ? Number(e.target.value) : null })}>
                            {!row.bids.length && <option value="">No bids for this player yet</option>}
                            {row.bids.map((b) => (
                              <option key={b.id} value={b.id}>
                                {bidLabel(b)}
                              </option>
                            ))}
                          </select>
                        </label>
                        {(() => {
                          const fx = counterEffect(row);
                          if (fx.effect === "same") return <span className="status small">Already on bid #{fx.bidId} – Confirm changes nothing.</span>;
                          if (fx.effect === "higher")
                            return <span className="status small">Bid #{fx.bidId} has a lower counter ({money(fx.old)}) – Confirm keeps it and changes nothing.</span>;
                          if (fx.effect === "lower")
                            return <span className="status err small">Lower than bid #{fx.bidId}&apos;s counter ({money(fx.old)}) – Confirm replaces it.</span>;
                          return null;
                        })()}
                        <label className="small">
                          You{" "}
                          <select value={row.reply} onChange={(e) => patch(row.id, { reply: e.target.value as Reply })}>
                            <option value="pending">haven&apos;t answered yet</option>
                            <option value="accepted">accepted their counter</option>
                            <option value="recountered">countered back</option>
                          </select>
                        </label>
                        </>
                      )}
                    </div>
                    <div className="row" style={{ marginTop: 8 }}>
                      <label className="small">
                        Fee <input style={{ width: 90 }} value={row.upfront} onChange={(e) => patch(row.id, { upfront: e.target.value })} />
                      </label>
                      <label className="small">
                        Instalments (total) <input style={{ width: 90 }} value={row.instalments} onChange={(e) => patch(row.id, { instalments: e.target.value })} />
                      </label>
                      <label className="small">
                        over months <input style={{ width: 50 }} value={row.months} onChange={(e) => patch(row.id, { months: e.target.value })} />
                      </label>
                      <label className="small">
                        Add-ons (total) <input style={{ width: 90 }} value={row.addons} onChange={(e) => patch(row.id, { addons: e.target.value })} />
                      </label>
                      <label className="small">
                        Sell-on % <input style={{ width: 50 }} value={row.sellOn} onChange={(e) => patch(row.id, { sellOn: e.target.value })} />
                      </label>
                      <span className="spacer" />
                      <button className="primary small" disabled={row.status === "saving" || !row.playerId} onClick={() => confirm(row)}>
                        Confirm
                      </button>
                      <button className="small" disabled={row.status === "saving"} onClick={() => patch(row.id, { status: "discarded", message: "Discarded." })}>
                        Discard
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}
