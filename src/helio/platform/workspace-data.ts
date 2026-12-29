import {
  BasicDataModel,
  GetModel,
  getTablesForSchema,
} from "@antelopejs/interface-database-decorators";
import { TENANT_SCHEMA_NAME } from "@antelopejs/interface-dms/constants";
import {
  Hook,
  RegisterHook,
  RegisterTenantDataExportContributor,
} from "@antelopejs/interface-dms/hooks";
import { CheckTenantAccess } from "@antelopejs/interface-dms/tenant-access";
import {
  closeTenantLifecycleAdmission,
  observeTenantLifecycle,
  runTenantLifecycleOperation,
} from "@antelopejs/interface-dms/tenant-lifecycle";
import { ProductCategoryModel, ProductModel } from "../catalog/database";
import { CustomerModel, DealModel } from "../crm/database";
import { compactStoredVatNumbers } from "../crm/vat-number";
import { ActivityModel } from "../dashboard/database";
import { InvoiceModel } from "../finance/database";
import { SiteModel } from "../monitoring/database";
import { ProjectModel, ProjectTaskModel } from "../projects/database";
import { QuoteModel } from "../sales/database";
import { TicketModel } from "../service/database";
import { HelioSettingsModel } from "../settings/database";
import { buildDefaultSettings } from "../settings/defaults";
import { settingsId } from "../settings/types";
import { forgetWorkspace, touchWorkspace } from "../shared/live-workspaces";
import { renewSeed } from "../shared/seed";
import { TeamMemberModel } from "../team/database";
import { sampleRows } from "./sample-rows";

const EXPORT_ID = "helio";
const TABLE_PREFIX = "helio_";
/** Left out of the export: the credentials of a workspace's integrations. */
const SECRET_FIELDS = new Set(["apiKey", "smtpPassword"]);

/** The part of a table model the sample data is written through. */
interface SampleModel<Row> {
  getAll(): Promise<Array<{ _id: string }>>;
  insert(rows: Row[]): Promise<string[]>;
}

/** Writes the rows a workspace lacks in one table, in one statement. */
async function writeMissing<Row extends { _id: string }>(
  model: SampleModel<Row>,
  rows: readonly Row[],
): Promise<void> {
  const lacking = async (): Promise<Row[]> => {
    const stored = new Set((await model.getAll()).map(({ _id }) => _id));
    return rows.filter(({ _id }) => !stored.has(_id));
  };
  const missing = await lacking();
  if (missing.length === 0) return;
  try {
    await model.insert(missing);
  } catch (error) {
    if ((await lacking()).length > 0) throw error;
  }
}

/** Writes every sample row but the settings. A localized field is written in all its languages. */
function writeBusinessRows(tenantId: string): Promise<void>[] {
  renewSeed();
  const rows = sampleRows(tenantId);
  return [
    writeMissing(GetModel(TeamMemberModel, tenantId), rows.team),
    writeMissing(GetModel(CustomerModel, tenantId), rows.customers),
    writeMissing(GetModel(DealModel, tenantId), rows.deals),
    writeMissing(
      GetModel(ProductCategoryModel, tenantId),
      rows.categories.map((row) =>
        ProductCategoryModel.fromPlainData(row).localize("*"),
      ),
    ),
    writeMissing(
      GetModel(ProductModel, tenantId),
      rows.products.map((row) => ProductModel.fromPlainData(row).localize("*")),
    ),
    writeMissing(GetModel(QuoteModel, tenantId), rows.quotes),
    writeMissing(GetModel(ProjectModel, tenantId), rows.projects),
    writeMissing(GetModel(ProjectTaskModel, tenantId), rows.tasks),
    writeMissing(GetModel(SiteModel, tenantId), rows.sites),
    writeMissing(GetModel(InvoiceModel, tenantId), rows.invoices),
    writeMissing(GetModel(TicketModel, tenantId), rows.tickets),
    writeMissing(GetModel(ActivityModel, tenantId), rows.activity),
  ];
}

/**
 * Writes the rows a workspace lacks, the settings last: they mark the data
 * complete. Answers how the writes went, once every one of them ended.
 */
async function writeSampleData(
  tenantId: string,
): Promise<PromiseSettledResult<void>[]> {
  const rows = await Promise.allSettled(writeBusinessRows(tenantId));
  if (rows.some(({ status }) => status === "rejected")) return rows;
  const settings = GetModel(HelioSettingsModel, tenantId);
  return Promise.allSettled([
    writeMissing(settings, [buildDefaultSettings(tenantId)]),
  ]);
}

/**
 * Seeds a workspace whose data is not complete. A deleted one stays empty, and
 * the route's own guard refuses its former members. The writes run as a lifecycle
 * operation of the tenant, so a workspace being deleted gets no new row and a
 * deletion waits for the rows being written. A failed write is thrown outside
 * of it: nothing is left in flight, and the admission a failure keeps would
 * block the deletion.
 */
async function seedWorkspace(tenantId: string): Promise<void> {
  if (await GetModel(HelioSettingsModel, tenantId).get(settingsId(tenantId)))
    return;
  if ((await observeTenantLifecycle(tenantId)).closed) return;
  const writes = await runTenantLifecycleOperation(tenantId, () =>
    writeSampleData(tenantId),
  );
  for (const write of writes)
    if (write.status === "rejected") throw write.reason;
}

/** Seeds a workspace, then brings the rows an earlier version of Helio wrote up to date. */
async function prepareWorkspace(tenantId: string): Promise<void> {
  await seedWorkspace(tenantId);
  await compactStoredVatNumbers(tenantId);
}

/** The workspaces this process opened, or is opening: concurrent callers share one run. */
const opened = new Map<string, Promise<void>>();

/**
 * Gives a workspace its own sample data the first time it is used, notes that
 * it is in use, and answers its id. A run that was interrupted starts again at
 * the next request and writes only the rows it still lacks; a complete
 * workspace is left to its members.
 */
export async function openWorkspace(tenantId: string): Promise<string> {
  let run = opened.get(tenantId);
  if (!run) {
    run = prepareWorkspace(tenantId);
    opened.set(tenantId, run);
    run.catch(() => opened.delete(tenantId));
  }
  await run;
  touchWorkspace(tenantId);
  return tenantId;
}

/**
 * Whether the work no request starts, such as the automatic reminders, serves
 * a workspace: one nobody opened yet has no data, one being deleted is left
 * alone, and so is one the product is shut off for, such as one whose
 * subscription is suspended.
 */
export async function isWorkspaceServed(tenantId: string): Promise<boolean> {
  const settings = await GetModel(HelioSettingsModel, tenantId).get(
    settingsId(tenantId),
  );
  if (!settings || (await observeTenantLifecycle(tenantId)).closed)
    return false;
  return (await CheckTenantAccess(undefined, tenantId)).allowed;
}

type HelioTable = ReturnType<typeof helioTables>[number];

/** Every Helio table, the ones registered in the tenant schema under `TABLE_PREFIX`. */
function helioTables() {
  return Object.entries(getTablesForSchema(TENANT_SCHEMA_NAME) ?? {})
    .filter(([name]) => name.startsWith(TABLE_PREFIX))
    .map(([name, table]) => ({ name, model: BasicDataModel(table, name) }));
}

/** Deletes every Helio row of a deleted workspace, once nothing seeds it anymore. */
async function deleteWorkspaceData(
  tables: readonly HelioTable[],
  tenantId: string,
): Promise<void> {
  await closeTenantLifecycleAdmission(tenantId);
  opened.delete(tenantId);
  forgetWorkspace(tenantId);
  for (const { model } of tables)
    await GetModel(model, tenantId).table.delete().run();
}

/** Every Helio row of a workspace, by table, for the workspace export. */
async function exportWorkspaceData(
  tables: readonly HelioTable[],
  tenantId: string,
) {
  const data: Record<string, object[]> = {};
  for (const { name, model } of tables) {
    const rows = await GetModel(model, tenantId).table.run();
    data[name.slice(TABLE_PREFIX.length)] = rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).filter(([field]) => !SECRET_FIELDS.has(field)),
      ),
    );
  }
  return { moduleId: EXPORT_ID, data };
}

/** Deletes a workspace's Helio data with it, and adds that data to its export. */
export function registerWorkspaceData(): void {
  const tables = helioTables();
  RegisterHook(Hook.TENANT_DELETED, (tenantId) =>
    deleteWorkspaceData(tables, tenantId),
  );
  RegisterTenantDataExportContributor(EXPORT_ID, (tenantId) =>
    exportWorkspaceData(tables, tenantId),
  );
}
