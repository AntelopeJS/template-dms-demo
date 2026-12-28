import { GetModel } from "@antelopejs/interface-database-decorators";
import { helioNow } from "../shared/clock";
import { startOfLocalDay } from "../shared/office-time";
import { QuoteModel } from "./database";

/**
 * Moves the sent quotes whose last day of validity is over to "expired", in one
 * statement. Nothing else does it as time passes, so whatever reads or answers
 * the quotes awaiting a signature runs this first.
 */
export async function expireLapsedQuotes(tenantId: string): Promise<void> {
  const today = new Date(startOfLocalDay(helioNow()));
  await GetModel(QuoteModel, tenantId)
    .table.getAll("sent", "status")
    .filter((quote) => quote.key("validUntil").lt(today))
    .update({ status: "expired" })
    .run();
}
