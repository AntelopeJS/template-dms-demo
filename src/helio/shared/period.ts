import { DAY_MS } from "./seed";

export interface TimeRange {
  from: number;
  to: number;
}

/**
 * The range, or its last `days` days when it is longer. A chart computes one
 * point per day, week or month of its period, and the address of a page can
 * name any two dates.
 */
export function lastDays({ from, to }: TimeRange, days: number): TimeRange {
  return { from: Math.max(from, to - days * DAY_MS), to };
}
