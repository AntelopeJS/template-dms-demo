import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import * as mailing from "@antelopejs/interface-dms-mailing";
import { Customer, CustomerModel } from "../../crm/database";
import { Invoice, InvoiceModel } from "../../finance/database";
import { ProjectModel } from "../../projects/database";
import { QuoteModel } from "../../sales/database";
import { Ticket, TicketModel } from "../../service/database";
import { HelioSettingsModel } from "../../settings/database";
import { helioNow } from "../../shared/clock";
import { DAY_MS } from "../../shared/seed";
import { storeRows } from "../../shared/stored-rows.test-helper";
import { TeamMemberModel } from "../../team/database";
import { provisionHelioMailing } from ".";

afterEach(() => mock.restoreAll());

void describe("the imported mail history", () => {
  void it("leaves its first reminder on the invoices still to be paid", async () => {
    const daysAgo = (days: number) => new Date(helioNow() - days * DAY_MS);
    const invoiceOf = (_id: string, fields: Partial<Invoice>) =>
      Object.assign(new Invoice(), {
        _id,
        number: _id,
        customer: "c1",
        issuedAt: daysAgo(50),
        dueAt: daysAgo(20),
        total: 12_100,
        amountDue: 12_100,
        ...fields,
      });
    const unpaid = invoiceOf("F-1", { status: "overdue" });
    const paid = invoiceOf("F-2", { status: "paid", paidAt: daysAgo(2) });
    const customer = { _id: "c1", name: "Marie", email: "marie@example.com" };
    storeRows(CustomerModel, [Object.assign(new Customer(), customer)]);
    storeRows(InvoiceModel, [unpaid, paid]);
    for (const model of [QuoteModel, ProjectModel, TicketModel])
      mock.method(model.prototype, "getAll", async () => []);
    storeRows(TeamMemberModel, []);
    storeRows(HelioSettingsModel, []);
    mock.method(mailing, "DeclareTemplateCategory", async () => undefined);
    mock.method(mailing, "DeclareTemplate", async () => ({ outcome: "kept" }));
    const imported = mock.method(mailing, "ImportSends", async () => ({}));
    mock.method(mailing, "RecordEmailEvent", async () => true);

    await provisionHelioMailing();

    assert.strictEqual(imported.mock.callCount(), 1);
    assert.strictEqual(unpaid.reminderCount, 1);
    assert.deepStrictEqual(
      unpaid.remindedAt,
      new Date(+unpaid.dueAt + 7 * DAY_MS),
    );
    assert.strictEqual(paid.reminderCount, undefined);
  });

  void it("holds no notice of a monitoring alert, and no mail still to be sent", async () => {
    const minutesAgo = (minutes: number) =>
      new Date(helioNow() - minutes * 60 * 1000);
    const ticketOf = (_id: string, channel: Ticket["channel"]) =>
      Object.assign(new Ticket(), {
        _id,
        number: _id,
        customer: "c1",
        channel,
        createdAt: minutesAgo(3000),
        resolvedAt: minutesAgo(200),
      });
    const invoiceOf = (_id: string, minutes: number) =>
      Object.assign(new Invoice(), {
        _id,
        number: _id,
        customer: "c1",
        status: "sent" as const,
        issuedAt: minutesAgo(minutes),
        dueAt: new Date(helioNow() + 30 * DAY_MS),
        total: 12_100,
        amountDue: 12_100,
      });
    const customer = { _id: "c1", name: "Marie", email: "marie@example.com" };
    storeRows(CustomerModel, [Object.assign(new Customer(), customer)]);
    storeRows(InvoiceModel, [invoiceOf("F-1", 120), invoiceOf("F-2", 30)]);
    storeRows(TicketModel, [
      ticketOf("alert", "monitoring_alert"),
      ticketOf("call", "phone"),
    ]);
    for (const model of [QuoteModel, ProjectModel])
      mock.method(model.prototype, "getAll", async () => []);
    storeRows(TeamMemberModel, []);
    storeRows(HelioSettingsModel, []);
    mock.method(mailing, "DeclareTemplateCategory", async () => undefined);
    mock.method(mailing, "DeclareTemplate", async () => ({ outcome: "kept" }));
    const imported: string[] = [];
    mock.method(
      mailing,
      "ImportSends",
      async ({ sends }: Parameters<typeof mailing.ImportSends>[0]) => {
        imported.push(...sends.map(({ importId }) => importId));
        return {};
      },
    );
    mock.method(mailing, "RecordEmailEvent", async () => true);

    await provisionHelioMailing();

    assert.deepStrictEqual(imported, [
      "helio:ticket-received:call",
      "helio:ticket-resolved:call",
      "helio:invoice-issued:F-1",
    ]);
  });
});
