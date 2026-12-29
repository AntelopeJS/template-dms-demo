import { Logging } from "@antelopejs/interface-core/logging";
import type {
  ActionType,
  ExecutionCtx,
} from "@antelopejs/interface-dms-automation";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { TenantModel } from "@antelopejs/interface-dms/db";
import { PublishMessage } from "@antelopejs/interface-dms/realtime";
import { CustomerModel, DealModel } from "../../crm/database";
import { kickoffSearchText } from "../../crm/kickoff-step";
import { type Invoice, InvoiceModel } from "../../finance/database";
import { recordReminder, sweepOverdueInvoices } from "../../finance/actions";
import { daysLate } from "../../finance/due";
import { notifyInvoicesReminded } from "../../finance/notifications";
import { INVOICES_TOPIC } from "../../finance/table";
import { PROJECT_PAGE_URL } from "../../projects/links";
import {
  type Project,
  ProjectModel,
  ProjectTaskModel,
} from "../../projects/database";
import { QuoteModel } from "../../sales/database";
import { QUOTES_PAGE_URL } from "../../sales/links";
import { currentSettings, reminderSteps } from "../../settings/current";
import type { ReminderStep } from "../../settings/types";
import { toEuros } from "../../shared/money";
import { DAY_MS } from "../../shared/seed";
import {
  mailInstallation,
  mailInvoiceReminder,
  MAIL_SOURCES,
  noticedRecords,
  recordNotice,
} from "../mailing";
import { helioNow } from "../../shared/clock";
import { isWorkspaceServed } from "../workspace-data";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";

const SENT = new Set(["queued", "sent", "delivered"]);

const money = (amountInCents: number) =>
  new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" }).format(
    toEuros(amountInCents),
  );

interface ReminderInput {
  minDaysOverdue?: number;
  minDaysBetween?: number;
}

/**
 * The reminder an overdue invoice is due for, from the schedule of the
 * Settings page (Finance › Collections): its next step once the invoice is
 * late by that step's days, nothing once every step was sent. Without a
 * schedule, an e-mail once it is `minDaysOverdue` late. Never two reminders
 * within `minDaysBetween` calendar days.
 */
function dueReminder(
  invoice: Invoice,
  input: ReminderInput,
  schedule: readonly ReminderStep[],
): Pick<ReminderStep, "channel"> | undefined {
  if (invoice.status !== "overdue") return undefined;
  const sinceLast = invoice.remindedAt
    ? daysLate(invoice.remindedAt)
    : Number.POSITIVE_INFINITY;
  if (sinceLast < (input.minDaysBetween ?? 7)) return undefined;
  const late = daysLate(invoice.dueAt);
  if (schedule.length === 0) {
    return late >= (input.minDaysOverdue ?? 14)
      ? { channel: "email" }
      : undefined;
  }
  const step = schedule[invoice.reminderCount ?? 0];
  return step && late >= step.afterDays ? step : undefined;
}

/** What the overdue-invoice reminder reports to the run. */
type ReminderOutput = {
  reminded: number;
  amountDue: number;
  summary: string;
};

/** What the kick-off planning reports: where the kick-off went. */
type KickoffOutput = {
  target: "project" | "deal" | "none";
  summary: string;
  link: string;
};

/** What the installation confirmations report. */
type ConfirmationOutput = {
  confirmed: number;
  summary: string;
};

/** What the reminders of one workspace did. */
interface WorkspaceReminders {
  reminded: Invoice[];
  sent: number;
}

/**
 * Sends the due reminder of each overdue invoice of a workspace. A step whose
 * channel is not e-mail, such as a registered letter, is posted by the office:
 * the step is recorded on the invoice but nothing is e-mailed. An e-mail that
 * failed is not recorded, so the next run sends it again; one held back by the
 * suppression list is, so the schedule goes on to the step sent by post.
 */
async function remindWorkspace(
  tenantId: string,
  input: ReminderInput,
  log: ExecutionCtx["log"],
): Promise<WorkspaceReminders> {
  await sweepOverdueInvoices(tenantId);
  const [overdue, settings] = await Promise.all([
    GetModel(InvoiceModel, tenantId).getBy("status", "overdue"),
    currentSettings(tenantId),
  ]);
  const schedule = reminderSteps(settings);
  const due = overdue.flatMap((invoice) => {
    const step = dueReminder(invoice, input, schedule);
    return step ? [{ invoice, step }] : [];
  });
  const reminded: Invoice[] = [];
  let sent = 0;
  for (const { invoice: read, step } of due) {
    const deliver = async (invoice: Invoice, reminderNumber: number) => {
      if (step.channel !== "email") {
        log("info", `${invoice.number}: ${step.channel} to send`);
        return true;
      }
      const result = await mailInvoiceReminder(
        tenantId,
        invoice,
        reminderNumber,
        MAIL_SOURCES.overdueReminders,
      );
      if (result && SENT.has(result.status)) sent += 1;
      else log("warn", `reminder for ${invoice.number} not delivered`);
      return !!result && result.status !== "failed";
    };
    const invoice = await recordReminder(tenantId, read._id, deliver);
    if (invoice) reminded.push(invoice);
  }
  if (reminded.length > 0) {
    await PublishMessage(INVOICES_TOPIC, "reminded", {
      payload: { count: reminded.length },
      tenantId,
    });
  }
  return { reminded, sent };
}

/**
 * Sends the due reminders of every workspace but the publisher's, by its own
 * schedule, and tells its owners. A failing workspace is logged and the next
 * one still runs. Answers how many went out, and nothing else: the history of a
 * run is the platform owners', who may read no invoice of another workspace.
 */
async function remindOtherWorkspaces(input: ReminderInput): Promise<number> {
  let count = 0;
  for (const { _id: tenantId } of await GetModel(TenantModel).getAll()) {
    if (tenantId === DEFAULT_TENANT_ID) continue;
    try {
      if (!(await isWorkspaceServed(tenantId))) continue;
      const { reminded } = await remindWorkspace(
        tenantId,
        input,
        () => undefined,
      );
      count += reminded.length;
      if (reminded.length > 0) await notifyInvoicesReminded(tenantId, reminded);
    } catch (error) {
      Logging.Warn(`[helio] reminders of ${tenantId}: ${String(error)}`);
    }
  }
  return count;
}

/**
 * Sends the due reminders of every workspace, or of the publisher's alone in a
 * test run. What it reports to the run, and so to the platform's owners, is
 * about the publisher's invoices alone.
 */
const remindOverdueInvoices: ActionType<ReminderInput, ReminderOutput> = {
  id: "helio.remind-overdue-invoices",
  name: "$helio.platform.automation.actions.remindOverdue.name",
  description: "$helio.platform.automation.actions.remindOverdue.description",
  icon: "i-ph-envelope-simple-open",
  inputSchema: {
    type: "object",
    properties: {
      minDaysOverdue: {
        type: "number",
        title:
          "$helio.platform.automation.actions.remindOverdue.minDaysOverdue",
        default: 14,
      },
      minDaysBetween: {
        type: "number",
        title:
          "$helio.platform.automation.actions.remindOverdue.minDaysBetween",
        default: 7,
      },
    },
  },
  outputSchema: {
    type: "object",
    properties: {
      reminded: {
        type: "number",
        title: "$helio.platform.automation.fields.reminded",
      },
      amountDue: {
        type: "number",
        title: "$helio.platform.automation.fields.amountDue",
      },
      summary: {
        type: "string",
        title: "$helio.platform.automation.fields.summary",
      },
    },
  },
  async execute(input, ctx) {
    const { reminded, sent } = await remindWorkspace(
      DEFAULT_TENANT_ID,
      input,
      (level, message) => ctx.log(level, message),
    );
    const amountDue = reminded.reduce(
      (sum, invoice) => sum + invoice.amountDue,
      0,
    );
    ctx.log("info", `${reminded.length} reminder(s), ${sent} e-mailed`);
    const others = ctx.dryRun ? 0 : await remindOtherWorkspaces(input);
    if (others > 0)
      ctx.log("info", `${others} reminder(s) in the other workspaces`);
    return {
      reminded: reminded.length,
      amountDue,
      summary:
        reminded.length > 0
          ? `${reminded.map(({ number }) => number).join(", ")} · ${money(amountDue)}`
          : "",
    };
  },
};

/** Adds a kick-off call task to the project born from the quote, unless it already has one. */
async function kickoffTask(
  tenantId: string,
  project: Project,
  quoteNumber: string,
) {
  const tasks = GetModel(ProjectTaskModel, tenantId);
  const existing = await tasks.getBy("project", project._id);
  const _id = `kickoff-${project._id}`;
  if (existing.some((task) => task._id === _id)) return;
  try {
    await tasks.insert({
      _id,
      project: project._id,
      title: `Appel de lancement avec le client (devis ${quoteNumber})`,
      status: "todo",
      assignee: project.leadTechnician,
      dueDate: new Date(helioNow() + 3 * DAY_MS),
      estimateHours: 1,
      position: Math.max(0, ...existing.map(({ position }) => position)) + 1000,
    });
  } catch (error) {
    if (await tasks.get(_id)) return;
    throw error;
  }
}

/**
 * Prepares the kick-off of a signed quote: a task on its project, or, while
 * the quote has no project yet, a kick-off next step on its deal; a quote with
 * neither gets nothing. That step is worded in each reader's language by the
 * deals' `nextStepLine` until one is typed again.
 */
const planKickoff: ActionType<{ quoteId?: string }, KickoffOutput> = {
  id: "helio.plan-kickoff",
  name: "$helio.platform.automation.actions.planKickoff.name",
  description: "$helio.platform.automation.actions.planKickoff.description",
  icon: "i-ph-flag-banner",
  inputSchema: {
    type: "object",
    properties: {
      quoteId: {
        type: "string",
        title: "$helio.platform.automation.fields.quoteId",
      },
    },
    required: ["quoteId"],
  },
  outputSchema: {
    type: "object",
    properties: {
      target: {
        type: "string",
        title: "$helio.platform.automation.fields.target",
        enum: ["project", "deal", "none"],
      },
      summary: {
        type: "string",
        title: "$helio.platform.automation.fields.summary",
      },
      link: { type: "string", title: "$helio.platform.automation.fields.link" },
    },
  },
  async execute(input, ctx) {
    const quote = input.quoteId
      ? await GetModel(QuoteModel, DEFAULT_TENANT_ID).get(input.quoteId)
      : undefined;
    if (!quote) throw new Error(`unknown quote "${input.quoteId ?? ""}"`);
    const customer = await GetModel(CustomerModel, DEFAULT_TENANT_ID).get(
      quote.customer,
    );
    const [project] = await GetModel(ProjectModel, DEFAULT_TENANT_ID).getBy(
      "quote",
      quote._id,
    );
    const who = `${quote.number} · ${customer?.name ?? ""}`;
    if (project) {
      await kickoffTask(DEFAULT_TENANT_ID, project, quote.number);
      ctx.log("info", `kick-off task added to ${project.code}`);
      return {
        target: "project",
        summary: `${who} · ${project.code}`,
        link: `${PROJECT_PAGE_URL}/${project._id}`,
      };
    }
    const link = `${QUOTES_PAGE_URL}?record=${quote._id}`;
    if (!quote.deal) {
      ctx.log("warn", `${quote.number} has no project nor deal to carry it`);
      return { target: "none", summary: who, link };
    }
    await GetModel(DealModel, DEFAULT_TENANT_ID).update(quote.deal, {
      kickoffQuote: quote.number,
      nextStep: kickoffSearchText(quote.number),
      lastActivityAt: new Date(helioNow()),
    });
    ctx.log("info", "no project yet: the deal carries the kick-off");
    return { target: "deal", summary: who, link };
  },
};

/** Scheduled projects starting within `daysAhead` days whose customer was not yet sent an installation notice. */
async function projectsToConfirm(
  tenantId: string,
  daysAhead: number,
): Promise<Project[]> {
  const [scheduled, noticed] = await Promise.all([
    GetModel(ProjectModel, tenantId).getBy("status", "scheduled"),
    noticedRecords(tenantId, "installation"),
  ]);
  const now = helioNow();
  return scheduled.filter(
    (project) =>
      !noticed.has(project._id) &&
      project.plannedStart.getTime() > now &&
      project.plannedStart.getTime() <= now + daysAhead * DAY_MS,
  );
}

const confirmInstallations: ActionType<
  { daysAhead?: number },
  ConfirmationOutput
> = {
  id: "helio.confirm-installations",
  name: "$helio.platform.automation.actions.confirmInstallations.name",
  description:
    "$helio.platform.automation.actions.confirmInstallations.description",
  icon: "i-ph-calendar-check",
  inputSchema: {
    type: "object",
    properties: {
      daysAhead: {
        type: "number",
        title:
          "$helio.platform.automation.actions.confirmInstallations.daysAhead",
        default: 14,
      },
    },
  },
  outputSchema: {
    type: "object",
    properties: {
      confirmed: {
        type: "number",
        title: "$helio.platform.automation.fields.confirmed",
      },
      summary: {
        type: "string",
        title: "$helio.platform.automation.fields.summary",
      },
    },
  },
  async execute(input, ctx) {
    const projects = await projectsToConfirm(
      DEFAULT_TENANT_ID,
      input.daysAhead ?? 14,
    );
    const confirmed: string[] = [];
    for (const project of projects) {
      const result = await mailInstallation(DEFAULT_TENANT_ID, project);
      if (result && SENT.has(result.status)) {
        await recordNotice(
          DEFAULT_TENANT_ID,
          "installation",
          project._id,
          new Date(helioNow()),
        );
        confirmed.push(project.code);
      } else {
        ctx.log("warn", `confirmation for ${project.code} not sent`);
      }
    }
    ctx.log("info", `${confirmed.length} installation date(s) confirmed`);
    return {
      confirmed: confirmed.length,
      summary: confirmed.join(", ") || "—",
    };
  },
};

/**
 * Helio's actions about money and planning: remind customers of long-overdue
 * invoices, in every workspace, and, in the publisher's, prepare the kick-off
 * of a signed quote and confirm the coming installation dates to their
 * customers.
 */
export const businessActionTypes = [
  remindOverdueInvoices,
  planKickoff,
  confirmInstallations,
] as const;
