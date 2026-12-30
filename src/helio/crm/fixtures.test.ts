import assert from "node:assert";
import { describe, it } from "node:test";
import { isNumber, isText } from "../shared/json";
import { buildCustomers, buildDeals } from "./fixtures";

void describe("the sample customers", () => {
  void it("have addresses no mail server can deliver to", () => {
    const deliverable = buildCustomers()
      .map(({ email }) => email)
      .filter((email) => !/[@.]example(\.com)?$/.test(email));
    assert.deepStrictEqual(deliverable, []);
  });

  void it("build customer and deal seeds with required ownership and derived fields", () => {
    const customers = buildCustomers();
    const deals = buildDeals();
    assert.ok(customers.length > 0);
    assert.ok(deals.length > 0);
    assert.ok(
      customers.every(
        (customer) =>
          isText(customer.owner) &&
          (customer.isArchived === true || customer.isArchived === false),
      ),
    );
    assert.ok(
      deals.every(
        (deal) =>
          !("kickoffQuote" in deal) &&
          isNumber(deal.weightedAmount) &&
          (deal.isOpen === true || deal.isOpen === false),
      ),
    );
  });
});
