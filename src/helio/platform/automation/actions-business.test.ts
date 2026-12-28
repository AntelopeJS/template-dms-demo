import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import * as realtime from "@antelopejs/interface-dms/realtime";
import * as mailing from "@antelopejs/interface-dms-mailing";
import type { SendStatus } from "@antelopejs/interface-dms-mailing";
import { Customer, CustomerModel, Deal, DealModel } from "../../crm/database";
import { ActivityModel } from "../../dashboard/database";
import { Invoice, InvoiceModel } from "../../finance/database";
import { ProjectModel } from "../../projects/database";
import { Quote, QuoteModel } from "../../sales/database";
import { HelioSettingsModel } from "../../settings/database";
import { helioNow } from "../../shared/clock";
import { DAY_MS } from "../../shared/seed";
import {
  storeRows,
  storeTransitions,
} from "../../shared/stored-rows.test-helper";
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
