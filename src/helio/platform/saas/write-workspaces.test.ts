import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { Schema } from "@antelopejs/interface-database";
import {
  GetModel,
  RegisterSchema,
} from "@antelopejs/interface-database-decorators";
import { CORE_SCHEMA_NAME } from "@antelopejs/interface-dms/constants";
import {
  RoleModel,
  type Tenant,
  TenantModel,
} from "@antelopejs/interface-dms/db";
import * as billing from "@antelopejs/interface-dms-saas/billing";
import {
  TenantBillingInfoModel,
  type TenantSubscription,
  TenantSubscriptionModel,
} from "@antelopejs/interface-dms-saas/db";
import { storeRows, storeTable } from "../../shared/stored-rows.test-helper";
import { WORKSPACES } from "./workspaces";
import { writeWorkspace } from "./write-workspaces";

afterEach(() => mock.restoreAll());

void describe("a workspace whose writing was interrupted", () => {
  void it("is finished by the next run", async () => {
    void RegisterSchema(CORE_SCHEMA_NAME);
    const workspace = WORKSPACES.find(({ status }) => status === "cancelled");
    assert.ok(workspace);
    const { id } = workspace;
    const tenants: Tenant[] = [];
    const subscriptions: TenantSubscription[] = [];
    storeRows(TenantModel, tenants);
    storeTable(GetModel(TenantModel).table, tenants);
    storeRows(TenantSubscriptionModel, subscriptions);
    storeTable(GetModel(TenantSubscriptionModel, id).table, subscriptions);
    storeTable(GetModel(RoleModel, id).table, []);
    storeTable(GetModel(TenantBillingInfoModel, id).table, []);
    mock.method(Schema, "get", () => undefined);
    const recompute = mock.method(
      billing,
      "RecomputeTenantBillingState",
      async () => undefined,
    );
    recompute.mock.mockImplementationOnce(async () => {
      throw new Error("server stopped");
    });

    const firstDay = new Date(2026, 5, 1);
    await assert.rejects(writeWorkspace(workspace, [], firstDay));
    const [subscription] = subscriptions;
    assert.ok(subscription);
    assert.strictEqual(subscription.status, "active");
    await writeWorkspace(workspace, [], new Date(2026, 5, 20));

    assert.strictEqual(subscription.status, "cancelled");
    assert.strictEqual(tenants.length, 1);
    assert.deepStrictEqual(tenants[0]?.createdAt, subscription.createdAt);
    assert.strictEqual(await writeWorkspace(workspace, [], firstDay), false);
  });
});
