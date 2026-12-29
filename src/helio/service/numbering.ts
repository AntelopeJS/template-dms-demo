import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import type { DataControllerCallback } from "@antelopejs/interface-data-api";
import { IsDuplicateKeyError } from "@antelopejs/interface-database";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { nextNumber } from "../settings/number-pattern";
import { helioNow } from "../shared/clock";
import { isObject, isText } from "../shared/json";
import { numberedWrites } from "../shared/numbered-writes";
import { rowId } from "../shared/row-id";
import { fireTicketOpened } from "../platform/automation/events";
import { mailTicketReceived } from "../platform/mailing/send";
import { defaultHolderFor } from "./assignees";
import { RetiredTicketNumberModel, type Ticket, TicketModel } from "./database";
import type { TicketSeed } from "./fixtures";
import { notifyUrgentTicket } from "./notifications";
import { resolveRequestTenantId } from "@antelopejs/interface-dms/request-tenant";

/** How a ticket number is written, as a pattern of `nextNumber`. */
const NUMBER_PATTERN = "T-{SEQ:1}";

/** The longest number a ticket may carry. */
export const NUMBER_MAX_LENGTH = 12;

/**
 * The number after the highest one of `rows`. A number of the full length is
 * left out of the count, as the one after it could be too long, and so is a
 * ticket an older import stored without one. The case does not count: "t-1010"
 * is T-1010 (see assertUniqueNumber).
 */
function numberAfter(rows: readonly Partial<Pick<Ticket, "number">>[]): string {
  const numbers = rows
    .map((row) => row.number)
    .filter(isText)
    .filter((number) => number.length < NUMBER_MAX_LENGTH)
    .map((number) => number.toUpperCase());
  return nextNumber(
    NUMBER_PATTERN,
    new Date(helioNow()),
    numbers,
    NUMBER_PATTERN,
  );
}

/**
 * The next free number, after the highest one ever used, by a ticket deleted
 * since or not. Numbers follow each other from T-1001, the oldest seeded
 * ticket, so a new ticket from the form or the simulator never needs its number
 * guessed.
 */
export async function nextTicketNumber(tenantId: string): Promise<string> {
  const [tickets, retired] = await Promise.all([
    GetModel(TicketModel, tenantId).table.pluck("number").run(),
    GetModel(RetiredTicketNumberModel, tenantId).getAll(),
  ]);
  return numberAfter([...tickets, ...retired]);
}

/**
 * Keeps the highest number of the workspace when a ticket among `ids` has it.
 * Call it before deleting them: the customer was told that number, and another
 * request must not answer to it.
 */
export async function retireHighestNumber(
  tenantId: string,
  ids: readonly string[],
): Promise<void> {
  const tickets = await GetModel(TicketModel, tenantId)
    .table.pluck("_id", "number")
    .run();
  const next = numberAfter(tickets);
  const highest = tickets.find(
    (ticket) => isText(ticket.number) && numberAfter([ticket]) === next,
  );
  if (!highest || !ids.includes(highest._id)) return;
  const { number } = highest;
  try {
    await GetModel(RetiredTicketNumberModel, tenantId).insert({
      _id: rowId(tenantId, number),
      number,
    });
  } catch (error) {
    if (!IsDuplicateKeyError(error)) throw error;
  }
}

const numberTaken = (): HTTPResult =>
  new HTTPResult(400, {
    message: "$helio.service.rules.numberTaken",
    field: "number",
  });

const { untilNumbered, inTurn } = numberedWrites(numberTaken);

/** Runs the ticket writes of a workspace one after the other, each until its number is its own. */
export { inTurn };

/** Stores a ticket no request writes, such as a simulated one, under the next number, and answers it. */
export async function insertNumbered(
  tenantId: string,
  draft: Omit<TicketSeed, "number">,
): Promise<TicketSeed> {
  return untilNumbered(async () => {
    const ticket = { ...draft, number: await nextTicketNumber(tenantId) };
    await GetModel(TicketModel, tenantId).insert(ticket);
    return ticket;
  });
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
  const tickets = await GetModel(TicketModel, tenantId)
    .table.pluck("_id", "number")
    .run();
  const isTaken = tickets.some(
    (ticket) =>
      ticket._id !== ownId &&
      isText(ticket.number) &&
      normalizedNumber(ticket.number) === normalizedNumber(number),
  );
  if (isTaken) throw numberTaken();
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

/** Drops the spaces around the number a request body holds: one of spaces alone is then empty. */
export function trimNumber(body: Partial<Pick<Ticket, "number">>): void {
  if (isText(body.number)) body.number = body.number.trim();
}

/**
 * Fills in what the body of a new ticket leaves empty: the number, and the
 * holder when it names nobody (see defaultHolderFor). The table's `new` guard
 * runs it, for a ticket typed in as for each row of an imported file. A typed
 * number is refused (400) when it is taken. A given one that another server
 * stores meanwhile is refused by the unique index, and `inTurn` numbers the
 * ticket again.
 */
export async function fillTicketDefaults(
  tenantId: string,
  body: Partial<Pick<Ticket, "number" | "assignee" | "priority">>,
): Promise<void> {
  trimNumber(body);
  await assertUniqueNumber(tenantId, body.number);
  body.number ||= await nextTicketNumber(tenantId);
  body.assignee ||= await defaultHolderFor(tenantId, body.priority);
}

/** The `new` route, telling who must know about the ticket it created. An imported file tells nobody. */
export function announcingTicket(
  route: DataControllerCallback,
): DataControllerCallback {
  return {
    ...route,
    func: async function (
      this: unknown,
      ctx: RequestContext,
      ...rest: [params?: unknown, ...args: unknown[]]
    ) {
      const result: unknown = await route.func.call(this, ctx, ...rest);
      if (isObject(result) && "_id" in result && isText(result._id))
        await afterCreate(await resolveRequestTenantId(ctx), result._id);
      return result;
    },
  };
}
