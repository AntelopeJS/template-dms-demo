import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { storeRows } from "../shared/stored-rows.test-helper";
import { CustomerModel, Deal, DealModel, type DealStage } from "./database";
import { afterDealNew } from "./deal-derived";

const TENANT = "default";

const dealOf = (_id: string, stage: DealStage, probability: number) => {
  const deal = Object.assign(new Deal(), {
    _id,
    title: "Toiture sud",
    customer: "cust-001",
    amount: 100_000,
    probability,
  });
  deal.stage = stage;
  return deal;
};

/** Runs the guard, writes the row as the route would, then its follow-up. */
async function create(deals: Deal[], created: Deal): Promise<void> {
  const { title, customer, stage, amount, probability } = created;
  const sent = { title, customer, stage, amount };
  const body = { ...sent, ...(probability && { probability }) };
  const follow = afterDealNew(TENANT, body);
  Object.assign(created, body);
  deals.push(created);
  await follow(created);
}

afterEach(() => mock.restoreAll());

void describe("a deal just created", () => {
  void it("leaves an older deal of the same name alone", async () => {
    const older = dealOf("deal-1", "negotiation", 0.1);
    const deals = [older];
    storeRows(DealModel, deals);
    storeRows(CustomerModel, []);
    await create(deals, dealOf("deal-2", "negotiation", 0.1));
    assert.deepStrictEqual(
      deals.map(({ probability, lastActivityAt }) => [
        probability,
        lastActivityAt === undefined,
      ]),
      [
        [0.1, true],
        [0.8, false],
      ],
    );
  });

  void it("takes the probability of its stage when none was sent", async () => {
    const deals: Deal[] = [];
    storeRows(DealModel, deals);
    storeRows(CustomerModel, []);
    await create(deals, dealOf("deal-1", "proposal", 0));
    await create(deals, dealOf("deal-2", "lead", 0));
    assert.deepStrictEqual(
      deals.map(({ probability, weightedAmount }) => [
        probability,
        weightedAmount,
      ]),
      [
        [0.6, 60_000],
        [0.1, 10_000],
      ],
    );
  });
});
