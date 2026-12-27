import { GetModel } from "@antelopejs/interface-database-decorators";
import { logActivity } from "../dashboard/log";
import { mailTicketsResolved } from "../platform/mailing/send";
import { teamIdsByRole } from "../shared/roster";
import { rowId } from "../shared/row-id";
import { type Ticket, TicketModel } from "./database";

/** Actor of the activity entries for a ticket nobody holds: the office's first team member. */
const DISPATCHER = teamIdsByRole("office")[0] ?? "";

/**
 * Logs the tickets just resolved or closed to the dashboard's activity feed,
 * in the name of their holder and titled like the seeded entries
 * ("T-1042 · subject").
 */
export async function logTicketsResolved(
  tenantId: string,
  tickets: readonly Ticket[],
): Promise<void> {
  await logActivity(
    tenantId,
    ...tickets.map((ticket) => ({
      type: "ticket_resolved" as const,
      actor: ticket.assignee || rowId(tenantId, DISPATCHER),
      subject: `${ticket.number} · ${ticket.subject}`,
      record: { kind: "ticket" as const, id: ticket._id },
    })),
  );
}

/**
 * Follows a ticket its form moved to `status`, resolved or closed (read once
 * written): it is logged, and the customer of a resolved one is told by
 * e-mail in the background, as the "Resolve" action does.
 */
export async function ticketClosed(
  tenantId: string,
  id: string,
  status: string,
): Promise<void> {
  if (status === "resolved") void mailTicketsResolved(tenantId, [id]);
  const ticket = await GetModel(TicketModel, tenantId).get(id);
  if (ticket?.resolvedAt) await logTicketsResolved(tenantId, [ticket]);
}

/**
 * Logs tickets reopened after their resolution, in the name of whoever
 * holds them.
 */
export async function logTicketsReopened(
  tenantId: string,
  tickets: readonly Ticket[],
): Promise<void> {
  await logActivity(
    tenantId,
    ...tickets.map((ticket) => ({
      type: "ticket_reopened" as const,
      actor: ticket.assignee || rowId(tenantId, DISPATCHER),
      subject: `${ticket.number} · ${ticket.subject}`,
      record: { kind: "ticket" as const, id: ticket._id },
    })),
  );
}

/** Logs a ticket reopened from its form (read once written). */
export async function logTicketReopened(
  tenantId: string,
  id: string,
): Promise<void> {
  const ticket = await GetModel(TicketModel, tenantId).get(id);
  if (ticket && !ticket.resolvedAt)
    await logTicketsReopened(tenantId, [ticket]);
}
