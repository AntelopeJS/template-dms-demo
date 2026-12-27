import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import type { User } from "@antelopejs/interface-dms/auth/db";
import { customerController } from "../crm/controller";
import { CustomerModel } from "../crm/database";
import type { Customer } from "../crm/database";
import { invoiceController } from "../finance/controller";
import { InvoiceModel } from "../finance/database";
import type { Invoice } from "../finance/database";
import { isBilled } from "../finance/kpis";
import { quoteController } from "../sales/controller";
import { QuoteModel } from "../sales/database";
import type { Quote } from "../sales/database";
import { TeamMemberModel } from "../team/database";
import type { TeamMember } from "../team/database";
import { ProjectModel, ProjectTaskModel } from "./database";
import type { Project, ProjectTask } from "./database";
import { helioNow } from "../shared/clock";
import { isDayOver } from "../shared/office-time";
import { callerPermissions, mayRun } from "../shared/table-access";

/** The rows of other tables the caller may read, on the page as in their table. */
export interface ProjectAccess {
  customers: boolean;
  quotes: boolean;
  invoices: boolean;
}

/**
 * Everything the detail page of one project shows, read in one go: the
 * project, its tasks, its customer, its quote, its invoices and the team
 * members. The routes of the page build their answers from it. The quote and
 * the invoices are read only for a caller whose `access` covers them.
 */
export interface ProjectBundle {
  access: ProjectAccess;
  project: Project;
  tasks: ProjectTask[];
  customer?: Customer;
  quote?: Quote;
  invoices: Invoice[];
  team: Map<string, TeamMember>;
}

/** Counts of a project's tasks by state. */
export interface TaskCounts {
  todo: number;
  doing: number;
  done: number;
  total: number;
}

/** What `permissions` lets a caller read of the rows a project points at. */
export async function projectAccess(
  permissions: Set<string>,
): Promise<ProjectAccess> {
  const [customers, quotes, invoices] = await Promise.all([
    mayRun(permissions, customerController, "list"),
    mayRun(permissions, quoteController, "list"),
    mayRun(permissions, invoiceController, "list"),
  ]);
  return { customers, quotes, invoices };
}

export async function callerAccess(
  ctx: RequestContext,
  user: User,
): Promise<ProjectAccess> {
  return projectAccess(await callerPermissions(ctx, user));
}

/** Refuses (403) a caller who may not list the `rows` a route answers. */
export async function assertAccess(
  ctx: RequestContext,
  user: User,
  rows: keyof ProjectAccess,
): Promise<ProjectAccess> {
  const access = await callerAccess(ctx, user);
  if (!access[rows])
    throw new HTTPResult(403, { message: "$helio.projects.detail.noAccess" });
  return access;
}

/**
 * The project of the page URL, or a 404 the page's Guard turns into its
 * "project not found" state.
 */
export async function loadProject(
  tenantId: string,
  id: string,
): Promise<Project> {
  const project = await GetModel(ProjectModel, tenantId).get(id);
  if (!project) {
    throw new HTTPResult(404, { message: "$helio.projects.detail.notFound" });
  }
  return project;
}

export async function loadTasks(
  tenantId: string,
  projectId: string,
): Promise<ProjectTask[]> {
  const tasks = await GetModel(ProjectTaskModel, tenantId).getBy(
    "project",
    projectId,
  );
  return tasks.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

/** The invoices of a project, archived ones included: archiving a paid invoice tidies its table and changes no figure. */
export async function loadInvoices(
  tenantId: string,
  projectId: string,
): Promise<Invoice[]> {
  const invoices = await GetModel(InvoiceModel, tenantId).getBy(
    "project",
    projectId,
  );
  return invoices.sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime());
}

async function loadTeam(tenantId: string): Promise<Map<string, TeamMember>> {
  const members = await GetModel(TeamMemberModel, tenantId).getAll();
  return new Map(members.map((member) => [member._id, member]));
}

export async function loadQuote(
  tenantId: string,
  quoteId: string | undefined,
): Promise<Quote | undefined> {
  return quoteId ? GetModel(QuoteModel, tenantId).get(quoteId) : undefined;
}

export async function loadBundle(
  tenantId: string,
  id: string,
  access: ProjectAccess,
): Promise<ProjectBundle> {
  const project = await loadProject(tenantId, id);
  const [tasks, customer, quote, invoices, team] = await Promise.all([
    loadTasks(tenantId, id),
    GetModel(CustomerModel, tenantId).get(project.customer),
    access.quotes ? loadQuote(tenantId, project.quote) : undefined,
    access.invoices ? loadInvoices(tenantId, id) : [],
    loadTeam(tenantId),
  ]);
  return { access, project, tasks, customer, quote, invoices, team };
}

export function countTasks(tasks: ProjectTask[]): TaskCounts {
  const counts: TaskCounts = { todo: 0, doing: 0, done: 0, total: 0 };
  for (const task of tasks) {
    counts[task.status] += 1;
    counts.total += 1;
  }
  return counts;
}

/** The sums of a project's invoices and the count of the overdue ones. */
export interface InvoiceTotals {
  invoiced: number;
  paid: number;
  due: number;
  overdue: number;
}

/** What the billed invoices of a project add up to, VAT included, in euro cents. */
export function invoiceTotals(invoices: Invoice[]): InvoiceTotals {
  const billed = invoices.filter(isBilled);
  const sum = (rows: Invoice[], pick: (row: Invoice) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  return {
    invoiced: sum(billed, (row) => row.total),
    paid: sum(
      billed.filter((row) => row.status === "paid"),
      (row) => row.total,
    ),
    due: sum(billed, (row) => row.amountDue),
    overdue: billed.filter((row) => row.status === "overdue").length,
  };
}

/** The site address on one line, as a crew types it in a GPS. */
export function addressLine(project: Project): string {
  const { streetName, houseNumber, postalCode, city } = project.address ?? {};
  const street = [streetName, houseNumber].filter(Boolean).join(" ");
  const town = [postalCode, city].filter(Boolean).join(" ");
  return [street, town].filter(Boolean).join(", ");
}

/** Whether the day of the planned end is over while the project is not finished. */
export function isLate(project: Project, now = helioNow()): boolean {
  return (
    project.status !== "done" && isDayOver(project.plannedEnd.getTime(), now)
  );
}
