import { HTTPResult } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { DealModel } from "../crm/database";
import { isText } from "../shared/json";

/**
 * Refuses (400) a deal of another customer than the quote's: signing the quote
 * wins its deal. The form's deal picker already lists only the chosen
 * customer's deals (`filterBy`), but that only narrows what is offered, so the
 * data routes enforce it with this check.
 */
export async function assertDealOfCustomer(
  tenantId: string,
  customer: string | null | undefined,
  deal: string | null | undefined,
): Promise<void> {
  if (!isText(customer) || !isText(deal) || deal === "") return;
  const row = await GetModel(DealModel, tenantId).get(deal);
  if (row && row.customer !== customer) {
    throw new HTTPResult(400, {
      message: "$helio.sales.quotes.errors.dealOfOtherCustomer",
      field: "deal",
    });
  }
}
