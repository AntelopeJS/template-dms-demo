import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { CustomerModel, Deal, DealModel } from "../../crm/database";
import { ProjectModel } from "../../projects/database";
import { Quote, QuoteModel } from "../../sales/database";
import { storeRows } from "../../shared/stored-rows.test-helper";
import { businessActionTypes } from "./actions-business";

const [, planKickoff] = businessActionTypes;

const quoteOf = (_id: string, deal?: string) =>
  Object.assign(new Quote(), { _id, number: _id, customer: "cust-1", deal });

afterEach(() => mock.restoreAll());

void describe("the kick-off of a signed quote", () => {
  void it("says it reached a deal only when the quote has one", async () => {
    const deal = Object.assign(new Deal(), { _id: "deal-1" });
    storeRows(QuoteModel, [quoteOf("Q-1", deal._id), quoteOf("Q-2")]);
    storeRows(DealModel, [deal]);
    storeRows(CustomerModel, []);
    storeRows(ProjectModel, []);
    const plan = async (quoteId: string) => {
      const run = { procedureId: "p", runId: "r", nodeId: "n" };
      const { target } = await planKickoff.execute(
        { quoteId },
        { ...run, log: () => undefined },
      );
      return target;
    };
    assert.strictEqual(await plan("Q-1"), "deal");
    assert.strictEqual(deal.kickoffQuote, "Q-1");
    assert.match(deal.nextStep ?? "", /kick-off call.*appel de lancement/i);
    assert.strictEqual(await plan("Q-2"), "none");
  });
});
