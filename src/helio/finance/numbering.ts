import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import type { DataControllerCallback } from "@antelopejs/interface-data-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { resolveRequestTenantId } from "@antelopejs/interface-dms/request-tenant";
import { defaultVatRate } from "../sales/vat-rate";
import { currentSettings } from "../settings/current";
import { DEFAULT_INVOICE_PATTERN, pickerDay } from "../settings/defaults";
import { nextNumber } from "../settings/number-pattern";
import { isBlank } from "../shared/body-defaults";
import { isText } from "../shared/json";
import { DAY_MS } from "../shared/seed";
import { type Invoice, InvoiceModel } from "./database";
import { structuredReference } from "./document";
import { helioNow } from "../shared/clock";

const HTTP_BAD_REQUEST = 400;

/** How long a number stays held for the invoice being created with it. */
const HOLD_MS = 60_000;

/** Per workspace, the numbers handed out lately and when each hold ends. */
const holds = new Map<string, Map<string, number>>();

/** The numbers a workspace holds for invoices that may not be stored yet. */
function heldNumbers(tenantId: string): Map<string, number> {
  const now = Date.now();
  for (const [id, numbers] of holds) {
    for (const [number, until] of numbers)
      if (until <= now) numbers.delete(number);
    if (numbers.size === 0) holds.delete(id);
  }
  const held = holds.get(tenantId) ?? new Map<string, number>();
  holds.set(tenantId, held);
  return held;
}

/**
 * Takes the next free number the invoice pattern of the Settings page gives on
 * `date` (`F-{YYYY}-{SEQ:4}` by default: F-2026-0001, F-2026-0002, ...). It
 * is held for a minute, so an invoice created at the same time takes the one
 * after it; a creation refused later gives its number back once the hold ends.
 * A number whose structured reference another invoice has is passed over: the
 * reference holds digits alone, so FA-2026-0001 would share F-2026-0001's.
 * The holds are this process's: several servers need a unique index as well.
 */
async function takeInvoiceNumber(
  tenantId: string,
  date: Date,
): Promise<string> {
  const [settings, invoices] = await Promise.all([
    currentSettings(tenantId),
    GetModel(InvoiceModel, tenantId).getAll(),
  ]);
  const held = heldNumbers(tenantId);
  const used = [...invoices.map((invoice) => invoice.number), ...held.keys()];
  const references = new Set(used.map(structuredReference));
  const number = nextNumber(
    settings.invoiceNumberPattern,
    date,
    used,
    DEFAULT_INVOICE_PATTERN,
    (candidate) => !references.has(structuredReference(candidate)),
  );
  held.set(number, Date.now() + HOLD_MS);
  return number;
}

/** Drops the spaces around the number a request body holds: one of spaces alone is then empty. */
export function trimNumber(body: Partial<Pick<Invoice, "number">>): void {
  if (isText(body.number)) body.number = body.number.trim();
}

/** The issue date a request body holds, as text until the route parses it; today when it holds none. */
function issueDate(value: Date | string | null | undefined): Date {
  const date = new Date(value ?? helioNow());
  return Number.isNaN(date.getTime()) ? new Date(helioNow()) : date;
}

/**
 * Refuses a typed number whose structured reference another invoice is paid
 * with (`id`: the invoice being edited, absent on a creation). An invoice may
 * keep the number it already has.
 */
export async function assertFreeReference(
  tenantId: string,
  number: string | null | undefined,
  id?: string,
): Promise<void> {
  if (!isText(number) || number === "") return;
  const invoices = await GetModel(InvoiceModel, tenantId).getAll();
  if (invoices.some((each) => each._id === id && each.number === number))
    return;
  const reference = structuredReference(number);
  const isTaken = invoices.some(
    (each) =>
      each._id !== id &&
      each.number !== number &&
      structuredReference(each.number) === reference,
  );
  if (isTaken) {
    throw new HTTPResult(HTTP_BAD_REQUEST, {
      message: "$helio.finance.invoices.errors.referenceTaken",
      field: "number",
    });
  }
}

/** The fields of a new invoice that `fillInvoiceDefaults` reads or fills. */
type InvoiceBody = Partial<
  Pick<Invoice, "number" | "customer" | "issuedAt" | "dueAt" | "vatRate">
>;

/**
 * Fills in what the body of a new invoice leaves empty: the number, the due
 * date (the issue day plus the payment terms) and the VAT rate. The table's
 * `new` guard runs it, for an invoice typed in as for each row of an imported
 * file.
 */
export async function fillInvoiceDefaults(
  tenantId: string,
  body: InvoiceBody,
): Promise<void> {
  const settings = await currentSettings(tenantId);
  const issuedAt = issueDate(body.issuedAt);
  trimNumber(body);
  await assertFreeReference(tenantId, body.number);
  body.number ||= await takeInvoiceNumber(tenantId, issuedAt);
  body.dueAt ||= new Date(
    pickerDay(issuedAt).getTime() + settings.paymentTermsDays * DAY_MS,
  );
  if (isBlank(body.vatRate))
    body.vatRate = await defaultVatRate(tenantId, body.customer, settings);
}

/**
 * Refuses a number another invoice already has (`id`: the invoice being
 * edited, absent on a creation): two invoices with one number would share a
 * structured reference too.
 */
export async function assertUniqueNumber(
  tenantId: string,
  number: string | null | undefined,
  id?: string,
): Promise<void> {
  if (!isText(number) || number === "") return;
  const taken = await GetModel(InvoiceModel, tenantId).getBy("number", number);
  if (taken.some((invoice) => invoice._id !== id)) {
    throw new HTTPResult(HTTP_BAD_REQUEST, {
      message: "$helio.finance.invoices.errors.numberTaken",
      field: "number",
    });
  }
}

/** Per workspace, the last invoice write waiting or running. */
const lastWrites = new Map<string, Promise<unknown>>();

/**
 * A route that writes invoices, run once the write before it in the same
 * workspace ended: two requests that type one number would else both find it
 * free. The order is this process's, as the holds are.
 */
export function inTurn(route: DataControllerCallback): DataControllerCallback {
  return {
    ...route,
    func: async function (
      this: unknown,
      ctx: RequestContext,
      ...rest: [params?: unknown, ...args: unknown[]]
    ) {
      const tenantId = await resolveRequestTenantId(ctx);
      const previous = lastWrites.get(tenantId);
      const write = Promise.allSettled([previous]).then<unknown>(() =>
        route.func.call(this, ctx, ...rest),
      );
      lastWrites.set(tenantId, write);
      try {
        return await write;
      } finally {
        if (lastWrites.get(tenantId) === write) lastWrites.delete(tenantId);
      }
    },
  };
}
