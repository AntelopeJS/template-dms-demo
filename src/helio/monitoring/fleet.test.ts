import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { CustomerModel } from "../crm/database";
import { storeRows } from "../shared/stored-rows.test-helper";
import { Site, SiteModel } from "./database";
import { loadFleet } from "./fleet";
import { siteRow } from "./rows";
import { energyKwh } from "./solar";
import { siteRecord } from "./stats";

const NOW = Date.parse("2026-06-15T10:00:00Z");
const WEEK = { from: Date.parse("2026-06-08T10:00:00Z"), to: NOW };

async function fleetOf(changes: Partial<Site>) {
  storeRows(CustomerModel, []);
  storeRows(SiteModel, [
    Object.assign(new Site(), {
      _id: "site-01",
      name: "Toiture",
      city: "Liège",
      customer: "cust-001",
      capacityKwp: 10,
      inverterStatus: "online" as const,
      commissionedAt: new Date("2026-01-10T00:00:00Z"),
      ...changes,
    }),
  ]);
  const [site] = await loadFleet("default");
  assert.ok(site);
  return site;
}

afterEach(() => mock.restoreAll());

void describe("a site of the fleet", () => {
  void it("produces nothing when it is offline and never reported", async () => {
    const site = await fleetOf({ inverterStatus: "offline" });
    assert.strictEqual(energyKwh([site], WEEK.from, WEEK.to, NOW), 0);
    assert.strictEqual(
      siteRow(site, WEEK, NOW).lastSeenAt,
      "2026-01-10T00:00:00.000Z",
    );
  });

  void it("produces until its last report once it is offline", async () => {
    const site = await fleetOf({
      inverterStatus: "offline",
      lastSeenAt: new Date("2026-06-12T10:00:00Z"),
    });
    const before = energyKwh([site], WEEK.from, WEEK.to, NOW);
    assert.ok(before > 0);
    const later = NOW + 60 * 60 * 1000;
    assert.strictEqual(energyKwh([site], WEEK.from, later, later), before);
  });

  void it("shows no share and no yield without any peak power", async () => {
    const site = await fleetOf({ capacityKwp: 0 });
    assert.deepStrictEqual(siteRow(site, WEEK, NOW).powerShare.params, {
      share: { type: "number", value: 0, format: "percent" },
    });
    assert.strictEqual(siteRecord(site, NOW, null).yieldKwhPerKwp, 0);
  });
});
