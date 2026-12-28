import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import type { DataControllerCallback } from "@antelopejs/interface-data-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { InvoiceModel } from "../finance/database";
import { QuoteModel } from "../sales/database";
import { nextNumber } from "../settings/number-pattern";
import { helioNow } from "../shared/clock";
import { localTime } from "../shared/office-time";
import { isObject, isText, type JsonValue } from "../shared/json";
import {
  type Project,
  ProjectModel,
  type ProjectStatus,
  ProjectTaskModel,
} from "./database";

/** How a project code is written, as a pattern of `nextNumber`. */
const CODE_PATTERN = "CH-{SEQ:4}";

/** The longest code a project may carry. */
export const CODE_MAX_LENGTH = 12;

/** The statuses of a project without work under way on site: planned, booked or paused. */
export const NOT_STARTED: ReadonlySet<ProjectStatus> = new Set([
  "planned",
  "scheduled",
  "on_hold",
]);

/** The statuses a project can be closed from: work has started, and it is not done. */
const CLOSABLE_STATUSES: ReadonlySet<string> = new Set([
  "in_progress",
  "inspection",
  "on_hold",
]);

/**
 * The next free code, after the highest one already used: the code follows the
 * others, CH-0101 being the oldest seeded project. A new project left without
 * a code takes it, and a duplicate starts without the code of the project it
 * copies. A code of the full length is left out of the count, as the one after
 * it could be too long.
 */
async function nextProjectCode(tenantId: string): Promise<string> {
  const projects = await GetModel(ProjectModel, tenantId)
    .table.pluck("code")
    .run();
  const codes = projects
    .map((project) => project.code)
    .filter((code) => code.length < CODE_MAX_LENGTH);
  return nextNumber(CODE_PATTERN, new Date(helioNow()), codes, CODE_PATTERN);
}

/** Whether a body value is missing: absent, null or a blank string. */
const blank = (value: JsonValue | undefined): boolean =>
  value === undefined ||
  value === null ||
  (isText(value) && value.trim() === "");

/**
 * Fills in the code the body of a new project leaves empty. The table's `new`
 * guard runs it, for a project typed in as for each row of an imported file.
 */
export async function fillProjectCode(
  tenantId: string,
  body: Partial<Pick<Project, "code">>,
): Promise<void> {
  if (blank(body.code)) body.code = await nextProjectCode(tenantId);
}

/**
 * The `get` route, without the code when the row is read for a duplicate
 * (`?action=duplicate`): the copy then takes the next code on creation
 * instead of offering the original's, which the code rule would refuse.
 */
export function withoutCodeOnDuplicate(
  route: DataControllerCallback,
): DataControllerCallback {
  return {
    ...route,
    func: async function (
      this: unknown,
      ctx: RequestContext,
      ...rest: [params?: unknown, ...args: unknown[]]
    ) {
      const row: unknown = await route.func.call(this, ctx, ...rest);
      if (ctx.url?.searchParams.get("action") !== "duplicate") return row;
      if (!isObject(row)) return row;
      return { ...row, code: undefined };
    },
  };
}

/**
 * The office's calendar day of a date, as a sortable number (20261019): a project may
 * start and end the same day, whatever hours the form and the seed store.
 */
const dayOf = (value: Date | string | null | undefined): number | undefined => {
  if (value === undefined || value === null) return undefined;
  if (isText(value)) {
    if (value.trim() === "") return undefined;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value))
      return Number(value.replace(/-/g, ""));
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return Number(localTime(date.getTime()).date.replace(/-/g, ""));
};

const normalizedCode = (code: string): string => code.trim().toLowerCase();

/**
 * Refuses (400) a code another project already carries, but for its case and
 * the spaces around it, whatever form writes it: the projects table's drawer,
 * the detail page's form or a duplicate. A new project without a code takes
 * the next one, and an edit (`ownId`) may not empty it.
 */
export async function assertUniqueCode(
  tenantId: string,
  code: string | null | undefined,
  ownId?: string,
): Promise<void> {
  if (!isText(code) || code.trim() === "") {
    if (ownId === undefined) return;
    throw new HTTPResult(400, {
      message: "$helio.projects.rules.codeRequired",
      field: "code",
    });
  }
  const projects = await GetModel(ProjectModel, tenantId)
    .table.pluck("_id", "code")
    .run();
  const isTaken = projects.some(
    (project) =>
      project._id !== ownId &&
      normalizedCode(project.code) === normalizedCode(code),
  );
  if (isTaken) {
    throw new HTTPResult(400, {
      message: "$helio.projects.rules.codeTaken",
      field: "code",
    });
  }
}

/** Refuses (400) a project without a planned start or end, which its page and the planning read. */
export function assertPlanned(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined,
): void {
  if (!start || !end) {
    throw new HTTPResult(400, {
      message: "$helio.projects.rules.datesRequired",
      field: start ? "plannedEnd" : "plannedStart",
    });
  }
}

export const closingRefused = (): HTTPResult =>
  new HTTPResult(409, { message: "$helio.projects.detail.done.refused" });

/** Refuses (409) to close a project whose work has not started, or that is done already. */
export function assertClosable(status: string | undefined): void {
  if (status === undefined || !CLOSABLE_STATUSES.has(status))
    throw closingRefused();
}

/** Refuses (400) an end before the start. */
export function assertEndAfterStart(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined,
): void {
  const from = dayOf(start);
  const to = dayOf(end);
  if (from !== undefined && to !== undefined && to < from) {
    throw new HTTPResult(400, {
      message: "$helio.projects.rules.endBeforeStart",
      field: "plannedEnd",
    });
  }
}

/**
 * Refuses (400) a quote made out to another customer than the project's. The
 * form's quote picker lists the chosen customer's quotes only, but a write that
 * does not come from it must hold too.
 */
export async function assertQuoteOfCustomer(
  tenantId: string,
  customer: string | null | undefined,
  quote: string | null | undefined,
): Promise<void> {
  if (blank(customer) || blank(quote) || !isText(quote)) return;
  const row = await GetModel(QuoteModel, tenantId).get(quote);
  if (row && row.customer !== customer) {
    throw new HTTPResult(400, {
      message: "$helio.projects.rules.quoteOfOtherCustomer",
      field: "quote",
    });
  }
}

/**
 * Refuses (409) to delete a project an invoice was issued for: the invoice stays
 * in the books, and must keep the project it bills.
 */
export async function assertNotInvoiced(
  tenantId: string,
  projectIds: string[],
): Promise<void> {
  const invoices = await GetModel(InvoiceModel, tenantId).getBy(
    "project",
    ...projectIds,
  );
  if (invoices.some(({ status }) => status !== "draft"))
    throw new HTTPResult(409, { message: "$helio.projects.rules.invoiced" });
}

/**
 * Deletes the tasks of the projects among `projectIds` that are gone. A project
 * whose status refused the deletion is still stored, and keeps its tasks.
 */
export async function deleteTasksOfDeleted(
  tenantId: string,
  projectIds: string[],
): Promise<void> {
  const projects = GetModel(ProjectModel, tenantId);
  const tasks = GetModel(ProjectTaskModel, tenantId);
  for (const id of projectIds) {
    if (await projects.get(id)) continue;
    const orphans = await tasks.getBy("project", id);
    await Promise.all(orphans.map((task) => tasks.delete(task._id)));
  }
}
