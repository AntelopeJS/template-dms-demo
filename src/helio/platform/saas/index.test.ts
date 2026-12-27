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
import { Tenant, TenantModel } from "@antelopejs/interface-dms/db";
import * as hooks from "@antelopejs/interface-dms/hooks";
import * as permissions from "@antelopejs/interface-dms/permissions";
import {
  CreditNoteModel,
  type Invoice,
  InvoiceModel,
  PlanModel,
  RefundModel,
  TenantBillingInfoModel,
} from "@antelopejs/interface-dms-saas/db";
import { helioNow } from "../../shared/clock";
import { storeRows, storeTable } from "../../shared/stored-rows.test-helper";
import { registerSaasShowcase } from ".";
import { addMonths } from "./rows";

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

afterEach(() => mock.restoreAll());

void describe("a new boot of the showcase", () => {
  void it("writes the invoices Helio SRL got since it was installed", async () => {
    void RegisterSchema(CORE_SCHEMA_NAME);
    const now = new Date(helioNow());
    const installedAt = addMonths(now, -3);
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

    await boot(() => others.length === 3);

    const issued = invoices.filter(
      ({ documentType, issuedAt }) =>
        documentType === "invoice" && issuedAt > installedAt,
    );
    assert.strictEqual(issued.length, 3);
  });
});
