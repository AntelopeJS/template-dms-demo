import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { CustomerModel, Deal, DealModel } from "../crm/database";
import { ActivityModel } from "../dashboard/database";
import { storeRows } from "../shared/stored-rows.test-helper";
import { Quote } from "./database";
import { quoteAccepted } from "./lifecycle";

afterEach(() => mock.restoreAll());

void describe("quoteAccepted", () => {
  void it("wins a lost deal and forgets why it was lost", async () => {
    mock.method(realtime, "PublishMessage", async () => undefined);
    const deal = Object.assign(new Deal(), {
      _id: "deal-1",
      owner: "team-02",
      stage: "lost" as const,
      lostReason: "price",
    });
    storeRows(DealModel, [deal]);
    storeRows(CustomerModel, []);
    storeRows(ActivityModel, []);
    await quoteAccepted(
      "default",
      Object.assign(new Quote(), {
        _id: "quote-1",
        number: "Q-1",
        customer: "cust-1",
        deal: deal._id,
        subtotal: 10_000,
      }),
    );
    assert.strictEqual(deal.stage, "won");
    assert.strictEqual(deal.lostReason, null);
  });
});
