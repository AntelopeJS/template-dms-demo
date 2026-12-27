import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import * as mailing from "@antelopejs/interface-dms-mailing";
import { Customer, CustomerModel } from "../../crm/database";
import { Invoice, InvoiceModel } from "../../finance/database";
import { ProjectModel } from "../../projects/database";
import { QuoteModel } from "../../sales/database";
import { TicketModel } from "../../service/database";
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
});
