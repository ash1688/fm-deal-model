"use client";

import { ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

export interface LightboxItem {
  src: string;
  caption?: ReactNode;
}

/**
 * Full-screen view of one screenshot from a set. ← / → step through the set and Esc closes. A click
 * on the image switches between fit-to-screen and actual size, for reading FM's small print. A click
 * on the dark backdrop closes. `footer` holds the caller's actions (select, use) and `keys` binds
 * extra shortcuts to them.
 */
export default function Lightbox({
  items,
  index,
  onIndex,
  onClose,
  footer,
  keys,
}: {
  items: LightboxItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  footer?: ReactNode;
  keys?: Record<string, () => void>;
}) {
  const [actual, setActual] = useState(false);
  const item = items[index];
  const n = items.length;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const go = (fn: () => void) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      };
      if (e.key === "Escape") go(onClose);
      else if (e.key === "ArrowLeft" && index > 0) go(() => onIndex(index - 1));
      else if (e.key === "ArrowRight" && index < n - 1) go(() => onIndex(index + 1));
      else if (keys?.[e.key]) go(keys[e.key]);
    }
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [index, n, onIndex, onClose, keys]);

  // Each new shot opens fitted to the screen.
  useEffect(() => setActual(false), [index]);

  // Stop the page behind from scrolling while the view is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  if (!item) return null;

  return createPortal(
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      // React bubbles portal clicks to the components that opened it, so keep them from selecting cards behind.
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lightbox-bar">
        <span className="small">{item.caption}</span>
        <span className="spacer" />
        <span className="small muted">
          {index + 1} / {n} · ← → to browse · click image to {actual ? "fit" : "zoom"} · Esc to close
        </span>
        <button className="small" onClick={onClose}>
          Close
        </button>
      </div>
      <div className={`lightbox-stage${actual ? " actual" : ""}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
        {index > 0 && (
          <button className="lightbox-nav prev" aria-label="Previous" onClick={() => onIndex(index - 1)}>
            ‹
          </button>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={item.src} src={item.src} alt="" onClick={() => setActual((a) => !a)} />
        {index < n - 1 && (
          <button className="lightbox-nav next" aria-label="Next" onClick={() => onIndex(index + 1)}>
            ›
          </button>
        )}
      </div>
      {footer && <div className="lightbox-foot">{footer}</div>}
    </div>,
    document.body,
  );
}
