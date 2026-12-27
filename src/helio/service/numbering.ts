import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import type { DataControllerCallback } from "@antelopejs/interface-data-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { nextNumber } from "../settings/number-pattern";
import { helioNow } from "../shared/clock";
import { textOf, withBodyDefaults } from "../shared/body-defaults";
import { isObject, isText } from "../shared/json";
import { fireTicketOpened } from "../platform/automation/events";
import { mailTicketReceived } from "../platform/mailing/send";
import { defaultHolderFor } from "./assignees";
import { TicketModel } from "./database";
import { notifyUrgentTicket } from "./notifications";
import { resolveRequestTenantId } from "@antelopejs/interface-dms/request-tenant";

/** How a ticket number is written, as a pattern of `nextNumber`. */
const NUMBER_PATTERN = "T-{SEQ:1}";

/** The longest number a ticket may carry. */
export const NUMBER_MAX_LENGTH = 12;

/**
 * The next free number, after the highest one already used. Numbers follow
 * each other from T-1001, the oldest seeded ticket, so a new ticket from the
 * form or the simulator never needs its number guessed. A number of the full
 * length is left out of the count, as the one after it could be too long.
 */
export async function nextTicketNumber(tenantId: string): Promise<string> {
  const tickets = await GetModel(TicketModel, tenantId).getAll();
  const numbers = tickets
    .map((ticket) => ticket.number)
    .filter((number) => number.length < NUMBER_MAX_LENGTH);
  return nextNumber(
    NUMBER_PATTERN,
    new Date(helioNow()),
    numbers,
    NUMBER_PATTERN,
  );
}

const normalizedNumber = (number: string): string =>
  number.trim().toLowerCase();

/**
 * Refuses (400) a number another ticket already carries, but for its case and
 * the spaces around it: the notification of an urgent ticket opens the desk on
 * its number. `ownId` is the ticket an edit writes.
 */
export async function assertUniqueNumber(
  tenantId: string,
  number: string | null | undefined,
  ownId?: string,
): Promise<void> {
  if (!number) return;
  const tickets = await GetModel(TicketModel, tenantId).getAll();
  const isTaken = tickets.some(
    (ticket) =>
      ticket._id !== ownId &&
      normalizedNumber(ticket.number) === normalizedNumber(number),
  );
  if (isTaken) {
    throw new HTTPResult(400, {
      message: "$helio.service.rules.numberTaken",
      field: "number",
    });
  }
}

/**
 * Once a ticket is written, warns the owners of an urgent one, mails the
 * customer an acknowledgement (in the background, never failing the creation)
 * and fires the "Ticket opened" automation trigger. `id` is the created
 * ticket's, read from the answer of the `new` route.
 */
async function afterCreate(tenantId: string, id: string): Promise<void> {
  const ticket = await GetModel(TicketModel, tenantId).get(id);
  if (!ticket) return;
  if (ticket.priority === "urgent") await notifyUrgentTicket(tenantId, ticket);
  void mailTicketReceived(tenantId, ticket);
  fireTicketOpened(tenantId, ticket);
}

/**
 * The `new` route with the number filled in when the body leaves it empty,
 * and the holder when it names nobody (see defaultHolderFor). Two tickets
 * created in the same instant could draw the same number: fine for a demo, a
 * real desk would use an atomic counter.
 */
export function withTicketNumber(
  route: DataControllerCallback,
): DataControllerCallback {
  const filled = withBodyDefaults(route, async (body, tenantId) => {
    if (!body.number) body.number = await nextTicketNumber(tenantId);
    if (!body.assignee) {
      const holder = await defaultHolderFor(tenantId, textOf(body.priority));
      if (holder) body.assignee = holder;
    }
  });
  return {
    ...filled,
    func: async function (
      this: unknown,
      ctx: RequestContext,
      ...rest: [params?: unknown, ...args: unknown[]]
    ) {
      const result: unknown = await filled.func.call(this, ctx, ...rest);
      if (isObject(result) && "_id" in result && isText(result._id))
        await afterCreate(await resolveRequestTenantId(ctx), result._id);
      return result;
    },
  };
}
