import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { User } from "@antelopejs/interface-dms/auth/db";
import * as selection from "@antelopejs/interface-dms/base/table-view/data-functions";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { type Activity, ActivityModel } from "../dashboard/database";
import { testRequest } from "../shared/new-guard.test-helper";
import { storeRows } from "../shared/stored-rows.test-helper";
import * as access from "./access";
import { ticketController } from "./controller";
import { Ticket, TicketModel } from "./database";

const TENANT = "default";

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
    await desk.bulkReopen(testRequest, new User());
    assert.deepStrictEqual(
      logged.map(({ subject }) => subject),
      ["t3 · Fault", "t1 · Fault", "t3 · Fault"],
    );
  });
});
