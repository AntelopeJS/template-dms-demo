import assert from "node:assert";
import { describe, it } from "node:test";
import { buildCustomers } from "./fixtures";

void describe("the sample customers", () => {
  void it("have addresses no mail server can deliver to", () => {
    const deliverable = buildCustomers()
      .map(({ email }) => email)
      .filter((email) => !/[@.]example(\.com)?$/.test(email));
    assert.deepStrictEqual(deliverable, []);
  });
});
