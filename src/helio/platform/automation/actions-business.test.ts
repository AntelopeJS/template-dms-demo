import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import {
  GetModel,
  RegisterSchema,
} from "@antelopejs/interface-database-decorators";
import {
  CORE_SCHEMA_NAME,
  DEFAULT_TENANT_ID,
} from "@antelopejs/interface-dms/constants";
import { Tenant, TenantModel } from "@antelopejs/interface-dms/db";
import * as realtime from "@antelopejs/interface-dms/realtime";
import * as access from "@antelopejs/interface-dms/tenant-access";
import * as lifecycle from "@antelopejs/interface-dms/tenant-lifecycle";
import * as mailing from "@antelopejs/interface-dms-mailing";
import type { SendStatus } from "@antelopejs/interface-dms-mailing";
import { Customer, CustomerModel, Deal, DealModel } from "../../crm/database";
import { ActivityModel } from "../../dashboard/database";
import { Invoice, InvoiceModel } from "../../finance/database";
import { ProjectModel } from "../../projects/database";
import * as reminders from "../../finance/notifications";
import { Quote, QuoteModel } from "../../sales/database";
import { HelioSettings, HelioSettingsModel } from "../../settings/database";
import { buildDefaultSettings } from "../../settings/defaults";
import { settingsId } from "../../settings/types";
import { helioNow } from "../../shared/clock";
import { DAY_MS } from "../../shared/seed";
import {
  storeRows,
  storeTransitions,
} from "../../shared/stored-rows.test-helper";
import * as templates from "../mailing/templates";
import { businessActionTypes } from "./actions-business";

const [remindOverdue, planKickoff] = businessActionTypes;

const run = {
  procedureId: "p",
  runId: "r",
  nodeId: "n",
  log: () => undefined,
};

const customer = { _id: "cust-1", name: "Marie", email: "marie@example.com" };

/** Makes the Mailing module answer `status` to each e-mail. */
function answerSends(status: SendStatus) {
  mock.method(mailing, "SendTemplate", async () => ({ sendId: "s1", status }));
}

/** Stores the workspaces of the platform, the publisher's first. */
function storeTenants(...others: string[]) {
  void RegisterSchema(CORE_SCHEMA_NAME);
  storeRows(
    TenantModel,
    [DEFAULT_TENANT_ID, ...others].map((_id) =>
      Object.assign(new Tenant(), { _id }),
    ),
  );
}

/** Stores one overdue invoice in the workspace `tenantId` alone, and answers it. */
function storeInvoiceOf(tenantId: string): Invoice {
  const invoice = Object.assign(new Invoice(), {
    _id: `inv-${tenantId}`,
    number: `F-${tenantId}`,
    customer: "cust-1",
    amountDue: 12_100,
    dueAt: daysAgo(20),
  });
  invoice.status = "overdue";
  const model = GetModel(InvoiceModel, tenantId);
  mock.method(model, "getBy", async (field: keyof Invoice, value: string) =>
    invoice[field] === value ? [invoice] : [],
  );
  mock.method(model, "update", async (_id: string, changes: Partial<Invoice>) =>
    Object.assign(invoice, changes),
  );
  return invoice;
}

/**
 * Stores four workspaces beside the publisher's, each with an overdue invoice. It
 * answers how many reminders each invoice got, and whose owners were told.
 */
function storeOtherWorkspaces() {
  const invoices = {
    used: storeInvoiceOf("used"),
    unopened: storeInvoiceOf("unopened"),
    suspended: storeInvoiceOf("suspended"),
    deleted: storeInvoiceOf("deleted"),
  };
  storeTenants(...Object.keys(invoices));
  storeRows(
    HelioSettingsModel,
    ["used", "suspended", "deleted"].map((tenantId) =>
      Object.assign(new HelioSettings(), buildDefaultSettings(tenantId), {
        _id: settingsId(tenantId),
      }),
    ),
  );
  mock.method(lifecycle, "observeTenantLifecycle", async (id: string) => ({
    closed: id === "deleted",
  }));
  mock.method(
    access,
    "CheckTenantAccess",
    async (_user: string | undefined, id: string) => ({
      allowed: id !== "suspended",
    }),
  );
  mock.method(templates, "declareTemplates", async () => undefined);
  const told: string[] = [];
  mock.method(
    reminders,
    "notifyInvoicesReminded",
    async (id: string, reminded: Invoice[]) => {
      told.push([id, ...reminded.map(({ number }) => number)].join(" "));
    },
  );
  const counts = () => ({
    used: invoices.used.reminderCount,
    unopened: invoices.unopened.reminderCount,
    suspended: invoices.suspended.reminderCount,
    deleted: invoices.deleted.reminderCount,
  });
  return { counts, told };
}

/** Stores one invoice of the publisher's workspace, and answers it. */
function storeInvoice(
  fields: Partial<Invoice> & Pick<Invoice, "_id">,
): Invoice {
  const invoice = Object.assign(new Invoice(), {
    number: fields._id,
    customer: "cust-1",
    amountDue: 12_100,
    ...fields,
  });
  const rows = [invoice];
  storeRows(InvoiceModel, rows);
  storeTransitions(GetModel(InvoiceModel, DEFAULT_TENANT_ID).table, rows);
  storeRows(HelioSettingsModel, []);
  storeRows(CustomerModel, [Object.assign(new Customer(), customer)]);
  storeRows(ActivityModel, []);
  storeTenants();
  mock.method(realtime, "PublishMessage", async () => undefined);
  answerSends("sent");
  return invoice;
}

const daysAgo = (days: number) => new Date(helioNow() - days * DAY_MS);

const quoteOf = (_id: string, deal?: string) =>
  Object.assign(new Quote(), { _id, number: _id, customer: "cust-1", deal });

afterEach(() => mock.reset());

void describe("the kick-off of a signed quote", () => {
  void it("says it reached a deal only when the quote has one", async () => {
    const deal = Object.assign(new Deal(), { _id: "deal-1" });
    storeRows(QuoteModel, [quoteOf("Q-1", deal._id), quoteOf("Q-2")]);
    storeRows(DealModel, [deal]);
    storeRows(CustomerModel, []);
    storeRows(ProjectModel, []);
    const plan = async (quoteId: string) => {
      const { target } = await planKickoff.execute({ quoteId }, run);
      return target;
    };
    assert.strictEqual(await plan("Q-1"), "deal");
    assert.strictEqual(deal.kickoffQuote, "Q-1");
    assert.match(deal.nextStep ?? "", /kick-off call.*appel de lancement/i);
    assert.strictEqual(await plan("Q-2"), "none");
  });
});

void describe("the reminder of the overdue invoices", () => {
  void it("reaches an invoice nobody looked at since its due date", async () => {
    const invoice = storeInvoice({
      _id: "F-1",
      status: "sent",
      dueAt: daysAgo(20),
    });
    const { reminded } = await remindOverdue.execute({}, run);
    assert.strictEqual(reminded, 1);
    assert.strictEqual(invoice.status, "overdue");
    assert.strictEqual(invoice.reminderCount, 1);
  });

  void it("goes out in every workspace in use, and tells the platform of none but its own", async () => {
    storeInvoice({ _id: "F-5", status: "overdue", dueAt: daysAgo(20) });
    const { counts, told } = storeOtherWorkspaces();
    const logged: string[] = [];
    const log = (_level: string, message: string) => logged.push(message);
    const { reminded, summary } = await remindOverdue.execute(
      {},
      { ...run, log },
    );
    assert.deepStrictEqual(counts(), {
      used: 1,
      unopened: undefined,
      suspended: undefined,
      deleted: undefined,
    });
    assert.deepStrictEqual(told, ["used F-used"]);
    assert.strictEqual(reminded, 1);
    assert.match(summary, /^F-5 · /);
    assert.doesNotMatch(logged.join(" "), /F-used/);
  });

  void it("stays in the publisher's workspace in a test run", async () => {
    storeInvoice({ _id: "F-6", status: "overdue", dueAt: daysAgo(20) });
    const { counts } = storeOtherWorkspaces();
    const { reminded } = await remindOverdue.execute(
      {},
      { ...run, dryRun: true },
    );
    assert.strictEqual(reminded, 1);
    assert.strictEqual(counts().used, undefined);
  });

  void it("sums up nothing when no invoice was due one", async () => {
    storeInvoice({ _id: "F-4", status: "sent", dueAt: daysAgo(-5) });
    const { reminded, summary } = await remindOverdue.execute({}, run);
    assert.deepStrictEqual([reminded, summary], [0, ""]);
  });

  void it("counts the days since the last one on the calendar", async () => {
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2026-06-15T06:00:00Z"),
    });
    const invoice = storeInvoice({
      _id: "F-2",
      status: "overdue",
      dueAt: new Date("2026-05-20T12:00:00Z"),
      remindedAt: new Date("2026-06-08T06:00:01Z"),
      reminderCount: 1,
    });
    await remindOverdue.execute({ minDaysBetween: 7 }, run);
    assert.strictEqual(invoice.reminderCount, 2);
  });

  void it("goes out again when its e-mail failed, not when it was held back", async () => {
    const invoice = storeInvoice({
      _id: "F-3",
      status: "overdue",
      dueAt: daysAgo(20),
    });
    answerSends("failed");
    const failed = await remindOverdue.execute({}, run);
    assert.deepStrictEqual(
      [failed.reminded, invoice.reminderCount],
      [0, undefined],
    );
    answerSends("suppressed");
    const heldBack = await remindOverdue.execute({}, run);
    assert.deepStrictEqual([heldBack.reminded, invoice.reminderCount], [1, 1]);
  });
});
