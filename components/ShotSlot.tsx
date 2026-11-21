"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ShotSection } from "@/lib/types";
import SteamPicker from "./SteamPicker";

export interface SlotState {
  files: File[];
  status: "idle" | "busy" | "ok" | "err";
  message: string;
}

export const EMPTY_SLOT: SlotState = { files: [], status: "idle", message: "" };

const META: Record<ShotSection, { title: string; hint: string }> = {
  profile: { title: "Profile", hint: "Overview / contract / transfer screen, scout report" },
  career: { title: "Career apps & rating", hint: "History tab – season table with apps, goals, av rat" },
  eligibility: { title: "Eligibility", hint: "Registration / work permit / homegrown / international" },
  agent: { title: "Agent talks", hint: "Agent or club reply – interest, fee hint, wage demand" },
};

/**
 * Pull images out of a paste. Snipping Tool / Win+Shift+S puts the image in
 * clipboardData.items (not .files) in most browsers, so check both.
 */
export function imagesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) return [];
  const out: File[] = [];
  for (const item of Array.from(data.items || [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const f = item.getAsFile();
      if (f) out.push(named(f));
    }
  }
  if (!out.length) for (const f of Array.from(data.files || [])) if (f.type.startsWith("image/")) out.push(named(f));
  return out;
}

/**
 * Firefox confirms every clipboard read with its own "Paste" bubble (no persistent permission, by design),
 * so a Paste button there is never one click. Decided after mount so server and client markup match.
 */
export function useIsFirefox(): boolean {
  const [firefox, setFirefox] = useState(false);
  useEffect(() => setFirefox(/firefox/i.test(navigator.userAgent)), []);
  return firefox;
}

/**
 * Ctrl+V only reaches the page while the page itself has keyboard focus. After a snip and a switch back to
 * the browser, Firefox can hand focus to its own toolbar instead, and the paste never arrives – which hits the
 * pre-selected first card hardest, because it is the one nobody clicks. Put this ref on the paste area: it
 * claims focus on arrival and whenever the window comes back, unless the user is typing in a field.
 */
export function usePasteFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    function claim() {
      const a = document.activeElement;
      if (a && a !== document.body && a !== ref.current) return;
      ref.current?.focus({ preventScroll: true });
    }
    claim();
    window.addEventListener("focus", claim);
    return () => window.removeEventListener("focus", claim);
  }, []);
  return ref;
}

/** Async Clipboard API – used by the Paste button. Works on localhost. */
export async function readClipboardImages(): Promise<File[]> {
  if (!navigator.clipboard?.read) throw new Error("This browser can't read the clipboard from a button – use Ctrl+V instead.");
  const items = await navigator.clipboard.read();
  const out: File[] = [];
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith("image/"));
    if (type) {
      const blob = await item.getType(type);
      out.push(named(new File([blob], "clipboard.png", { type })));
    }
  }
  return out;
}

function named(f: File): File {
  if (f.name && f.name !== "image.png") return f;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return new File([f], `paste-${stamp}.png`, { type: f.type || "image/png" });
}

function Thumb({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return (
    <span className="thumb">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt={file.name} />}
      <button
        className="thumb-x"
        title="Remove"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
      >
        ✕
      </button>
    </span>
  );
}

export default function ShotSlot({
  section,
  state,
  selected,
  flash,
  onSelect,
  onFiles,
  onRead,
  onClear,
  aiEnabled,
}: {
  section: ShotSection;
  state: SlotState;
  selected: boolean;
  flash?: boolean;
  onSelect: () => void;
  onFiles: (files: File[]) => void;
  onRead: () => void;
  onClear: () => void;
  aiEnabled: boolean;
}) {
  const [drag, setDrag] = useState(false);
  const [pasteErr, setPasteErr] = useState("");
  const firefox = useIsFirefox();
  const meta = META[section];

  const take = useCallback(
    (list: File[]) => {
      const imgs = list.filter((f) => f.type.startsWith("image/"));
      if (imgs.length) onFiles([...state.files, ...imgs]);
    },
    [onFiles, state.files],
  );

  return (
    <div
      className={`slot${drag ? " drag" : ""}${selected ? " selected" : ""}${flash ? " flash" : ""}`}
      onClick={onSelect}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        onSelect();
        take(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="row">
        <span className="title">{meta.title}</span>
        <span className="spacer" />
        {selected && <span className="pill paste-target">Ctrl+V goes here</span>}
      </div>
      <div className="hint">{meta.hint}</div>
      {state.files.length > 0 && (
        <div className="thumbs">
          {state.files.map((f, i) => (
            <Thumb key={i} file={f} onRemove={() => onFiles(state.files.filter((_, j) => j !== i))} />
          ))}
        </div>
      )}
      <div className="row">
        {firefox ? (
          <span className="muted small" title="Firefox asks you to confirm every button paste, so Ctrl+V is the quicker way.">
            {selected ? "Press Ctrl+V" : "Click, then Ctrl+V"}
          </span>
        ) : (
          <button
            className="small"
            onClick={async (e) => {
              e.stopPropagation();
              onSelect();
              setPasteErr("");
              try {
                const imgs = await readClipboardImages();
                if (!imgs.length) setPasteErr("No image on the clipboard.");
                take(imgs);
              } catch (err) {
                setPasteErr((err as Error).message);
              }
            }}
          >
            Paste
          </button>
        )}
        <label className="btn small" style={{ fontSize: 12, padding: "4px 8px" }} onClick={(e) => e.stopPropagation()}>
          Pick
          <input type="file" accept="image/*" multiple hidden onChange={(e) => take(Array.from(e.target.files || []))} />
        </label>
        <SteamPicker multiple onOpen={onSelect} onPick={take} />
        <button
          className="small"
          disabled={!state.files.length || state.status === "busy" || !aiEnabled}
          onClick={(e) => {
            e.stopPropagation();
            onRead();
          }}
        >
          Read
        </button>
        {state.files.length > 0 && (
          <button
            className="small"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
          >
            Clear
          </button>
        )}
      </div>
      {pasteErr && <div className="status err">{pasteErr}</div>}
      {state.message && <div className={`status ${state.status}`}>{state.message}</div>}
    </div>
  );
}
