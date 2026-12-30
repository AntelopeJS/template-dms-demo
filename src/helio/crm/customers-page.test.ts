import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetMetadata } from "@antelopejs/interface-core";
import { DefaultDataTypes } from "@antelopejs/interface-dms/base/data-types/default-types";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";
import "../catalog";
import "../projects";
import {
  productCategoryController,
  productFamilyController,
} from "../catalog/category-controller";
import { onSaleProductController } from "../catalog/on-sale-controller";
import { productController } from "../catalog/product-controller";
import { invoiceController } from "../finance/controller";
import { Invoice, InvoiceModel } from "../finance/database";
import { invoiceEditAction, invoiceListAction } from "../finance/table";
import { siteController } from "../monitoring/controller";
import { projectController } from "../projects/project-controller";
import { projectTaskController } from "../projects/task-controller";
import { Project, ProjectModel } from "../projects/database";
import { quoteRowActions } from "../sales/actions";
import { quoteController } from "../sales/controller";
import { Quote, QuoteModel } from "../sales/database";
import { PageHelioQuotes } from "../sales/page";
import { ticketController } from "../service/controller";
import { ticketTabs } from "../service/table-options";
import { testRequest } from "../shared/new-guard.test-helper";
import { storeRows } from "../shared/stored-rows.test-helper";
import { requireTableAction } from "../shared/table-access";
import { PageHelioTeam } from "../team/page";
import { customerController, dealController } from "./controller";
import { HelioCrmRoutes } from "./customer-routes";
import { PageHelioCustomers } from "./customers-page";
import { Customer, CustomerModel, Deal, DealModel } from "./database";

afterEach(() => mock.restoreAll());

void describe("a customer", () => {
  void it("keeps one form of its VAT number, however it is written", () => {
    const { type } = GetMetadata(customerController, TableViewMeta).columns
      .vatNumber;
    const read = (typed: string) =>
      type.getValidation().safeParse(typed).data ?? "refused";
    assert.deepStrictEqual(
      ["BE0123.456.749", "be 0123456749", "RO 1234567"].map(read),
      ["BE0123456749", "BE0123456749", "RO1234567"],
    );
    assert.deepStrictEqual(
      ["   ", "BE0123.456.789", "RO1", "FR1234567"].map(read),
      ["refused", "refused", "refused", "refused"],
    );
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
        controllerGuards?.delete?.(testRequest, { ids: [name] });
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
    const afterDelete = await controllerGuards?.delete?.(testRequest, {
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

void describe("customer rename, links, tabs and registered controllers", () => {
  void it("syncs deal and quote customer names when a customer is renamed", async () => {
    const { controllerGuards } = GetMetadata(customerController, TableViewMeta);
    const customers = [
      Object.assign(new Customer(), { _id: "c1", name: "Solar New" }),
    ];
    const deals = [
      Object.assign(new Deal(), {
        _id: "d1",
        customer: "c1",
        customerName: "Solar Old",
        stage: "proposal" as const,
      }),
    ];
    const quotes = [
      Object.assign(new Quote(), {
        _id: "q1",
        customer: "c1",
        customerName: "Solar Old",
      }),
    ];
    storeRows(CustomerModel, customers);
    storeRows(DealModel, deals);
    storeRows(QuoteModel, quotes);
    const afterEdit = await controllerGuards?.edit?.(testRequest, {
      id: "c1",
      body: { name: "Solar New" },
      current: { _id: "c1", name: "Solar Old" },
    });
    await afterEdit?.(
      Object.assign(new customerController(), { _id: "c1", name: "Solar New" }),
    );
    assert.strictEqual(deals[0]?.customerName, "Solar New");
    assert.strictEqual(quotes[0]?.customerName, "Solar New");
  });

  void it("exposes expected links, tabs, actions and registered domain controllers", () => {
    assert.ok(requireTableAction(PageHelioCustomers.table, "delete"));
    assert.ok(invoiceListAction);
    assert.ok(invoiceEditAction);
    assert.ok(PageHelioQuotes.table.getAction("list"));
    assert.ok(PageHelioQuotes.table.getAction("edit"));
    assert.ok(PageHelioTeam);
    assert.deepStrictEqual(
      quoteRowActions.custom
        ?.filter((a) => a.id === "customer" || a.id === "deals")
        .map((a) => a.target.type === "page" && a.target.url),
      [
        "/helio/sales/customers?record={{row.customer._id}}",
        "/helio/sales/pipeline?customer={{row.customer._id}}",
      ],
    );
    assert.ok(ticketTabs.length === 5);
    for (const ctrl of [
      productCategoryController,
      productFamilyController,
      productController,
      onSaleProductController,
      projectController,
      projectTaskController,
    ]) {
      assert.ok(ctrl);
    }
  });
});
