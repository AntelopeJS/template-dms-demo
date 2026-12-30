import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetMetadata } from "@antelopejs/interface-core";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";
import { CustomerModel } from "../crm/database";
import { testRequest } from "../shared/new-guard.test-helper";
import { storeRows } from "../shared/stored-rows.test-helper";
import { productionCard, topProducers } from "./charts";
import { siteController } from "./controller";
import { Site, SiteModel } from "./database";
import { type FleetSite, lastSeenAt } from "./fleet";
import { PageHelioMonitoring } from "./page";
import { chartBucket, sparklineBucket } from "./period";
import { energyKwh } from "./solar";

const site: FleetSite = {
  id: "site-01",
  index: 1,
  name: "Toiture",
  city: "Liège",
  customerName: "Marie",
  status: "online",
  capacityKwp: 10,
  factor: 1,
  activeFrom: 0,
  activeUntil: Infinity,
  storedLastSeen: 0,
};

const localMidnight = (day: string, offset: string) =>
  Date.parse(`${day}T00:00:00${offset}`);

void describe("a comparison with a shorter month", () => {
  const february = {
    from: localMidnight("2026-02-01", "+01:00"),
    to: localMidnight("2026-03-01", "+01:00"),
  };
  const march = {
    from: february.to,
    to: localMidnight("2026-04-01", "+02:00"),
    compare: february,
  };
  const now = march.to;
  const total = energyKwh([site], february.from, february.to, now);

  void it("counts that month alone, and draws nothing after it", () => {
    const card = productionCard([site], march, now);
    assert.ok(Math.abs((card.previousValue ?? 0) - total) < 0.1);
    const drawn = card.comparisonSeries?.[0]?.data.map(({ y }) => y !== null);
    assert.deepStrictEqual(
      drawn,
      Array.from({ length: 31 }, (_, day) => day < 28),
    );
  });

  void it("ranks the sites on the same change", () => {
    const card = productionCard([site], march, now);
    const [top] = topProducers([site], march, now).items;
    assert.strictEqual(top?.delta, card.delta);
  });
});

void describe("a winter morning compared with the day before", () => {
  const hours = (day: string, from: string, to: string) => ({
    from: Date.parse(`${day}T${from}:00Z`),
    to: Date.parse(`${day}T${to}:00Z`),
  });

  void it("shows one change for a site, on the card and in the ranking", () => {
    for (const until of ["08:00", "08:30", "09:00", "10:00", "12:00"]) {
      const period = {
        ...hours("2026-01-01", "00:00", until),
        compare: hours("2025-12-31", "00:00", until),
      };
      const card = productionCard([site], period, period.to);
      const [top] = topProducers([site], period, period.to).items;
      assert.strictEqual(top?.delta, card.delta ?? null, `until ${until}`);
    }
  });
});

void describe("monitoring controller, buckets, lastSeen and heldAt", () => {
  afterEach(() => mock.restoreAll());

  void it("mounts no TableView on siteController and preserves its columns", () => {
    const meta = GetMetadata(siteController, TableViewMeta);
    assert.strictEqual(meta.componentBuilders.length, 0);
    for (const col of [
      "name",
      "city",
      "customer",
      "project",
      "inverterStatus",
      "capacityKwp",
      "todayKwh",
      "lastSeenAt",
      "commissionedAt",
    ]) {
      assert.ok(col in meta.columns, col);
    }
  });

  void it("computes chart buckets, sparkline buckets and lastSeenAt for site states", () => {
    const t0 = Date.parse("2026-06-15T12:00:00Z");
    assert.strictEqual(chartBucket({ from: t0, to: t0 + 86_400_000 }), 900_000);
    assert.strictEqual(
      chartBucket({ from: t0, to: t0 + 4 * 86_400_000 }),
      3_600_000,
    );
    assert.strictEqual(
      sparklineBucket({ from: t0, to: t0 + 86_400_000 }),
      3_600_000,
    );
    const degraded: FleetSite = { ...site, status: "degraded" };
    const offline: FleetSite = {
      ...site,
      status: "offline",
      storedLastSeen: 42,
    };
    assert.strictEqual(lastSeenAt(offline, t0), 42);
    assert.ok(lastSeenAt(degraded, t0) <= t0);
    assert.ok(lastSeenAt(site, t0) <= t0);
  });

  void it("respects liveHeldAt query parameter and falls back to helioNow", async () => {
    storeRows(SiteModel, [
      Object.assign(new Site(), {
        _id: "site-01",
        name: "Toiture",
        city: "Liège",
        customer: "c1",
        inverterStatus: "online",
        capacityKwp: 10,
        commissionedAt: new Date("2025-01-01T00:00:00Z"),
      }),
    ]);
    storeRows(CustomerModel, []);
    const page = Object.assign(new PageHelioMonitoring(), {
      tenantId: "default",
    });
    const held = await page.sites({
      ...testRequest,
      url: new URL("http://localhost/sites?liveHeldAt=2026-06-15T12:00:00Z"),
    });
    const invalid = await page.sites({
      ...testRequest,
      url: new URL("http://localhost/sites?liveHeldAt=not-a-date"),
    });
    assert.strictEqual(held.total, 1);
    assert.strictEqual(invalid.total, 1);
  });
});
