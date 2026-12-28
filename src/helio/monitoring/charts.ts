import type { ComposedText } from "@antelopejs/interface-dms/base/types";
import {
  addLocalTime,
  localTime,
  startOfLocalDay,
} from "../shared/office-time";
import { type FleetSite, round1 } from "./fleet";
import { MONITORING_PAGE_PATH, PERIOD_SCOPE } from "./links";
import {
  type Bucket,
  chartBucket,
  chartBuckets,
  type Period,
  sparklineBucket,
  type TimeRange,
} from "./period";
import { energyKwh, irradiance, sharedIrradiance } from "./solar";

const HOUR_MS = 60 * 60 * 1000;
const HEATMAP_DAYS = 7;
const TOP_SITES = 5;
/** Row names of the heatmap, Sunday first as `Date.getDay()` counts. */
const WEEKDAYS = [
  "$helio.monitoring.weekdays.sun",
  "$helio.monitoring.weekdays.mon",
  "$helio.monitoring.weekdays.tue",
  "$helio.monitoring.weekdays.wed",
  "$helio.monitoring.weekdays.thu",
  "$helio.monitoring.weekdays.fri",
  "$helio.monitoring.weekdays.sat",
] as const;

export interface Point {
  x: string;
  y: number | null;
}

export interface Series {
  name: string;
  data: Point[];
}

export interface ChartCardPayload {
  value: number;
  previousValue?: number;
  delta?: number;
  series: Series[];
  comparisonSeries?: Series[];
}

function deltaPercent(current: number, previous: number): number | undefined {
  if (previous <= 0) return undefined;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/**
 * One point per bucket, read `shift` later; the ones past `end` stay empty so
 * the curve stops there: now, or the end of a shorter comparison period.
 */
function productionPoints(
  sites: readonly FleetSite[],
  buckets: Bucket[],
  shift: number,
  end: number,
): Point[] {
  return buckets.map(({ at, from, to }) => ({
    x: new Date(at).toISOString(),
    y:
      from + shift >= end
        ? null
        : round1(energyKwh(sites, from + shift, to + shift, end)),
  }));
}

/**
 * The production card of some sites over the period: the energy per bucket,
 * the comparison period laid over the same axis, and the total compared on
 * the same elapsed time (today until now against yesterday until the same
 * hour, not against the whole of yesterday). Every figure of the fleet page is
 * integrated from the solar model over the same instants, so the curve, the
 * table and the headline agree but for the model's sampling step.
 */
export function productionCard(
  sites: readonly FleetSite[],
  period: Period,
  now: number,
): ChartCardPayload {
  const buckets = chartBuckets(period, chartBucket(period));
  const value = round1(energyKwh(sites, period.from, period.to, now));
  const payload: ChartCardPayload = {
    value,
    series: [
      {
        name: "$helio.monitoring.production.series",
        data: productionPoints(sites, buckets, 0, now),
      },
    ],
  };
  const { compare } = period;
  if (!compare) return payload;
  const elapsed = Math.min(period.to, now) - period.from;
  const compareEnd = Math.min(compare.to, now);
  const previousValue = round1(
    energyKwh(sites, compare.from, compare.from + elapsed, compareEnd),
  );
  return {
    ...payload,
    previousValue,
    delta: deltaPercent(value, previousValue),
    comparisonSeries: [
      {
        name: "$helio.monitoring.production.comparisonSeries",
        data: productionPoints(
          sites,
          buckets,
          compare.from - period.from,
          compareEnd,
        ),
      },
    ],
  };
}

/** Fleet energy of each hour of one local day; hours still to come read 0. */
function hoursOfDay(
  sites: readonly FleetSite[],
  dayStart: number,
  now: number,
): number[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const start = addLocalTime(dayStart, hour * HOUR_MS);
    if (start > now) return 0;
    return Math.round(energyKwh(sites, start, start + HOUR_MS, now));
  });
}

/**
 * Fleet energy per hour over the last seven days, oldest day first: when the
 * fleet produces, and which days the clouds took. Only the hours of daylight
 * are kept, so the grid follows the season.
 */
export function heatmapSeries(sites: readonly FleetSite[], now: number) {
  const days = Array.from({ length: HEATMAP_DAYS }, (_, at) => {
    const dayStart = startOfLocalDay(now, at + 1 - HEATMAP_DAYS);
    const weekday = WEEKDAYS[localTime(dayStart + 12 * HOUR_MS).weekday];
    return { weekday, hours: hoursOfDay(sites, dayStart, now) };
  });
  const lit = (hour: number) => days.some((day) => (day.hours[hour] ?? 0) > 0);
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  const first = Math.max(0, (hours.find(lit) ?? 8) - 1);
  const last = Math.min(23, ([...hours].reverse().find(lit) ?? 18) + 1);
  return {
    series: days.map(({ weekday, hours: values }) => ({
      name: weekday,
      data: values.slice(first, last + 1).map((y, at) => ({
        x: `${String(first + at).padStart(2, "0")}:00`,
        y,
      })),
    })),
  } satisfies { series: Series[] };
}

/** The sparkline buckets of the range that started by `now`, oldest first. */
export function sparklineBuckets(range: TimeRange, now: number): Bucket[] {
  return chartBuckets(range, sparklineBucket(range)).filter(
    ({ from }) => from <= now,
  );
}

/** A site's energy in each of the buckets. */
export function sparkline(
  site: FleetSite,
  buckets: Bucket[],
  now: number,
  sunAt = irradiance,
): number[] {
  return buckets.map(({ from, to }) =>
    round1(energyKwh([site], from, to, now, sunAt)),
  );
}

const periodLink = (key: string) =>
  `${PERIOD_SCOPE}.${key}={{query.${PERIOD_SCOPE}.${key}}}`;

/** Opens the site's panel on this page, keeping the period shown. */
export function siteLink(siteId: string): string {
  const keys = ["period", "compare", "from", "to"].map(periodLink).join("&");
  return `${MONITORING_PAGE_PATH}?record=${encodeURIComponent(siteId)}&${keys}`;
}

export interface TopListItem {
  id: string;
  title: string;
  description: ComposedText;
  value: number;
  /**
   * The value as written, with its unit (the card's valueLabel), to the kWh.
   * The unit and the space before it belong to the message, not to a suffix
   * glued to the number.
   */
  valueLabel: ComposedText;
  delta: number | null;
  sparkline: number[];
  icon: string;
  to: string;
}

/** The sites that produced the most over the period. */
export function topProducers(
  sites: readonly FleetSite[],
  period: Period,
  now: number,
) {
  const elapsed = Math.min(period.to, now) - period.from;
  const buckets = sparklineBuckets(period, now);
  const sunAt = sharedIrradiance();
  const items = sites.map((site): TopListItem => {
    const value = round1(energyKwh([site], period.from, period.to, now, sunAt));
    const { compare } = period;
    const previous = compare
      ? round1(
          energyKwh(
            [site],
            compare.from,
            compare.from + elapsed,
            Math.min(compare.to, now),
            sunAt,
          ),
        )
      : 0;
    return {
      id: site.id,
      title: site.name,
      description: {
        key: "$helio.monitoring.top.itemDescription",
        params: { city: site.city, capacity: site.capacityKwp },
      },
      value,
      valueLabel: {
        key: "$helio.monitoring.units.kwhValue",
        params: { value: { type: "number", value: Math.round(value) } },
      },
      delta: compare ? (deltaPercent(value, previous) ?? null) : null,
      sparkline: sparkline(site, buckets, now, sunAt),
      icon: "i-ph-solar-panel",
      to: siteLink(site.id),
    };
  });
  items.sort((a, b) => b.value - a.value);
  return { items: items.slice(0, TOP_SITES) };
}
