import assert from "node:assert";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { HelioSettingsModel } from "../settings/database";
import { guardDelete, guardNew } from "../shared/new-guard.test-helper";
import { storeRows } from "../shared/stored-rows.test-helper";
import { TeamMemberModel } from "../team/database";
import { ticketController } from "./controller";
import { RetiredTicketNumberModel, Ticket, TicketModel } from "./database";
import { assertUniqueNumber, nextTicketNumber } from "./numbering";
import "./page";

const TENANT = "default";
const ticketOf = (_id: string, number: string) =>
  Object.assign(new Ticket(), { _id, number });

/** Deletes a ticket as the route of the desk does: its guard, then the row. */
async function deleteTicket(id: string): Promise<void> {
  await guardDelete(ticketController, [id]);
  await GetModel(TicketModel, TENANT).delete(id);
}

beforeEach(() => storeRows(RetiredTicketNumberModel, []));
afterEach(() => mock.restoreAll());

void describe("the number of a ticket", () => {
  void it("is never given again once the newest ticket is deleted", async () => {
    storeRows(TicketModel, [
      ticketOf("t1", "T-1009"),
      ticketOf("t2", "T-1010"),
    ]);
    await deleteTicket("t2");
    assert.strictEqual(await nextTicketNumber(TENANT), "T-1011");
    await deleteTicket("t1");
    assert.strictEqual(await nextTicketNumber(TENANT), "T-1011");
  });

  void it("follows the highest one that leaves room for the next", async () => {
    storeRows(TicketModel, [
      ticketOf("t1", "T-1009"),
      ticketOf("t2", "T-9999999999"),
    ]);
    assert.strictEqual(await nextTicketNumber(TENANT), "T-1010");
  });

  void it("follows one typed in small letters, which it would repeat", async () => {
    storeRows(TicketModel, [
      ticketOf("t1", "T-1009"),
      ticketOf("t2", "t-1010"),
    ]);
    assert.strictEqual(await nextTicketNumber(TENANT), "T-1011");
  });

  void it("is given to each row of an imported file that leaves it empty", async () => {
    storeRows(TicketModel, [ticketOf("t1", "T-1009")]);
    storeRows(HelioSettingsModel, []);
    storeRows(TeamMemberModel, []);
    for (const empty of ["", "   "]) {
      const { number } = await guardNew(
        ticketController,
        ticketOf("t2", empty),
      );
      assert.strictEqual(number, "T-1010");
    }
  });

  void it("follows the others past a ticket stored without one", async () => {
    storeRows(TicketModel, [
      ticketOf("t1", "T-1009"),
      Object.assign(new Ticket(), { _id: "t2" }),
    ]);
    assert.strictEqual(await nextTicketNumber(TENANT), "T-1010");
    await assert.doesNotReject(assertUniqueNumber(TENANT, "T-1010"));
  });

  void it("is refused when another ticket carries it", async () => {
    storeRows(TicketModel, [ticketOf("t1", "T-1042")]);
    for (const number of ["T-1042", "t-1042 "])
      await assert.rejects(assertUniqueNumber(TENANT, number), { status: 400 });
    await assert.doesNotReject(assertUniqueNumber(TENANT, "T-1042", "t1"));
    await assert.doesNotReject(assertUniqueNumber(TENANT, "T-10420"));
  });
});
