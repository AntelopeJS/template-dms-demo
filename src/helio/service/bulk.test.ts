import assert from "node:assert";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { User } from "@antelopejs/interface-dms/auth/db";
import * as selection from "@antelopejs/interface-dms/base/table-view/data-functions";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { type Activity, ActivityModel } from "../dashboard/database";
import { storeRows } from "../shared/stored-rows.test-helper";
import * as access from "./access";
import { ticketController } from "./controller";
import { Ticket, TicketModel } from "./database";

const TENANT = "default";
const rawRequest = new IncomingMessage(new Socket());
const request: RequestContext = {
  rawRequest,
  rawResponse: new ServerResponse(rawRequest),
  url: new URL("http://localhost/api/helio/tickets/bulk/reopen"),
  routeParameters: {},
  response: new HTTPResult(),
};

afterEach(() => mock.restoreAll());

void describe("a bulk action on selected tickets", () => {
  void it("takes them in the order of the selection, a repeated one twice and an unknown one never", async () => {
    const logged: Activity[] = [];
    storeRows(ActivityModel, logged);
    storeRows(
      TicketModel,
      ["t1", "t2", "t3"].map((_id) =>
        Object.assign(new Ticket(), {
          _id,
          number: _id,
          subject: "Fault",
          status: "closed" as const,
        }),
      ),
    );
    mock.method(realtime, "PublishMessage", async () => undefined);
    mock.method(access, "assertCanWriteTickets", async () => undefined);
    mock.method(selection, "resolveBulkRowIds", async () => [
      "t3",
      "",
      "unknown",
      "t1",
      "t3",
    ]);
    const desk = Object.assign(new ticketController(), {
      model: GetModel(TicketModel, TENANT),
      tenantId: TENANT,
    });
    await desk.bulkReopen(request, new User());
    assert.deepStrictEqual(
      logged.map(({ subject }) => subject),
      ["t3 · Fault", "t1 · Fault", "t3 · Fault"],
    );
  });
});
