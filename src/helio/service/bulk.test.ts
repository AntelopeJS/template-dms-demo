import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { User } from "@antelopejs/interface-dms/auth/db";
import * as selection from "@antelopejs/interface-dms/base/table-view/data-functions";
import * as permissions from "@antelopejs/interface-dms/permissions";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { type Activity, ActivityModel } from "../dashboard/database";
import { invoiceController } from "../finance/controller";
import { Invoice } from "../finance/database";
import { quoteController } from "../sales/controller";
import { Quote } from "../sales/database";
import { HelioSettings, HelioSettingsModel } from "../settings/database";
import { buildDefaultSettings } from "../settings/defaults";
import { testRequest } from "../shared/new-guard.test-helper";
import { storeRows } from "../shared/stored-rows.test-helper";
import * as tableAccess from "../shared/table-access";
import { TeamMember, TeamMemberModel } from "../team/database";
import * as access from "./access";
import { defaultHolderFor, releaseOpenTickets } from "./assignees";
import { ticketController } from "./controller";
import { Ticket, TicketModel } from "./database";
import { SERVICE_TOPIC } from "./options";
import "./page";

const TENANT = "default";

afterEach(() => mock.restoreAll());

void describe("a bulk action on selected tickets", () => {
  void it("takes them in the order of the selection, a repeated one twice and an unknown one never", async () => {
    const logged: Activity[] = [];
    storeRows(ActivityModel, logged);
    storeRows(
      TicketModel,
      ["t1", "t2", "t3"].map((_id) =>
        Object.assign(new Ticket(), {
          _id,
          number: _id,
          subject: "Fault",
          status: "closed" as const,
        }),
      ),
    );
    mock.method(realtime, "PublishMessage", async () => undefined);
    mock.method(access, "assertCan", async () => undefined);
    mock.method(selection, "resolveBulkRowIds", async () => [
      "t3",
      "",
      "unknown",
      "t1",
      "t3",
    ]);
    const desk = Object.assign(new ticketController(), {
      model: GetModel(TicketModel, TENANT),
      tenantId: TENANT,
    });
    await desk.bulkReopen(testRequest, new User());
    assert.deepStrictEqual(
      logged.map(({ subject }) => subject),
      ["t3 · Fault", "t1 · Fault", "t3 · Fault"],
    );
  });

  void it("publishes updated ticket ids when releasing open tickets", async () => {
    const published: Parameters<typeof realtime.PublishMessage>[] = [];
    mock.method(
      realtime,
      "PublishMessage",
      async (...args: Parameters<typeof realtime.PublishMessage>) => {
        published.push(args);
      },
    );
    storeRows(TicketModel, [
      Object.assign(new Ticket(), { _id: "t-open", assignee: "tech-1" }),
      Object.assign(new Ticket(), {
        _id: "t-closed",
        assignee: "tech-1",
        resolvedAt: new Date(),
      }),
    ]);
    await releaseOpenTickets(TENANT, ["tech-1"]);
    assert.deepStrictEqual(published, [
      [
        SERVICE_TOPIC,
        "tickets.updated",
        { payload: { ids: ["t-open"] }, tenantId: TENANT },
      ],
    ]);
  });
});

void describe("service desk permissions, default holder and status detail dates", () => {
  void it("allows callers with edit permission and refuses callers without it", async () => {
    mock.method(
      tableAccess,
      "callerPermissions",
      async () => new Set(["helio.operations.service.table.edit"]),
    );
    mock.method(
      permissions,
      "HasPermission",
      async (held: Set<string>, id: string) => held.has(id),
    );
    mock.method(
      permissions,
      "HasAnyPermission",
      async (held: Set<string>, ids: string[]) =>
        ids.some((id) => held.has(id)),
    );
    await assert.doesNotReject(
      access.assertCan(ticketController, "edit", testRequest, new User()),
    );

    mock.method(
      tableAccess,
      "callerPermissions",
      async () => new Set<string>(),
    );
    await assert.rejects(
      access.assertCan(ticketController, "edit", testRequest, new User()),
      { status: 403 },
    );
  });

  void it("picks the configured default technician when they can hold tickets", async () => {
    const settings = Object.assign(
      new HelioSettings(),
      buildDefaultSettings(TENANT),
      { defaultTechnician: "team-05" },
    );
    storeRows(HelioSettingsModel, [settings]);
    storeRows(TeamMemberModel, [
      Object.assign(new TeamMember(), { _id: "team-05", role: "technician" }),
    ]);
    assert.strictEqual(await defaultHolderFor(TENANT, "urgent"), undefined);
    assert.strictEqual(await defaultHolderFor(TENANT, "normal"), "team-05");
  });

  void it("formats statusDetail dates as composed day values across controllers", () => {
    const at = new Date("2026-06-15T10:00:00Z");
    const expected = { type: "date", value: at.toISOString(), format: "day" };
    const quote = Object.assign(new quoteController(), {
      table: Object.assign(new Quote(), { status: "accepted", signedAt: at }),
    });
    const invoice = Object.assign(new invoiceController(), {
      table: Object.assign(new Invoice(), { status: "paid", paidAt: at }),
    });
    const ticket = Object.assign(new ticketController(), {
      table: Object.assign(new Ticket(), {
        status: "resolved",
        resolvedAt: at,
      }),
    });
    assert.deepStrictEqual(quote.statusDetail?.text, {
      key: "$helio.sales.quotes.detail.signed",
      params: { date: expected },
    });
    assert.deepStrictEqual(invoice.statusDetail?.text, {
      key: "$helio.finance.invoices.detail.paid",
      params: { date: expected },
    });
    assert.deepStrictEqual(ticket.statusDetail?.text, {
      key: "$helio.service.tickets.detail.resolved",
      params: { date: expected },
    });
  });
});
