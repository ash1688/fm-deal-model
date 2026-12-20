"use client";

import { useContext, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { money, parseMoney } from "@/lib/engine/format";
import { closedPackage, parseArm } from "@/lib/engine/trial";
import { DofBidRecord, TrialBid, TrialOutcome } from "@/lib/types";
import { ShotCapture, ShotRouter, ShotTargets } from "./ShotRouter";
import { BidFields, fieldsFromBid, hasMoney } from "./TrialBoard";

interface PlayerPick {
  id: number;
  name: string;
  club: string;
}

const pkg = (b: TrialBid, cur: string) =>
  [
    money(b.upfront, cur) + " up front",
    b.instalments ? `${money(b.instalments, cur)} over ${b.instalmentMonths ?? "?"}m` : "",
    b.addons ? `${money(b.addons, cur)} add-ons` : "",
    b.sellOnPct ? `${b.sellOnPct}% sell-on` : "",
  ]
    .filter(Boolean)
    .join(" · ");

/** The DOF evaluate page: record your DOF's suggested bid on a player and the club's answer. Never touches the bid log. */
export default function DofBidBoard({ players, dofBids, cur, initialPlayer }: { players: PlayerPick[]; dofBids: DofBidRecord[]; cur: string; initialPlayer: string }) {
  const [pick, setPick] = useState(initialPlayer);
  const done = new Map(dofBids.filter((d) => d.player_id).map((d) => [d.player_id!, d]));
  const existing = pick ? done.get(Number(pick)) ?? null : null;

  return (
    <ShotRouter>
      <div className="panel">
        <div className="row">
          <h2 style={{ margin: 0 }}>Player</h2>
          <select value={pick} onChange={(e) => setPick(e.target.value)} style={{ minWidth: 260 }}>
            <option value="">Saved player…</option>
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.club}
                {done.has(p.id) ? " ✓" : ""}
              </option>
            ))}
          </select>
          <span className="spacer" />
          <span className="muted small">✓ = DOF bid already recorded. Picking one lets you edit it.</span>
        </div>
      </div>

      {pick && <DofBidForm key={pick} playerId={Number(pick)} existing={existing} cur={cur} onSaved={() => setPick("")} />}

      <div className="panel">
        <h2>DOF bids recorded</h2>
        {dofBids.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>
            None yet.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th>DOF suggested</th>
                <th>Sent</th>
                <th>Answer</th>
                <th>Closed at</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {dofBids.map((d) => (
                <DofRow key={d.id} d={d} cur={cur} onEdit={() => d.player_id && setPick(String(d.player_id))} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </ShotRouter>
  );
}

function DofRow({ d, cur, onEdit }: { d: DofBidRecord; cur: string; onEdit: () => void }) {
  const router = useRouter();
  const a = parseArm(d.data);
  const closed = closedPackage(a);
  return (
    <tr>
      <td>{d.player_id ? <Link href={`/players/${d.player_id}`}>{d.player_name}</Link> : d.player_name}</td>
      <td className="small muted">
        {a.opening ? `open ${money(a.opening, cur)}` : "–"}
        {a.ceiling ? `, max ${money(a.ceiling, cur)}` : ""}
      </td>
      <td className="small">{a.bid ? pkg(a.bid, cur) : "–"}</td>
      <td>{a.outcome ? <span className={`pill ${a.outcome}`}>{a.outcome}</span> : <span className="pill considering">waiting</span>}</td>
      <td className="small">{closed ? money(closed.upfront + closed.instalments, cur) + " guaranteed" : a.outcome === "rejected" ? "No deal" : "–"}</td>
      <td className="num" style={{ whiteSpace: "nowrap" }}>
        {d.player_id && (
          <button className="small" onClick={onEdit}>
            Edit
          </button>
        )}{" "}
        <button
          className="small danger"
          onClick={async () => {
            if (!confirm(`Delete the DOF bid on ${d.player_name}?`)) return;
            await fetch(`/api/dof-bids/${d.id}`, { method: "DELETE" });
            router.refresh();
          }}
        >
          ✕
        </button>
      </td>
    </tr>
  );
}

function DofBidForm({ playerId, existing, cur, onSaved }: { playerId: number; existing: DofBidRecord | null; cur: string; onSaved: () => void }) {
  const router = useRouter();
  const { activate } = useContext(ShotTargets);
  const a = existing ? parseArm(existing.data) : null;
  const dofBox = `dof:${playerId}`;
  const counterBox = `dof:${playerId}:counter`;
  const m = (n: number | null | undefined) => (n ? money(n, cur).replace(cur, "") : "");
  const [bid, setBid] = useState<BidFields>(() => fieldsFromBid(a?.bid ?? null, cur));
  const [outcome, setOutcome] = useState<TrialOutcome | "">(a?.outcome ?? "");
  const [counter, setCounter] = useState<BidFields>(() => fieldsFromBid(a?.counter ?? null, cur));
  const [opening, setOpening] = useState(m(a?.opening));
  const [ceiling, setCeiling] = useState(m(a?.ceiling));
  const [clauses, setClauses] = useState(a?.clauses ?? "");
  const [notes, setNotes] = useState(a?.notes ?? "");
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "busy"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!hasMoney(bid)) return setStatus({ kind: "err", text: "Enter the bid that was sent (at least the fee)." });
    if (outcome === "countered" && !hasMoney(counter)) return setStatus({ kind: "err", text: "Enter the figures from their counter." });
    setSaving(true);
    setStatus(null);
    try {
      // Money goes over as typed ("700K", "1.2M"); the server parses it.
      const data = {
        bid,
        outcome: outcome || null,
        counter: outcome === "countered" ? counter : null,
        opening: parseMoney(opening) ?? null,
        ceiling: parseMoney(ceiling) ?? null,
        clauses,
        notes,
      };
      const r = await fetch("/api/dof-bids", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ playerId, data }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      onSaved();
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
    <div className="panel">
      <h2>{existing ? "Edit the DOF's bid" : "The DOF's bid"}</h2>
      <ShotCapture
        id={dofBox}
        section="dof"
        title="Your DOF's suggestion"
        hint="Snip the offer screen with your DOF's bubbles and press Ctrl+V. It fills the fields below."
        onRead={(d) => {
          const s = d as { opening?: number | null; ceiling?: number | null; clauses?: string } & TrialBid;
          if (s.opening) setOpening(m(s.opening));
          if (s.ceiling) setCeiling(m(s.ceiling));
          if (s.clauses) setClauses(s.clauses);
          if (s.upfront || s.instalments || s.addons) setBid(fieldsFromBid(s, cur));
        }}
        setStatus={setStatus}
      />
      <div className="fields" style={{ marginTop: 8 }}>
        <div className="field">
          <label>Their opening figure ({cur})</label>
          <input inputMode="decimal" placeholder="e.g. 1M" value={opening} onChange={(e) => setOpening(e.target.value)} />
        </div>
        <div className="field">
          <label>Don&apos;t go above ({cur})</label>
          <input inputMode="decimal" placeholder="e.g. 1.1M" value={ceiling} onChange={(e) => setCeiling(e.target.value)} />
        </div>
        <div className="field wide">
          <label>Their clauses, as worded</label>
          <input placeholder="e.g. 180K after 20 league appearances" value={clauses} onChange={(e) => setClauses(e.target.value)} />
        </div>
      </div>
      <div className="small muted" style={{ marginTop: 8 }}>
        The bid you sent on your DOF&apos;s advice (the Use … Suggestion button). Filled from the paste, or type it:
      </div>
      {bidFields(bid, setBid)}

      <div className="row" style={{ marginTop: 8 }}>
        <span className="small muted">Their answer:</span>
        {(["accepted", "countered", "rejected"] as TrialOutcome[]).map((o) => (
          <button
            key={o}
            className={`small ${outcome === o ? "primary" : ""}`}
            onClick={() => {
              setOutcome(outcome === o ? "" : o);
              if (o === "countered") activate(counterBox); // their counter is the next thing to paste
            }}
          >
            {o}
          </button>
        ))}
        <span className="muted small">Leave it unset to save the bid and record the answer later.</span>
      </div>

      {outcome === "countered" && (
        <ShotCapture
          id={counterBox}
          section="counter"
          title="Their counter, accepted as it stands"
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
          Save DOF bid
        </button>
        <button className="small" onClick={onSaved}>
          Cancel
        </button>
      </div>
    </div>
  );
}
