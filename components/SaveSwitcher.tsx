"use client";

import { useState } from "react";
import type { SaveId, SaveInfo } from "@/lib/saves";

/** Picks which FM save's database the whole app reads and writes. */
export default function SaveSwitcher({ active, saves }: { active: SaveId; saves: SaveInfo[] }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function change(save: string) {
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/save", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ save }) });
      if (!r.ok) throw new Error(`Switch failed (${r.status})`);
      // Go home rather than reloading: a player or bid page from one save doesn't exist in the other.
      window.location.assign("/");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <label className="save-switch" title="Each save has its own players, bid log, calibration and settings">
      <span>Save</span>
      <select value={active} disabled={busy} onChange={(e) => change(e.target.value)} aria-label="Active FM save">
        {saves.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
      {err && <span className="status err">{err}</span>}
    </label>
  );
}
