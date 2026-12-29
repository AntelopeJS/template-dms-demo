import { HTTPResult } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { mailInvoiceReminder } from "../platform/mailing/send";
import { CustomerModel } from "../crm/database";
import { type ActivityEntry, logActivity } from "../dashboard/log";
import { teamIdsByRole } from "../shared/roster";
import { rowId } from "../shared/row-id";
import { DAY_MS } from "../shared/seed";
import {
  type Invoice,
  InvoiceModel,
  type InvoiceStatus,
  type PaymentMethod,
} from "./database";
import { daysLate, isPastDue } from "./due";
import { helioNow } from "../shared/clock";

const HTTP_BAD_REQUEST = 400;
const HTTP_CONFLICT = 409;

/**
 * Payments and reminders are the accounts office's: its first member signs the
 * activity feed entries.
 */
const ACCOUNTS = teamIdsByRole("office")[0] ?? "";

/** The rows of `model` that `ids` names, by id, in one query, or none when no id is left. */
async function readById<T extends { _id: string }>(
  model: { getBy(index: "_id", ...ids: string[]): Promise<T[]> },
  ids: string[],
): Promise<Map<string, T>> {
  const named = [...new Set(ids)].filter(Boolean);
  const rows = named.length > 0 ? await model.getBy("_id", ...named) : [];
  return new Map(rows.map((row) => [row._id, row]));
}

/**
 * Logs invoice events to the dashboard's activity feed, each named
 * "F-2026-0315 · customer".
 */
export async function logInvoiceEvents(
  tenantId: string,
  type: "invoice_paid" | "invoice_overdue",
  invoices: readonly Invoice[],
): Promise<void> {
  const customers = await readById(
    GetModel(CustomerModel, tenantId),
    invoices.map((invoice) => invoice.customer),
  );
  const entries = invoices.map((invoice): ActivityEntry => {
    const customer = customers.get(invoice.customer);
    return {
      type,
      actor: rowId(tenantId, ACCOUNTS),
      subject: [invoice.number, customer?.name].filter(Boolean).join(" · "),
      record: { kind: "invoice", id: invoice._id },
    };
  });
  await logActivity(tenantId, ...entries);
}

/** Logs an invoice marked paid from its form (read once written). */
export async function logInvoicePaid(
  tenantId: string,
  id: string,
): Promise<void> {
  const invoice = await GetModel(InvoiceModel, tenantId).get(id);
  if (invoice?.status === "paid")
    await logInvoiceEvents(tenantId, "invoice_paid", [invoice]);
}

/** Statuses an invoice can be paid from: issued, not settled. */
export const PAYABLE_STATUSES = ["sent", "overdue"] as const;
const PAYMENT_METHOD_VALUES: readonly string[] = [
  "transfer",
  "direct_debit",
  "card",
];

/** The values of the "Mark as paid" confirmation. */
export interface PaymentInput {
  paymentMethod?: string;
  paidAt?: string;
}

const isPayable = (invoice: Invoice): boolean =>
  PAYABLE_STATUSES.some((status) => status === invoice.status);

function isPaymentMethod(value: string): value is PaymentMethod {
  return PAYMENT_METHOD_VALUES.includes(value);
}

/**
 * A payment is dated today when the dialog leaves the date empty. An invalid
 * date, or one more than a day ahead, is refused with a 400: money not
 * received yet is not a payment.
 */
function paymentDate(raw: string | undefined): Date {
  if (!raw) return new Date(helioNow());
  const date = new Date(raw);
  if (Number.isNaN(date.getTime()) || date.getTime() > helioNow() + DAY_MS) {
    throw new HTTPResult(HTTP_BAD_REQUEST, {
      message: "$helio.finance.invoices.markPaid.futureDate",
      field: "paidAt",
    });
  }
  return date;
}

/**
 * How many days before its invoice a deposit can be paid. Belgian VAT asks for
 * the invoice by the 15th of the month after the payment: 45 days after the
 * 1st of a 31-day month, the longest wait it allows.
 */
const DEPOSIT_LEAD_DAYS = 45;

/** Refuses with a 400 a payment dated too long before one of the invoices it pays. */
function assertPaymentNotTooEarly(paidAt: Date, invoices: Invoice[]): void {
  const isTooEarly = invoices.some(
    ({ issuedAt }) => daysLate(paidAt, issuedAt.getTime()) > DEPOSIT_LEAD_DAYS,
  );
  if (isTooEarly) {
    throw new HTTPResult(HTTP_BAD_REQUEST, {
      message: "$helio.finance.invoices.markPaid.tooEarly",
      field: "paidAt",
    });
  }
}

function paymentMethod(raw: string | undefined): PaymentMethod {
  if (raw && isPaymentMethod(raw)) return raw;
  throw new HTTPResult(HTTP_BAD_REQUEST, {
    message: "$helio.finance.invoices.markPaid.methodRequired",
    field: "paymentMethod",
  });
}

/** The invoices `ids` names that `accepts` keeps, each once however often it is named. */
async function pickInvoices(
  tenantId: string,
  ids: string[],
  accepts: (invoice: Invoice) => boolean,
): Promise<Invoice[]> {
  const invoices = await readById(GetModel(InvoiceModel, tenantId), ids);
  return [...new Set(ids)]
    .map((id) => invoices.get(id))
    .filter((invoice): invoice is Invoice => !!invoice && accepts(invoice));
}

/**
 * Writes `status` and `patch` on an invoice that still has the status it was
 * read in, and answers whether it did. A payment, a cancellation and the sweep
 * may all have read it at once: the database lets one through.
 */
async function moveInvoice(
  tenantId: string,
  invoice: Invoice,
  status: InvoiceStatus,
  patch: Partial<Invoice> = {},
): Promise<boolean> {
  const outcome = await GetModel(InvoiceModel, tenantId)
    .table.atomicMutation(invoice._id, {
      type: "update",
      revisionField: "status",
      expectedRevision: invoice.status,
      nextRevision: status,
      patch,
    })
    .run();
  if (outcome === "unknown")
    throw new Error(`Invoice ${invoice._id}: write outcome unknown`);
  return outcome === "applied";
}

/** Moves each of `invoices` with `moveInvoice`, and answers those it moved. */
async function moveInvoices(
  tenantId: string,
  invoices: Invoice[],
  status: InvoiceStatus,
  patch?: Partial<Invoice>,
): Promise<Invoice[]> {
  const moved = await Promise.all(
    invoices.map((invoice) => moveInvoice(tenantId, invoice, status, patch)),
  );
  return invoices.filter((_, index) => moved[index]);
}

/**
 * Records the payment of the invoices still to be paid among `ids`: paid on
 * that date with that method, nothing left due. Answers how many were paid;
 * refuses when none of them could be, and pays none when the date is too early
 * for one of them.
 */
export async function markInvoicesPaid(
  tenantId: string,
  ids: string[],
  input: PaymentInput,
): Promise<number> {
  const method = paymentMethod(input.paymentMethod);
  const paidAt = paymentDate(input.paidAt);
  const payable = await pickInvoices(tenantId, ids, isPayable);
  assertPaymentNotTooEarly(paidAt, payable);
  const invoices = await moveInvoices(tenantId, payable, "paid", {
    paidAt,
    amountDue: 0,
    paymentMethod: method,
  });
  if (invoices.length === 0) {
    throw new HTTPResult(HTTP_CONFLICT, {
      message: "$helio.finance.invoices.markPaid.nothing",
    });
  }
  await logInvoiceEvents(tenantId, "invoice_paid", invoices);
  return invoices.length;
}

/** How long an invoice just reminded takes no other reminder. */
const REMINDER_HOLD_MS = 60_000;

/** The invoices being reminded, or reminded within the last minute. */
const reminding = new Set<string>();

/**
 * Stamps a reminder on an overdue invoice and answers it as stamped, its
 * `reminderCount` being the number of that reminder. Answers undefined when
 * the invoice is not overdue any more, or when it was reminded within the last
 * minute: a button clicked twice reminds the customer once. `deliver` runs
 * before the stamp, and one that answers false leaves the invoice as it was.
 */
export async function recordReminder(
  tenantId: string,
  id: string,
  deliver?: (invoice: Invoice, reminderNumber: number) => Promise<boolean>,
): Promise<Invoice | undefined> {
  if (reminding.has(id)) return undefined;
  reminding.add(id);
  let isStamped = false;
  try {
    const [invoice] = await pickInvoices(
      tenantId,
      [id],
      ({ status }) => status === "overdue",
    );
    if (!invoice) return undefined;
    const reminderCount = (invoice.reminderCount ?? 0) + 1;
    if (deliver && !(await deliver(invoice, reminderCount))) return undefined;
    const stamp = { remindedAt: new Date(helioNow()), reminderCount };
    await GetModel(InvoiceModel, tenantId).update(id, stamp);
    isStamped = true;
    return Object.assign(invoice, stamp);
  } finally {
    const release = () => reminding.delete(id);
    if (isStamped) setTimeout(release, REMINDER_HOLD_MS).unref();
    else release();
  }
}

/**
 * Stamps a reminder on the overdue invoices among `ids` and e-mails it to
 * their customers. Answers how many were reminded. The e-mails go out in the
 * background: Helio's `mailInvoiceReminder` (`platform/mailing/send.ts`)
 * logs a failed one as a warning, and the reminder stays recorded.
 */
export async function remindInvoices(
  tenantId: string,
  ids: string[],
): Promise<number> {
  const recorded = await Promise.all(
    [...new Set(ids)].map((id) => recordReminder(tenantId, id)),
  );
  const invoices = recorded.filter((invoice) => invoice !== undefined);
  if (invoices.length === 0) {
    throw new HTTPResult(HTTP_CONFLICT, {
      message: "$helio.finance.invoices.remind.nothing",
    });
  }
  for (const invoice of invoices) {
    void mailInvoiceReminder(tenantId, invoice, invoice.reminderCount ?? 1);
  }
  return invoices.length;
}

/**
 * Cancels the issued, unpaid invoices among `ids`: in Belgian practice an
 * issued invoice is never deleted, a credit note cancels it. Nothing is left
 * to pay; the number stays taken. Answers how many were cancelled.
 */
export async function cancelInvoices(
  tenantId: string,
  ids: string[],
): Promise<number> {
  const invoices = await moveInvoices(
    tenantId,
    await pickInvoices(tenantId, ids, isPayable),
    "cancelled",
    { amountDue: 0 },
  );
  if (invoices.length === 0) {
    throw new HTTPResult(HTTP_CONFLICT, {
      message: "$helio.finance.invoices.cancel.nothing",
    });
  }
  return invoices.length;
}

const OVERDUE_SWEEP_EVERY_MS = 5 * 60 * 1000;
/** When each workspace was last swept, for those swept in the last few minutes. */
const lastSweeps = new Map<string, number>();

/**
 * Moves the sent invoices whose due day is over to "overdue" (an invoice due
 * today is late from tomorrow, see ./due), and back to "sent" one marked late
 * on its due day. The seed is written once, relative to its boot: without
 * this, an invoice due tomorrow would stay "sent" forever. Read paths call
 * it, at most every few minutes.
 */
export async function sweepOverdueInvoices(tenantId: string): Promise<void> {
  const now = Date.now();
  for (const [id, at] of lastSweeps)
    if (now - at >= OVERDUE_SWEEP_EVERY_MS) lastSweeps.delete(id);
  if (lastSweeps.has(tenantId)) return;
  lastSweeps.set(tenantId, now);
  const model = GetModel(InvoiceModel, tenantId);
  const [sent, overdue] = await Promise.all([
    model.getBy("status", "sent"),
    model.getBy("status", "overdue"),
  ]);
  const [late] = await Promise.all([
    moveInvoices(
      tenantId,
      sent.filter((invoice) => isPastDue(invoice.dueAt)),
      "overdue",
    ),
    moveInvoices(
      tenantId,
      overdue.filter((invoice) => !isPastDue(invoice.dueAt)),
      "sent",
    ),
  ]);
  await logInvoiceEvents(tenantId, "invoice_overdue", late);
}
