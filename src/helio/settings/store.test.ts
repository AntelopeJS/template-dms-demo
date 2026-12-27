import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { storeRows } from "../shared/stored-rows.test-helper";
import { TeamMemberModel } from "../team/database";
import { HelioSettings, HelioSettingsModel } from "./database";
import { buildDefaultSettings } from "./defaults";
import { PageHelioSettings } from "./page";
import { resetSettings, rotateApiKey, saveSettings } from "./store";

const TENANT = "default";

/** The stored settings of a workspace, with `changes` made to the defaults. */
function openSettings(changes: Partial<HelioSettings> = {}): HelioSettings {
  const row = Object.assign(
    new HelioSettings(),
    buildDefaultSettings(TENANT),
    changes,
  );
  storeRows(HelioSettingsModel, [row]);
  storeRows(TeamMemberModel, []);
  return row;
}

const save = (body: Parameters<typeof saveSettings>[1]) =>
  saveSettings(TENANT, body, PageHelioSettings.form.fields);

afterEach(() => mock.restoreAll());

void describe("two writes of the settings at once", () => {
  void it("keep the field each of two saves names", async () => {
    const row = openSettings();
    await Promise.all([
      save({ travelRadiusKm: 100 }),
      save({ smtpPort: 2525 }),
    ]);
    assert.deepStrictEqual([row.travelRadiusKm, row.smtpPort], [100, 2525]);
  });

  void it("keep the API key just issued", async () => {
    const row = openSettings();
    const [{ value }] = await Promise.all([
      rotateApiKey(TENANT),
      save({ smtpPort: 2525 }),
    ]);
    assert.strictEqual(row.apiKey, value);
  });
});

void describe("a reset of the settings", () => {
  void it("clears the two uploads and keeps the credentials", async () => {
    const row = openSettings({
      signature: { path: "signature.png" },
      termsDocument: { path: "terms.pdf" },
      apiKey: "hk_live_kept",
      smtpPassword: "kept",
      travelRadiusKm: 5,
    });
    await resetSettings(TENANT);
    assert.deepStrictEqual(
      [row.signature, row.termsDocument, row.apiKey, row.smtpPassword],
      [null, null, "hk_live_kept", "kept"],
    );
    assert.strictEqual(row.travelRadiusKm, 80);
  });
});
