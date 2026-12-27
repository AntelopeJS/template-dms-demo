import assert from "node:assert";
import { describe, it } from "node:test";
import {
  chartBuckets,
  readPeriod as readDashboardPeriod,
} from "../dashboard/period";
import {
  chartBucket,
  chartBuckets as monitoringBuckets,
  readPeriod as readMonitoringPeriod,
} from "../monitoring/period";
import { helioNow } from "./clock";
import { DAY_MS } from "./seed";

const OLDEST = "-200000-01-01T00:00:00.000Z";
const NEWEST = "+200000-01-01T00:00:00.000Z";
const MAX_POINTS = 1000;
const now = helioNow();
const iso = (time: number) => new Date(time).toISOString();

void describe("a period of any two dates", () => {
  void it("gives a dashboard chart a bounded number of points, compared or not", () => {
    const { range, compare } = readDashboardPeriod({
      from: OLDEST,
      to: iso(now),
      compareFrom: iso(now - 30 * DAY_MS),
      compareTo: NEWEST,
    });
    assert.strictEqual(range.to, now);
    assert.ok(compare);
    for (const covered of [range, compare])
      assert.ok(chartBuckets(covered).length < MAX_POINTS);
  });

  void it("gives a monitoring chart a bounded number of points, compared or not", () => {
    const { compare, ...range } = readMonitoringPeriod(
      new URLSearchParams({
        from: OLDEST,
        to: iso(now),
        compareFrom: OLDEST,
        compareTo: NEWEST,
      }),
      now,
    );
    assert.strictEqual(range.to, now);
    assert.ok(compare);
    for (const covered of [range, compare])
      assert.ok(
        monitoringBuckets(covered, chartBucket(covered)).length < MAX_POINTS,
      );
  });

  void it("leaves a year whole", () => {
    const year = { from: now - 365 * DAY_MS, to: now };
    const asked = { from: iso(year.from), to: iso(year.to) };
    assert.deepStrictEqual(readDashboardPeriod(asked).range, year);
    assert.deepStrictEqual(
      readMonitoringPeriod(new URLSearchParams(asked), now),
      year,
    );
  });
});
