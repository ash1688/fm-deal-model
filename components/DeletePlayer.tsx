"use client";

import { useRouter } from "next/navigation";

export default function DeletePlayer({ id }: { id: number }) {
  const router = useRouter();
  return (
    <button
      className="danger small"
      onClick={async () => {
        if (!confirm("Delete this player? Logged bids are kept for tuning.")) return;
        await fetch(`/api/players/${id}`, { method: "DELETE" });
        router.push("/players");
        router.refresh();
      }}
    >
      Delete player
    </button>
  );
}
