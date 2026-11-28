"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ClausePlayerSummary,
  ClauseStep,
  counterOf,
  MAX_CLAUSE,
  plannedTest1,
  Room,
  ROOM_LABEL,
  summariseClausePlayer,
  summariseClauseTest,
  TEST1_STEPS,
  TEST2_STEPS,
} from "@/lib/engine/clauseTest";
import { money, parseMoney } from "@/lib/engine/format";
import { ClauseOfferRecord, ClauseTestRecord, CounterOffer } from "@/lib/types";
import { ShotCapture, ShotRouter } from "./ShotRouter";
import { BidFields, EMPTY_BID, fieldsFromBid, hasMoney } from "./TrialBoard";

type Answer = ClauseOfferRecord["answer"];
const ROOM_PILL: Record<Room, string> = { room: "accepted", partial: "countered", none: "rejected", unknown: "considering" };
const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);

async function api(method: string, body?: unknown, query = "") {
  const r = await fetch(`/api/clause-test${query}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  return d;
}

function RoomPill({ room }: { room: Room | null }) {
  if (!room) return <span className="muted small">–</span>;
  return <span className={`pill ${ROOM_PILL[room]}`}>{ROOM_LABEL[room]}</span>;
}

export default function ClauseTestBoard({ tests, offers, cur }: { tests: ClauseTestRecord[]; offers: ClauseOfferRecord[]; cur: string }) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const rows = tests.map((t) => {
    const mine = offers.filter((o) => o.test_id === t.id);
    return { t, offers: mine, s: summariseClausePlayer(t, mine) };
  });
  const all = summariseClauseTest(rows);

  async function post(body: unknown) {
    setErr("");
    try {
      await api("POST", body);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  if (!tests.length)
    return (
      <div className="panel">
        <div className="row">
          <button className="primary" onClick={() => post({ kind: "seed" })}>
            Set up the 10 slots from the draw
          </button>
          <span className="muted small">One slot per top-10 club, with the random position and squad status from the plan already in.</span>
          {err && <span className="status err">{err}</span>}
        </div>
      </div>
    );

  return (
    <ShotRouter>
      <div className="panel">
        <div className="row" style={{ marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>Where it stands</h2>
          <span className="spacer" />
          <span className="muted small">
            Test 1 finished on {all.test1Done} of {all.players} players
          </span>
        </div>
        {all.test1Done > 0 && (
          <div className="checks" style={{ marginTop: 0, marginBottom: 10 }}>
            <div>
              Room under the clause: <b>{all.roomUnder}</b> of {all.test1Done} · room in how it&apos;s paid: <b>{all.roomStructure}</b> of {all.test1Done} · no room at all:{" "}
              <b>{all.noRoomAtAll}</b>
              {all.medianCRatio !== null && <> · lowest cash accepted, median {pct(all.medianCRatio)} of the clause</>}
            </div>
          </div>
        )}
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Player</th>
              <th className="num">Clause</th>
              <th>1a under R</th>
              <th>1b instalments</th>
              <th>1c add-ons</th>
              <th className="num">Lowest cash (C ÷ R)</th>
              <th className="num">Min up front at R</th>
              <th className="num">Max add-ons at R</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, s }) => (
              <tr key={t.id}>
                <td>{t.slot}</td>
                <td>
                  <a href={`#clause-${t.id}`}>{t.player_name || <span className="muted">{[t.position, t.status].filter(Boolean).join(" · ") || "Not picked"}</span>}</a>
                  {t.club && <span className="muted small"> · {t.club}</span>}
                </td>
                <td className="num">{t.clause ? money(t.clause, cur) : "–"}</td>
                {TEST1_STEPS.map((st) => (
                  <td key={st}>
                    <RoomPill room={s.test1[st]?.room ?? null} />
                  </td>
                ))}
                <td className="num">{s.C !== null ? `${money(s.C, cur)} (${pct(s.cRatio)})` : "–"}</td>
                <td className="num">{pct(s.minUpfrontShare)}</td>
                <td className="num">{pct(s.maxAddonShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="small muted" style={{ marginTop: 8 }}>
          Room = accepted. Room, partly = countered with something better for you than the clause in cash. No room = countered with the clause in cash, or rejected.
        </div>
      </div>

      {rows.map((r) => (
        <PlayerCard key={r.t.id} t={r.t} offers={r.offers} s={r.s} cur={cur} />
      ))}

      <div className="row" style={{ marginBottom: 16 }}>
        <button className="small" onClick={() => post({ kind: "player" })}>
          Add another player
        </button>
        {err && <span className="status err">{err}</span>}
      </div>
    </ShotRouter>
  );
}

// ---------- one player ----------

function PlayerCard({ t, offers, s, cur }: { t: ClauseTestRecord; offers: ClauseOfferRecord[]; s: ClausePlayerSummary; cur: string }) {
  const router = useRouter();
  const R = t.clause && t.clause > 0 ? t.clause : null;
  const [form, setForm] = useState<{ step: ClauseStep; offer?: ClauseOfferRecord; prefill?: { upfront: number; instalments: number; addons: number } } | null>(null);
  const planned = R ? plannedTest1(R) : [];
  const test2 = offers.filter((o) => o.step.startsWith("2"));
  const showTest2 =
    s.roomUnder === "room" || s.roomUnder === "partial" || s.roomStructure === "room" || s.roomStructure === "partial" || test2.length > 0 || s.next2A !== null || s.floorFound;

  async function patch(field: string, value: string) {
    await api("PATCH", { id: t.id, fields: { [field]: value } });
    router.refresh();
  }

  const input = (field: keyof ClauseTestRecord, label: string, placeholder: string, wide = false) => (
    <div className={`field ${wide ? "wide" : ""}`}>
      <label>{label}</label>
      <input
        defaultValue={field === "clause" ? (t.clause ? money(t.clause, cur).replace(cur, "") : "") : String(t[field] ?? "")}
        placeholder={placeholder}
        onBlur={(e) => {
          const cur0 = field === "clause" ? (t.clause ? money(t.clause, cur).replace(cur, "") : "") : String(t[field] ?? "");
          if (e.target.value !== cur0) patch(field, e.target.value).catch(() => undefined);
        }}
      />
    </div>
  );

  return (
    <div className="panel trial" id={`clause-${t.id}`}>
      <div className="row" style={{ marginBottom: 8 }}>
        <h2 style={{ margin: 0 }}>
          Slot {t.slot}
          {t.player_name ? ` · ${t.player_name}` : ""}
        </h2>
        <span className="muted small">{[t.position, t.status].filter(Boolean).join(" · ")}</span>
        <span className="spacer" />
        <button
          className="small danger"
          onClick={async () => {
            if (!confirm(`Delete slot ${t.slot}${t.player_name ? ` (${t.player_name})` : ""} and its offers?`)) return;
            await api("DELETE", undefined, `?kind=player&id=${t.id}`);
            router.refresh();
          }}
        >
          ✕
        </button>
      </div>
      <div className="fields">
        {input("club", "Club", "e.g. Villarreal")}
        {input("position", "Position", "e.g. FB")}
        {input("status", "Squad status (in your team)", "e.g. backup keeper")}
        {input("player_name", "Player", "Name")}
        {input("value_text", "Value", `e.g. ${cur}25M–${cur}30M`)}
        {input("clause", `Release clause R (${cur})`, "e.g. 64M")}
        {input("clause_type", "Clause type", "Minimum fee, all clubs")}
        {input("notes", "Notes (swaps from the draw, budget raised…)", "e.g. no Star Player GK with a sane clause, took Important Player", true)}
      </div>

      {R && R > MAX_CLAUSE && (
        <div className="verdict bad">
          Clause over {money(MAX_CLAUSE, cur)}: the plan skips this player. Take the next one you&apos;d give this position and status, or step the status
          down, and note the swap.
        </div>
      )}

      <h3 className="small" style={{ margin: "14px 0 6px" }}>
        TEST 1 · IS THERE WIGGLE ROOM?
      </h3>
      {!R ? (
        <p className="muted small" style={{ margin: 0 }}>
          Enter the release clause and the three offers to send are worked out for you.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Offer</th>
              <th>Send</th>
              <th>Their answer</th>
              <th>Wiggle room</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {planned.map((p) => {
              const rec = s.test1[p.step];
              return (
                <tr key={p.step}>
                  <td>
                    <b>{p.step}</b> <span className="muted small">{p.what}</span>
                  </td>
                  <td className="small">{pkg(p, cur)}</td>
                  <td className="small">{rec ? <OfferAnswer o={rec.offer} cur={cur} /> : <span className="muted">–</span>}</td>
                  <td>
                    <RoomPill room={rec?.room ?? null} />
                  </td>
                  <td className="num">
                    <button className="small" onClick={() => setForm(rec ? { step: p.step, offer: rec.offer } : { step: p.step, prefill: p })}>
                      {rec ? "Edit" : "Record"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {R && s.test1Done && !showTest2 && (
        <div className="verdict bad">No wiggle room: the clause is a fixed cash price for this player. Test 2 isn&apos;t needed.</div>
      )}

      {R && showTest2 && (
        <>
          <h3 className="small" style={{ margin: "14px 0 6px" }}>
            TEST 2 · WHERE IS THE ROOM?
          </h3>
          <div className="row small" style={{ marginBottom: 6 }}>
            {s.floorFound ? (
              <span className="good">
                2A done: lowest cash accepted is <b>{money(s.C, cur)}</b> ({pct(s.cRatio)} of the clause).
              </span>
            ) : s.next2A ? (
              <>
                <span>
                  2A next: try <b>{money(s.next2A, cur)}</b> in cash.
                </span>
                <button className="small" onClick={() => setForm({ step: "2A", prefill: { upfront: s.next2A!, instalments: 0, addons: 0 } })}>
                  Record it
                </button>
              </>
            ) : s.roomUnder === "room" ? null : (
              <span className="muted">No cash offer under the clause accepted yet, so 2A has nothing to halve.</span>
            )}
            <span className="spacer" />
            {TEST2_STEPS.map((x) => (
              <button key={x.step} className="small" onClick={() => setForm({ step: x.step })}>
                + {x.step}
              </button>
            ))}
          </div>
          {test2.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Step</th>
                  <th>Sent</th>
                  <th>Their answer</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {test2.map((o) => (
                  <tr key={o.id}>
                    <td>{o.step}</td>
                    <td className="small">
                      {pkg(o, cur)}
                      <span className="muted"> · {pct((o.upfront + o.instalments + o.addons) / R)} of R</span>
                    </td>
                    <td className="small">
                      <OfferAnswer o={o} cur={cur} />
                    </td>
                    <td className="num" style={{ whiteSpace: "nowrap" }}>
                      <button className="small" onClick={() => setForm({ step: o.step as ClauseStep, offer: o })}>
                        Edit
                      </button>{" "}
                      <button
                        className="small danger"
                        onClick={async () => {
                          if (!confirm("Delete this offer?")) return;
                          await api("DELETE", undefined, `?kind=offer&id=${o.id}`);
                          router.refresh();
                        }}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {form && <OfferForm key={`${form.step}-${form.offer?.id ?? "new"}`} testId={t.id} R={R} cur={cur} {...form} onDone={() => setForm(null)} />}
    </div>
  );
}

function pkg(o: { upfront: number; instalments: number; addons: number; sellOnPct?: number }, cur: string) {
  return [
    `${money(o.upfront, cur)} up front`,
    o.instalments ? `${money(o.instalments, cur)} instalments` : "",
    o.addons ? `${money(o.addons, cur)} add-ons` : "",
    o.sellOnPct ? `${o.sellOnPct}% sell-on` : "",
  ]
    .filter(Boolean)
    .join(" + ");
}

function OfferAnswer({ o, cur }: { o: ClauseOfferRecord; cur: string }) {
  const c = counterOf(o);
  return (
    <span>
      <span className={`pill ${o.answer}`}>{o.answer}</span>
      {c && <span className="muted"> → {pkg(c, cur)}</span>}
      {o.notes && <span className="muted"> · {o.notes}</span>}
    </span>
  );
}

// ---------- recording an offer ----------

function OfferForm({
  testId,
  R,
  cur,
  step: initialStep,
  offer,
  prefill,
  onDone,
}: {
  testId: number;
  R: number | null;
  cur: string;
  step: ClauseStep;
  offer?: ClauseOfferRecord;
  prefill?: { upfront: number; instalments: number; addons: number };
  onDone: () => void;
}) {
  const router = useRouter();
  const src = offer ?? prefill;
  const m = (n: number | undefined) => (n ? money(n, cur).replace(cur, "") : "");
  const [step, setStep] = useState<ClauseStep>(initialStep);
  const [sent, setSent] = useState({ upfront: m(src?.upfront), instalments: m(src?.instalments), addons: m(src?.addons) });
  const [answer, setAnswer] = useState<Answer | "">(offer?.answer ?? "");
  const existing = offer ? counterOf(offer) : null;
  const [counter, setCounter] = useState<BidFields>(() => (existing ? fieldsFromBid(existing, cur) : EMPTY_BID));
  const [notes, setNotes] = useState(offer?.notes ?? "");
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "busy"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const total = ["upfront", "instalments", "addons"].reduce((a, k) => a + (parseMoney(sent[k as keyof typeof sent]) ?? 0), 0);

  async function save() {
    if (!answer) return setStatus({ kind: "err", text: "Record their answer." });
    setSaving(true);
    setStatus(null);
    try {
      await api("POST", {
        kind: "offer",
        testId,
        id: offer?.id,
        step,
        ...sent,
        answer,
        counter: answer === "countered" && hasMoney(counter) ? counter : null,
        notes,
      });
      onDone();
      router.refresh();
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const field = (k: keyof typeof sent, label: string) => (
    <div className="field">
      <label>{label}</label>
      <input inputMode="decimal" value={sent[k]} onChange={(e) => setSent({ ...sent, [k]: e.target.value })} />
    </div>
  );
  const cField = (k: keyof BidFields, label: string) => (
    <div className="field">
      <label>{label}</label>
      <input inputMode="decimal" value={counter[k]} onChange={(e) => setCounter({ ...counter, [k]: e.target.value })} />
    </div>
  );

  return (
    <div className="arm model" style={{ marginTop: 10 }}>
      <div className="row">
        <b>{offer ? "Edit offer" : "Record an offer"}</b>
        <select value={step} onChange={(e) => setStep(e.target.value as ClauseStep)} style={{ width: "auto" }}>
          {[...TEST1_STEPS, ...TEST2_STEPS.map((x) => x.step)].map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
        <span className="spacer" />
        {R && total > 0 && <span className="muted small">Total {money(total, cur)} · {pct(total / R)} of the clause</span>}
      </div>
      <div className="fields">
        {field("upfront", `Up front (${cur})`)}
        {field("instalments", `Instalments total (${cur})`)}
        {field("addons", `Add-ons total (${cur})`)}
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <span className="small muted">Their answer:</span>
        {(["accepted", "countered", "rejected"] as Answer[]).map((a) => (
          <button key={a} className={`small ${answer === a ? "primary" : ""}`} onClick={() => setAnswer(a)}>
            {a}
          </button>
        ))}
      </div>
      {answer === "countered" && (
        <ShotCapture
          id={`clause:${testId}:counter`}
          section="counter"
          title="Their counter"
          hint="Snip FM's counter screen and press Ctrl+V. It lands here. The counter decides between room, partly and no room."
          onRead={(c) => setCounter(fieldsFromBid(c as CounterOffer, cur))}
          setStatus={setStatus}
        >
          <div className="fields">
            {cField("upfront", `Fee up front (${cur})`)}
            {cField("instalments", `Instalments total (${cur})`)}
            {cField("instalmentMonths", "Over months")}
            {cField("addons", `Add-ons total (${cur})`)}
            {cField("sellOnPct", "Sell-on %")}
          </div>
        </ShotCapture>
      )}
      <input placeholder="Notes (counter as worded, anything odd)" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ marginTop: 6 }} />
      {status && <div className={`status ${status.kind}`}>{status.text}</div>}
      <div className="row" style={{ marginTop: 6 }}>
        <button className="primary small" disabled={saving} onClick={save}>
          Save offer
        </button>
        <button className="small" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}
