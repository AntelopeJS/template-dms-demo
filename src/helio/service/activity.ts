import { logActivity } from "../dashboard/log";
import { mailTicketsResolved } from "../platform/mailing/send";
import { teamIdsByRole } from "../shared/roster";
import { rowId } from "../shared/row-id";
import type { Ticket } from "./database";

/** Actor of the activity entries for a ticket nobody holds: the office's first team member. */
const DISPATCHER = teamIdsByRole("office")[0] ?? "";

type LoggedTicket = Partial<
  Pick<Ticket, "_id" | "number" | "subject" | "assignee" | "status">
>;

async function logTicketEntries(
  tenantId: string,
  type: "ticket_resolved" | "ticket_reopened",
  tickets: readonly LoggedTicket[],
): Promise<void> {
  await logActivity(
    tenantId,
    ...tickets.map((ticket) => ({
      type,
      actor: ticket.assignee || rowId(tenantId, DISPATCHER),
      subject: `${ticket.number ?? ""} · ${ticket.subject ?? ""}`,
      record: { kind: "ticket" as const, id: ticket._id ?? "" },
    })),
  );
}

/**
 * Logs the tickets just resolved or closed to the dashboard's activity feed,
 * in the name of their holder and titled like the seeded entries
 * ("T-1042 · subject").
 */
export function logTicketsResolved(
  tenantId: string,
  tickets: readonly LoggedTicket[],
): Promise<void> {
  return logTicketEntries(tenantId, "ticket_resolved", tickets);
}

/**
 * Follows a ticket its form moved to resolved or closed: it is logged, and the
 * customer of a resolved one is told by e-mail in the background, as the
 * "Resolve" action does.
 */
export async function ticketClosed(
  tenantId: string,
  ticket: LoggedTicket,
): Promise<void> {
  if (ticket.status === "resolved" && ticket._id)
    void mailTicketsResolved(tenantId, [ticket._id]);
  await logTicketsResolved(tenantId, [ticket]);
}

/**
 * Logs tickets reopened after their resolution, in the name of whoever
 * holds them.
 */
export function logTicketsReopened(
  tenantId: string,
  tickets: readonly LoggedTicket[],
): Promise<void> {
  return logTicketEntries(tenantId, "ticket_reopened", tickets);
}
