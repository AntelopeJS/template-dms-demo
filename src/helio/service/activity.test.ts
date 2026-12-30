import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetMetadata } from "@antelopejs/interface-core";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { type Activity, ActivityModel } from "../dashboard/database";
import * as mails from "../platform/mailing/send";
import { HelioSettingsModel } from "../settings/database";
import { testRequest } from "../shared/new-guard.test-helper";
import { storeRows } from "../shared/stored-rows.test-helper";
import {
  logTicketsReopened,
  logTicketsResolved,
  ticketClosed,
} from "./activity";
import { ticketController } from "./controller";
import { Ticket, TicketModel } from "./database";
import "./page";

const TENANT = "default";

afterEach(() => mock.restoreAll());

void describe("a ticket closed from its form", () => {
  void it("tells the customer of a resolved one, and logs both", async () => {
    const told: string[] = [];
    const logged: Activity[] = [];
    mock.method(realtime, "PublishMessage", async () => undefined);
    mock.method(
      mails,
      "mailTicketsResolved",
      async (_: string, ids: string[]) => {
        told.push(...ids);
      },
    );
    storeRows(ActivityModel, logged);
    const resolved = Object.assign(new Ticket(), {
      _id: "resolved",
      status: "resolved" as const,
      resolvedAt: new Date(),
    });
    const closed = Object.assign(new Ticket(), {
      _id: "closed",
      status: "closed" as const,
      resolvedAt: new Date(),
    });
    await ticketClosed(TENANT, resolved);
    await ticketClosed(TENANT, closed);
    assert.deepStrictEqual(told, ["resolved"]);
    assert.strictEqual(logged.length, 2);
  });

  void it("logs resolved and reopened entries through the edit guard and helpers", async () => {
    const told: string[] = [];
    const logged: Activity[] = [];
    mock.method(realtime, "PublishMessage", async () => undefined);
    mock.method(
      mails,
      "mailTicketsResolved",
      async (_: string, ids: string[]) => {
        told.push(...ids);
      },
    );
    storeRows(ActivityModel, logged);
    storeRows(HelioSettingsModel, []);
    const tResolved = Object.assign(new Ticket(), {
      _id: "t-1",
      number: "T-1001",
      subject: "Inverter",
      status: "resolved" as const,
      resolvedAt: new Date(),
    });
    const tReopened = Object.assign(new Ticket(), {
      _id: "t-2",
      number: "T-1002",
      subject: "Panel",
      status: "open" as const,
    });
    storeRows(TicketModel, [tResolved, tReopened]);
    await logTicketsResolved(TENANT, [tResolved]);
    await logTicketsReopened(TENANT, [tReopened]);
    assert.deepStrictEqual(
      logged.map(({ type, subject }) => [type, subject]),
      [
        ["ticket_resolved", "T-1001 · Inverter"],
        ["ticket_reopened", "T-1002 · Panel"],
      ],
    );

    const { controllerGuards } = GetMetadata(ticketController, TableViewMeta);
    const rowOf = (ticket: Ticket) => {
      const row = new ticketController();
      row.table = new Ticket();
      return Object.assign(row, ticket);
    };
    const afterClose = await controllerGuards?.edit?.call({}, testRequest, {
      id: "t-1",
      body: { status: "resolved" },
      current: { status: "open" },
    });
    await afterClose?.(rowOf(tResolved));
    const afterReopen = await controllerGuards?.edit?.call({}, testRequest, {
      id: "t-2",
      body: { status: "open" },
      current: { status: "resolved" },
    });
    await afterReopen?.(rowOf(tReopened));
    assert.deepStrictEqual(told, ["t-1"]);
    assert.strictEqual(logged.length, 4);
  });
});
