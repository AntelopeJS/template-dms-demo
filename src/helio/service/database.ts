import {
  BasicDataModel,
  Field,
  Index,
  RegisterTable,
  Table,
} from "@antelopejs/interface-database-decorators";
import { TENANT_SCHEMA_NAME } from "@antelopejs/interface-dms/constants";

const TABLE_NAME = "helio_tickets";
const RETIRED_TABLE_NAME = "helio_retired_ticket_numbers";

export type TicketCategory =
  | "no_production"
  | "inverter_error"
  | "monitoring"
  | "damage"
  | "billing"
  | "other";
export type TicketPriority = "low" | "normal" | "high" | "urgent";
export type TicketStatus = "new" | "open" | "waiting" | "resolved" | "closed";
export type TicketChannel = "phone" | "email" | "portal" | "monitoring_alert";

@RegisterTable(TABLE_NAME, TENANT_SCHEMA_NAME)
export class Ticket extends Table {
  @Field("string") declare _id: string;

  /** One ticket of the workspace per number, whichever server writes it. */
  @Index({ unique: true }) @Field("string") declare number: string;
  @Field("string") declare subject: string;
  @Index() @Field("string") declare customer: string;
  @Index() @Field("string") declare site?: string;
  @Index() @Field("string") declare category: TicketCategory;
  @Index() @Field("string") declare priority: TicketPriority;
  @Index() @Field("string") declare status: TicketStatus;
  @Field("string") declare channel: TicketChannel;
  @Index() @Field("string") declare assignee?: string;
  @Index() @Field("date") declare slaDueAt: Date;
  @Index() @Field("date") declare createdAt: Date;
  @Field("date") declare resolvedAt?: Date;
  @Field("string") declare description?: string;
  @Index() @Field("boolean") declare pinned: boolean;
}

export class TicketModel extends BasicDataModel(Ticket, TABLE_NAME) {}

/** The number of a deleted ticket no later one had: kept, so the next ticket does not take it again. */
@RegisterTable(RETIRED_TABLE_NAME, TENANT_SCHEMA_NAME)
export class RetiredTicketNumber extends Table {
  @Field("string") declare _id: string;
  @Field("string") declare number: string;
}

export class RetiredTicketNumberModel extends BasicDataModel(
  RetiredTicketNumber,
  RETIRED_TABLE_NAME,
) {}
