import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetModel } from "@antelopejs/interface-database-decorators";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { CustomerModel } from "../crm/database";
import { ActivityModel } from "../dashboard/database";
import { storeRows, storeTransitions } from "../shared/stored-rows.test-helper";
import { cancelInvoices, markInvoicesPaid, remindInvoices } from "./actions";
import { Invoice, InvoiceModel } from "./database";

const TENANT = "default";

/** Stores one overdue invoice, "i1", and answers it. */
function storeOverdue(): Invoice {
  const invoice = Object.assign(new Invoice(), {
    _id: "i1",
    number: "F-2026-0001",
    customer: "c1",
    status: "overdue",
    dueAt: new Date("2026-01-01T12:00:00Z"),
    amountDue: 12_100,
  } as const);
  const rows = [invoice];
  storeRows(InvoiceModel, rows);
  mock.method(InvoiceModel.prototype, "get", async () =>
    Object.assign(new Invoice(), invoice),
  );
  storeTransitions(GetModel(InvoiceModel, TENANT).table, rows);
  storeRows(CustomerModel, []);
  storeRows(ActivityModel, []);
  mock.method(realtime, "PublishMessage", async () => undefined);
  return invoice;
}

const countDone = (results: PromiseSettledResult<number>[]) =>
  results.filter(({ status }) => status === "fulfilled").length;

afterEach(() => mock.reset());

void describe("two actions on one invoice at once", () => {
  void it("pay or cancel it, never both", async () => {
    const invoice = storeOverdue();
    const results = await Promise.allSettled([
      markInvoicesPaid(TENANT, ["i1"], { paymentMethod: "card" }),
      cancelInvoices(TENANT, ["i1"]),
    ]);
    assert.strictEqual(countDone(results), 1);
    assert.strictEqual(invoice.status, "paid");
  });

  void it("remind its customer once, until a minute later", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    const invoice = storeOverdue();
    const remind = () => remindInvoices(TENANT, ["i1"]);
    const results = await Promise.allSettled([remind(), remind()]);
    assert.strictEqual(countDone(results), 1);
    await assert.rejects(remind(), { status: 409 });
    mock.timers.tick(60_000);
    await remind();
    assert.strictEqual(invoice.reminderCount, 2);
  });
});
