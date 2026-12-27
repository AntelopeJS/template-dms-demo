import assert from "node:assert";
import { describe, it } from "node:test";
import { GetMetadata } from "@antelopejs/interface-core";
import { DataAPIMeta } from "@antelopejs/interface-data-api/metadata";
import { quoteController } from "./controller";

void describe("the data API of the quotes", () => {
  void it("mounts no import, which could not bring the lines a quote needs", () => {
    const { endpoints } = GetMetadata(quoteController, DataAPIMeta);
    assert.ok(endpoints.new);
    assert.strictEqual(endpoints.import, undefined);
  });
});
