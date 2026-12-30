import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetModel } from "@antelopejs/interface-database-decorators";
import type { DataControllerCallback } from "@antelopejs/interface-data-api";
import * as dataFunctions from "@antelopejs/interface-dms/base/table-view/data-functions";
import { testRequest } from "../shared/new-guard.test-helper";
import { storeRows } from "../shared/stored-rows.test-helper";
import {
  Customer,
  CustomerModel,
  Deal,
  DealModel,
  type DealStage,
} from "./database";
import { dealController } from "./deal-controller";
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

  void it("derives its own fields and rewrites no older deal", async () => {
    const older = dealOf("deal-1", "proposal", 0.6);
    const before = Object.assign(new Deal(), older);
    const deals = [older];
    storeRows(DealModel, deals);
    storeRows(CustomerModel, [
      Object.assign(new Customer(), { _id: "cust-002", name: "Marie Martin" }),
      Object.assign(new Customer(), { _id: "cust-001", name: "Dupont SA" }),
    ]);
    const created = dealOf("deal-2", "won", 0);
    await create(deals, created);
    const { customerName, probability, weightedAmount, isOpen } = created;
    assert.deepStrictEqual(
      { customerName, probability, weightedAmount, isOpen },
      {
        customerName: "Dupont SA",
        probability: 1,
        weightedAmount: 100_000,
        isOpen: false,
      },
    );
    assert.deepStrictEqual(older, before);
  });

  void it("clears lostReason via column conditions when leaving the lost stage", async () => {
    const lost = Object.assign(dealOf("deal-lost", "lost", 0), {
      lostReason: "price",
    });
    storeRows(DealModel, [lost]);
    mock.method(dataFunctions, "fetchRowForGuard", async () => lost);
    const controller = Object.assign(new dealController(), {
      model: GetModel(DealModel, TENANT),
    });
    let writtenBody: Record<string, string | null> | undefined;
    const baseRoute: DataControllerCallback = {
      func: async (_ctx, _p, body: Record<string, string | null>) => {
        writtenBody = body;
        return {};
      },
      args: [],
      method: "PUT",
    };
    const { withColumnConditions } =
      await import("@antelopejs/interface-dms/base/table-view/internal/column-conditions");
    const wrapped = withColumnConditions(baseRoute, "edit");
    await wrapped.func.call(
      controller,
      testRequest,
      { id: "deal-lost" },
      { stage: "proposal" },
    );
    assert.deepStrictEqual(writtenBody, {
      stage: "proposal",
      lostReason: null,
    });
  });
});
