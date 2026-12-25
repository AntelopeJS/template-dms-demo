import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";

/**
 * Between a workspace and the name of its row. No generated id and no name of
 * the sample data holds one, table filters read a colon as their own, and a
 * link writes an underscore as it is.
 */
export const ROW_ID_SEPARATOR = "_";

const prefixOf = (tenantId: string): string =>
  tenantId === DEFAULT_TENANT_ID ? "" : `${tenantId}${ROW_ID_SEPARATOR}`;

/**
 * The `_id` of the row a workspace holds under a name the code chose, such as
 * `cust-001`: every workspace has that row, and no two of them share its id,
 * because a database may keep the rows of every workspace in one collection.
 * The publisher's workspace keeps the bare name.
 */
export function rowId(tenantId: string, name: string): string {
  return `${prefixOf(tenantId)}${name}`;
}

/** The name `rowId` made `id` from; an id the database generated is its own name. */
export function rowName(tenantId: string, id: string): string {
  const prefix = prefixOf(tenantId);
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}
