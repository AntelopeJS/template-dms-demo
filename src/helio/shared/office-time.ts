/** The office's time zone: Liège is in Europe/Brussels, whatever zone the server runs in. */
export const OFFICE_TIME_ZONE = "Europe/Brussels";

const HOUR_MS = 60 * 60 * 1000;

/** Wall-clock fields of an instant at the office. */
export interface LocalTime {
  year: number;
  /** 1 = January … 12 = December. */
  month: number;
  day: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  hour: number;
  /** YYYY-MM-DD, for grouping by local day. */
  date: string;
}

const LOCAL_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: OFFICE_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function localFields(ms: number) {
  const fields: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const part of LOCAL_FORMAT.formatToParts(ms)) {
    if (part.type !== "literal") fields[part.type] = Number(part.value);
  }
  return fields;
}

const pad = (value: number): string => String(value).padStart(2, "0");

export function localTime(ms: number): LocalTime {
  const { year = 0, month = 1, day = 1, hour = 0 } = localFields(ms);
  return {
    year,
    month,
    day,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
    hour,
    date: `${year}-${pad(month)}-${pad(day)}`,
  };
}

/** How far the office's clock is ahead of UTC at `ms`. */
function offsetAt(ms: number): number {
  const fields = localFields(ms);
  const asUtc = Date.UTC(
    fields.year ?? 0,
    (fields.month ?? 1) - 1,
    fields.day ?? 1,
    fields.hour ?? 0,
    fields.minute ?? 0,
    fields.second ?? 0,
  );
  return Math.round((asUtc - ms) / 60000) * 60000;
}

/**
 * The instant a day starts at the office; a `day` or a `month` past the last one runs into the next. The clocks
 * change at 01:00 UTC, so midnight UTC and the local midnight of a day share one offset.
 */
function startOfDate(year: number, month: number, day: number): number {
  const midnightUtc = Date.UTC(year, month - 1, day);
  return midnightUtc - offsetAt(midnightUtc);
}

/** The instant the local day of `ms` starts, or the day `days` after it. */
export function startOfLocalDay(ms: number, days = 0): number {
  const { year, month, day } = localTime(ms);
  return startOfDate(year, month, day + days);
}

/** The instant the local month of `ms` starts, or the month `months` after it. */
export function startOfLocalMonth(ms: number, months = 0): number {
  const { year, month } = localTime(ms);
  return startOfDate(year, month + months, 1);
}

/** The instant the office's clock shows `delta` milliseconds more than at `ms`: a day later is 23 or 25 hours away when the clocks change. */
export function addLocalTime(ms: number, delta: number): number {
  const moved = ms + delta;
  return moved + offsetAt(ms) - offsetAt(moved);
}

/** The instant the office's clock shows `hour` o'clock on the local day of `ms`, or on the day `days` after it. */
export function atLocalHour(ms: number, hour: number, days = 0): number {
  return addLocalTime(startOfLocalDay(ms, days), hour * HOUR_MS);
}

/** Whether the local day of `day` is over at `now`: a site ends, and a payment is due, on a day and not at an hour. */
export function isDayOver(day: number, now: number): boolean {
  return startOfLocalDay(day, 1) <= now;
}
