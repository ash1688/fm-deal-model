import { redirect } from "next/navigation";

/** The old single ingester lived here; it is the Player ingester now. */
export default function Ingest() {
  redirect("/ingest/players");
}
