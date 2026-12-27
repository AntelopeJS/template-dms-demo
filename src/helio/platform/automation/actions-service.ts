import { randomUUID } from "node:crypto";
import type { ActionType } from "@antelopejs/interface-dms-automation";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { UserModel } from "@antelopejs/interface-dms/auth/db";
import { PublishMessage } from "@antelopejs/interface-dms/realtime";
import { CustomerModel } from "../../crm/database";
import { type Site, SiteModel } from "../../monitoring/database";
import {
  type Ticket,
  type TicketCategory,
  TicketModel,
  type TicketPriority,
} from "../../service/database";
import type { TicketSeed } from "../../service/fixtures";
import { defaultHolderFor } from "../../service/assignees";
import { notifyUrgentTicket } from "../../service/notifications";
import { nextTicketNumber } from "../../service/numbering";
import { SERVICE_DESK_PATH, SERVICE_TOPIC } from "../../service/options";
import { readServiceLevels, slaDueAt } from "../../service/sla";
import { currentSettings } from "../../settings/current";
import { TeamMemberModel } from "../../team/database";
import type { JsonValue } from "../../shared/json";
import { type AlertKind, alertKindOf, priorityOf } from "./alert-kinds";
import { fireTicketOpened } from "./events";
import { helioNow } from "../../shared/clock";
import { rowId } from "../../shared/row-id";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";

const CLOSED = new Set(["resolved", "closed"]);

/** What a monitoring platform posts (also accepted under `payload`). */
interface AlertInput {
  payload?: AlertInput;
  siteId?: string;
  alert?: JsonValue;
  severity?: JsonValue;
  message?: string;
}

/** What opening a ticket from an alert reports, whether it opened one or found it open. */
type CreatedTicketOutput = {
  created: boolean;
  ticketId: string;
  number: string;
  priority: TicketPriority;
  summary: string;
};

/** What the on-call assignment reports. */
type AssignmentOutput = {
  alertsOn: boolean;
  assignee: string;
  number: string;
  summary: string;
  link: string;
};

const deskLink = (number: string) =>
  `${SERVICE_DESK_PATH}?ticket=${encodeURIComponent(number)}`;

async function findSite(
  tenantId: string,
  siteId: string | undefined,
): Promise<Site> {
  const site = siteId
    ? await GetModel(SiteModel, tenantId).get(siteId)
    : undefined;
  if (!site) throw new Error(`unknown monitored site "${siteId ?? ""}"`);
  return site;
}

/**
 * The still-open monitoring-alert ticket of a site for a category, if any. It
 * keeps the action to one open alert ticket per site and problem, since a
 * monitoring platform repeats its alert until the problem is fixed.
 */
async function openAlertTicket(
  tenantId: string,
  site: Site,
  category: TicketCategory,
): Promise<Ticket | undefined> {
  const tickets = await GetModel(TicketModel, tenantId).getBy("site", site._id);
  return tickets.find(
    (ticket) =>
      ticket.channel === "monitoring_alert" &&
      ticket.category === category &&
      !CLOSED.has(ticket.status),
  );
}

/**
 * Inserts the ticket of a monitoring alert. An urgent one is left unassigned
 * for the "urgent ticket" procedure to hand out (see `defaultHolderFor`).
 */
async function insertAlertTicket(
  tenantId: string,
  site: Site,
  kind: AlertKind,
  priority: TicketPriority,
  message: string | undefined,
): Promise<TicketSeed> {
  const createdAt = new Date(helioNow());
  const ticket: TicketSeed = {
    _id: rowId(tenantId, `ticket-alert-${randomUUID()}`),
    number: await nextTicketNumber(tenantId),
    subject: `Alerte monitoring — ${kind.subject} (${site.name})`,
    customer: site.customer,
    site: site._id,
    category: kind.category,
    priority,
    status: "new",
    channel: "monitoring_alert",
    slaDueAt: slaDueAt(await readServiceLevels(tenantId), priority, createdAt),
    createdAt,
    resolvedAt: undefined,
    assignee: await defaultHolderFor(tenantId, priority),
    description:
      message ||
      `Alerte reçue de la plateforme de monitoring pour ${site.name} (${site.city}).`,
    pinned: false,
  };
  await GetModel(TicketModel, tenantId).insert(ticket);
  return ticket;
}

/** Settles once the last alert received has its ticket. */
let lastIntake: Promise<void> = Promise.resolve();

/**
 * Runs `intake` once the previous alert has its ticket: a platform may post
 * the same alert twice at once, and the second one must find the ticket the
 * first one opened.
 */
function inTurn<T>(intake: () => Promise<T>): Promise<T> {
  const turn = lastIntake.then(intake);
  lastIntake = turn.then(
    () => undefined,
    () => undefined,
  );
  return turn;
}

/** Opens a service ticket from a monitoring alert, unless that alert is already tracked by an open ticket. */
const createTicket: ActionType<AlertInput, CreatedTicketOutput> = {
  id: "helio.create-ticket",
  name: "$helio.platform.automation.actions.createTicket.name",
  description: "$helio.platform.automation.actions.createTicket.description",
  icon: "i-ph-lifebuoy",
  inputSchema: {
    type: "object",
    properties: {
      payload: {
        type: "object",
        title: "$helio.platform.automation.actions.createTicket.payload",
      },
    },
  },
  outputSchema: {
    type: "object",
    properties: {
      created: {
        type: "boolean",
        title: "$helio.platform.automation.fields.created",
      },
      ticketId: {
        type: "string",
        title: "$helio.platform.automation.fields.ticketId",
      },
      number: {
        type: "string",
        title: "$helio.platform.automation.fields.number",
      },
      priority: {
        type: "string",
        title: "$helio.platform.automation.fields.priority",
      },
      summary: {
        type: "string",
        title: "$helio.platform.automation.fields.summary",
      },
    },
  },
  async execute(input, ctx) {
    const alert = { ...input.payload, ...input, payload: undefined };
    const site = await findSite(DEFAULT_TENANT_ID, alert.siteId);
    const kind = alertKindOf(alert.alert);
    const priority = priorityOf(alert.severity);
    const { existing, ticket } = await inTurn(async () => {
      const tracked = await openAlertTicket(
        DEFAULT_TENANT_ID,
        site,
        kind.category,
      );
      if (tracked) return { existing: tracked };
      return {
        ticket: await insertAlertTicket(
          DEFAULT_TENANT_ID,
          site,
          kind,
          priority,
          alert.message,
        ),
      };
    });
    if (existing) {
      ctx.log("info", `alert already tracked by ${existing.number}`);
      return {
        created: false,
        ticketId: existing._id,
        number: existing.number,
        priority: existing.priority,
        summary: `${existing.number} · ${site.name} (already open)`,
      };
    }
    await PublishMessage(SERVICE_TOPIC, "tickets.created", {
      payload: { ids: [ticket._id] },
      tenantId: DEFAULT_TENANT_ID,
    });
    if (priority === "urgent")
      await notifyUrgentTicket(DEFAULT_TENANT_ID, ticket);
    fireTicketOpened(DEFAULT_TENANT_ID, ticket);
    ctx.log("info", `ticket ${ticket.number} opened`, { site: site.name });
    return {
      created: true,
      ticketId: ticket._id,
      number: ticket.number,
      priority,
      summary: `${ticket.number} · ${ticket.subject}`,
    };
  },
};

/**
 * The technician with the fewest open tickets, who takes the urgent one. Only
 * technicians the team has now are considered, so a member removed since is
 * never picked.
 */
async function onCallTechnician(tenantId: string): Promise<string | undefined> {
  const technicians = (await GetModel(TeamMemberModel, tenantId).getAll())
    .filter((member) => member.role === "technician")
    .map(({ _id }) => _id);
  const open = (await GetModel(TicketModel, tenantId).getAll()).filter(
    (ticket) => ticket.assignee && !CLOSED.has(ticket.status),
  );
  const load = (id: string) =>
    open.filter((ticket) => ticket.assignee === id).length;
  return technicians.reduce<string | undefined>(
    (best, id) => (best === undefined || load(id) < load(best) ? id : best),
    undefined,
  );
}

async function memberName(
  tenantId: string,
  id: string | undefined,
): Promise<string> {
  const member = id
    ? await GetModel(TeamMemberModel, tenantId).get(id)
    : undefined;
  return member?.name ?? "—";
}

/**
 * Gives an unassigned ticket to the on-call technician (an assigned one keeps
 * its holder). The `alertsOn` output carries the "Urgent tickets" switch of
 * the Settings page: when it is off the ticket is still assigned but nobody is
 * told, because the dispatch procedure's If node reads it.
 */
const assignOnCall: ActionType<{ ticketId?: string }, AssignmentOutput> = {
  id: "helio.assign-on-call",
  name: "$helio.platform.automation.actions.assignOnCall.name",
  description: "$helio.platform.automation.actions.assignOnCall.description",
  icon: "i-ph-user-switch",
  inputSchema: {
    type: "object",
    properties: {
      ticketId: {
        type: "string",
        title: "$helio.platform.automation.fields.ticketId",
      },
    },
    required: ["ticketId"],
  },
  outputSchema: {
    type: "object",
    properties: {
      alertsOn: {
        type: "boolean",
        title: "$helio.platform.automation.fields.alertsOn",
      },
      assignee: {
        type: "string",
        title: "$helio.platform.automation.fields.assignee",
      },
      number: {
        type: "string",
        title: "$helio.platform.automation.fields.number",
      },
      summary: {
        type: "string",
        title: "$helio.platform.automation.fields.summary",
      },
      link: { type: "string", title: "$helio.platform.automation.fields.link" },
    },
  },
  async execute(input, ctx) {
    const model = GetModel(TicketModel, DEFAULT_TENANT_ID);
    const ticket = input.ticketId ? await model.get(input.ticketId) : undefined;
    if (!ticket) throw new Error(`unknown ticket "${input.ticketId ?? ""}"`);
    const assignee =
      ticket.assignee ?? (await onCallTechnician(DEFAULT_TENANT_ID));
    if (!ticket.assignee && assignee) {
      await model.update(ticket._id, {
        assignee,
        status: ticket.status === "new" ? "open" : ticket.status,
      });
      await PublishMessage(SERVICE_TOPIC, "tickets.updated", {
        payload: { ids: [ticket._id] },
        tenantId: DEFAULT_TENANT_ID,
      });
    }
    const [customer, name, settings] = await Promise.all([
      GetModel(CustomerModel, DEFAULT_TENANT_ID).get(ticket.customer),
      memberName(DEFAULT_TENANT_ID, assignee),
      currentSettings(DEFAULT_TENANT_ID),
    ]);
    ctx.log("info", `${ticket.number} handled by ${name}`);
    return {
      alertsOn: settings.notifyUrgentTickets !== false,
      assignee: name,
      number: ticket.number,
      summary: `${ticket.number} · ${name} · ${ticket.subject} — ${customer?.name ?? ""}`,
      link: deskLink(ticket.number),
    };
  },
};

/** Finds the owners of the instance, the people automation notifies. */
const findManagers: ActionType<Record<string, never>, { userIds: string[] }> = {
  id: "helio.find-managers",
  name: "$helio.platform.automation.actions.findManagers.name",
  description: "$helio.platform.automation.actions.findManagers.description",
  icon: "i-ph-users-three",
  sideEffects: false,
  inputSchema: { type: "object", properties: {} },
  outputSchema: {
    type: "object",
    properties: {
      userIds: {
        type: "array",
        title: "$helio.platform.automation.fields.userIds",
        items: { type: "string" },
      },
    },
  },
  async execute() {
    const owners = await GetModel(UserModel).getOwners();
    return { userIds: owners.map((owner) => owner._id) };
  },
};

/**
 * Helio's actions about the service desk of the publisher's workspace: open a
 * ticket from a monitoring alert (the webhook procedure), hand an urgent ticket
 * to the technician on call, and find who manages the instance.
 */
export const serviceActionTypes = [
  createTicket,
  assignOnCall,
  findManagers,
] as const;
