import { HTTPResult } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { defaultVatRate } from "../sales/vat-rate";
import { currentSettings } from "../settings/current";
import { DEFAULT_INVOICE_PATTERN } from "../settings/defaults";
import { nextNumber } from "../settings/number-pattern";
import { isBlank } from "../shared/body-defaults";
import { isText } from "../shared/json";
import { DAY_MS } from "../shared/seed";
import { type Invoice, InvoiceModel } from "./database";
import { helioNow } from "../shared/clock";

const HTTP_BAD_REQUEST = 400;

/**
 * The next free number the invoice pattern of the Settings page gives on
 * `date` (`F-{YYYY}-{SEQ:4}` by default: F-2026-0001, F-2026-0002, ...).
 */
export async function nextInvoiceNumber(
  tenantId: string,
  date = new Date(helioNow()),
): Promise<string> {
  const [settings, invoices] = await Promise.all([
    currentSettings(tenantId),
    GetModel(InvoiceModel, tenantId).getAll(),
  ]);
  return nextNumber(
    settings.invoiceNumberPattern,
    date,
    invoices.map((invoice) => invoice.number),
    DEFAULT_INVOICE_PATTERN,
  );
}

/** The issue date a request body holds, as text until the route parses it; today when it holds none. */
function issueDate(value: Date | string | null | undefined): Date {
  const date = new Date(value ?? helioNow());
  return Number.isNaN(date.getTime()) ? new Date(helioNow()) : date;
}

/** The fields of a new invoice that `fillInvoiceDefaults` reads or fills. */
type InvoiceBody = Partial<
  Pick<Invoice, "number" | "customer" | "issuedAt" | "dueAt" | "vatRate">
>;

/**
 * Fills in what the body of a new invoice leaves empty: the number, the due
 * date (the issue date plus the payment terms) and the VAT rate. The table's
 * `new` guard runs it, for an invoice typed in as for each row of an imported
 * file.
 */
export async function fillInvoiceDefaults(
  tenantId: string,
  body: InvoiceBody,
): Promise<void> {
  const settings = await currentSettings(tenantId);
  const issuedAt = issueDate(body.issuedAt);
  body.number ||= await nextInvoiceNumber(tenantId, issuedAt);
  body.dueAt ||= new Date(
    issuedAt.getTime() + settings.paymentTermsDays * DAY_MS,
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
  if (!isText(number) || number.trim() === "") return;
  const taken = await GetModel(InvoiceModel, tenantId).getBy("number", number);
  if (taken.some((invoice) => invoice._id !== id)) {
    throw new HTTPResult(HTTP_BAD_REQUEST, {
      message: "$helio.finance.invoices.errors.numberTaken",
      field: "number",
    });
  }
}
