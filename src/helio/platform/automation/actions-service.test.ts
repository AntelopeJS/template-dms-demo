import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { DuplicateKeyError } from "@antelopejs/interface-database";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { Site, SiteModel } from "../../monitoring/database";
import {
  RetiredTicketNumberModel,
  Ticket,
  TicketModel,
} from "../../service/database";
import { HelioSettings, HelioSettingsModel } from "../../settings/database";
import { buildDefaultSettings } from "../../settings/defaults";
import { storeRows } from "../../shared/stored-rows.test-helper";
import { TeamMemberModel } from "../../team/database";
import { serviceActionTypes } from "./actions-service";

const HOUR_MS = 60 * 60 * 1000;
const PAST = new Date("2020-01-01");
const [createTicket] = serviceActionTypes;

const site = Object.assign(new Site(), {
  _id: "site-01",
  name: "Toiture",
  city: "Liège",
  customer: "cust-001",
});

const receive = (alert: string) =>
  createTicket.execute(
    { siteId: site._id, alert, severity: "warning" },
    { procedureId: "p", runId: "r", nodeId: "n", log: () => undefined },
  );

/** A desk that promises an answer within 7 hours to a high priority. */
function openDesk(): Ticket[] {
  const tickets: Ticket[] = [];
  const settings = Object.assign(
    new HelioSettings(),
    buildDefaultSettings("default"),
    { slaHighHours: 7, winterClosure: { start: PAST, end: PAST } },
  );
  mock.method(realtime, "PublishMessage", async () => undefined);
  storeRows(SiteModel, [site]);
  storeRows(TeamMemberModel, []);
  storeRows(HelioSettingsModel, [settings]);
  storeRows(TicketModel, tickets);
  storeRows(RetiredTicketNumberModel, []);
  return tickets;
}

afterEach(() => mock.restoreAll());

void describe("the ticket of a monitoring alert", () => {
  void it("is due within the hours of the Settings page", async () => {
    const tickets = openDesk();
    await receive("inverter_offline");
    assert.deepStrictEqual(
      tickets.map(({ priority, slaDueAt, createdAt }) => [
        priority,
        (slaDueAt.getTime() - createdAt.getTime()) / HOUR_MS,
      ]),
      [["high", 7]],
    );
  });

  void it("is opened once for an alert posted three times at once", async () => {
    const tickets = openDesk();
    const alert = () => receive("inverter_offline");
    const answers = await Promise.all([alert(), alert(), alert()]);
    assert.deepStrictEqual(
      answers.map(({ created }) => created),
      [true, false, false],
    );
    assert.strictEqual(tickets.length, 1);
  });

  void it("takes the number after when another server stored its own first", async () => {
    const tickets = openDesk();
    mock.method(TicketModel.prototype, "insert", async (ticket: Ticket) => {
      if (tickets.length > 0) return tickets.push(ticket);
      const { number } = ticket;
      tickets.push(Object.assign(new Ticket(), { _id: "other", number }));
      throw new DuplicateKeyError("number", ["number"]);
    });
    const { number } = await receive("inverter_offline");
    assert.deepStrictEqual(
      [number, ...tickets.map((ticket) => ticket.number)],
      ["T-2", "T-1", "T-2"],
    );
  });
});
