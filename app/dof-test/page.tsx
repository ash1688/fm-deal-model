import Link from "next/link";
import DofCompare from "@/components/DofCompare";
import { Summary } from "@/components/TrialBoard";
import { getAssumptions, listDofTestAcrossSaves, listTrials, listTrialsAcrossSaves } from "@/lib/db";
import { buildComparisons } from "@/lib/engine/dofCompare";
import { CompareSet, toSet } from "@/lib/engine/dofCompareView";
import { summariseTrials } from "@/lib/engine/trial";
import { getActiveSave, saveInfo } from "@/lib/saves";

export const dynamic = "force-dynamic";

export default function DofTestPage() {
  const active = getActiveSave();
  const saves = listDofTestAcrossSaves();
  const perSave = saves.map((s) => ({ s, comparisons: buildComparisons(s.dofBids, s.bids) }));
  const mine = perSave.find((p) => p.s.save === active)!;
  const sets: CompareSet[] = [toSet("this", mine.s.label, mine.s.currency, mine.comparisons)];
  for (const p of perSave) if (p.s.save !== active && p.comparisons.length) sets.push(toSet(p.s.save, p.s.label, p.s.currency, p.comparisons));
  if (perSave.filter((p) => p.comparisons.length).length > 1)
    sets.push(toSet("all", "Both saves", getAssumptions().currency, perSave.flatMap((p) => p.comparisons)));

  // The first run (frozen target pairs), kept for the record.
  const oldTrials = listTrials();
  const oldSaves = listTrialsAcrossSaves();
  const oldBlocks = [
    { key: "this", label: saveInfo(active).label, summary: summariseTrials(oldTrials) },
    ...oldSaves.filter((s) => s.save !== active && s.trials.length).map((s) => ({ key: s.save, label: s.label, summary: summariseTrials(s.trials) })),
  ];
  const oldCount = oldSaves.reduce((n, s) => n + s.trials.length, 0);

  return (
    <>
      <h1>DOF vs model</h1>
      <div className="panel">
        <p className="muted small" style={{ margin: 0 }}>
          Same player, both bids. Record the DOF&apos;s suggested bid and the club&apos;s answer on <Link href="/dof-evaluate">DOF evaluate</Link>,
          then reload and bid the model&apos;s way from <Link href="/">Evaluate</Link> as normal, opening bid, counters and all. Pick a player
          or all of them and run the comparison: it pairs each DOF bid with the model&apos;s real bids on that player and judges the deals that
          closed against the pass mark (close rate within one of the DOF, median guaranteed saving of 10% or more).
        </p>
      </div>
      <DofCompare sets={sets} />
      {oldCount > 0 && (
        <details className="panel">
          <summary className="muted small" style={{ cursor: "pointer" }}>
            First run: {oldCount} frozen-target pair{oldCount === 1 ? "" : "s"}, kept for the record
          </summary>
          <div style={{ marginTop: 10 }}>
            <Summary blocks={oldBlocks} cur={getAssumptions().currency} />
          </div>
        </details>
      )}
    </>
  );
}
