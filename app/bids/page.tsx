import BidTable from "@/components/BidTable";
import { getAssumptions, listBids } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function BidsPage() {
  const bids = listBids();
  return (
    <>
      <h1>Bid log</h1>
      <div className="panel">
        <p className="muted small" style={{ marginTop: 0 }}>
          Every bid stores a full snapshot (player, factors, offer). Log bids from a player&apos;s deal cards. Accepted bids show the
          AI&apos;s ceiling, rejections its floor, counters its actual price.
        </p>
        <BidTable bids={bids} cur={getAssumptions().currency} />
      </div>
    </>
  );
}
