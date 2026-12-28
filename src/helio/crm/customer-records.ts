import { GetModel } from "@antelopejs/interface-database-decorators";
import { InvoiceModel } from "../finance/database";
import { ProjectModel } from "../projects/database";
import { QuoteModel } from "../sales/database";

/**
 * Whether an invoice, a quote or a project names one of these customers. It
 * reads the customer's name, address and VAT number from their row, so they
 * stay in the archive.
 */
export async function hasCustomerRecords(
  tenantId: string,
  customerIds: string[],
): Promise<boolean> {
  const records = await Promise.all([
    GetModel(InvoiceModel, tenantId).getBy("customer", ...customerIds),
    GetModel(QuoteModel, tenantId).getBy("customer", ...customerIds),
    GetModel(ProjectModel, tenantId).getBy("customer", ...customerIds),
  ]);
  return records.some((rows) => rows.length > 0);
}
