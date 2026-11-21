"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { money } from "@/lib/engine/format";
import { PlayerInput } from "@/lib/types";

type Row = { player: PlayerInput; expected: number; walkAway: number; flags: string[] };

export default function ImportPage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [gameDate, setGameDate] = useState("");
  const [league, setLeague] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [unmapped, setUnmapped] = useState<string[]>([]);
  const [err, setErr] = useState("");

  async function run() {
    if (!file) return;
    setErr("");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("gameDate", gameDate);
    fd.append("league", league);
    const r = await fetch("/api/import", { method: "POST", body: fd });
    const d = await r.json();
    if (!r.ok) return setErr(d.error);
    setRows(d.rows);
    setUnmapped(d.unmapped);
    if (!d.rows.length) setErr("No players found – is this the HTML file from FM's Print Screen > Web Page?");
  }

  function open(p: PlayerInput) {
    try {
      sessionStorage.setItem("fm-handoff", JSON.stringify(p));
    } catch {
      /* ignore */
    }
    router.push("/");
  }

  return (
    <>
      <h1>Shortlist import</h1>
      <div className="panel">
        <p className="muted small" style={{ marginTop: 0 }}>
          In FM, open your shortlist or a scouting search with a custom view (Name, Age, Position, Club, Division, Nat, Transfer Value, Wage,
          Expires, Int Caps, Apps, Gls, Av Rat, Wor, Det). Press Ctrl+P, choose <b>Web Page</b>, and upload the file here for a quick price
          on every row.
        </p>
        <div className="fields" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>FM HTML file</label>
            <input type="file" accept=".html,.htm,text/html" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className="field">
            <label>In-game date (for contract months)</label>
            <input type="date" value={gameDate} onChange={(e) => setGameDate(e.target.value)} />
          </div>
          <div className="field">
            <label>League (if no Division column)</label>
            <input value={league} onChange={(e) => setLeague(e.target.value)} />
          </div>
        </div>
        <button className="primary" disabled={!file} onClick={run}>
          Import
        </button>
        {err && <div className="err-box" style={{ marginTop: 12 }}>{err}</div>}
        {unmapped.length > 0 && <p className="small muted">Ignored columns: {unmapped.join(", ")}</p>}
      </div>

      {rows.length > 0 && (
        <div className="panel">
          <p className="muted small" style={{ marginTop: 0 }}>
            Quick prices use defaults for anything the table doesn&apos;t show (squad status, finances, agent talks). Open a player to add her
            screenshots and get the full deal.
          </p>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th className="num">Age</th>
                <th>Pos</th>
                <th>Club</th>
                <th className="num">FM value</th>
                <th className="num">AI will want</th>
                <th className="num">Walk away</th>
                <th>Flags</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows
                .slice()
                .sort((a, b) => a.expected - b.expected)
                .map((r, i) => (
                  <tr key={i}>
                    <td>{r.player.name}</td>
                    <td className="num">{r.player.age ?? "–"}</td>
                    <td>{r.player.position}</td>
                    <td>{r.player.club}</td>
                    <td className="num">
                      {money(r.player.valueLow)}
                      {r.player.valueHigh !== r.player.valueLow ? ` – ${money(r.player.valueHigh)}` : ""}
                    </td>
                    <td className="num">{money(r.expected)}</td>
                    <td className="num">{money(r.walkAway)}</td>
                    <td className="small" style={{ color: "var(--warn)" }}>{r.flags.slice(0, 2).join(" ")}</td>
                    <td>
                      <button className="small" onClick={() => open(r.player)}>
                        Open
                      </button>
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
