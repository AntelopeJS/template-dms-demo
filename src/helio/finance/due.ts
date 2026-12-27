import { helioNow } from "../shared/clock";
import { localTime } from "../shared/office-time";
import { DAY_MS } from "../shared/seed";

/**
 * Whole calendar days from `dueAt`, or any other date, to `now` in the office's
 * time zone: 0 on the day itself, whatever hour the date was stamped with.
 * Calendar dates are compared rather than 24-hour spans, so a daylight-saving
 * night still counts as one day.
 */
export function daysLate(dueAt: Date, now = helioNow()): number {
  const dayOf = (ms: number) => Date.parse(localTime(ms).date);
  return Math.round((dayOf(now) - dayOf(dueAt.getTime())) / DAY_MS);
}

/** Whether the due date is over: from the day after it. */
export function isPastDue(dueAt: Date, now = helioNow()): boolean {
  return daysLate(dueAt, now) >= 1;
}
