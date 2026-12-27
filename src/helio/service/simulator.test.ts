import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import { SiteModel } from "../monitoring/database";
import { forgetWorkspace, touchWorkspace } from "../shared/live-workspaces";
import { storeRows } from "../shared/stored-rows.test-helper";
import { TeamMemberModel } from "../team/database";
import { TicketModel } from "./database";
import { startServiceSimulator, stopServiceSimulator } from "./simulator";

const FIRST_TICK_MS = 30_000;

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
});
