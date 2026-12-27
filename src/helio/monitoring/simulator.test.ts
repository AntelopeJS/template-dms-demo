import assert from "node:assert";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { Events, RunWithResponsibleModule } from "@antelopejs/interface-core";
import { Logging } from "@antelopejs/interface-core/logging";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { CustomerModel } from "../crm/database";
import { forgetWorkspace, touchWorkspace } from "../shared/live-workspaces";
import { storeRows } from "../shared/stored-rows.test-helper";
import { SiteModel } from "./database";
import { REPORT_INTERVAL_MS } from "./solar";

const MODULE_ID = "template-dms-demo";

const simulator = RunWithResponsibleModule(
  MODULE_ID,
  () => import("./simulator"),
);

async function roundErrorsAfterOneInterval(): Promise<string[]> {
  const errors: string[] = [];
  mock.method(Logging, "Error", (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });
  mock.timers.tick(REPORT_INTERVAL_MS);
  await new Promise<void>((resolve) => setImmediate(resolve));
  return errors.filter((line) => line.includes("telemetry simulator"));
}

void describe("monitoring simulator", () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ["setInterval"] });
  });

  afterEach(async () => {
    (await simulator).stopMonitoringSimulator();
    mock.timers.reset();
    mock.restoreAll();
  });

  void it("runs no round when its module starts, before the schema is bound", async () => {
    await simulator;
    Events.ModuleStarted.emit(MODULE_ID);
    assert.deepStrictEqual(await roundErrorsAfterOneInterval(), []);
  });

  void it("runs a round one interval after it is started, once the publisher's workspace is open", async () => {
    touchWorkspace(DEFAULT_TENANT_ID);
    (await simulator).startMonitoringSimulator();
    const errors = await roundErrorsAfterOneInterval();
    assert.match(errors.join("\n"), /Site is not bound to a schema/);
  });

  void it("starts no other workspace's round once it is stopped", async () => {
    const { startMonitoringSimulator, stopMonitoringSimulator } =
      await simulator;
    storeRows(SiteModel, []);
    storeRows(CustomerModel, []);
    const reported: unknown[] = [];
    mock.method(
      realtime,
      "PublishMessage",
      async (...[, , options]: Parameters<typeof realtime.PublishMessage>) => {
        reported.push(options?.tenantId);
        stopMonitoringSimulator();
      },
    );
    touchWorkspace(DEFAULT_TENANT_ID);
    touchWorkspace("t2");
    startMonitoringSimulator();
    await roundErrorsAfterOneInterval();
    forgetWorkspace("t2");
    assert.deepStrictEqual(reported, [DEFAULT_TENANT_ID]);
  });

  void it("runs no round of the publisher's workspace ten minutes after its last use", async () => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.now() });
    storeRows(SiteModel, []);
    storeRows(CustomerModel, []);
    const reported: unknown[] = [];
    mock.method(
      realtime,
      "PublishMessage",
      async (...[, , options]: Parameters<typeof realtime.PublishMessage>) => {
        reported.push(options?.tenantId);
      },
    );
    touchWorkspace(DEFAULT_TENANT_ID);
    mock.timers.tick(11 * 60_000);
    (await simulator).startMonitoringSimulator();
    await roundErrorsAfterOneInterval();
    assert.deepStrictEqual(reported, []);
  });
});
