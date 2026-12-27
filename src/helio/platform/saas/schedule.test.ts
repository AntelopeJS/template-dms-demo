import assert from "node:assert";
import { describe, it } from "node:test";
import { PLAN_IDS } from "./plans";
import { billingPeriods } from "./schedule";
import { WORKSPACES } from "./workspaces";

void describe("the billing periods of a workspace", () => {
  void it("start once a month, one created on the 31st included", () => {
    const [workspace] = WORKSPACES;
    assert.ok(workspace);
    const day = (month: number, date: number) => new Date(2026, month, date, 9);
    const periods = billingPeriods(
      { ...workspace, planId: PLAN_IDS.business, status: "active" },
      day(7, 31),
      day(11, 31),
    );
    assert.deepStrictEqual(
      periods.map(({ start }) => start),
      [day(7, 31), day(8, 30), day(9, 31), day(10, 30), day(11, 31)],
    );
  });
});
