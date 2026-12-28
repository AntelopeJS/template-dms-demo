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

/** Stores a workspace of the seed created on 15 January 2026, but its subscription, and answers its invoices. */
function storeTenant({ id }: SeedWorkspace): Invoice[] {
  void RegisterSchema(CORE_SCHEMA_NAME);
  const invoices: Invoice[] = [];
  storeRows(InvoiceModel, invoices);
  storeTable(GetModel(InvoiceModel, id).table, invoices);
  mock.method(InvoiceModel.prototype, "findOpenIssuedBefore", async () =>
    invoices.filter((invoice) => invoice.status === "open"),
  );
  storeRows(TenantModel, [
    Object.assign(new Tenant(), { _id: id, createdAt: CREATED_AT }),
  ]);
  mock.method(billing, "RecomputeTenantBillingState", async () => undefined);
  return invoices;
}

/** Stores a workspace with its subscription, and answers its invoices. */
function storeWorkspace(
  workspace: SeedWorkspace,
  status: TenantSubscription["status"],
): Invoice[] {
  const { id: _id } = workspace;
  storeRows(TenantSubscriptionModel, [
    Object.assign(new TenantSubscription(), { _id, status }),
  ]);
  return storeTenant(workspace);
}

const seeded = (status: SeedWorkspace["status"]): SeedWorkspace => {
  const workspace = WORKSPACES.find((each) => each.status === status);
  assert.ok(workspace);
  return workspace;
};

/** What the database does with a revision-checked write of `row`. */
interface Mutation {
  expectedRevision: string;
  nextRevision: string;
  patch: Partial<TenantSubscription>;
}

afterEach(() => mock.restoreAll());

void describe("the subscription of an installer workspace", () => {
  const upkeepWhile = async (change: Partial<TenantSubscription>) => {
    const workspace = seeded("past_due");
    storeTenant(workspace);
    const { id } = workspace;
    const stored = Object.assign(new TenantSubscription(), {
      _id: id,
      status: "past_due",
      revision: "read",
    });
    mock.method(TenantSubscriptionModel.prototype, "get", async () =>
      Object.assign(new TenantSubscription(), stored),
    );
    mock.method(
      GetModel(TenantSubscriptionModel, id).table,
      "atomicMutation",
      (_id: string, { expectedRevision, nextRevision, patch }: Mutation) => ({
        run: async () => {
          if (stored.revision !== expectedRevision) return "conflict";
          Object.assign(stored, patch, { revision: nextRevision });
          return "applied";
        },
      }),
    );
    mock.method(InvoiceModel.prototype, "findOpenIssuedBefore", async () => {
      Object.assign(stored, change);
      return [];
    });
    await upkeepWorkspace(workspace, new Date(2026, 1, 16));
    return stored;
  };

  void it("stays cancelled when an operator cancels it during the upkeep", async () => {
    const cancelled = { status: "cancelled", revision: "operator" } as const;
    const { status, pastDueSince } = await upkeepWhile(cancelled);
    assert.deepStrictEqual([status, pastDueSince], ["cancelled", undefined]);
  });

  void it("is moved on when nobody changed it", async () => {
    const { status, pastDueSince } = await upkeepWhile({});
    assert.strictEqual(status, "past_due");
    assert.ok(pastDueSince);
  });
});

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
