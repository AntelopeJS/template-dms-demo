import { GetModel } from "@antelopejs/interface-database-decorators";
import { normalizeVatNumber } from "../settings/vat";
import { CustomerModel } from "./database";

/**
 * Drops the separators of the VAT numbers a workspace stored as they were
 * typed ("BE0419.789.670"): the search of the customers table looks for the
 * number without them. It writes nothing once they are all gone.
 */
export async function compactStoredVatNumbers(tenantId: string): Promise<void> {
  const model = GetModel(CustomerModel, tenantId);
  const customers = await model.table.pluck("_id", "vatNumber").run();
  await Promise.all(
    customers.map(async ({ _id, vatNumber }) => {
      if (!vatNumber) return;
      const compact = normalizeVatNumber(vatNumber);
      if (compact !== vatNumber)
        await model.update(_id, { vatNumber: compact });
    }),
  );
}
