import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import {
  GetModel,
  RegisterSchema,
} from "@antelopejs/interface-database-decorators";
import {
  CORE_SCHEMA_NAME,
  DEFAULT_TENANT_ID,
} from "@antelopejs/interface-dms/constants";
import { User, UserModel } from "@antelopejs/interface-dms/auth/db";
import {
  Role,
  RoleModel,
  Tenant,
  TenantMemberModel,
  TenantModel,
} from "@antelopejs/interface-dms/db";
import * as hooks from "@antelopejs/interface-dms/hooks";
import * as permissions from "@antelopejs/interface-dms/permissions";
import * as ownership from "@antelopejs/interface-dms/tenant-ownership";
import * as billing from "@antelopejs/interface-dms-saas/billing";
import {
  CreditNoteModel,
  type Invoice,
  InvoiceModel,
  PlanModel,
  RefundModel,
  TenantBillingInfoModel,
  TenantSubscriptionModel,
} from "@antelopejs/interface-dms-saas/db";
import { helioNow } from "../../shared/clock";
import { storeRows, storeTable } from "../../shared/stored-rows.test-helper";
import { registerSaasShowcase, stopSaasShowcase } from ".";
import { writeDefaultBilling } from "./default-billing";
import { addMonths } from "./rows";
import { WORKSPACES } from "./workspaces";

/** Starts the demo again: runs what it hangs on the start of the DMS, until `isDone`. */
async function boot(isDone: () => boolean): Promise<void> {
  const starts: (() => void)[] = [];
  mock.method(hooks, "RegisterHook", (hook: string, handler: () => void) => {
    if (hook === hooks.Hook.DATABASE_INITIALIZED) starts.push(handler);
  });
  registerSaasShowcase();
  for (const start of starts) start();
  for (let turn = 0; turn < 500 && !isDone(); turn++) await nextTurn();
}

/** Stores the default workspace installed at `installedAt`, and answers its invoices and its other billing rows. */
function storeDefaultWorkspace(installedAt: Date) {
  void RegisterSchema(CORE_SCHEMA_NAME);
  const tenant = { _id: DEFAULT_TENANT_ID, createdAt: installedAt };
  storeRows(TenantModel, [Object.assign(new Tenant(), tenant)]);
  storeRows(PlanModel, []);
  mock.method(permissions, "GetPermissions", async () => ({}));
  const invoices: Invoice[] = [];
  storeRows(InvoiceModel, invoices);
  storeTable(GetModel(InvoiceModel, DEFAULT_TENANT_ID).table, invoices);
  const others: { _id: string }[] = [];
  for (const { table } of [
    GetModel(CreditNoteModel, DEFAULT_TENANT_ID),
    GetModel(RefundModel, DEFAULT_TENANT_ID),
    GetModel(TenantBillingInfoModel, DEFAULT_TENANT_ID),
  ])
    storeTable(table, others);
  const issued = () =>
    invoices
      .filter(({ documentType }) => documentType === "invoice")
      .map(({ issuedAt }) => issuedAt);
  return { others, issued };
}

afterEach(() => {
  stopSaasShowcase();
  mock.timers.reset();
  mock.restoreAll();
});

void describe("a new boot of the showcase", () => {
  void it("gives its owner the workspaces written after the onboarding", async () => {
    void RegisterSchema(CORE_SCHEMA_NAME);
    storeRows(
      TenantModel,
      WORKSPACES.map(({ id }) => Object.assign(new Tenant(), { _id: id })),
    );
    storeRows(PlanModel, []);
    storeRows(TenantSubscriptionModel, []);
    mock.method(permissions, "GetPermissions", async () => ({}));
    mock.method(billing, "RecomputeTenantBillingState", async () => undefined);
    mock.method(UserModel.prototype, "getOwners", async () => [
      Object.assign(new User(), { _id: "owner", createdAt: new Date(0) }),
    ]);
    mock.method(TenantMemberModel.prototype, "listOwners", async () => []);
    const owned: string[] = [];
    mock.method(
      ownership,
      "applyTenantOwnership",
      async (_users: UserModel, _owner: string, workspace: string) =>
        owned.push(workspace),
    );

    await boot(() => owned.length === WORKSPACES.length);

    assert.deepStrictEqual(
      owned,
      WORKSPACES.map(({ id }) => id),
    );
  });

  void it("gives the pages registered since to the member roles no owner edited", async () => {
    void RegisterSchema(CORE_SCHEMA_NAME);
    storeRows(TenantModel, []);
    storeRows(PlanModel, []);
    const node = (id: string, children = {}) => ({ data: { id }, children });
    mock.method(permissions, "GetPermissions", async () => ({
      helio: node("helio", { fleet: node("helio.fleet") }),
    }));
    const createdAt = new Date(2026, 0, 15);
    const [first, ...others] = WORKSPACES.map(({ id }) =>
      Object.assign(new Role(), {
        _id: `${id}:member`,
        permissions: ["helio"],
        createdAt,
        updatedAt: createdAt,
      }),
    );
    assert.ok(first);
    first.updatedAt = new Date(2026, 1, 1);
    for (const { id } of WORKSPACES)
      mock.method(GetModel(RoleModel, id).table, "get", (_id: string) => {
        const role = [first, ...others].find((each) => each._id === _id);
        return {
          run: async () => role,
          update: (changes: Partial<Role>) => ({
            run: async () => role && Object.assign(role, changes),
          }),
        };
      });
    mock.method(UserModel.prototype, "getOwners", async () => []);

    await boot(() => others.every((role) => role.permissions.length > 1));

    assert.deepStrictEqual(first.permissions, ["helio"]);
    assert.notStrictEqual(others.length, 0);
    for (const role of others) {
      assert.deepStrictEqual(role.permissions, ["helio", "helio.fleet"]);
      assert.deepStrictEqual(role.updatedAt, createdAt);
    }
  });

  void it("writes the invoices Helio SRL got since it was installed", async () => {
    const installedAt = addMonths(new Date(helioNow()), -3);
    const { others, issued } = storeDefaultWorkspace(installedAt);

    await boot(() => others.length === 3);

    assert.strictEqual(issued().filter((at) => at > installedAt).length, 3);
  });
});

void describe("a showcase left running", () => {
  void it("gets the next invoice of Helio SRL without a restart, until it is stopped", async () => {
    const installedAt = new Date("2026-06-15T09:00:00Z");
    mock.timers.enable({ apis: ["Date", "setInterval"], now: installedAt });
    const { others, issued } = storeDefaultWorkspace(installedAt);
    const waitForAMonth = async () => {
      for (let halfDay = 0; halfDay < 62; halfDay++) {
        mock.timers.tick(12 * 60 * 60 * 1000);
        for (let turn = 0; turn < 50; turn++) await nextTurn();
      }
    };
    await boot(() => others.length === 3);
    await waitForAMonth();
    assert.strictEqual(issued().filter((at) => at > installedAt).length, 1);
    stopSaasShowcase();
    await waitForAMonth();
    assert.strictEqual(issued().filter((at) => at > installedAt).length, 1);
  });
});

void describe("the invoices of Helio SRL", () => {
  void it("end on the install day, one of the last days of a month included", async () => {
    const installedAt = new Date(2027, 0, 31, 9);
    const { issued } = storeDefaultWorkspace(installedAt);
    await writeDefaultBilling(installedAt);
    const dates = issued();
    assert.strictEqual(dates.length, 12);
    assert.deepStrictEqual(dates[0], new Date(2026, 1, 28, 9));
    assert.deepStrictEqual(dates[11], installedAt);
  });
});
