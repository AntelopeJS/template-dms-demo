import assert from "node:assert";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import type { Parameters } from "@antelopejs/interface-data-api/components";
import * as requestTenant from "@antelopejs/interface-dms/request-tenant";
import { readBody } from "../shared/body-defaults";
import { isText, type JsonObject } from "../shared/json";
import { storeRows } from "../shared/stored-rows.test-helper";
import { Deal, DealModel } from "./database";
import { dealController } from "./deal-controller";
import { withLostReason } from "./lost-reason";

const rawRequest = new IncomingMessage(new Socket());
const request: RequestContext = {
  rawRequest,
  rawResponse: new ServerResponse(rawRequest),
  url: new URL("http://localhost/api/helio/deals/edit"),
  routeParameters: {},
  response: new HTTPResult(),
};

afterEach(() => mock.restoreAll());

void describe("a deal moved to Lost", () => {
  const written = async (id: string, body: JsonObject) => {
    const bodies: (string | JsonObject)[] = [];
    const { func } = withLostReason({
      func: (
        _ctx: RequestContext,
        _params: Parameters.EditParameters,
        sent: string | JsonObject,
      ) => bodies.push(sent),
      args: [],
      method: "put",
    });
    await func.call({}, request, { id }, JSON.stringify(body));
    const [sent] = bodies;
    return isText(sent) ? readBody(sent) : sent;
  };

  void it("takes a reason to fill in when the board, which asks for none, sent it", async () => {
    mock.method(requestTenant, "resolveRequestTenantId", async () => "default");
    const deal = (_id: string, lostReason: string | null) =>
      Object.assign(new Deal(), { _id, lostReason });
    storeRows(DealModel, [deal("open", null), deal("lost", "price")]);

    const dropped = { stage: "lost", lostReason: null };
    assert.deepStrictEqual(await written("open", dropped), {
      stage: "lost",
      lostReason: "not_given",
    });
    for (const [id, body] of [
      ["open", { stage: "lost", lostReason: "roof" }],
      ["open", { stage: "won", lostReason: null }],
      ["lost", { stage: "lost" }],
      ["lost", { title: "Toiture" }],
    ] as const)
      assert.deepStrictEqual(await written(id, body), body);
  });
});

void describe("a duplicated deal", () => {
  void it("starts without the kick-off step of the quote it does not carry", () => {
    const table = Object.assign(new Deal(), { kickoffQuote: "Q-2026-0001" });
    const nextStep = (action?: string) =>
      Object.assign(new dealController(), { table, action }).nextStep;
    assert.strictEqual(
      nextStep(),
      "Plan the kick-off call (quote Q-2026-0001 signed)",
    );
    assert.strictEqual(nextStep("duplicate"), undefined);
  });
});
