import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import { Logging } from "@antelopejs/interface-core/logging";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { InvoiceModel } from "../../finance/database";
import { importMailHistory } from "./history";
import { recordNotice } from "./notices";
import { declareTemplates } from "./templates";

export {
  mailInstallation,
  mailInvoiceReminder,
  mailQuoteAccepted,
  mailQuoteSent,
  mailTicketReceived,
  mailTicketsResolved,
  MAIL_SOURCES,
} from "./send";
export { noticedRecords, recordNotice } from "./notices";

/**
 * Imports the send history and records what it already told the customers, the
 * installation dates and the first payment reminders, so the automations do
 * not write the same to them again.
 */
async function importHistory(): Promise<void> {
  const history = await importMailHistory(DEFAULT_TENANT_ID);
  for (const { projectId, sentAt } of history.confirmedProjects) {
    await recordNotice(DEFAULT_TENANT_ID, "installation", projectId, sentAt);
  }
  const invoices = GetModel(InvoiceModel, DEFAULT_TENANT_ID);
  for (const { invoiceId, sentAt } of history.remindedInvoices) {
    await invoices.update(invoiceId, { remindedAt: sentAt, reminderCount: 1 });
  }
  Logging.Info(
    `[helio] mail history: ${history.imported} imported, ${history.skipped} already there, ${history.reported} bounce/complaint event(s) reported`,
  );
}

/**
 * Ships Helio's transactional e-mails as code to the Mailing module: one
 * "Helio" category, seven templates in French and English, and the history of
 * the last weeks. It declares the templates, then imports the history (which
 * names them). Called when the DMS provisions the default tenant, after its
 * sample data, which the history is read from. They are written once: from then
 * on they belong to the tenant. Another workspace gets the templates with its
 * first e-mail (`sendHelioMail`), and no history.
 */
export async function provisionHelioMailing(): Promise<void> {
  await declareTemplates(DEFAULT_TENANT_ID);
  await importHistory();
}
