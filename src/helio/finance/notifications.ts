import { Logging } from "@antelopejs/interface-core/logging";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { TenantMemberModel } from "@antelopejs/interface-dms/db";
import {
  Notification,
  NotificationCategory,
  NotificationSubject,
} from "@antelopejs/interface-dms/notifications";
import { HELIO_PAGES } from "../dashboard/links";
import type { Invoice } from "./database";

/** Declared at import time, before the subject that belongs to it. */
const financeCategory = NotificationCategory("helio-finance", {
  labelKey: "helio.finance.notifications.category",
  descriptionKey: "helio.finance.notifications.categoryDescription",
  icon: "i-ph-invoice",
});

const remindersSubject = NotificationSubject("automatic-reminders", {
  category: financeCategory,
  labelKey: "helio.finance.notifications.remindersSubject",
  descriptionKey: "helio.finance.notifications.remindersSubjectDescription",
  togglePermission: "allowed",
});

/**
 * Tells the owners of a workspace which invoices the automatic reminders just
 * reached, so the office posts the registered letters among them. Best effort: a
 * failure is logged, as the reminders are already recorded.
 */
export async function notifyInvoicesReminded(
  tenantId: string,
  invoices: readonly Pick<Invoice, "number">[],
): Promise<void> {
  try {
    const members = await GetModel(TenantMemberModel, tenantId).getAll();
    const owners = members
      .filter(({ isTenantOwner }) => isTenantOwner)
      .map(({ userId }) => userId);
    if (owners.length === 0) return;
    await Notification()
      .icon("i-ph-envelope-simple-open")
      .title("$helio.finance.notifications.reminded.title")
      .description("$helio.finance.notifications.reminded.description")
      .params({ numbers: invoices.map(({ number }) => number).join(", ") })
      .subject(remindersSubject)
      .linkTo(`${HELIO_PAGES.invoices}?table.tab=overdue`)
      .build()
      .toUsers(owners, { readScope: "shared", tenantId });
  } catch (error) {
    Logging.Error(`[helio] reminders notification failed: ${String(error)}`);
  }
}
