import assert from "node:assert";
import { describe, it } from "node:test";
import { linesSubtotal } from "./lines";

void describe("the subtotal of a quote", () => {
  void it("adds up the amounts its lines print", () => {
    const line = {
      product: "prod-01",
      label: "Câble",
      qty: 1.5,
      unitPrice: 10_001,
    };
    assert.strictEqual(linesSubtotal([line, line]), 30_004);
  });
});
