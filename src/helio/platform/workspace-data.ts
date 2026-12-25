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
import {
  closeTenantLifecycleAdmission,
  observeTenantLifecycle,
  runTenantLifecycleOperation,
} from "@antelopejs/interface-dms/tenant-lifecycle";
import { ProductCategoryModel, ProductModel } from "../catalog/database";
import { buildProductCategories, buildProducts } from "../catalog/fixtures";
import { CustomerModel, DealModel } from "../crm/database";
import { withFirstContact } from "../crm/first-contact";
import { buildCustomers, buildDeals } from "../crm/fixtures";
import { ActivityModel } from "../dashboard/database";
import { buildActivity } from "../dashboard/fixtures";
import { InvoiceModel } from "../finance/database";
import { buildInvoices } from "../finance/fixtures";
import { SiteModel } from "../monitoring/database";
import { buildSites } from "../monitoring/fixtures";
import { ProjectModel, ProjectTaskModel } from "../projects/database";
import { buildProjects, buildProjectTasks } from "../projects/fixtures";
import { QuoteModel } from "../sales/database";
import { buildQuotes } from "../sales/fixtures";
import { TicketModel } from "../service/database";
import { buildTickets } from "../service/fixtures";
import { HelioSettingsModel } from "../settings/database";
import { buildDefaultSettings } from "../settings/defaults";
import { HELIO_SETTINGS_ID } from "../settings/types";
import { forgetWorkspace, touchWorkspace } from "../shared/live-workspaces";
import { renewSeed } from "../shared/seed";
import { TeamMemberModel } from "../team/database";
import { buildTeamMembers } from "../team/fixtures";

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

/** Every sample row but the settings. A localized field is written in all its languages. */
function businessRows(tenantId: string): Promise<void>[] {
  renewSeed();
  return [
    writeMissing(GetModel(TeamMemberModel, tenantId), buildTeamMembers()),
    writeMissing(
      GetModel(CustomerModel, tenantId),
      withFirstContact(buildCustomers()),
    ),
    writeMissing(GetModel(DealModel, tenantId), buildDeals()),
    writeMissing(
      GetModel(ProductCategoryModel, tenantId),
      buildProductCategories().map((row) =>
        ProductCategoryModel.fromPlainData(row).localize("*"),
      ),
    ),
    writeMissing(
      GetModel(ProductModel, tenantId),
      buildProducts().map((row) =>
        ProductModel.fromPlainData(row).localize("*"),
      ),
    ),
    writeMissing(GetModel(QuoteModel, tenantId), buildQuotes()),
    writeMissing(GetModel(ProjectModel, tenantId), buildProjects()),
    writeMissing(GetModel(ProjectTaskModel, tenantId), buildProjectTasks()),
    writeMissing(GetModel(SiteModel, tenantId), buildSites()),
    writeMissing(GetModel(InvoiceModel, tenantId), buildInvoices()),
    writeMissing(GetModel(TicketModel, tenantId), buildTickets()),
    writeMissing(GetModel(ActivityModel, tenantId), buildActivity()),
  ];
}

/**
 * Writes the rows a workspace lacks, the settings last: they mark the data
 * complete. Answers how the writes went, once every one of them ended.
 */
async function writeSampleData(
  tenantId: string,
): Promise<PromiseSettledResult<void>[]> {
  const rows = await Promise.allSettled(businessRows(tenantId));
  if (rows.some(({ status }) => status === "rejected")) return rows;
  const settings = GetModel(HelioSettingsModel, tenantId);
  return Promise.allSettled([writeMissing(settings, [buildDefaultSettings()])]);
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
  if (await GetModel(HelioSettingsModel, tenantId).get(HELIO_SETTINGS_ID))
    return;
  if ((await observeTenantLifecycle(tenantId)).closed) return;
  const writes = await runTenantLifecycleOperation(tenantId, () =>
    writeSampleData(tenantId),
  );
  for (const write of writes)
    if (write.status === "rejected") throw write.reason;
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
    run = seedWorkspace(tenantId);
    opened.set(tenantId, run);
    run.catch(() => opened.delete(tenantId));
  }
  await run;
  touchWorkspace(tenantId);
  return tenantId;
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
