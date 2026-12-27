import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { type Activity, ActivityModel } from "../dashboard/database";
import * as mails from "../platform/mailing/send";
import { storeRows } from "../shared/stored-rows.test-helper";
import { ticketClosed } from "./activity";
import { Ticket, TicketModel } from "./database";

const TENANT = "default";

afterEach(() => mock.restoreAll());

void describe("a ticket closed from its form", () => {
  void it("tells the customer of a resolved one, and logs both", async () => {
    const told: string[] = [];
    const logged: Activity[] = [];
    mock.method(realtime, "PublishMessage", async () => undefined);
    mock.method(
      mails,
      "mailTicketsResolved",
      async (_: string, ids: string[]) => {
        told.push(...ids);
      },
    );
    storeRows(ActivityModel, logged);
    storeRows(
      TicketModel,
      ["resolved", "closed"].map((_id) =>
        Object.assign(new Ticket(), { _id, resolvedAt: new Date() }),
      ),
    );
    await ticketClosed(TENANT, "resolved", "resolved");
    await ticketClosed(TENANT, "closed", "closed");
    assert.deepStrictEqual(told, ["resolved"]);
    assert.strictEqual(logged.length, 2);
  });
});
