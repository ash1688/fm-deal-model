"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ToastStack, useToasts } from "./Toasts";
import ShotSlot, { EMPTY_SLOT, SlotState, imagesFromClipboard, usePasteFocus } from "./ShotSlot";
import { clauseDetail, money } from "@/lib/engine/format";
import { totalCost } from "@/lib/engine/valuation";
import { bidJson } from "@/lib/engine/bidJson";
import { DealOffer, EMPTY_PLAYER, PlayerInput, ShotSection, Valuation, DealAdvice } from "@/lib/types";
import { CA_COLUMN_LABEL, CaColumn } from "@/lib/engine/caModel";
import { Pronouns, pronounsFor, SHE } from "@/lib/pronouns";

/** She/he for the active save, so the men's save doesn't read "her". */
const Who = createContext<Pronouns>(SHE);

/** What /api/extract returns alongside a profile read. */
type CaRead =
  | { error: string }
  | { sampleId: number; column: CaColumn; estimate: { ca: number; error: number; column: CaColumn; source: "prior" | "learned"; filled?: string[] }; missing?: undefined }
  | { sampleId: number; column: CaColumn | null; estimate: null; missing: string[] };

/** One line under Scouting: the estimate, its error and what it's based on. */
function CaNote({ player }: { player: PlayerInput }) {
  if (player.realCA !== null)
    return <p className="muted small" style={{ marginTop: 8 }}>Sell-on valued from the real CA ({player.realCA}).</p>;
  if (player.estimatedCA === null)
    return <p className="muted small" style={{ marginTop: 8 }}>Read a profile screenshot to estimate CA from the attributes (<a href="/ca">CA model</a>).</p>;
  const pos = player.caColumn ? CA_COLUMN_LABEL[player.caColumn as CaColumn] ?? player.caColumn : "";
  return (
    <p className="muted small" style={{ marginTop: 8 }}>
      CA ≈ {player.estimatedCA}{player.caError !== null ? ` ±${player.caError}` : ""}{pos ? ` as ${pos}` : ""}. Enter the real CA if you know it and the model learns from it (<a href="/ca">CA model</a>).
    </p>
  );
}

type Evaluation = { valuation: Valuation; deal: DealAdvice; currency: string };
const SECTIONS: ShotSection[] = ["profile", "career", "eligibility", "agent"];
const SLOT_NAME: Record<ShotSection, string> = { profile: "Profile", career: "Career", eligibility: "Eligibility", agent: "Agent talks" };

type FieldDef =
  | { k: keyof PlayerInput; label: string; type: "text" | "number"; step?: string; wide?: boolean }
  | { k: keyof PlayerInput; label: string; type: "select"; options: [string, string][] }
  | { k: keyof PlayerInput; label: string; type: "check" }
  | { k: keyof PlayerInput; label: string; type: "textarea" };

const GROUPS: { title: string; fields: FieldDef[] }[] = [
  {
    title: "Player",
    fields: [
      { k: "name", label: "Name", type: "text" },
      { k: "age", label: "Age", type: "number" },
      { k: "nationality", label: "Nationality", type: "text" },
      { k: "club", label: "Club", type: "text" },
      { k: "league", label: "League", type: "text" },
      { k: "position", label: "Position (as FM shows)", type: "text" },
      { k: "positionGroup", label: "Position group", type: "select", options: [["GK", "GK"], ["DEF", "Defender"], ["MID", "Midfielder"], ["ATT", "Attacker"]] },
    ],
  },
  {
    title: "Value & contract",
    fields: [
      { k: "valueLow", label: "Value low", type: "number" },
      { k: "valueHigh", label: "Value high", type: "number" },
      { k: "releaseClause", label: "Release clause", type: "number" },
      { k: "loanOptionFee", label: "Loan option fee", type: "number" },
      { k: "wage", label: "Current wage p/w", type: "number" },
      { k: "contractMonthsLeft", label: "Contract months left", type: "number" },
      {
        k: "squadStatus",
        label: "Squad status at club",
        type: "select",
        options: [["key", "Key player"], ["first", "First team"], ["hot_prospect", "Hot prospect"], ["rotation", "Rotation"], ["backup", "Backup"], ["youngster", "Youngster"], ["not_needed", "Not needed"]],
      },
      {
        k: "clubFinances",
        label: "Selling club finances",
        type: "select",
        options: [["rich", "Rich"], ["secure", "Secure"], ["okay", "Okay"], ["insecure", "Insecure"], ["in_debt", "In debt"]],
      },
      { k: "transferListed", label: "Transfer listed", type: "check" },
      { k: "wantsToLeave", label: "Wants to leave", type: "check" },
    ],
  },
  {
    title: "Career apps & rating",
    fields: [
      { k: "lastSeasonApps", label: "Last season apps", type: "number" },
      { k: "lastSeasonGoals", label: "Last season goals", type: "number" },
      { k: "lastSeasonRating", label: "Last season av rating", type: "number", step: "0.01" },
      { k: "careerApps", label: "Career apps", type: "number" },
      { k: "careerGoals", label: "Career goals", type: "number" },
      { k: "careerRating", label: "Career av rating", type: "number", step: "0.01" },
    ],
  },
  {
    title: "Eligibility",
    fields: [
      { k: "workPermit", label: "Work permit", type: "select", options: [["unknown", "Unknown"], ["ok", "Eligible / not needed"], ["needs", "Needs permit"]] },
      { k: "homegrown", label: "Homegrown status", type: "text" },
      { k: "regen", label: "Regen (German players: only regens get capped)", type: "check" },
      { k: "intlCaps", label: "International caps", type: "number" },
      { k: "intlGoals", label: "International goals", type: "number" },
      { k: "eligibilityNotes", label: "Eligibility notes", type: "text", wide: true },
    ],
  },
  {
    title: "Agent talks",
    fields: [
      { k: "interest", label: "Interested in move", type: "select", options: [["unknown", "Unknown"], ["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"]] },
      { k: "clubPriceHint", label: "Club would accept ~", type: "number" },
      { k: "agentWageDemand", label: "Wage demand p/w", type: "number" },
      { k: "agentFee", label: "Agent fee", type: "number" },
      { k: "contractYearsWanted", label: "Contract years wanted", type: "number" },
    ],
  },
  {
    title: "Scouting",
    fields: [
      { k: "scoutKnowledge", label: "Scout knowledge %", type: "number" },
      { k: "currentStars", label: "Current ability ★", type: "number", step: "0.5" },
      { k: "potentialStars", label: "Potential ability ★", type: "number", step: "0.5" },
      { k: "estimatedCA", label: "Estimated CA (from attributes)", type: "number" },
      { k: "realCA", label: "Real CA (editor / database) – teaches the CA model", type: "number" },
      { k: "workRate", label: "Work Rate", type: "number" },
      { k: "determination", label: "Determination", type: "number" },
    ],
  },
  {
    title: "Your plan",
    fields: [
      { k: "intendedRole", label: "Role you'd give {them}", type: "select", options: [["starter", "1st choice starter"], ["rotation", "Rotation"], ["backup", "3rd choice backup"], ["cup", "Cup / dead rubbers"], ["youth", "Youth / loan out"]] },
      { k: "plan", label: "Plan", type: "select", options: [["keeper", "Keep (squad player)"], ["trading", "Trading asset"]] },
      { k: "notes", label: "Notes", type: "textarea" },
    ],
  },
];

function sameName(a?: string | null, b?: string | null) {
  return (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();
}

export default function Evaluator({ initial, playerId: initialId, activeSave }: { initial?: PlayerInput; playerId?: number; activeSave: string }) {
  const who = pronounsFor(activeSave);
  const router = useRouter();
  const [player, setPlayer] = useState<PlayerInput>(initial ?? EMPTY_PLAYER);
  const [playerId, setPlayerId] = useState<number | undefined>(initialId);
  // The name playerId was saved under. A different name means a different player, so saving
  // must create a new record rather than overwrite the last one.
  const savedName = useRef<string | undefined>(initial?.name);
  const playerRef = useRef(player);
  playerRef.current = player;
  const [slots, setSlots] = useState<Record<ShotSection, SlotState>>({
    profile: EMPTY_SLOT,
    career: EMPTY_SLOT,
    eligibility: EMPTY_SLOT,
    agent: EMPTY_SLOT,
  });
  const [selectedSlot, setSelectedSlot] = useState<ShotSection>("profile");
  const [autoRead, setAutoRead] = useState(true);
  const [padder, setPadder] = useState(false);
  const [perApp, setPerApp] = useState(false);
  const [maxThresholds, setMaxThresholds] = useState(true);
  const [ev, setEv] = useState<Evaluation | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [aiEnabled, setAiEnabled] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { toasts, push, update, dismiss } = useToasts();
  const [flash, setFlash] = useState<ShotSection | null>(null);
  const pasteArea = usePasteFocus<HTMLDivElement>();

  // Start the next player from a clean page: no old screenshots, no old fields, paste target back on Profile.
  // Clicking "Evaluate" in the nav while already here does the same, since that link otherwise changes nothing.
  const dirty = useRef(false);
  dirty.current = !currentId() && !!(player.name || SECTIONS.some((s) => slots[s].files.length));
  const newPlayer = useCallback(() => {
    if (dirty.current && !confirm("Start a new player? The current one hasn't been saved.")) return;
    setPlayer(EMPTY_PLAYER);
    setPlayerId(undefined);
    savedName.current = undefined;
    setSlots({ profile: EMPTY_SLOT, career: EMPTY_SLOT, eligibility: EMPTY_SLOT, agent: EMPTY_SLOT });
    setSelectedSlot("profile");
    setEv(null);
    setError("");
    setSaved("");
    window.scrollTo({ top: 0 });
  }, []);
  const clearShots = useCallback(() => {
    setSlots({ profile: EMPTY_SLOT, career: EMPTY_SLOT, eligibility: EMPTY_SLOT, agent: EMPTY_SLOT });
    setSelectedSlot("profile");
  }, []);
  useEffect(() => {
    if (initial) return; // a saved player's own page is not the place to wipe the form
    window.addEventListener("fm:new-player", newPlayer);
    return () => window.removeEventListener("fm:new-player", newPlayer);
  }, [initial, newPlayer]);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((s) => setAiEnabled(s.ai?.provider !== "none"))
      .catch(() => {});
  }, []);

  // Re-price on every edit (debounced).
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      if (!player.valueLow && !player.valueHigh && !player.clubPriceHint) {
        setEv(null);
        return;
      }
      try {
        const r = await fetch("/api/evaluate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ player, includePadder: padder, includePerApp: perApp, maxThresholds }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setEv(d);
        setError("");
      } catch (e) {
        setError((e as Error).message);
      }
    }, 300);
  }, [player, padder, perApp, maxThresholds]);

  // Paste a screenshot anywhere on the page: it goes into the selected slot,
  // optionally gets read straight away, and selection moves to the next empty slot.
  const pasteState = useRef({ slots, selectedSlot, autoRead, aiEnabled });
  pasteState.current = { slots, selectedSlot, autoRead, aiEnabled };
  const readRef = useRef(read);
  readRef.current = read;
  const pushRef = useRef(push);
  pushRef.current = push;

  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const imgs = imagesFromClipboard(e.clipboardData);
      if (!imgs.length) return; // normal text paste into a field – leave it alone
      e.preventDefault();
      const { slots: cur, selectedSlot: target, autoRead: ar, aiEnabled: ai } = pasteState.current;
      const files = [...cur[target].files, ...imgs];
      setSlots((x) => ({ ...x, [target]: { files, status: "idle", message: `${imgs.length} pasted` } }));
      const i = SECTIONS.indexOf(target);
      const next = [...SECTIONS.slice(i + 1), ...SECTIONS.slice(0, i)].find((s) => !cur[s].files.length);
      if (next) setSelectedSlot(next);
      setFlash(target);
      setTimeout(() => setFlash((f) => (f === target ? null : f)), 900);
      const label = `${imgs.length > 1 ? imgs.length + " screenshots" : "Screenshot"} pasted into ${SLOT_NAME[target]}`;
      const nextHint = next ? ` · next paste → ${SLOT_NAME[next]}` : "";
      if (ar && ai) readRef.current(target, files, pushRef.current("busy", `${label} – reading…${nextHint}`));
      else pushRef.current("info", label + nextHint);
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const set = (k: keyof PlayerInput, v: unknown) => setPlayer((p) => ({ ...p, [k]: v }));

  /** The CA estimate that comes back with a profile read, as player fields. */
  function caFields(ca: CaRead | undefined): Partial<PlayerInput> {
    if (!ca || "error" in ca) return {};
    return {
      caSampleId: ca.sampleId,
      caColumn: ca.column ?? "",
      estimatedCA: ca.estimate ? ca.estimate.ca : null,
      caError: ca.estimate ? ca.estimate.error : null,
    };
  }

  function caToast(ca: CaRead) {
    if ("error" in ca) push("err", `CA estimate: ${ca.error}`);
    else if (ca.estimate)
      push(
        "info",
        `CA estimate ${ca.estimate.ca} ±${ca.estimate.error} (${CA_COLUMN_LABEL[ca.estimate.column]}${ca.estimate.source === "learned" ? ", learned weights" : ""}${
          ca.estimate.filled?.length ? `; ${ca.estimate.filled.length} hidden filled from ${who.their} average` : ""
        })`,
      );
    else push("info", `No CA estimate – too many hidden attributes: ${ca.missing.slice(0, 4).join(", ")}${ca.missing.length > 4 ? "…" : ""}`);
  }

  // A real CA typed in teaches the model (debounced), as long as this player's attributes were read.
  const sentCA = useRef<string>(`${initial?.caSampleId ?? ""}:${initial?.realCA ?? ""}`);
  useEffect(() => {
    const id = player.caSampleId;
    const key = `${id ?? ""}:${player.realCA ?? ""}`;
    if (!id || key === sentCA.current) return;
    // A new read with no real CA: nothing to teach, and nothing of ours to clear.
    if (player.realCA === null && !sentCA.current.startsWith(`${id}:`)) {
      sentCA.current = key;
      return;
    }
    const t = setTimeout(async () => {
      sentCA.current = key;
      try {
        const r = await fetch("/api/ca", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "label", id, ca: player.realCA }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        if (player.realCA !== null) {
          const col = (d.summary?.columns as { column: string; label: string; labelled: number; error: number | null }[] | undefined)?.find((c) => c.column === player.caColumn);
          push("ok", `Real CA ${player.realCA} saved – CA model refitted${col ? ` (${col.label}: ${col.labelled} labelled${col.error !== null ? `, ±${col.error}` : ""})` : ""}`);
        }
      } catch (e) {
        push("err", `Couldn't save the real CA: ${(e as Error).message}`);
      }
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.realCA, player.caSampleId]);

  async function read(section: ShotSection, filesOverride?: File[], toastId?: number) {
    const files = filesOverride ?? slots[section].files;
    if (!files.length) return;
    const tid = toastId ?? push("busy", `Reading ${SLOT_NAME[section]}…`);
    setSlots((s) => ({ ...s, [section]: { ...s[section], status: "busy", message: "Reading…" } }));
    try {
      const fd = new FormData();
      fd.append("section", section);
      files.forEach((f) => fd.append("files", f));
      const r = await fetch("/api/extract", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      const fields = { ...(d.fields as Partial<PlayerInput>), ...caFields(d.ca) };
      if (d.ca) caToast(d.ca);
      // The server moved to the other save because this player belongs there: the player is new to
      // that save, and the header (and everything priced from now on) follows it.
      const moved = d.switchedSave as { to: string; label: string } | null | undefined;
      if (moved) {
        setPlayerId(undefined);
        savedName.current = undefined;
        push("info", `Switched to the ${moved.label} save – ${fields.name || "this"} is a ${moved.to === "women" ? "women's" : "men's"} player.`);
        if (!initial) router.refresh();
      }
      // A screenshot of someone else: start that player fresh instead of merging into (and later
      // overwriting) the one already on the page.
      const prevName = playerRef.current.name;
      const switched = !!fields.name && !!prevName && !sameName(fields.name, prevName);
      if (switched) {
        setPlayer({ ...EMPTY_PLAYER, ...fields });
        setPlayerId(undefined);
        savedName.current = undefined;
        setSlots((s) => ({ profile: EMPTY_SLOT, career: EMPTY_SLOT, eligibility: EMPTY_SLOT, agent: EMPTY_SLOT, [section]: s[section] }));
        setSelectedSlot(SECTIONS[(SECTIONS.indexOf(section) + 1) % SECTIONS.length]);
      } else {
        setPlayer((p) => ({ ...p, ...fields }));
      }
      const n = Object.keys(fields).length;
      setSlots((s) => ({ ...s, [section]: { ...s[section], status: "ok", message: `Filled ${n} fields – check them below.` } }));
      update(
        tid,
        n ? "ok" : "err",
        n
          ? `${SLOT_NAME[section]} read – ${n} fields filled${switched ? ` · new player ${fields.name}, not saved yet` : ""}`
          : `${SLOT_NAME[section]}: nothing recognised in that screenshot`,
      );
    } catch (e) {
      setSlots((s) => ({ ...s, [section]: { ...s[section], status: "err", message: (e as Error).message } }));
      update(tid, "err", `${SLOT_NAME[section]}: ${(e as Error).message}`);
    }
  }

  async function readAll() {
    for (const s of SECTIONS) if (slots[s].files.length) await read(s);
  }

  /** The saved record this form is editing, or undefined if the name no longer matches it. */
  function currentId(): number | undefined {
    return playerId && sameName(player.name, savedName.current) ? playerId : undefined;
  }

  async function save(): Promise<number | undefined> {
    const r = await fetch("/api/players", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ player, id: currentId() }),
    });
    const d = await r.json();
    if (!r.ok) {
      setError(d.error);
      return undefined;
    }
    setPlayerId(d.id);
    savedName.current = player.name;
    setSaved("Saved.");
    setTimeout(() => setSaved(""), 2000);
    return d.id;
  }

  async function logBid(offer: DealOffer | null, outcome: string, counter: string, notes: string, custom?: Record<string, number>, test?: boolean) {
    const id = currentId() ?? (await save());
    const r = await fetch("/api/bids", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerId: id, player, offer, custom, tier: offer?.tier ?? "custom", outcome, counterAmount: counter || null, notes, test: !!test }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    router.refresh();
  }

  const cur = ev?.currency ?? "£";
  const anyFiles = SECTIONS.some((s) => slots[s].files.length);

  return (
    <Who.Provider value={who}>
    <div>
      <ToastStack toasts={toasts} dismiss={dismiss} />
      <div className="row" style={{ marginBottom: 12 }}>
        <button className="primary" onClick={save}>
          {currentId() ? "Update player" : "Save player"}
        </button>
        {!initial && (
          <button onClick={newPlayer} title="Clear the form and screenshots for the next player">
            New player
          </button>
        )}
        {saved && <span className="status ok">{saved}</span>}
        {playerId && <a href={`/players/${playerId}`}>Open player page</a>}
        <span className="spacer" />
        {player.name && <span className="muted small">{player.name}</span>}
      </div>
      <div className="panel" ref={pasteArea} tabIndex={-1} style={{ outline: "none" }}>
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Screenshots</h2>
          <span className="spacer" />
          <span className="muted small">Snip (Win+Shift+S) then Ctrl+V anywhere – it goes in the highlighted slot.</span>
          {aiEnabled ? (
            <label className="row small">
              <input type="checkbox" checked={autoRead} onChange={(e) => setAutoRead(e.target.checked)} /> Read on paste
            </label>
          ) : (
            <span className="muted small">No AI provider set – fill the form by hand or set one in Settings.</span>
          )}
          <button className="primary" disabled={!anyFiles || !aiEnabled} onClick={readAll}>
            Read all
          </button>
          <button disabled={!anyFiles} onClick={clearShots} title="Remove every screenshot and put the paste target back on Profile">
            Clear all
          </button>
        </div>
        <div className="grid cols-4">
          {SECTIONS.map((s) => (
            <ShotSlot
              key={s}
              section={s}
              state={slots[s]}
              selected={selectedSlot === s}
              onSelect={() => setSelectedSlot(s)}
              aiEnabled={aiEnabled}
              flash={flash === s}
              onFiles={(files) => {
                const added = files.length - slots[s].files.length;
                setSlots((x) => ({ ...x, [s]: { files, status: "idle", message: "" } }));
                if (added > 0) push("info", `${added > 1 ? added + " screenshots" : "Screenshot"} added to ${SLOT_NAME[s]}`);
              }}
              onRead={() => read(s)}
              onClear={() => setSlots((x) => ({ ...x, [s]: EMPTY_SLOT }))}
            />
          ))}
        </div>
      </div>

      {error && <div className="err-box">{error}</div>}

      <div className="grid cols-2">
        <div>
          {GROUPS.map((g) => (
            <div className="panel" key={g.title}>
              <h2>{g.title}</h2>
              <div className="fields">
                {g.fields.map((f) => (
                  <Field key={f.k} def={f} value={player[f.k]} onChange={(v) => set(f.k, v)} />
                ))}
              </div>
              {g.title === "Scouting" && <CaNote player={player} />}
            </div>
          ))}
        </div>

        <div>
          {!ev && <div className="panel muted">Enter a transfer value (or a club price hint) to price {who.them}.</div>}
          {ev && <Results ev={ev} player={player} cur={cur} padder={padder} setPadder={setPadder} perApp={perApp} setPerApp={setPerApp} maxThresholds={maxThresholds} setMaxThresholds={setMaxThresholds} onLog={logBid} />}
        </div>
      </div>
    </div>
    </Who.Provider>
  );
}

function Field({ def, value, onChange }: { def: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const who = useContext(Who);
  const label = def.label.replace("{them}", who.them);
  if (def.type === "check")
    return (
      <div className="field check">
        <input id={def.k} type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
        <label htmlFor={def.k}>{label}</label>
      </div>
    );
  return (
    <div className={`field${def.type === "textarea" || ("wide" in def && def.wide) ? " wide" : ""}`}>
      <label>{label}</label>
      {def.type === "select" ? (
        <select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          {def.options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      ) : def.type === "textarea" ? (
        <textarea value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          type={def.type}
          step={def.type === "number" ? def.step ?? "any" : undefined}
          value={value === null || value === undefined ? "" : String(value)}
          onChange={(e) => onChange(def.type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value)}
        />
      )}
    </div>
  );
}

function Results({
  ev,
  player,
  cur,
  padder,
  setPadder,
  perApp,
  setPerApp,
  maxThresholds,
  setMaxThresholds,
  onLog,
}: {
  ev: Evaluation;
  player: PlayerInput;
  cur: string;
  padder: boolean;
  setPadder: (b: boolean) => void;
  perApp: boolean;
  setPerApp: (b: boolean) => void;
  maxThresholds: boolean;
  setMaxThresholds: (b: boolean) => void;
  onLog: (offer: DealOffer | null, outcome: string, counter: string, notes: string, custom?: Record<string, number>, test?: boolean) => Promise<void>;
}) {
  const who = useContext(Who);
  const v = ev.valuation;
  const target = ev.deal.offers.find((o) => o.tier === "target");
  const cost = target ? totalCost(player, target.guaranteed) : null;

  return (
    <>
      <div className="panel">
        <h2>Valuation</h2>
        <div className="grid cols-4" style={{ marginBottom: 12 }}>
          <div className="stat">
            <span className="k">FM value (mid)</span>
            <span className="v">{money(v.baseValue, cur)}</span>
          </div>
          <div className="stat">
            <span className="k">AI will want</span>
            <span className="v big" style={{ color: "var(--accent-2)" }}>
              {money(v.expected, cur)}
            </span>
          </div>
          <div className="stat">
            <span className="k">Likely range</span>
            <span className="v">
              {money(v.bandLow, cur)} – {money(v.bandHigh, cur)}
            </span>
          </div>
          <div className="stat">
            <span className="k">Walk away above</span>
            <span className="v">{money(v.walkAway, cur)}</span>
          </div>
        </div>
        <table>
          <tbody>
            {v.factors.map((f, i) => (
              <tr key={i}>
                <td>{f.label}</td>
                <td className="num">×{f.multiplier}</td>
              </tr>
            ))}
            <tr>
              <td>
                Calibration <span className="muted small">({v.calibrationSource})</span>
              </td>
              <td className="num">×{v.calibration}</td>
            </tr>
          </tbody>
        </table>
        {v.flags.length > 0 && (
          <>
            <div className="divider" />
            <ul className="flags">
              {v.flags.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </>
        )}
        {cost && (
          <p className="muted small" style={{ marginBottom: 0 }}>
            Total cost at target (guaranteed fee + {cost.years}y wages{player.agentFee ? " + agent fee" : ""}): <b>{money(cost.total, cur)}</b>{" "}
            – wages {money(cost.wages, cur)}.
          </p>
        )}
      </div>

      <div className="panel">
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Deal structure</h2>
          <span className="spacer" />
          <label className="row small" title="Put the appearance and goal clauses at FM's max of 50, so they rarely pay out.">
            <input type="checkbox" checked={maxThresholds} onChange={(e) => setMaxThresholds(e.target.checked)} /> Max thresholds (50)
          </label>
          <label className="row small" title={`A small fee for each of ${who.their} first league games. Small clubs ask for it on youngsters; untick it if they don't.`}>
            <input type="checkbox" checked={perApp} onChange={(e) => setPerApp(e.target.checked)} /> Per-appearance fee
          </label>
          <label className="row small">
            <input type="checkbox" checked={padder} onChange={(e) => setPadder(e.target.checked)} /> Headline padder clause
          </label>
        </div>
        <div className="grid cols-3">
          {ev.deal.offers.map((o) => (
            <OfferCard key={o.tier} o={o} cur={cur} player={player} onLog={onLog} />
          ))}
        </div>
        <ul className="notes" style={{ marginTop: 12 }}>
          {ev.deal.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      </div>

      <CustomBid cur={cur} onLog={onLog} />
    </>
  );
}

function OfferCard({
  o,
  cur,
  player,
  onLog,
}: {
  o: DealOffer;
  cur: string;
  player: PlayerInput;
  onLog: (offer: DealOffer, outcome: string, counter: string, notes: string, custom?: undefined, test?: boolean) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState("");
  // For the FM plugin's "Use tool's bid" button: it reads this JSON from the clipboard and fills the offer.
  // Copies synchronously inside the click (hidden textarea + execCommand), which Firefox always allows;
  // navigator.clipboard is only the fallback. Each click gets a fresh, timed message so a dud click shows.
  const copyBid = () => {
    const text = JSON.stringify(bidJson(o, player));
    const at = new Date().toLocaleTimeString();
    const done = `Copied ${money(o.upfront, cur)} bid at ${at} – press Use tool's bid in FM`;
    let ok = false;
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand("copy");
      ta.remove();
    } catch {
      ok = false;
    }
    if (ok) return setCopied(done);
    if (!navigator.clipboard) return setCopied(`Copy failed at ${at} – the browser blocked the clipboard`);
    navigator.clipboard.writeText(text).then(
      () => setCopied(done),
      (e: Error) => setCopied(`Copy failed at ${at}: ${e.message}`),
    );
  };
  return (
    <div className={`offer ${o.tier}`}>
      <div className="tier">{o.tier === "max" ? "Max (walk away)" : o.tier}</div>
      <div className="big" style={{ fontSize: 22 }}>{money(o.headline, cur)}</div>
      <div className="muted small">headline · {money(o.guaranteed, cur)} guaranteed</div>
      <div className="divider" />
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
            {clauseDetail(c, cur)} <span className={`pill ${c.likelihood}`}>{c.likelihood}</span>
          </span>
          <span>{money(c.amount, cur)}</span>
        </div>
      ))}
      <div className="line">
        <span>Sell-on</span>
        <span>{o.sellOnPct}%</span>
      </div>
      <div className="muted small">Model thinks AI credits this as {money(o.perceived, cur)}</div>
      <button className="small" onClick={copyBid} title="Copy this bid as JSON for the FM plugin">
        Copy bid
      </button>
      {copied && <div className="muted small">{copied}</div>}
      {!open ? (
        <button className="small" onClick={() => setOpen(true)}>
          Log this bid
        </button>
      ) : (
        <LogForm cur={cur} onCancel={() => setOpen(false)} onSubmit={async (out, c, n, test) => { await onLog(o, out, c, n, undefined, test); setOpen(false); }} />
      )}
    </div>
  );
}

function LogForm({ onSubmit, onCancel, cur }: { onSubmit: (outcome: string, counter: string, notes: string, test: boolean) => Promise<void>; onCancel: () => void; cur: string }) {
  const [outcome, setOutcome] = useState("accepted");
  const [counter, setCounter] = useState("");
  const [notes, setNotes] = useState("");
  // DOF test bids are real bids now: the DOF test page reads the real log, and DOF bids live on their own page.
  const test = false;
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  if (done) return <div className="status ok">Logged.</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
        <option value="accepted">Accepted</option>
        <option value="rejected">Rejected</option>
        <option value="countered">Countered</option>
        <option value="considering">Needs more time to consider</option>
      </select>
      {outcome === "countered" && <input placeholder={`Their counter, total fee (e.g. ${cur}1.2M)`} value={counter} onChange={(e) => setCounter(e.target.value)} />}
      <input placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      {err && <div className="status err">{err}</div>}
      <div className="row">
        <button
          className="small primary"
          onClick={async () => {
            try {
              await onSubmit(outcome, counter, notes, test);
              setDone(true);
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
        >
          Save
        </button>
        <button className="small" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function CustomBid({ cur, onLog }: { cur: string; onLog: (offer: null, outcome: string, counter: string, notes: string, custom: Record<string, number>) => Promise<void> }) {
  const [c, setC] = useState({ upfront: "", instalments: "", addons: "", sellOnPct: "" });
  const [open, setOpen] = useState(false);
  return (
    <div className="panel">
      <div className="row">
        <h2 style={{ margin: 0 }}>Log a different bid</h2>
        <span className="spacer" />
        {!open && (
          <button className="small" onClick={() => setOpen(true)}>
            Open
          </button>
        )}
      </div>
      {open && (
        <>
          <p className="muted small">For when you went off-script. Still gets the full player snapshot so it counts towards tuning.</p>
          <div className="fields" style={{ marginBottom: 10 }}>
            {(["upfront", "instalments", "addons", "sellOnPct"] as const).map((k) => (
              <div className="field" key={k}>
                <label>{k === "sellOnPct" ? "Sell-on %" : k === "addons" ? `Add-ons total (${cur})` : `${k} (${cur})`}</label>
                <input type="number" value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })} />
              </div>
            ))}
          </div>
          <LogForm
            cur={cur}
            onCancel={() => setOpen(false)}
            onSubmit={(out, counter, notes) =>
              onLog(null, out, counter, notes, {
                upfront: Number(c.upfront) || 0,
                instalments: Number(c.instalments) || 0,
                addons: Number(c.addons) || 0,
                sellOnPct: Number(c.sellOnPct) || 0,
              })
            }
          />
        </>
      )}
    </div>
  );
}
