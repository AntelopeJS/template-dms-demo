import assert from "node:assert";
import { describe, it } from "node:test";
import { slices, within } from "./period";

void describe("the slices of a sparkline", () => {
  void it("hold each millisecond of the range once, whatever its length", () => {
    const range = { from: 1_000, to: 2_234 };
    const parts = slices(range);
    assert.strictEqual(parts.length, 12);
    for (let at = range.from; at <= range.to; at += 1) {
      const holding = parts.filter((part) => within(new Date(at), part));
      assert.strictEqual(holding.length, 1, `at ${at}`);
    }
  });
});
