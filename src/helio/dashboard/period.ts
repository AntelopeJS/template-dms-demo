import type { QueryValue } from "@antelopejs/interface-api";
import { DAY_MS } from "../shared/seed";
import { helioNow } from "../shared/clock";
import {
  addLocalTime,
  localTime,
  startOfLocalMonth,
} from "../shared/office-time";
import { lastDays, type TimeRange } from "../shared/period";

export type { TimeRange } from "../shared/period";

/**
 * The period a dashboard card is asked for, as the PeriodSelector sends it:
 * `from`, `to`, `compareFrom` and `compareTo` as ISO instants. A missing or
 * inverted range means "all time" (or no comparison).
 */
export interface PeriodQuery {
  from?: QueryValue;
  to?: QueryValue;
  compareFrom?: QueryValue;
  compareTo?: QueryValue;
}

export interface Period {
  range: TimeRange;
  /** The comparison range, or undefined when the reader compares nothing. */
  compare?: TimeRange;
}

/**
 * "All time" sends no bounds: the Helio seeds cover the last twelve months,
 * so a thirteen-month window holds every record.
 */
const ALL_TIME_DAYS = 395;

/**
 * How far back the Helio seeds cover records: a comparison reaching before it
 * compares with an empty or partial past (a year-over-year delta of +11 000 %),
 * so it is dropped and the cards print no delta.
 */
const HISTORY_DAYS = 365;
/** The longest period a card covers, ten years: the last ones of a longer period. */
const MAX_DAYS = 3660;
const SPARKLINE_POINTS = 12;
const DAILY_LIMIT_DAYS = 45;
const WEEKLY_LIMIT_DAYS = 210;

function instant(value: QueryValue): number | undefined {
  if (value === undefined || value === true) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : undefined;
}

function rangeOf(from: QueryValue, to: QueryValue): TimeRange | undefined {
  const start = instant(from);
  const end = instant(to);
  if (start === undefined || end === undefined || end < start) return undefined;
  return { from: start, to: end };
}

/**
 * "This month" runs to the end of the month: the days still to come hold
 * nothing yet, so the range stops now, and its comparison keeps the same
 * length (the first days of last month, not all of it).
 */
function clampToNow(
  range: TimeRange,
  compare: TimeRange | undefined,
  now: number,
) {
  if (range.to <= now || range.from > now) return { range, compare };
  const clamped = { from: range.from, to: now };
  return {
    range: clamped,
    compare: compare && {
      from: compare.from,
      to: Math.min(compare.to, compare.from + (now - range.from)),
    },
  };
}

export function readPeriod(query: PeriodQuery): Period {
  const now = helioNow();
  const asked = rangeOf(query.from, query.to) ?? {
    from: now - ALL_TIME_DAYS * DAY_MS,
    to: now,
  };
  const { range, compare } = clampToNow(
    asked,
    rangeOf(query.compareFrom, query.compareTo),
    now,
  );
  const covered = compare && compare.from >= now - HISTORY_DAYS * DAY_MS;
  return {
    range: lastDays(range, MAX_DAYS),
    compare: covered ? lastDays(compare, MAX_DAYS) : undefined,
  };
}

export function toTime(value: Date | string | undefined | null): number {
  if (!value) return Number.NaN;
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

export function within(
  value: Date | string | undefined | null,
  range: TimeRange,
): boolean {
  const time = toTime(value);
  return time >= range.from && time <= range.to;
}

/** The change in percent the cards print (12.5 → +12.5 %), or null. */
export function deltaPercent(
  current: number,
  previous: number | undefined,
): number | null {
  if (previous === undefined || previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** `count` slices of a range, equal to the millisecond and without a gap, for the sparklines. */
export function slices(
  range: TimeRange,
  count = SPARKLINE_POINTS,
): TimeRange[] {
  const width = (range.to - range.from) / count;
  const start = (index: number) => Math.round(range.from + index * width);
  return Array.from({ length: count }, (_, index) => ({
    from: start(index),
    to: index === count - 1 ? range.to : start(index + 1) - 1,
  }));
}

/** The buckets starting at `range.from`, then at each `edge`, up to the range's end. */
function bucketsAt(
  range: TimeRange,
  edge: (index: number) => number,
): TimeRange[] {
  const buckets: TimeRange[] = [];
  let from = range.from;
  while (from <= range.to) {
    const next = edge(buckets.length + 1);
    buckets.push({ from, to: Math.min(next - 1, range.to) });
    from = next;
  }
  return buckets;
}

/**
 * One bucket per calendar month the range touches, each clipped to the range:
 * the first and last months count only the days inside it, so the buckets add
 * up to the period's figure.
 */
export function monthBuckets(range: TimeRange): TimeRange[] {
  return bucketsAt(range, (index) => startOfLocalMonth(range.from, index));
}

function stepBuckets(range: TimeRange, step: number): TimeRange[] {
  return bucketsAt(range, (index) => addLocalTime(range.from, index * step));
}

/**
 * Chart buckets readable at the range's length: days up to six weeks, weeks
 * up to seven months, calendar months beyond.
 */
export function chartBuckets(range: TimeRange): TimeRange[] {
  const days = (range.to - range.from) / DAY_MS;
  if (days <= DAILY_LIMIT_DAYS) return stepBuckets(range, DAY_MS);
  if (days <= WEEKLY_LIMIT_DAYS) return stepBuckets(range, 7 * DAY_MS);
  return monthBuckets(range);
}

/**
 * The chart's buckets carried onto the comparison range: the comparison
 * range cut the same way when it gives as many (month for month), else the
 * same buckets moved onto it, start for start. Either way they cover the
 * comparison range exactly, the last one running to its end (a 30-day month
 * against a 31-day one), so the comparison curve ends on the comparison
 * total the KPI cards print.
 */
export function shiftBuckets(
  buckets: TimeRange[],
  range: TimeRange,
  compare: TimeRange,
): TimeRange[] {
  const own = chartBuckets(compare);
  if (own.length === buckets.length) return own;
  const offset = compare.from - range.from;
  const last = buckets.length - 1;
  return buckets.map((bucket, index) => ({
    from: bucket.from + offset,
    to: index === last ? compare.to : Math.min(bucket.to + offset, compare.to),
  }));
}

/** A chart's x value for a bucket: its first day, as an ISO date. */
export function bucketLabel(bucket: TimeRange): string {
  return localTime(bucket.from).date;
}

/**
 * Sums `amount`, in euro cents, of the rows whose date falls in each range.
 * Integer cents add up exactly, so every card summing the same rows lands on
 * the same euro once rounded.
 */
export function sumByRange<T>(
  rows: readonly T[],
  ranges: readonly TimeRange[],
  dateOf: (row: T) => Date | string | undefined | null,
  amount: (row: T) => number,
): number[] {
  return ranges.map((range) =>
    rows.reduce(
      (total, row) =>
        within(dateOf(row), range) ? total + amount(row) : total,
      0,
    ),
  );
}
