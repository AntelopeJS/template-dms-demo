import assert from "node:assert";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import { GetMetadata } from "@antelopejs/interface-core";
import { DefaultDataTypes } from "@antelopejs/interface-dms/base/data-types/default-types";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";
import { invoiceController } from "../finance/controller";
import { Invoice, InvoiceModel } from "../finance/database";
import { siteController } from "../monitoring/controller";
import { projectController } from "../projects/controller";
import { Project, ProjectModel } from "../projects/database";
import { quoteController } from "../sales/controller";
import { Quote, QuoteModel } from "../sales/database";
import { ticketController } from "../service/controller";
import { storeRows } from "../shared/stored-rows.test-helper";
import { customerController, dealController } from "./controller";
import { HelioCrmRoutes } from "./customer-routes";
import { PageHelioCustomers } from "./customers-page";
import { Customer, CustomerModel, Deal, DealModel } from "./database";

const rawRequest = new IncomingMessage(new Socket());
const request: RequestContext = {
  rawRequest,
  rawResponse: new ServerResponse(rawRequest),
  url: new URL("http://localhost/api/helio/customers/new"),
  routeParameters: {},
  response: new HTTPResult(),
};

afterEach(() => mock.restoreAll());

void describe("a customer", () => {
  void it("is refused with a VAT number made of spaces", () => {
    assert.ok(PageHelioCustomers);
    const { controllerGuards } = GetMetadata(customerController, TableViewMeta);
    const add = (vatNumber: string) =>
      controllerGuards?.new?.(request, { body: { vatNumber } });
    assert.throws(() => add("   "), { status: 400 });
    assert.doesNotThrow(() => add("BE0123456749"));
  });

  void it("is saved with a short Romanian VAT number", () => {
    assert.ok(PageHelioCustomers);
    const { controllerGuards } = GetMetadata(customerController, TableViewMeta);
    const add = (vatNumber: string) =>
      controllerGuards?.new?.(request, { body: { vatNumber } });
    assert.doesNotThrow(() => add("RO 1234567"));
    assert.throws(() => add("RO1"), { status: 400 });
    assert.throws(() => add("FR1234567"), { status: 400 });
  });

  void it("leaves every picker of a new record once archived", () => {
    for (const controller of [
      dealController,
      invoiceController,
      projectController,
      quoteController,
      siteController,
      ticketController,
    ]) {
      const { type } = GetMetadata(controller, TableViewMeta).columns.customer;
      assert.ok(type instanceof DefaultDataTypes.RelationType);
      assert.deepStrictEqual(type.options.filter, {
        accessorKey: "isArchived",
        mode: "ne",
        value: "true",
      });
    }
  });
});

void describe("the deletion of an archived customer", () => {
  void it("is refused while an invoice, a quote or a project names it, by the dialog and by the route", async () => {
    assert.ok(PageHelioCustomers);
    const { controllerGuards } = GetMetadata(customerController, TableViewMeta);
    const names = ["billed", "quoted", "installed", "free"];
    storeRows(
      CustomerModel,
      names.map((name) =>
        Object.assign(new Customer(), { _id: name, name, isArchived: true }),
      ),
    );
    storeRows(DealModel, []);
    storeRows(InvoiceModel, [
      Object.assign(new Invoice(), { _id: "i1", customer: "billed" }),
    ]);
    storeRows(QuoteModel, [
      Object.assign(new Quote(), { _id: "q1", customer: "quoted" }),
    ]);
    storeRows(ProjectModel, [
      Object.assign(new Project(), { _id: "p1", customer: "installed" }),
    ]);
    const routes = Object.assign(new HelioCrmRoutes(), { tenantId: "default" });
    for (const name of names) {
      const isFree = name === "free";
      const dialog = await routes.deleteConfirm(name, true);
      assert.strictEqual(dialog.blocked ?? false, !isFree, name);
      const remove = async () =>
        controllerGuards?.delete?.(request, { ids: [name] });
      await (isFree
        ? assert.doesNotReject(remove)
        : assert.rejects(remove, { status: 409 }));
    }
  });

  void it("takes its name off its closed deals, and leaves the other deals theirs", async () => {
    assert.ok(PageHelioCustomers);
    const { controllerGuards } = GetMetadata(customerController, TableViewMeta);
    const customers = ["Dupont", "Martin"].map((name) =>
      Object.assign(new Customer(), { _id: name, name, isArchived: true }),
    );
    storeRows(CustomerModel, customers);
    const deals = customers.map(({ _id, name }) =>
      Object.assign(new Deal(), {
        _id: `deal-${_id}`,
        customer: _id,
        customerName: name,
        stage: "lost",
      } as const),
    );
    storeRows(DealModel, deals);
    storeRows(InvoiceModel, []);
    storeRows(QuoteModel, []);
    storeRows(ProjectModel, []);
    const afterDelete = await controllerGuards?.delete?.(request, {
      ids: ["Dupont"],
    });
    customers.shift();
    await afterDelete?.();
    assert.deepStrictEqual(
      deals.map(({ customerName }) => customerName),
      ["", "Martin"],
    );
  });
});
