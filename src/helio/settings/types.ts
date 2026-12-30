import type { HelioSettings } from "./database";
import { rowId } from "../shared/row-id";

/** The id of the one settings document of a workspace. */
export const settingsId = (tenantId: string): string =>
  rowId(tenantId, "company");

/** One step of the payment reminder schedule (an `ArrayType` row). */
export interface ReminderStep {
  afterDays: number;
  channel: string;
  template: string;
}

/** One outgoing webhook (an `ArrayType` row). */
export interface WebhookSubscription {
  event: string;
  url: string;
  active: boolean;
}

/** A header of a toggleable `KeyValueType`. */
export interface ToggleableValue {
  value: string;
  enabled: boolean;
}

/** A `DateType({ range: true })` value. */
export interface DateRange {
  start: Date;
  end: Date;
}

/** Every value of the settings document, as the sample data brings it. */
export type HelioSettingsValues = Omit<HelioSettings, never>;
