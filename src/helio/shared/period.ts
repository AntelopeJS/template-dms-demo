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

/** Parses a query instant (`from`, `to`, `compareFrom`, `compareTo`), or undefined when absent or invalid. */
export function parseInstant(
  value: string | boolean | null | undefined,
): number | undefined {
  if (!value || value === true) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : undefined;
}
