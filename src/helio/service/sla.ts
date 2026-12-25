import { GetModel } from "@antelopejs/interface-database-decorators";
import { HelioSettingsModel } from "../settings/database";
import { pickerDay } from "../settings/defaults";
import { type DateRange, HELIO_SETTINGS_ID } from "../settings/types";
import { isNumber } from "../shared/json";
import type { TicketPriority } from "./database";
import { SLA_HOURS } from "./options";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

interface Closure {
  range?: DateRange;
  workdayStart: number;
}

/** What a workspace promises: the hours per priority, and its winter closure. */
export interface ServiceLevels {
  hours: Record<TicketPriority, number>;
  closure: Closure;
}

/** The levels of a workspace whose settings are not written. */
export const BUILT_IN_LEVELS: ServiceLevels = {
  hours: SLA_HOURS,
  closure: { workdayStart: 0 },
};

const valid = (hours: number | undefined, fallback: number): number =>
  isNumber(hours) && hours > 0 ? hours : fallback;

/**
 * The moment a ticket created during the winter closure is counted from: the
 * morning after the closure, at the start of the workday. The closure days are
 * stored at UTC midnight, the date picker's way. Undefined outside the closure.
 */
function reopening(
  { range, workdayStart }: Closure,
  createdAt: Date,
): Date | undefined {
  if (!range?.start || !range.end) return undefined;
  const day = pickerDay(createdAt).getTime();
  const end = new Date(range.end).getTime();
  if (day < new Date(range.start).getTime() || day > end) return undefined;
  const after = new Date(end + DAY_MS);
  const morning = new Date(
    after.getUTCFullYear(),
    after.getUTCMonth(),
    after.getUTCDate(),
  );
  return new Date(morning.getTime() + workdayStart);
}

/**
 * When a ticket of `priority` created at `createdAt` must be answered. A
 * ticket created during the winter closure is counted from the reopening.
 */
export function slaDueAt(
  { hours, closure }: ServiceLevels,
  priority: TicketPriority,
  createdAt: Date,
): Date {
  const from = reopening(closure, createdAt) ?? createdAt;
  return new Date(from.getTime() + (hours[priority] ?? hours.normal) * HOUR_MS);
}

/** The service levels and the winter closure saved on a workspace's Settings page (Operations › service levels). */
export async function readServiceLevels(
  tenantId: string,
): Promise<ServiceLevels> {
  const settings = await GetModel(HelioSettingsModel, tenantId).get(
    HELIO_SETTINGS_ID,
  );
  if (!settings) return BUILT_IN_LEVELS;
  return {
    hours: {
      urgent: valid(settings.slaUrgentHours, SLA_HOURS.urgent),
      high: valid(settings.slaHighHours, SLA_HOURS.high),
      normal: valid(settings.slaNormalHours, SLA_HOURS.normal),
      low: valid(settings.slaLowHours, SLA_HOURS.low),
    },
    closure: {
      range: settings.winterClosure,
      workdayStart: settings.workdayStart ?? 0,
    },
  };
}
