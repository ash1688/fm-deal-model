import Link from "next/link";
import TrialBoard from "@/components/TrialBoard";
import { getAssumptions, listPlayers, listTrials, listTrialsAcrossSaves } from "@/lib/db";
import { summariseTrials } from "@/lib/engine/trial";
import { getActiveSave, saveInfo } from "@/lib/saves";

export const dynamic = "force-dynamic";

export default function DofTestPage() {
  const trials = listTrials();
  const players = listPlayers().map((p) => ({ id: p.id, name: p.name, club: p.data.club, league: p.league }));
  const saves = listTrialsAcrossSaves();
  const summaries = [
    { key: "this", label: saveInfo(getActiveSave()).label, summary: summariseTrials(trials) },
    ...saves.filter((s) => s.save !== getActiveSave() && s.trials.length).map((s) => ({ key: s.save, label: s.label, summary: summariseTrials(s.trials) })),
  ];
  if (saves.filter((s) => s.trials.length).length > 1)
    summaries.push({ key: "all", label: "Both saves", summary: summariseTrials(saves.flatMap((s) => s.trials)) });

  return (
    <>
      <h1>DOF vs model</h1>
      <div className="panel">
        <p className="muted small" style={{ margin: 0 }}>
          Same player, both bids. Start a pair from a <Link href="/players">saved player</Link>: the model&apos;s target offer is priced and
          frozen there and then. Save the game, send the DOF&apos;s suggestion and record the answer (paste their counter if there is one,
          then accept it in FM). Reload, send the model&apos;s offer, record that too. One bid each, counters accepted as they stand. The
          numbers compare what each side actually paid on the deals that closed.
        </p>
        <p className="muted small" style={{ margin: "8px 0 0" }}>
          The test is sealed off from the real bid log. Offers here are calibrated from the test&apos;s own bids only, so nothing bid before
          the test counts, and each model bid you record is logged in the <Link href="/bids">bid log</Link> as a test bid that never tunes
          the real save.
        </p>
      </div>
      <TrialBoard players={players} trials={trials} cur={getAssumptions().currency} summaries={summaries} />
    </>
  );
}
