import { notFound } from "next/navigation";
import Evaluator from "@/components/Evaluator";
import BidTable from "@/components/BidTable";
import DeletePlayer from "@/components/DeletePlayer";
import { getPlayer, listBids } from "@/lib/db";
import { getActiveSave } from "@/lib/saves";

export const dynamic = "force-dynamic";

export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = getPlayer(Number(id));
  if (!p) notFound();
  const bids = listBids(p.id, "all");
  return (
    <>
      <div className="row" style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0 }}>{p.name}</h1>
        <span className="muted">
          {p.data.club} · {p.league}
        </span>
        <span className="spacer" />
        <DeletePlayer id={p.id} />
      </div>
      <div className="panel">
        <h2>Bids on this player</h2>
        <BidTable bids={bids} showPlayer={false} />
      </div>
      <Evaluator initial={p.data} playerId={p.id} activeSave={getActiveSave()} />
    </>
  );
}
