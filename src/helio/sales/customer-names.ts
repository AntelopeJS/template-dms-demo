import { GetModel } from "@antelopejs/interface-database-decorators";
import { CustomerModel } from "../crm/database";
import { onCustomerRenamed } from "../crm/customer-names";
import { QuoteModel } from "./database";

/**
 * Rewrites the customer name of the quotes where it drifted. A quote stores its
 * customer's name next to its id so the search box of the quotes table finds it
 * by customer (a search reads stored fields, not the joined customer). Runs
 * after each quote write and each customer rename.
 */
export async function syncQuoteCustomerNames(tenantId: string): Promise<void> {
  const model = GetModel(QuoteModel, tenantId);
  const [quotes, customers] = await Promise.all([
    model.getAll(),
    GetModel(CustomerModel, tenantId).getAll(),
  ]);
  const names = new Map(customers.map(({ _id, name }) => [_id, name]));
  const stale = quotes
    .map((quote) => ({ quote, name: names.get(quote.customer) ?? "" }))
    .filter(({ quote, name }) => quote.customerName !== name);
  await Promise.all(
    stale.map(({ quote, name }) =>
      model.update(quote._id, { customerName: name }),
    ),
  );
}

onCustomerRenamed(syncQuoteCustomerNames);
