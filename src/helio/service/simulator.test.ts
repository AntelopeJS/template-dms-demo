import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { DuplicateKeyError } from "@antelopejs/interface-database";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { Site, SiteModel } from "../monitoring/database";
import { HelioSettingsModel } from "../settings/database";
import { forgetWorkspace, touchWorkspace } from "../shared/live-workspaces";
import { storeRows } from "../shared/stored-rows.test-helper";
import { TeamMemberModel } from "../team/database";
import { RetiredTicketNumberModel, Ticket, TicketModel } from "./database";
import { startServiceSimulator, stopServiceSimulator } from "./simulator";

const FIRST_TICK_MS = 30_000;
const OFFICE_HOURS = new Date("2026-06-03T08:00:00Z");

afterEach(() => {
  stopServiceSimulator();
  mock.timers.reset();
  mock.restoreAll();
});

void describe("the service desk simulator", () => {
  void it("moves no other workspace's desk once it is stopped", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    storeRows(SiteModel, []);
    storeRows(TeamMemberModel, []);
    storeRows(TicketModel, []);
    const reads = mock.method(TicketModel.prototype, "getAll", async () => {
      stopServiceSimulator();
      return [];
    });
    touchWorkspace(DEFAULT_TENANT_ID);
    touchWorkspace("t2");
    startServiceSimulator();
    mock.timers.tick(FIRST_TICK_MS);
    await new Promise<void>((resolve) => setImmediate(resolve));
    forgetWorkspace("t2");
    assert.strictEqual(reads.mock.callCount(), 1);
  });

  void it("numbers its ticket again when another server stored that number first", async () => {
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: OFFICE_HOURS });
    const tickets: Ticket[] = [];
    storeRows(SiteModel, [Object.assign(new Site(), { _id: "site-01" })]);
    storeRows(TeamMemberModel, []);
    storeRows(HelioSettingsModel, []);
    storeRows(RetiredTicketNumberModel, []);
    storeRows(TicketModel, tickets);
    mock.method(realtime, "PublishMessage", async () => undefined);
    mock.method(TicketModel.prototype, "insert", async (ticket: Ticket) => {
      if (tickets.length > 0) return tickets.push(ticket);
      const { number, createdAt } = ticket;
      const other = { _id: "other", number, createdAt };
      tickets.push(Object.assign(new Ticket(), other));
      throw new DuplicateKeyError("number", ["number"]);
    });
    touchWorkspace(DEFAULT_TENANT_ID);
    startServiceSimulator();
    mock.timers.tick(FIRST_TICK_MS);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepStrictEqual(
      tickets.map(({ number }) => number),
      ["T-1", "T-2"],
    );
  });
});
