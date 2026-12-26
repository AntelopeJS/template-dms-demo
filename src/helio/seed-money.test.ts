import assert from "node:assert";
import { describe, it } from "node:test";
import { buildProducts } from "./catalog/fixtures";
import { buildDeals } from "./crm/fixtures";
import { buildInvoices } from "./finance/fixtures";
import { buildProjects } from "./projects/fixtures";
import { buildQuotes } from "./sales/fixtures";
import { buildDefaultSettings } from "./settings/defaults";
import { fromEuros } from "./shared/money";
import { PRODUCT_ROSTER } from "./shared/roster";

const EURO = fromEuros(1);
const DEAL_STEP = fromEuros(50);

function assertCents(label: string, value: number | undefined): void {
  assert.ok(
    Number.isSafeInteger(value),
    `${label} is ${String(value)}, not an integer count of euro cents`,
  );
}

void describe("a seed writes a decimal euro amount", () => {
  void it("in the product roster and the catalog rows", () => {
    for (const { id, price } of PRODUCT_ROSTER) {
      assertCents(`${id} price`, price);
      assert.strictEqual(price % EURO, 0, `${id} price ${price} is in euros`);
    }
    for (const { _id, price, cost } of buildProducts()) {
      assertCents(`${_id} price`, price);
      assertCents(`${_id} cost`, cost);
    }
  });

  void it("in the deals", () => {
    for (const { _id, amount, weightedAmount } of buildDeals()) {
      assertCents(`${_id} amount`, amount);
      assertCents(`${_id} weightedAmount`, weightedAmount);
      assert.strictEqual(
        amount % DEAL_STEP,
        0,
        `${_id} amount ${amount} is in euros`,
      );
    }
  });

  void it("in the quotes and their lines", () => {
    for (const { _id, lines, subtotal, total } of buildQuotes()) {
      assertCents(`${_id} subtotal`, subtotal);
      assertCents(`${_id} total`, total);
      assert.strictEqual(
        subtotal % EURO,
        0,
        `${_id} subtotal ${subtotal} is in euros`,
      );
      for (const [index, line] of lines.entries()) {
        assertCents(`${_id} line ${index + 1} unitPrice`, line.unitPrice);
      }
    }
  });

  void it("in the project budgets", () => {
    for (const { _id, budget } of buildProjects()) {
      assertCents(`${_id} budget`, budget);
      assert.strictEqual(
        budget % EURO,
        0,
        `${_id} budget ${budget} is in euros`,
      );
    }
  });

  void it("in the invoices", () => {
    for (const invoice of buildInvoices()) {
      for (const field of [
        "amountExcl",
        "vatAmount",
        "total",
        "amountDue",
      ] as const) {
        assertCents(`${invoice._id} ${field}`, invoice[field]);
      }
    }
  });

  void it("in the default recovery fee", () => {
    assert.strictEqual(
      buildDefaultSettings("default").recoveryFee,
      fromEuros(40),
    );
  });
});
