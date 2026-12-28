import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { RegisterSchema } from "@antelopejs/interface-database-decorators";
import { User, UserModel } from "@antelopejs/interface-dms/auth/db";
import {
  CORE_SCHEMA_NAME,
  DEFAULT_TENANT_ID,
} from "@antelopejs/interface-dms/constants";
import { Tenant, TenantModel } from "@antelopejs/interface-dms/db";
import * as hooks from "@antelopejs/interface-dms/hooks";
import * as automation from "@antelopejs/interface-dms-automation";
import { storeRows } from "../../shared/stored-rows.test-helper";
import { registerHelioAutomationNodes, runHelioFirstRuns } from ".";

const REMINDERS = "helio.overdue-invoice-reminders";
const CONFIRMATIONS = "helio.installation-confirmations";

/** A start of the demo: the procedures it runs, and what happens when the default workspace gets an owner. */
function startDemo(provisioningPending: boolean) {
  void RegisterSchema(CORE_SCHEMA_NAME);
  const owners: User[] = [];
  mock.method(UserModel.prototype, "getOwners", async () => owners);
  storeRows(TenantModel, [
    Object.assign(new Tenant(), {
      _id: DEFAULT_TENANT_ID,
      provisioningPending,
    }),
  ]);
  mock.method(automation, "RegisterTriggerType", () => undefined);
  mock.method(automation, "RegisterActionType", () => undefined);
  const runs: string[] = [];
  mock.method(automation, "InvokeProcedure", async (id: string) => {
    runs.push(id);
    return "run";
  });
  type MemberAdded = (payload: {
    tenantId: string;
    isTenantOwner: boolean;
  }) => void;
  const handlers: MemberAdded[] = [];
  mock.method(hooks, "RegisterHook", (hook: string, handler: MemberAdded) => {
    if (hook === hooks.Hook.MEMBER_ADDED) handlers.push(handler);
  });
  registerHelioAutomationNodes();
  const addOwner = async () => {
    owners.push(Object.assign(new User(), { _id: `owner-${owners.length}` }));
    for (const handler of handlers)
      handler({ tenantId: DEFAULT_TENANT_ID, isTenantOwner: true });
    for (let turn = 0; turn < 20; turn++) await nextTurn();
  };
  return { runs, addOwner };
}

afterEach(() => mock.restoreAll());

void describe("the first run of the overdue reminders", () => {
  void it("goes once the onboarding is done, even after a restart", async () => {
    const { runs, addOwner } = startDemo(false);
    await addOwner();
    assert.deepStrictEqual(runs, [REMINDERS]);
    await addOwner();
    assert.deepStrictEqual(runs, [REMINDERS]);
  });

  void it("waits for the onboarding when the provisioning ends before it", async () => {
    const { runs, addOwner } = startDemo(true);
    await runHelioFirstRuns();
    assert.deepStrictEqual(runs, [CONFIRMATIONS]);
    await addOwner();
    assert.deepStrictEqual(runs, [CONFIRMATIONS, REMINDERS]);
  });

  void it("goes at the end of a provisioning the onboarding came before, once", async () => {
    const { runs, addOwner } = startDemo(true);
    await addOwner();
    assert.deepStrictEqual(runs, []);
    await runHelioFirstRuns();
    assert.deepStrictEqual(runs, [REMINDERS, CONFIRMATIONS]);
  });
});
