import { syncDerivedFields } from "./deal-derived";

type NameSync = (tenantId: string) => Promise<void>;

/**
 * The syncs run after a customer rename or deletion. Deals and quotes store
 * their customer's name next to its id, so the search box of their tables finds
 * them by customer (a search reads stored fields, not the joined customer). A
 * rename or a deletion brings them back in step: the deals directly, the quotes
 * through the listener the sales domain registers with
 * {@link onCustomerRenamed} (sales imports the CRM, not the other way round).
 */
const listeners: NameSync[] = [];

/** Runs `sync`, for the workspace of the customer, after every customer rename or deletion. */
export function onCustomerRenamed(sync: NameSync): void {
  listeners.push(sync);
}

/** Brings the names back in step in a workspace, once one of its customers was renamed or deleted. */
export async function syncCustomerNames(tenantId: string): Promise<void> {
  await Promise.all([
    syncDerivedFields(tenantId),
    ...listeners.map((sync) => sync(tenantId)),
  ]);
}
