import { DealOffer } from "@/lib/types";
import { nice } from "./format";

/**
 * A Deal Maker bid as JSON for the clipboard. The FM plugin "Use tool's bid" button reads it and fills
 * the offer screen. Money in whole units, every add-on amount is that clause's total, all figures already
 * on FM's own steps. The padder clause is left out: the plugin can't add it, and it's yours to add by hand.
 */
export interface BidJson {
  fmdm: 1;
  player: string;
  club: string;
  fee: number;
  instalments: { total: number; months: number } | null;
  addons: { kind: "apps" | "goals" | "intl" | "perApp"; threshold: number; amount: number; perGame?: number }[];
  sellOnPct: number;
}

const KIND = { apps: "apps", goals: "goals", caps: "intl", perApp: "perApp" } as const;

export function bidJson(o: DealOffer, player: { name: string; club: string }): BidJson {
  const addons: BidJson["addons"] = [];
  for (const c of o.clauses) {
    if (c.kind === "padder" || c.amount <= 0 || c.threshold === null) continue;
    const a: BidJson["addons"][number] = { kind: KIND[c.kind], threshold: c.threshold, amount: nice(c.amount) };
    if (c.kind === "perApp" && c.perGame) {
      a.perGame = c.perGame;
      a.amount = c.perGame * c.threshold; // per-game fee times games, exactly as FM shows the total
    }
    addons.push(a);
  }
  return {
    fmdm: 1,
    player: player.name.trim(),
    club: player.club.trim(),
    fee: nice(o.upfront),
    instalments: o.instalments > 0 ? { total: nice(o.instalments), months: o.instalmentMonths } : null,
    addons,
    sellOnPct: o.sellOnPct,
  };
}
