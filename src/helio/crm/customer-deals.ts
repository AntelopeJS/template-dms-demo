import { GetModel } from "@antelopejs/interface-database-decorators";
import { DealModel } from "./database";
import { OPEN_DEAL_STAGES } from "./deal-controller";

/** Counts the deals of the given customers, by whether they are still in play. */
export async function countCustomerDeals(
  tenantId: string,
  customerIds: string[],
): Promise<{ open: number; closed: number }> {
  const deals = await GetModel(DealModel, tenantId).getBy(
    "customer",
    ...customerIds,
  );
  const open = deals.filter((deal) =>
    OPEN_DEAL_STAGES.includes(deal.stage),
  ).length;
  return { open, closed: deals.length - open };
}
