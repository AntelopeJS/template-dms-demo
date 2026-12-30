import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { CustomerModel, DealModel } from "../crm/database";
import { InvoiceModel } from "../finance/database";
import { SiteModel } from "../monitoring/database";
import { ProjectModel } from "../projects/database";
import { QuoteModel } from "../sales/database";
import { Ticket, TicketModel } from "../service/database";
import { storeRows } from "../shared/stored-rows.test-helper";
import { TeamMemberModel } from "../team/database";
import { slices, toTime, within } from "./period";
import { shortcuts, snapshot } from "./snapshot";

afterEach(() => mock.restoreAll());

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

  void it("handles Date, null and undefined in toTime and within", () => {
    const at = new Date(5_000);
    assert.strictEqual(toTime(at), 5_000);
    assert.ok(Number.isNaN(toTime(undefined)));
    assert.ok(Number.isNaN(toTime(null)));
    assert.strictEqual(within(at, { from: 4_000, to: 6_000 }), true);
    assert.strictEqual(within(undefined, { from: 4_000, to: 6_000 }), false);
    assert.strictEqual(within(null, { from: 4_000, to: 6_000 }), false);
  });

  void it("counts open tickets in snapshot and shortcuts", async () => {
    storeRows(DealModel, []);
    storeRows(ProjectModel, []);
    storeRows(SiteModel, []);
    storeRows(QuoteModel, []);
    storeRows(CustomerModel, []);
    storeRows(TeamMemberModel, []);
    storeRows(InvoiceModel, []);
    storeRows(TicketModel, [
      Object.assign(new Ticket(), {
        _id: "t1",
        status: "new",
        priority: "urgent",
        slaDueAt: new Date(Date.now() + 60_000),
      }),
      Object.assign(new Ticket(), {
        _id: "t2",
        status: "resolved",
        priority: "urgent",
      }),
    ]);
    const snap = await snapshot("default");
    const service = snap.items.find((item) => item.id === "service");
    assert.strictEqual(service?.value, 1);
    const nav = await shortcuts("default");
    const serviceCard = nav.items.find((item) => item.id === "service");
    assert.ok(serviceCard);
  });
});
