import { FIXED_NOW } from "../../shared/fixed-clock.test-helper";
import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import {
  GetModel,
  RegisterSchema,
} from "@antelopejs/interface-database-decorators";
import { CORE_SCHEMA_NAME } from "@antelopejs/interface-dms/constants";
import { Tenant, TenantModel } from "@antelopejs/interface-dms/db";
import * as billing from "@antelopejs/interface-dms-saas/billing";
import {
  Invoice,
  InvoiceModel,
  TenantSubscription,
  TenantSubscriptionModel,
} from "@antelopejs/interface-dms-saas/db";
import { storeRows, storeTable } from "../../shared/stored-rows.test-helper";
import { upkeepWorkspace } from "./upkeep";
import { type SeedWorkspace, WORKSPACES } from "./workspaces";

const CREATED_AT = new Date(2026, 0, 15, 9);

/** Stores a workspace of the seed created on 15 January 2026, and answers its invoices. */
function storeWorkspace(
  workspace: SeedWorkspace,
  status: TenantSubscription["status"],
): Invoice[] {
  void RegisterSchema(CORE_SCHEMA_NAME);
  const { id } = workspace;
  const invoices: Invoice[] = [];
  storeRows(InvoiceModel, invoices);
  storeTable(GetModel(InvoiceModel, id).table, invoices);
  mock.method(InvoiceModel.prototype, "findOpenIssuedBefore", async () =>
    invoices.filter((invoice) => invoice.status === "open"),
  );
  storeRows(TenantModel, [
    Object.assign(new Tenant(), { _id: id, createdAt: CREATED_AT }),
  ]);
  storeRows(TenantSubscriptionModel, [
    Object.assign(new TenantSubscription(), { _id: id, status }),
  ]);
  mock.method(billing, "RecomputeTenantBillingState", async () => undefined);
  return invoices;
}

const seeded = (status: SeedWorkspace["status"]): SeedWorkspace => {
  const workspace = WORKSPACES.find((each) => each.status === status);
  assert.ok(workspace);
  return workspace;
};

afterEach(() => mock.restoreAll());

void describe("the invoices of an installer workspace", () => {
  void it("stop while an operator holds it suspended", async () => {
    const workspace = seeded("active");
    const march = new Date(2026, 2, 1);
    const suspended = storeWorkspace(workspace, "suspended");
    await upkeepWorkspace(workspace, march);
    assert.strictEqual(suspended.length, 0);
    const active = storeWorkspace(workspace, "active");
    await upkeepWorkspace(workspace, march);
    assert.notStrictEqual(active.length, 0);
  });

  void it("start with its creation when the clock is fixed", async () => {
    const workspace = seeded("active");
    const invoices = storeWorkspace(workspace, "active");
    await upkeepWorkspace(workspace, FIXED_NOW);
    assert.strictEqual(invoices.length, 6);
    assert.deepStrictEqual(invoices[0]?.issuedAt, CREATED_AT);
  });

  void it("are to be paid by a retry still to come", async () => {
    const workspace = seeded("past_due");
    const invoices = storeWorkspace(workspace, "past_due");
    for (const now of [new Date(2026, 1, 16), new Date(2026, 1, 26)]) {
      await upkeepWorkspace(workspace, now);
      const [open, ...others] = invoices.filter(
        (invoice) => invoice.status === "open",
      );
      assert.strictEqual(others.length, 0);
      assert.ok(open?.nextPaymentAttemptAt);
      assert.ok(open.nextPaymentAttemptAt > now);
    }
  });
});
