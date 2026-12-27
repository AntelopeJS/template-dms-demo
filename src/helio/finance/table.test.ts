import assert from "node:assert";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import { GetMetadata } from "@antelopejs/interface-core";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";
import { Customer, CustomerModel } from "../crm/database";
import { HelioSettingsModel } from "../settings/database";
import { storeRows } from "../shared/stored-rows.test-helper";
import { invoiceController } from "./controller";
import { Invoice, InvoiceModel } from "./database";
import { invoicesTable } from "./table";

const rawRequest = new IncomingMessage(new Socket());
const request: RequestContext = {
  rawRequest,
  rawResponse: new ServerResponse(rawRequest),
  url: new URL("http://localhost/api/helio/invoices/new"),
  routeParameters: {},
  response: new HTTPResult(),
};

assert.ok(invoicesTable);
const { controllerGuards: guards } = GetMetadata(
  invoiceController,
  TableViewMeta,
);

/** The invoices already stored; their customer "c1" is a business. */
function storeInvoices(...invoices: Partial<Invoice>[]) {
  storeRows(HelioSettingsModel, []);
  storeRows(CustomerModel, [
    Object.assign(new Customer(), { _id: "c1", kind: "business" }),
  ]);
  storeRows(
    InvoiceModel,
    invoices.map((invoice, index) =>
      Object.assign(new Invoice(), { _id: `i${index + 1}` }, invoice),
    ),
  );
}

afterEach(() => mock.restoreAll());

void describe("a new invoice", () => {
  void it("gets the number, due date and VAT rate its row leaves empty", async () => {
    storeInvoices({ number: "F-2026-0041" });
    const body = { customer: "c1", issuedAt: new Date("2026-06-01T10:00:00Z") };
    await guards?.new?.(request, { body });
    assert.deepStrictEqual(body, {
      customer: "c1",
      issuedAt: new Date("2026-06-01T10:00:00Z"),
      number: "F-2026-0042",
      dueAt: new Date("2026-07-01T10:00:00Z"),
      vatRate: 0.21,
    });
  });
});
