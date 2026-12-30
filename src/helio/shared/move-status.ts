import type { Class } from "@antelopejs/interface-core/decorators";
import {
  type DataModel,
  GetModel,
} from "@antelopejs/interface-database-decorators";

interface StatusRow {
  _id: string;
  status: string;
}

interface StatusTable<Row extends StatusRow> {
  atomicMutation(
    id: string,
    options: {
      type: "update";
      revisionField: "status";
      expectedRevision: Row["status"];
      nextRevision: Row["status"];
      patch: Partial<Row>;
    },
  ): { run(): Promise<string> };
}

/**
 * Writes `status` and `patch` on `row` while it still holds the status it was
 * read in, and answers whether the write applied.
 */
export async function moveStatus<Row extends StatusRow>(
  model: DataModel<Row> & Class<{ readonly table: StatusTable<Row> }>,
  tenantId: string,
  row: Row,
  status: Row["status"],
  patch: Partial<Row> = {},
): Promise<boolean> {
  const outcome = await GetModel(model, tenantId)
    .table.atomicMutation(row._id, {
      type: "update",
      revisionField: "status",
      expectedRevision: row.status,
      nextRevision: status,
      patch,
    })
    .run();
  if (outcome === "unknown")
    throw new Error(`Row ${row._id}: write outcome unknown`);
  return outcome === "applied";
}
