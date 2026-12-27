import { GetModel } from "@antelopejs/interface-database-decorators";
import { HelioSettingsModel } from "./database";
import { buildDefaultSettings } from "./defaults";
import {
  type HelioSettingsValues,
  type ReminderStep,
  settingsId,
} from "./types";

/**
 * The settings as saved on the Settings page, for the code that applies them
 * (numbering, documents, defaults of new records); the defaults until the
 * document is written.
 */
export async function currentSettings(
  tenantId: string,
): Promise<HelioSettingsValues> {
  const stored = await GetModel(HelioSettingsModel, tenantId).get(
    settingsId(tenantId),
  );
  return stored ?? buildDefaultSettings(tenantId);
}

/** The payment reminders of the settings in the order they go out: the first one is for reminder number 1. */
export function reminderSteps(
  settings: Pick<HelioSettingsValues, "reminders">,
): ReminderStep[] {
  return [...(settings.reminders ?? [])].sort(
    (a, b) => a.afterDays - b.afterDays,
  );
}
