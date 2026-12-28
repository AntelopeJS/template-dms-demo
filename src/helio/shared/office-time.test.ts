import assert from "node:assert";
import { describe, it } from "node:test";
import {
  bucketLabel,
  chartBuckets,
  readPeriod as readDashboardPeriod,
} from "../dashboard/period";
import {
  heatmapSeries,
  productionCard,
  sparkline,
  sparklineBuckets,
} from "../monitoring/charts";
import type { FleetSite } from "../monitoring/fleet";

const at = (iso: string) => Date.parse(iso);

const site: FleetSite = {
  id: "site-01",
  index: 1,
  name: "Toiture",
  city: "Liège",
  customer: "cust-001",
  customerName: "Dupont",
  status: "online",
  capacityKwp: 100,
  factor: 1,
  activeFrom: 0,
  activeUntil: Infinity,
  storedLastSeen: 0,
};

/** The energy of every point of a production card. */
const pointsTotal = (
  from: string,
  to: string,
  now: string,
): [number, number] => {
  const card = productionCard([site], { from: at(from), to: at(to) }, at(now));
  const points = card.series[0]?.data ?? [];
  return [points.reduce((sum, { y }) => sum + (y ?? 0), 0), card.value];
};

void describe("the office's calendar, on a server in any time zone", () => {
  void it("cuts a dashboard period in the months and the days of Brussels", () => {
    const year = {
      from: at("2025-12-31T23:00:00Z"),
      to: at("2026-12-31T22:59:59.999Z"),
    };
    const months = chartBuckets(year).map(bucketLabel);
    assert.deepStrictEqual(
      [months.length, months[0], months[months.length - 1]],
      [12, "2026-01-01", "2026-12-01"],
    );
    const { range } = readDashboardPeriod({
      from: "2025-10-11T22:00:00Z",
      to: "2025-11-10T22:59:59.999Z",
    });
    const days = chartBuckets(range).map(bucketLabel);
    assert.deepStrictEqual(
      [days.length, new Set(days).size, days[0], days[days.length - 1]],
      [30, 30, "2025-10-12", "2025-11-10"],
    );
  });
});

void describe("the monitoring charts around a clock change", () => {
  void it("draws one point per day of October, none after the month", () => {
    const range = {
      from: at("2026-09-30T22:00:00Z"),
      to: at("2026-10-31T22:59:59.999Z"),
    };
    const now = at("2026-11-15T15:00:00Z");
    assert.strictEqual(
      sparkline(site, sparklineBuckets(range, now), now).length,
      31,
    );
  });

  void it("names seven different days and puts the noon sun under noon", () => {
    const noonOnly: FleetSite = {
      ...site,
      activeFrom: at("2026-10-25T11:00:00Z"),
      activeUntil: at("2026-10-25T12:00:00Z"),
    };
    const [sunday] = heatmapSeries(
      [noonOnly],
      at("2026-10-25T20:00:00Z"),
    ).series.slice(-1);
    assert.deepStrictEqual(
      sunday?.data.filter(({ y }) => y > 0).map(({ x }) => x),
      ["12:00"],
    );
    const { series } = heatmapSeries([site], at("2027-03-28T22:30:00Z"));
    assert.strictEqual(new Set(series.map(({ name }) => name)).size, 7);
  });
});

void describe("the points of the production card", () => {
  void it("count nothing outside the period, whose total the headline prints", () => {
    const now = "2026-06-15T11:14:50Z";
    const cases: [string, string][] = [
      ["2026-06-14T11:14:50Z", now],
      ["2026-06-11T10:50:00Z", "2026-06-15T10:05:00Z"],
    ];
    for (const [from, to] of cases) {
      const [points, headline] = pointsTotal(from, to, now);
      assert.ok(
        Math.abs(points - headline) < headline * 0.01,
        `${from}: the points make ${points}, the headline says ${headline}`,
      );
    }
  });
});
