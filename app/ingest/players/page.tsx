"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import SteamPicker from "@/components/SteamPicker";

/**
 * Bulk ingest: drop in a pile of FM screenshots and each is read one at a time. New players and
 * blank fields go in; anything already stored (or the same image twice) is rejected.
 */

type Status = "queued" | "reading" | "added" | "updated" | "rejected" | "error";

interface Item {
  id: number;
  file: File;
  url: string;
  status: Status;
  reason: string;
  screen?: string | null;
  name?: string | null;
  playerId?: number | null;
  filled?: string[];
}

const PILL: Record<Status, string> = {
  queued: "",
  reading: "considering",
  added: "accepted",
  updated: "accepted",
  rejected: "countered",
  error: "rejected",
};

let nextId = 1;

export default function PlayerIngestPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [drag, setDrag] = useState(false);
  const queue = useRef<Item[]>([]);
  const runningRef = useRef(false);

  function patch(id: number, p: Partial<Item>) {
    setItems((all) => all.map((it) => (it.id === id ? { ...it, ...p } : it)));
  }

  async function run() {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    try {
      // One at a time: shots of the same player must see each other's saves, and the save may switch.
      while (queue.current.length) {
        const it = queue.current.shift()!;
        patch(it.id, { status: "reading", reason: "Reading…" });
        try {
          const fd = new FormData();
          fd.append("file", it.file);
          const r = await fetch("/api/ingest", { method: "POST", body: fd });
          const d = await r.json();
          if (!r.ok) throw new Error(d.error);
          patch(it.id, { status: d.status, reason: d.reason, screen: d.screen, name: d.name, playerId: d.playerId, filled: d.filled });
        } catch (e) {
          patch(it.id, { status: "error", reason: (e as Error).message });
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
    const fresh = imgs.map((file) => ({ id: nextId++, file, url: URL.createObjectURL(file), status: "queued" as Status, reason: "Waiting…" }));
    setItems((all) => [...all, ...fresh]);
    queue.current.push(...fresh);
    run();
  }

  function clearDone() {
    setItems((all) => {
      all.filter((it) => it.status !== "queued" && it.status !== "reading").forEach((it) => URL.revokeObjectURL(it.url));
      return all.filter((it) => it.status === "queued" || it.status === "reading");
    });
  }

  const count = (s: Status[]) => items.filter((it) => s.includes(it.status)).length;
  // Bid and counter screens are left out on purpose, so they get their own total rather than counting as rejects.
  const offers = items.filter((it) => it.status === "rejected" && it.screen === "offer").length;
  const rejected = count(["rejected"]) - offers;

  return (
    <>
      <h1>Player ingester</h1>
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
          Drop in any number of FM screenshots: profile, career, eligibility or agent screens, any players, any order. Each one is read,
          matched to a player by name, and added if it&apos;s new. Details already stored are never overwritten, and an image already
          ingested is rejected. Bid, counter-offer and DOF advice screens are left out: put those through the{" "}
          <Link href="/ingest/transfers">Transfer ingester</Link>, or log bids on the <Link href="/">Evaluate</Link> page.
        </p>
        <div className="row">
          <label className="btn primary">
            Choose screenshots
            <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && add(Array.from(e.target.files))} />
          </label>
          <SteamPicker multiple onPick={add} />
          <span className="spacer" />
          {items.length > 0 && (
            <span className="small muted">
              {count(["added"])} added · {count(["updated"])} updated · {rejected} rejected · {count(["error"])} errors
              {running && ` · ${count(["queued", "reading"])} to go`}
            </span>
          )}
          {items.length > 0 && (
            <button className="small" onClick={clearDone} disabled={!count(["added", "updated", "rejected", "error"])}>
              Clear finished
            </button>
          )}
        </div>
        {offers > 0 && (
          <div className="status busy" style={{ marginTop: 8 }}>
            {offers} image{offers === 1 ? " was" : "s were"} skipped because {offers === 1 ? "it shows a transfer offer" : "they show transfer offers"}. Put{" "}
            {offers === 1 ? "it" : "them"} through the <Link href="/ingest/transfers">Transfer ingester</Link>, or log bids on the{" "}
            <Link href="/">Evaluate</Link> page.
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="panel">
          <table>
            <thead>
              <tr>
                <th style={{ width: 90 }}>Shot</th>
                <th>Result</th>
                <th>Player</th>
                <th>Screen</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id}>
                  <td>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={it.url} alt={it.file.name} title={it.file.name} style={{ width: 80, borderRadius: 4, display: "block" }} />
                  </td>
                  <td>
                    {it.status === "rejected" && it.screen === "offer" ? (
                      <span className="pill">skipped</span>
                    ) : (
                      <span className={`pill ${PILL[it.status]}`}>{it.status}</span>
                    )}
                  </td>
                  <td>{it.playerId ? <Link href={`/players/${it.playerId}`}>{it.name}</Link> : (it.name ?? <span className="muted">–</span>)}</td>
                  <td className="small">{it.screen ?? ""}</td>
                  <td className="small">
                    {it.reason}
                    {it.filled && it.filled.length > 0 && <div className="muted">{it.filled.join(", ")}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
