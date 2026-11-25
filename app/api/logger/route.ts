import { fail, ok } from "@/lib/http";
import { loggerFolders } from "@/lib/loggerImport";
import { addLoggedOfferToBidLog, ignoreLoggedOffer, loggedOffers, scanLogger } from "@/lib/loggerService";
import { BidOutcome } from "@/lib/types";

/**
 * Bid logger import.
 * GET                                                → logger folders found + every stored offer
 * POST {action:"scan"}                               → read the logger's CSVs, store offers not seen before
 * POST {action:"add", id, outcome, playerId?, test?} → put one into the bid log
 * POST {action:"ignore", id, undo?}                  → hide one (or bring it back)
 */
export async function GET() {
  try {
    return ok({ folders: loggerFolders(), offers: loggedOffers() });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    const b = await req.json();
    if (b.action === "scan") return ok(scanLogger());
    if (b.action === "add")
      return ok(
        addLoggedOfferToBidLog(Number(b.id), b.outcome as BidOutcome, {
          playerId: b.playerId ? Number(b.playerId) : undefined,
          test: b.test === true,
        }),
      );
    if (b.action === "ignore") {
      ignoreLoggedOffer(Number(b.id), !b.undo);
      return ok({});
    }
    throw new Error("Unknown action");
  } catch (e) {
    return fail(e);
  }
}
