import assert from "node:assert";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import * as attachments from "@antelopejs/interface-dms/attachments";
import { readBody } from "../shared/body-defaults";
import type { JsonObject } from "../shared/json";
import { storeRows } from "../shared/stored-rows.test-helper";
import { TeamMemberModel } from "../team/database";
import { HelioSettings, HelioSettingsModel } from "./database";
import { buildDefaultSettings } from "./defaults";
import { PageHelioSettings } from "./page";
import {
  resetSettings,
  rotateApiKey,
  saveSettings,
  type SettingsFormValues,
} from "./store";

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

const rawRequest = new IncomingMessage(new Socket());
const request: RequestContext = {
  rawRequest,
  rawResponse: new ServerResponse(rawRequest),
  url: new URL("http://localhost/dms/pages/helio/settings/values"),
  routeParameters: {},
  response: new HTTPResult(),
};

/** Saves `body` as the form does, the DMS storing its files under `stored/`. */
function save(body: JsonObject) {
  mock.method(
    attachments,
    "SaveComponentFiles",
    async (
      { submitted }: attachments.AttachmentSaveRequest,
      write: (
        promoted: JsonObject,
      ) => Promise<attachments.AttachmentSaveResult<SettingsFormValues>>,
    ) => {
      const promoted = JSON.stringify(submitted).replace(
        /staging\//g,
        "stored/",
      );
      const { result } = await write(readBody(promoted) ?? {});
      return result;
    },
  );
  mock.method(
    attachments,
    "GetAttachmentValidationMetadata",
    async (key: string) => ({
      size: 1,
      mimetype: key.endsWith(".pdf") ? "application/pdf" : "image/png",
    }),
  );
  return saveSettings(request, TENANT, body, PageHelioSettings.form);
}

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

void describe("the files of the settings", () => {
  void it("are stored with the fields saved beside them", async () => {
    const row = openSettings();
    await save({
      companyName: "Soleil SRL",
      signature: { key: "staging/signature.png" },
      termsDocument: "staging/terms.pdf",
    });
    assert.deepStrictEqual(
      [row.companyName, row.signature, row.termsDocument],
      ["Soleil SRL", { key: "stored/signature.png" }, "stored/terms.pdf"],
    );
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
