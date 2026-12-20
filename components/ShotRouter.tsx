"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { imagesFromClipboard, readClipboardImages, useIsFirefox, usePasteFocus } from "./ShotSlot";
import SteamPicker from "./SteamPicker";

type ShotBox = { el: HTMLElement; take: (file: File) => void };

/** Paste routing: which box is the target, and every box that is currently on the page. */
export const ShotTargets = createContext<{
  active: string | null;
  activate: (id: string) => void;
  register: (id: string, box: ShotBox) => () => void;
}>({ active: null, activate: () => undefined, register: () => () => undefined });

/**
 * Every screenshot box inside registers here, and one window listener routes each paste
 * to the chosen box – or, if none is chosen (or the chosen one has gone), to the top-most box still open.
 */
export function ShotRouter({ children }: { children: React.ReactNode }) {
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

  return (
    <ShotTargets.Provider value={{ active: capture, activate: setCapture, register }}>
      <div ref={pasteArea} tabIndex={-1} style={{ outline: "none" }}>
        {children}
      </div>
    </ShotTargets.Provider>
  );
}

/** Screenshot drop: a paste lands in whichever box is the target, and the AI reads it into the fields. */
export function ShotCapture({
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
    setStatus({ kind: "busy", text: section === "dof" ? "Reading the DOF's suggestion…" : "Reading their counter…" });
    try {
      const fd = new FormData();
      fd.append("section", section);
      fd.append("files", file);
      const r = await fetch("/api/extract", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      const got = (section === "dof" ? d.dof : d.counter) as { upfront?: number; instalments?: number; addons?: number; opening?: number | null; source?: string | null };
      // A read that found nothing used to report success and leave the fields blank.
      if (!got || !(got.upfront || got.instalments || got.addons || got.opening))
        throw new Error(section === "dof" ? "Couldn't find the DOF's suggestion or an offer on that screenshot." : "Couldn't find their counter on that screenshot.");
      onRead(got);
      setStatus({
        kind: "ok",
        text:
          section === "counter"
            ? "Counter read – check the figures."
            : got.source === "form"
              ? "No advice bubbles on that shot, so I read the offer form – check the figures."
              : "Suggestion read – check the figures.",
      });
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

  // On the page = reachable by paste. Which box gets it is the router's call.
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
