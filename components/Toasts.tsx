"use client";

import { useCallback, useRef, useState } from "react";

export type ToastKind = "info" | "ok" | "err" | "busy";

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

/** Tiny toast store. `push` returns an id you can `update` later (e.g. "Reading…" → "Filled 12 fields"). */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
    const tm = timers.current.get(id);
    if (tm) clearTimeout(tm);
    timers.current.delete(id);
  }, []);

  const schedule = useCallback(
    (id: number, kind: ToastKind) => {
      const old = timers.current.get(id);
      if (old) clearTimeout(old);
      if (kind === "busy") return; // stays until updated
      timers.current.set(id, setTimeout(() => dismiss(id), kind === "err" ? 7000 : 3500));
    },
    [dismiss],
  );

  const push = useCallback(
    (kind: ToastKind, text: string) => {
      const id = nextId.current++;
      setToasts((t) => [...t.slice(-4), { id, kind, text }]);
      schedule(id, kind);
      return id;
    },
    [schedule],
  );

  const update = useCallback(
    (id: number, kind: ToastKind, text: string) => {
      setToasts((t) => (t.some((x) => x.id === id) ? t.map((x) => (x.id === id ? { ...x, kind, text } : x)) : [...t, { id, kind, text }]));
      schedule(id, kind);
    },
    [schedule],
  );

  return { toasts, push, update, dismiss };
}

const ICON: Record<ToastKind, string> = { info: "📋", ok: "✓", err: "✕", busy: "⏳" };

export function ToastStack({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>
          <span className="toast-icon">{ICON[t.kind]}</span>
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
