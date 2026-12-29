import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetModel } from "@antelopejs/interface-database-decorators";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { Customer, CustomerModel } from "../crm/database";
import { type Activity, ActivityModel } from "../dashboard/database";
import { storeRows, storeTransitions } from "../shared/stored-rows.test-helper";
import { cancelInvoices, markInvoicesPaid, remindInvoices } from "./actions";
import { Invoice, InvoiceModel } from "./database";

const TENANT = "default";

/** Stores one overdue invoice, "i1", then `others` made from it, and answers "i1". */
function storeOverdue(...others: Partial<Invoice>[]): Invoice {
  const invoice = Object.assign(new Invoice(), {
    _id: "i1",
    number: "F-2026-0001",
    customer: "c1",
    status: "overdue",
    issuedAt: new Date("2025-12-01T12:00:00Z"),
    dueAt: new Date("2026-01-01T12:00:00Z"),
    amountDue: 12_100,
  } as const);
  const copy = (row: Invoice, changes?: Partial<Invoice>) =>
    Object.assign(new Invoice(), row, changes);
  const rows = [invoice, ...others.map((other) => copy(invoice, other))];
  storeRows(InvoiceModel, rows);
  mock.method(
    InvoiceModel.prototype,
    "getBy",
    async (_index: "_id", ...ids: string[]) =>
      rows.filter(({ _id }) => ids.includes(_id)).map((row) => copy(row)),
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

void it("logs payments in the order named, each with its own customer", async () => {
  storeOverdue(
    { _id: "i2", number: "F-2026-0002", customer: "c2" },
    { _id: "i3", number: "F-2026-0003", customer: "deleted" },
  );
  storeRows(CustomerModel, [
    Object.assign(new Customer(), { _id: "c1", name: "Dupont" }),
    Object.assign(new Customer(), { _id: "c2", name: "Martin" }),
  ]);
  const logged: Activity[] = [];
  storeRows(ActivityModel, logged);
  const ids = ["i3", "i2", "unknown", "", "i1", "i2"];
  await markInvoicesPaid(TENANT, ids, { paymentMethod: "card" });
  assert.deepStrictEqual(
    logged.map(({ subject }) => subject),
    ["F-2026-0003", "F-2026-0002 · Martin", "F-2026-0001 · Dupont"],
  );
});

void describe("a payment dated before its invoice", () => {
  const pay = (ids: string[], paidAt: string) =>
    markInvoicesPaid(TENANT, ids, { paymentMethod: "transfer", paidAt });

  void it("is a deposit up to 45 days ahead, counted in office days", async () => {
    const invoice = storeOverdue();
    await pay(["i1"], "2025-10-16T22:00:00Z");
    assert.strictEqual(invoice.status, "paid");
  });

  void it("is refused any earlier, and pays no invoice of the selection", async () => {
    const older = { _id: "i2", issuedAt: new Date("2025-11-01T12:00:00Z") };
    const invoice = storeOverdue(older);
    await assert.rejects(pay(["i2", "i1"], "2025-10-16T21:59:00Z"), {
      status: 400,
      body: /markPaid\.tooEarly.*"field":"paidAt"/,
    });
    const { status } = (await GetModel(InvoiceModel, TENANT).get("i2")) ?? {};
    assert.deepStrictEqual([invoice.status, status], ["overdue", "overdue"]);
  });
});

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
