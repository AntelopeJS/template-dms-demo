import { addLocalTime } from "../shared/office-time";
import { lastDays, type TimeRange } from "../shared/period";
import { DAY_MS } from "../shared/seed";

const HOUR_MS = 60 * 60 * 1000;
const QUARTER_MS = 15 * 60 * 1000;
/**
 * The longest period the page covers, two years: the last ones of a longer
 * period. Every reading of the period is computed for each site.
 */
const MAX_DAYS = 731;

export type { TimeRange } from "../shared/period";

export interface Period extends TimeRange {
  /** The comparison range, when the selector compares. */
  compare?: TimeRange;
}

function instant(value: string | null): number | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

/**
 * The period of a request. The PeriodSelector sends ISO instants (`from`,
 * `to`, and `compareFrom` / `compareTo` while comparing). Without bounds
 * (`all`, or a block outside the scope) it is the last 24 hours.
 */
export function readPeriod(query: URLSearchParams, now: number): Period {
  const from = instant(query.get("from"));
  const to = instant(query.get("to"));
  const range =
    from !== undefined && to !== undefined && to > from
      ? lastDays({ from, to }, MAX_DAYS)
      : { from: now - DAY_MS, to: now };
  const compareFrom = instant(query.get("compareFrom"));
  const compareTo = instant(query.get("compareTo"));
  if (compareFrom === undefined || compareTo === undefined) return range;
  return {
    ...range,
    compare: lastDays({ from: compareFrom, to: compareTo }, MAX_DAYS),
  };
}

/** The bucket of the production chart: 15 min, 1 h or 1 day. */
export function chartBucket(range: TimeRange): number {
  const span = range.to - range.from;
  if (span <= 2 * DAY_MS) return QUARTER_MS;
  if (span <= 8 * DAY_MS) return HOUR_MS;
  return DAY_MS;
}

/** The bucket of a site's sparkline: hours up to two days, days beyond. */
export function sparklineBucket(range: TimeRange): number {
  return range.to - range.from <= 2 * DAY_MS ? HOUR_MS : DAY_MS;
}

/** One point of a chart: the instant it is drawn at, and the part of the period it counts. */
export interface Bucket extends TimeRange {
  at: number;
}

/**
 * The buckets of `size` covering the range, drawn at their round quarter or
 * hour and cut to the range, so none counts what the period leaves out. Day
 * buckets start at the time of day the period starts at, its own (local)
 * midnight for whole days, also past a clock change.
 */
export function chartBuckets(range: TimeRange, size: number): Bucket[] {
  const isDaily = size === DAY_MS;
  const first = isDaily ? range.from : Math.floor(range.from / size) * size;
  const edge = (index: number) =>
    isDaily ? addLocalTime(first, index * DAY_MS) : first + index * size;
  const buckets: Bucket[] = [];
  let at = first;
  while (at < range.to) {
    const next = edge(buckets.length + 1);
    buckets.push({
      at,
      from: Math.max(at, range.from),
      to: Math.min(next, range.to),
    });
    at = next;
  }
  return buckets;
}
