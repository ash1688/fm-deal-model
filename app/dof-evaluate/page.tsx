import Link from "next/link";
import DofBidBoard from "@/components/DofBidBoard";
import { getAssumptions, listDofBids, listPlayers } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function DofEvaluatePage({ searchParams }: { searchParams: Promise<{ player?: string }> }) {
  const { player } = await searchParams;
  const players = listPlayers().map((p) => ({ id: p.id, name: p.name, club: p.data.club }));
  return (
    <>
      <h1>DOF evaluate</h1>
      <div className="panel">
        <p className="muted small" style={{ margin: 0 }}>
          Record the Director of Football&apos;s suggested bid on a saved player and the club&apos;s answer. Save the game, send their
          suggestion, note what they said, then reload and bid the model&apos;s way from <Link href="/">Evaluate</Link> as normal. DOF bids are
          kept on their own: they never go in the bid log, so they can&apos;t move calibration, Insights or the model&apos;s prices. The{" "}
          <Link href="/dof-test">DOF test</Link> page puts the two side by side.
        </p>
      </div>
      <DofBidBoard players={players} dofBids={listDofBids()} cur={getAssumptions().currency} initialPlayer={player && /^\d+$/.test(player) ? player : ""} />
    </>
  );
}
