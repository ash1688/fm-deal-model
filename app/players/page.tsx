import { OUTCOME_LABELS } from "@/lib/types";
import Link from "next/link";
import { listBids, listPlayers } from "@/lib/db";
import { money } from "@/lib/engine/format";
import { evaluate } from "@/lib/service";

export const dynamic = "force-dynamic";

export default function PlayersPage() {
  const players = listPlayers();
  const bids = listBids();
  return (
    <>
      <h1>Players</h1>
      <div className="panel">
        {players.length === 0 ? (
          <p className="muted">
            No saved players yet. <Link href="/">Evaluate one</Link> and hit Save.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Pos</th>
                <th className="num">Age</th>
                <th>Club</th>
                <th>League</th>
                <th className="num">FM value</th>
                <th className="num">AI will want</th>
                <th className="num">Walk away</th>
                <th>Plan</th>
                <th className="num">Bids</th>
                <th>Last outcome</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => {
                const ev = evaluate(p.data);
                const pb = bids.filter((b) => b.player_id === p.id);
                return (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/players/${p.id}`}>{p.name}</Link>
                    </td>
                    <td>{p.data.position || p.data.positionGroup}</td>
                    <td className="num">{p.data.age ?? "–"}</td>
                    <td>{p.data.club}</td>
                    <td>{p.league}</td>
                    <td className="num">{money(ev.valuation.baseValue, ev.currency)}</td>
                    <td className="num">{money(ev.valuation.expected, ev.currency)}</td>
                    <td className="num">{money(ev.valuation.walkAway, ev.currency)}</td>
                    <td>{p.data.plan}</td>
                    <td className="num">{pb.length}</td>
                    <td>{pb[0] ? <span className={`pill ${pb[0].outcome}`}>{OUTCOME_LABELS[pb[0].outcome] ?? pb[0].outcome}</span> : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
