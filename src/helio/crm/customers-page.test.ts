import assert from "node:assert";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, it } from "node:test";
import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import { GetMetadata } from "@antelopejs/interface-core";
import { DefaultDataTypes } from "@antelopejs/interface-dms/base/data-types/default-types";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";
import { invoiceController } from "../finance/controller";
import { siteController } from "../monitoring/controller";
import { projectController } from "../projects/controller";
import { quoteController } from "../sales/controller";
import { ticketController } from "../service/controller";
import { customerController, dealController } from "./controller";
import { PageHelioCustomers } from "./customers-page";

const rawRequest = new IncomingMessage(new Socket());
const request: RequestContext = {
  rawRequest,
  rawResponse: new ServerResponse(rawRequest),
  url: new URL("http://localhost/api/helio/customers/new"),
  routeParameters: {},
  response: new HTTPResult(),
};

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
