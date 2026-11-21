"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Lightbox from "./Lightbox";

/**
 * A "Recent" button that opens a strip of the newest screenshots straight from this PC: Football Manager
 * shots from Steam's folder plus Snipping Tool captures from Windows' Screenshots folder, so nobody has
 * to find them in Explorer. The server does the reading
 * (lib/steamShots.ts); this only shows thumbnails and turns the chosen ones into Files for the
 * normal upload path. The button stays hidden when the server found neither folder, e.g. when the
 * app is hosted on another machine.
 */

interface Shot {
  key: string;
  name: string;
  takenAt: string;
  size: number;
  source: "steam" | "windows";
}

interface Listing {
  available: boolean;
  shots: Shot[];
}

/** One probe per page load shared by every slot, so four cards don't ask four times. */
let probe: Promise<boolean> | null = null;
function steamAvailable(): Promise<boolean> {
  if (!probe) {
    probe = fetch("/api/steam-shots")
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((d: Listing) => !!d.available)
      .catch(() => false);
  }
  return probe;
}

async function fetchListing(): Promise<Listing> {
  const r = await fetch("/api/steam-shots", { cache: "no-store" });
  if (!r.ok) throw new Error("Couldn't read the screenshot folders.");
  return r.json();
}

async function toFile(shot: Shot): Promise<File> {
  const r = await fetch(`/api/steam-shots?file=${encodeURIComponent(shot.key)}`);
  if (!r.ok) throw new Error(`Couldn't load ${shot.name}.`);
  const blob = await r.blob();
  return new File([blob], shot.name, { type: blob.type || "image/jpeg" });
}

function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? time : `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

export default function SteamPicker({
  multiple,
  onPick,
  onOpen,
}: {
  /** Shot slots take several at once; the counter and trial panels take one. */
  multiple: boolean;
  onPick: (files: File[]) => void;
  /** Fired when the strip opens, so a slot can mark itself as the target. */
  onOpen?: () => void;
}) {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [shots, setShots] = useState<Shot[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Which shot is enlarged, as an index into `shots`; null when the full-size view is closed.
  const [zoom, setZoom] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    steamAvailable().then((ok) => live && setAvailable(ok));
    return () => {
      live = false;
    };
  }, []);

  async function load() {
    setErr("");
    setShots(null);
    try {
      const d = await fetchListing();
      setShots(d.shots);
    } catch (e) {
      setErr((e as Error).message);
      setShots([]);
    }
  }

  function show() {
    onOpen?.();
    setZoom(null);
    setOpen(true);
    setChosen(new Set());
    load();
  }

  async function deliver(list: Shot[]) {
    if (!list.length) return;
    setBusy(true);
    setErr("");
    try {
      const files = await Promise.all(list.map(toFile));
      onPick(files);
      setZoom(null);
      setOpen(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function toggle(shot: Shot) {
    if (!multiple) return deliver([shot]);
    setChosen((cur) => {
      const next = new Set(cur);
      if (next.has(shot.key)) next.delete(shot.key);
      else next.add(shot.key);
      return next;
    });
  }

  const zoomItems = useMemo(
    () =>
      (shots || []).map((s) => ({
        src: `/api/steam-shots?file=${encodeURIComponent(s.key)}`,
        caption: (
          <>
            {s.source === "windows" && <span className="steam-src">Snip</span>}
            {when(s.takenAt)} · <span className="muted">{s.name}</span>
          </>
        ),
      })),
    [shots],
  );
  const closeZoom = useCallback(() => setZoom(null), []);
  const zoomed = zoom !== null && shots ? shots[zoom] : null;
  const zoomKeys = useMemo(() => {
    if (!zoomed) return undefined;
    // Space selects the shot on screen; Enter takes it (single) or adds the selection (multiple).
    if (!multiple) return { Enter: () => deliver([zoomed]), " ": () => deliver([zoomed]) };
    return {
      " ": () => toggle(zoomed),
      Enter: () => {
        const sel = (shots || []).filter((s) => chosen.has(s.key));
        deliver(sel.length ? sel : [zoomed]);
      },
    };
    // deliver/toggle only close over state listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomed, multiple, shots, chosen]);

  if (!available) return null;

  const picked = (shots || []).filter((s) => chosen.has(s.key));

  return (
    <>
      <button
        className="small"
        title="Pick from your recent Steam and Snipping Tool screenshots"
        onClick={(e) => {
          e.stopPropagation();
          if (open) setOpen(false);
          else show();
        }}
      >
        Recent
      </button>
      {open && (
        <div className="steam-strip" onClick={(e) => e.stopPropagation()}>
          <div className="row">
            <span className="small muted">
              {multiple ? "Click the shots you want, newest first." : "Click a shot, newest first."}
            </span>
            <span className="spacer" />
            <button className="small" onClick={load} disabled={shots === null}>
              Refresh
            </button>
            <button className="small" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          {shots === null && <div className="small muted">Reading screenshot folders…</div>}
          {shots && !shots.length && !err && (
            <div className="small muted">No screenshots yet. Take one in FM with F12, or snip with Win+Shift+S.</div>
          )}
          {shots && shots.length > 0 && (
            <div className="steam-grid">
              {shots.map((s) => {
                const on = chosen.has(s.key);
                const i = shots.indexOf(s);
                return (
                  <div key={s.key} className="steam-cell">
                  <button
                    type="button"
                    className={`steam-shot${on ? " on" : ""}`}
                    title={s.name}
                    disabled={busy}
                    onClick={() => toggle(s)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/steam-shots?file=${encodeURIComponent(s.key)}&thumb=1`} alt={s.name} loading="lazy" />
                    <span className="steam-when">
                      {s.source === "windows" && <span className="steam-src">Snip</span>}
                      {when(s.takenAt)}
                    </span>
                    {on && <span className="steam-tick">✓</span>}
                  </button>
                  <button type="button" className="steam-zoom" title="Enlarge" aria-label={`Enlarge ${s.name}`} onClick={() => setZoom(i)}>
                    ⤢
                  </button>
                  </div>
                );
              })}
            </div>
          )}
          {multiple && shots && shots.length > 0 && (
            <div className="row" style={{ marginTop: 8 }}>
              <button className="primary small" disabled={!picked.length || busy} onClick={() => deliver(picked)}>
                {busy ? "Adding…" : picked.length ? `Add ${picked.length} shot${picked.length === 1 ? "" : "s"}` : "Add"}
              </button>
              <button className="small" disabled={!picked.length || busy} onClick={() => setChosen(new Set())}>
                None
              </button>
            </div>
          )}
          {err && <div className="status err">{err}</div>}
        </div>
      )}
      {zoomed && zoom !== null && (
        <Lightbox
          items={zoomItems}
          index={zoom}
          onIndex={setZoom}
          onClose={closeZoom}
          keys={zoomKeys}
          footer={
            multiple ? (
              <>
                <button className={`small${chosen.has(zoomed.key) ? " primary" : ""}`} disabled={busy} onClick={() => toggle(zoomed)}>
                  {chosen.has(zoomed.key) ? "✓ Selected" : "Select this shot"}
                </button>
                <button className="primary small" disabled={!picked.length || busy} onClick={() => deliver(picked)}>
                  {busy ? "Adding…" : picked.length ? `Add ${picked.length} shot${picked.length === 1 ? "" : "s"}` : "Add"}
                </button>
                <span className="small muted">Space selects · Enter adds</span>
              </>
            ) : (
              <>
                <button className="primary small" disabled={busy} onClick={() => deliver([zoomed])}>
                  {busy ? "Adding…" : "Use this shot"}
                </button>
                <span className="small muted">Enter uses it</span>
              </>
            )
          }
        />
      )}
    </>
  );
}
