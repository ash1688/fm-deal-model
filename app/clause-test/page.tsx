import ClauseTestBoard from "@/components/ClauseTestBoard";
import { getAssumptions, listClauseOffers, listClauseTests } from "@/lib/db";
import { getActiveSave, saveInfo } from "@/lib/saves";

export const dynamic = "force-dynamic";

export default function ClauseTestPage() {
  const active = getActiveSave();
  return (
    <>
      <h1>Release clause test</h1>
      <div className="panel">
        <p className="muted small" style={{ margin: 0 }}>
          La Liga players whose clause is above their value, plus a control group whose clause sits inside it. <b>Test 1</b> asks whether there&apos;s any wiggle room around the clause R: 95% of R in cash
          (1a), R as half instalments (1b), R with 20% in add-ons (1c). Meeting R in cash forces an accept, so there&apos;s no control offer. <b>Test 2</b>{" "}
          finds where the room is, only for players who showed some. Save before the first offer and reload after every one. Nothing here goes in the bid
          log, so it can&apos;t touch calibration.
        </p>
        {active !== "mens" && (
          <p className="status err small" style={{ margin: "8px 0 0" }}>
            You&apos;re in the {saveInfo(active).label} save. The test runs in the men&apos;s save, so switch before recording.
          </p>
        )}
      </div>
      <ClauseTestBoard tests={listClauseTests()} offers={listClauseOffers()} cur={getAssumptions().currency} />
    </>
  );
}
