import { GetModel } from "@antelopejs/interface-database-decorators";
import type { ChartSeries } from "@antelopejs/interface-dms/base/chart";
import { type Project, ProjectModel } from "../projects/database";
import { PROJECT_TYPES } from "../projects/project-controller";
import { NOT_STARTED } from "../projects/project-rules";
import { TicketModel } from "../service/database";
import { localTime } from "../shared/office-time";
import { monthLabel, type ReaderLanguage, weekdayLabel } from "./locale";
import {
  deltaPercent,
  monthBuckets,
  type Period,
  slices,
  type TimeRange,
  toTime,
  within,
} from "./period";
import type { ChartCardPayload, KpiPayload } from "./sales-metrics";

/** The projects whose worksite has started: one still booked after its planned start has not. */
function started(projects: readonly Project[]): Project[] {
  return projects.filter((project) => !NOT_STARTED.has(project.status));
}

function countIn(projects: readonly Project[], range: TimeRange): number {
  return projects.filter((project) => within(project.plannedStart, range))
    .length;
}

/** Installations started over the period, per month and stacked by type. */
export async function installations(
  tenantId: string,
  period: Period,
  language: ReaderLanguage,
): Promise<ChartCardPayload> {
  const projects = started(await GetModel(ProjectModel, tenantId).getAll());
  const months = monthBuckets(period.range).map((month) => ({
    ...month,
    label: monthLabel(month.from, language),
  }));
  const series: ChartSeries[] = PROJECT_TYPES.map((type) => {
    const ofType = projects.filter((project) => project.type === type.value);
    return {
      name: type.label,
      color: type.textColor,
      data: months.map((month) => ({
        x: month.label,
        y: countIn(ofType, month),
      })),
    };
  });
  const value = countIn(projects, period.range);
  const previous = period.compare
    ? countIn(projects, period.compare)
    : undefined;
  return {
    value,
    previousValue: previous,
    delta: deltaPercent(value, previous),
    series,
  };
}

/**
 * Service requests opened over the period. Counted at their opening rather
 * than as a backlog at a date: the seeds resolve historic tickets within days
 * and keep this month's open, so a backlog compared with last quarter would
 * read as a forty-fold rise.
 */
export async function newTicketsKpi(
  tenantId: string,
  period: Period,
): Promise<KpiPayload> {
  const tickets = await GetModel(TicketModel, tenantId).getAll();
  const opened = (range: TimeRange) =>
    tickets.filter((ticket) => within(ticket.createdAt, range)).length;
  const value = opened(period.range);
  const previous = period.compare ? opened(period.compare) : undefined;
  return {
    value,
    previousValue: previous,
    delta: deltaPercent(value, previous),
    sparkline: slices(period.range).map(opened),
  };
}

/** Weekday indexes (Date.getDay()) from Monday to Sunday, as a Belgian week reads. */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
const HOURS_PER_CELL = 2;
const CELLS_PER_DAY = 24 / HOURS_PER_CELL;

/**
 * Tickets opened in the period, by two-hour slot (rows) and weekday
 * (columns). Rows are named by their first hour as a bare number: inside a
 * chart card, the value formatter also writes the heatmap's row names, so a
 * name it cannot read as a number shows "NaN". The heatmap draws its first
 * series at the bottom, so the slots go from evening up to midnight on top.
 */
export async function ticketHeatmap(
  tenantId: string,
  period: Period,
  language: ReaderLanguage,
): Promise<ChartCardPayload> {
  const tickets = (await GetModel(TicketModel, tenantId).getAll()).filter(
    (ticket) => within(ticket.createdAt, period.range),
  );
  const grid = new Map<string, number>();
  for (const ticket of tickets) {
    const { weekday, hour } = localTime(toTime(ticket.createdAt));
    const key = `${weekday}:${Math.floor(hour / HOURS_PER_CELL)}`;
    grid.set(key, (grid.get(key) ?? 0) + 1);
  }
  const days = WEEK.map((day) => ({ day, label: weekdayLabel(day, language) }));
  const cells = Array.from({ length: CELLS_PER_DAY }, (_, cell) => cell);
  const series = cells.reverse().map((cell) => ({
    name: String(cell * HOURS_PER_CELL),
    data: days.map(({ day, label }) => ({
      x: label,
      y: grid.get(`${day}:${cell}`) ?? 0,
    })),
  }));
  return { value: tickets.length, delta: null, series };
}
