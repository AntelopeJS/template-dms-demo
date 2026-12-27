import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import {
  formSchema,
  type FormBuilder,
  type FormFieldOrGroup,
} from "@antelopejs/interface-dms/base/form";
import { GetComponentPermissionIds } from "@antelopejs/interface-dms/page";
import {
  type AttachmentSaveRequest,
  SaveComponentFiles,
} from "@antelopejs/interface-dms/attachments";
import { isText, type JsonObject } from "../shared/json";
import { TeamMemberModel } from "../team/database";
import { HelioSettingsModel } from "./database";
import { buildDefaultSettings, generateApiKey, pickerDay } from "./defaults";
import {
  type DateRange,
  type HelioSettingsValues,
  type ToggleableValue,
  settingsId,
} from "./types";
import { SETTINGS_FILES } from "./sections-company";
import { isNumberPattern } from "./number-pattern";
import { isValidVatNumber, normalizeVatNumber } from "./vat";

const HTTP_BAD_REQUEST = 400;

/**
 * Values the form shows but only the server writes: the enterprise number is
 * fixed, the API key changes through its rotate route, and the monitoring
 * endpoint is issued by the platform. A save body naming them is ignored.
 */
const SERVER_OWNED = [
  "_id",
  "enterpriseNumber",
  "apiKey",
  "monitoringEndpoint",
];

/** The team member a relation field shows: the row it references, joined. */
interface TechnicianRef {
  _id: string;
  name: string;
  avatar?: string;
}

/**
 * What the settings forms load: the document without its write-only secret,
 * the default technician joined like a table's relation column, so the picker
 * shows the name before its list is ever opened.
 */
export type SettingsFormValues = Omit<
  HelioSettingsValues,
  "smtpPassword" | "defaultTechnician"
> & { defaultTechnician: TechnicianRef | string | null };

function settingsModel(tenantId: string): HelioSettingsModel {
  return GetModel(HelioSettingsModel, tenantId);
}

/**
 * Reads the settings document. The sample data brings it; a deleted one comes
 * back on the next read instead of answering an empty form.
 */
async function readStored(tenantId: string): Promise<HelioSettingsValues> {
  const model = settingsModel(tenantId);
  const stored = await model.get(settingsId(tenantId));
  if (stored) return stored;
  const defaults = buildDefaultSettings(tenantId);
  try {
    await model.insert(defaults);
  } catch (error) {
    const written = await model.get(settingsId(tenantId));
    if (written) return written;
    throw error;
  }
  return defaults;
}

/**
 * Writes `changes` alone, once the row exists: a save made at the same time
 * keeps the fields this one does not name.
 */
async function writeStored(
  tenantId: string,
  changes: Partial<HelioSettingsValues>,
): Promise<void> {
  const { _id } = await readStored(tenantId);
  if (Object.keys(changes).length > 0)
    await settingsModel(tenantId).update(_id, changes);
}

/**
 * Joins a technician id into the row the relation field shows. A member removed
 * since keeps its id: the picker shows it as is.
 */
async function joinTechnician(
  tenantId: string,
  id: string | null,
): Promise<TechnicianRef | string | null> {
  if (!id) return null;
  const member = await GetModel(TeamMemberModel, tenantId).get(id);
  if (!member) return id;
  return { _id: member._id, name: member.name, avatar: member.avatar };
}

/**
 * A day already at UTC midnight is the picker's own; any other time is a day
 * stamped at local midnight by an earlier seed, moved to the day it meant.
 */
function asPickerDay(value: Date | string): Date {
  const date = new Date(value);
  return date.getUTCHours() === 0 && date.getUTCMinutes() === 0
    ? date
    : pickerDay(date);
}

function closureDays(
  values: HelioSettingsValues,
): Pick<HelioSettingsValues, "winterClosure" | "bridgeDays"> {
  const range: DateRange | undefined = values.winterClosure;
  return {
    winterClosure:
      range?.start && range.end
        ? { start: asPickerDay(range.start), end: asPickerDay(range.end) }
        : range,
    bridgeDays: (values.bridgeDays ?? []).map(asPickerDay),
  };
}

async function toFormValues(
  tenantId: string,
  values: HelioSettingsValues,
): Promise<SettingsFormValues> {
  const { smtpPassword: _secret, defaultTechnician, ...served } = values;
  return {
    ...served,
    ...closureDays(values),
    defaultTechnician: await joinTechnician(tenantId, defaultTechnician),
  };
}

/**
 * Validates a partial save against the forms' own fields: a key absent is
 * left unchanged, `null` clears a field that is not required. A failure answers
 * like interface-api-util's assertValidation: the form reads the zod issues and
 * puts each under its field.
 */
async function parseChanges(
  body: AttachmentSaveRequest["submitted"],
  entries: FormFieldOrGroup[],
): Promise<Partial<HelioSettingsValues>> {
  const writable = Object.fromEntries(
    Object.entries(body).filter(([key]) => !SERVER_OWNED.includes(key)),
  );
  const result = await formSchema(entries).partial().safeParseAsync(writable);
  if (!result.success)
    throw new HTTPResult(HTTP_BAD_REQUEST, String(result.error));
  return result.data;
}

/**
 * Stores the VAT number the way VIES writes it (BE0123456789); anything that is
 * not an EU VAT number is refused under the field.
 */
function checkVatNumber(changes: Partial<HelioSettingsValues>): void {
  if (!isText(changes.vatNumber)) return;
  const normalized = normalizeVatNumber(changes.vatNumber);
  if (!isValidVatNumber(normalized)) {
    throw new HTTPResult(HTTP_BAD_REQUEST, {
      message: "$helio.settings.errors.vatNumber",
      field: "vatNumber",
    });
  }
  changes.vatNumber = normalized;
}

/**
 * Refuses under the field a pattern without its one sequence token, or with a
 * token Helio does not know, because it could not number the next invoice or quote.
 */
function checkNumberPatterns(changes: Partial<HelioSettingsValues>): void {
  for (const field of ["invoiceNumberPattern", "quoteNumberPattern"] as const) {
    const pattern = changes[field];
    if (isText(pattern) && !isNumberPattern(pattern)) {
      throw new HTTPResult(HTTP_BAD_REQUEST, {
        message: "$helio.settings.errors.numberPattern",
        field,
      });
    }
  }
}

/**
 * Drops the headers without a name: the header list keeps a blank row for the
 * next entry, and that row is not a header to send.
 */
function withoutBlankHeaders(
  headers: Record<string, ToggleableValue>,
): Record<string, ToggleableValue> {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => name.trim() !== ""),
  );
}

export async function readSettings(
  tenantId: string,
): Promise<SettingsFormValues> {
  return toFormValues(tenantId, await readStored(tenantId));
}

/** Writes a save of the settings form, its new files stored; answers what it changed. */
async function applyChanges(
  tenantId: string,
  body: AttachmentSaveRequest["submitted"],
  entries: FormFieldOrGroup[],
): Promise<Partial<HelioSettingsValues>> {
  const changes = await parseChanges(body, entries);
  if (!changes.smtpPassword) delete changes.smtpPassword;
  checkVatNumber(changes);
  checkNumberPatterns(changes);
  if (changes.webhookHeaders)
    changes.webhookHeaders = withoutBlankHeaders(changes.webhookHeaders);
  await writeStored(tenantId, changes);
  return changes;
}

/**
 * Applies a save of the settings form `form`; answers every value, as loaded. An
 * emptied password field means "keep the current one", not "remove it". The
 * files it adds leave the staging area, and those it replaces are deleted.
 */
export async function saveSettings(
  context: RequestContext,
  tenantId: string,
  body: JsonObject,
  form: FormBuilder,
): Promise<SettingsFormValues> {
  const { signature, termsDocument } = await readStored(tenantId);
  const before = { signature, termsDocument };
  return SaveComponentFiles(
    {
      context,
      componentIds: GetComponentPermissionIds(form),
      fields: SETTINGS_FILES,
      submitted: body,
      before,
    },
    async (promoted) => {
      const changes = await applyChanges(tenantId, promoted, form.fields);
      return {
        document: { ...before, ...changes },
        result: await readSettings(tenantId),
      };
    },
  );
}

/** Issues a new API key; the previous one stops working at once. */
export async function rotateApiKey(
  tenantId: string,
): Promise<{ value: string }> {
  const value = generateApiKey();
  await writeStored(tenantId, { apiKey: value });
  return { value };
}

/**
 * Puts every setting back to Helio's defaults. Credentials survive: the API
 * key and the SMTP password keep integrations running through a reset.
 */
export async function resetSettings(tenantId: string): Promise<{ ok: true }> {
  const {
    _id,
    apiKey: _apiKey,
    smtpPassword: _smtpPassword,
    ...defaults
  } = buildDefaultSettings(tenantId);
  await writeStored(tenantId, defaults);
  return { ok: true };
}

/** The company name, typed to confirm the reset. */
export async function readCompanyName(tenantId: string): Promise<string> {
  return (await readStored(tenantId)).companyName;
}
