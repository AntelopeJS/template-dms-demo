import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetMetadata } from "@antelopejs/interface-core";
import { DataAPIMeta } from "@antelopejs/interface-data-api/metadata";
import { Customer, CustomerModel, Deal, DealModel } from "../crm/database";
import { HelioSettingsModel } from "../settings/database";
import { guardNew } from "../shared/new-guard.test-helper";
import { storeRows } from "../shared/stored-rows.test-helper";
import { quoteController } from "./controller";
import { QuoteModel } from "./database";
import { PageHelioQuotes } from "./page";

assert.ok(PageHelioQuotes.table);

afterEach(() => mock.restoreAll());

void describe("the data API of the quotes", () => {
  void it("mounts no import, which could not bring the lines a quote needs", () => {
    const { endpoints } = GetMetadata(quoteController, DataAPIMeta);
    assert.ok(endpoints.new);
    assert.strictEqual(endpoints.import, undefined);
  });

  void it("refuses the deal of another customer, which signing the quote would win", async () => {
    storeRows(HelioSettingsModel, []);
    storeRows(QuoteModel, []);
    storeRows(
      CustomerModel,
      ["c1", "c2"].map((_id) => Object.assign(new Customer(), { _id })),
    );
    storeRows(DealModel, [
      Object.assign(new Deal(), { _id: "d1", customer: "c1" }),
    ]);
    const quote = { deal: "d1", vatRate: 0.21 };
    await assert.rejects(
      guardNew(quoteController, { ...quote, customer: "c2" }),
      { status: 400 },
    );
    await assert.doesNotReject(
      guardNew(quoteController, { ...quote, customer: "c1" }),
    );
  });
});
