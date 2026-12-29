import assert from "node:assert";
import { afterEach, it, mock } from "node:test";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import { Customer, CustomerModel } from "../crm/database";
import { HelioSettings, HelioSettingsModel } from "../settings/database";
import { settingsId } from "../settings/types";
import { storeRows } from "../shared/stored-rows.test-helper";
import { openWorkspace } from "./workspace-data";

afterEach(() => mock.restoreAll());

void it("writes the VAT numbers an earlier version stored as typed without their separators", async () => {
  storeRows(HelioSettingsModel, [
    Object.assign(new HelioSettings(), { _id: settingsId(DEFAULT_TENANT_ID) }),
  ]);
  const stored = ["BE0441.319.316", "be 0123-456-749", "RO1234567", null];
  const customers = stored.map((vatNumber, at) =>
    Object.assign(new Customer(), { _id: `c${at}`, vatNumber }),
  );
  storeRows(CustomerModel, customers);
  await openWorkspace(DEFAULT_TENANT_ID);
  assert.deepStrictEqual(
    customers.map(({ vatNumber }) => vatNumber),
    ["BE0441319316", "BE0123456749", "RO1234567", null],
  );
});
