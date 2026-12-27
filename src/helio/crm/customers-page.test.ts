import assert from "node:assert";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, it } from "node:test";
import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import { GetMetadata } from "@antelopejs/interface-core";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";
import { customerController } from "./controller";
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
});
