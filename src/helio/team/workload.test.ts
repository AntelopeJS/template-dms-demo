import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { User } from "@antelopejs/interface-dms/auth/db";
import { Project, ProjectModel } from "../projects/database";
import { isLate } from "../projects/detail-data";
import { Ticket, TicketModel, type TicketStatus } from "../service/database";
import { storeRows } from "../shared/stored-rows.test-helper";
import { TeamMember, TeamMemberModel } from "./database";
import { PageHelioTeam } from "./page";
import {
  OPEN_TICKET_STATUSES,
  onSiteMeter,
  teamStats,
  ticketCoverageMeter,
  ticketLoad,
} from "./workload";

const technician = Object.assign(new TeamMember(), {
  _id: "team-05",
  name: "Julie",
  role: "technician",
  online: true,
});

/** A site running on the days the form's date picker stores, at midnight UTC. */
const siteOf = (start: string, end: string) =>
  Object.assign(new Project(), {
    status: "in_progress",
    plannedStart: new Date(start),
    plannedEnd: new Date(end),
    leadTechnician: technician._id,
    crew: [],
  });

const onSite = (project: Project, now: string) =>
  onSiteMeter({
    members: [technician],
    projects: [project],
    now: new Date(now),
  }).value;

void describe("a site on its last planned day", () => {
  const site = siteOf("2026-12-28", "2026-12-30");

  void it("keeps its crew on site and is not late until the day is over in Brussels", () => {
    for (const now of ["2026-12-30T10:00:00Z", "2026-12-30T22:59:00Z"]) {
      assert.strictEqual(onSite(site, now), 1);
      assert.strictEqual(isLate(site, Date.parse(now)), false);
    }
  });

  void it("is over and late the next day", () => {
    const now = "2026-12-30T23:00:00Z";
    assert.strictEqual(onSite(site, now), 0);
    assert.strictEqual(isLate(site, Date.parse(now)), true);
  });
});

void describe("the ticket coverage", () => {
  afterEach(() => mock.restoreAll());

  void it("splits open tickets across technicians, office and unassigned and queries open statuses on routes", async () => {
    const office = Object.assign(new TeamMember(), {
      _id: "team-08",
      name: "Nadia",
      role: "office",
      online: true,
    });
    const openTickets = [
      Object.assign(new Ticket(), {
        _id: "t1",
        status: "new",
        priority: "urgent",
        assignee: technician._id,
        slaDueAt: new Date("2026-06-15T10:00:00Z"),
      }),
      Object.assign(new Ticket(), {
        _id: "t2",
        status: "open",
        priority: "normal",
        assignee: office._id,
        slaDueAt: new Date("2026-06-15T10:00:00Z"),
      }),
      Object.assign(new Ticket(), {
        _id: "t3",
        status: "waiting",
        priority: "normal",
        slaDueAt: new Date("2026-06-15T10:00:00Z"),
      }),
    ];
    const meter = ticketCoverageMeter({
      members: [technician, office],
      tickets: openTickets,
    });
    assert.strictEqual(meter.max, 3);
    assert.deepStrictEqual(
      meter.segments?.map((segment) => segment.value),
      [1, 1, 1],
    );
    assert.strictEqual(
      ticketLoad({
        members: [technician, office],
        tickets: openTickets,
        now: new Date("2026-06-15T12:00:00Z"),
      }).length,
      2,
    );
    assert.strictEqual(
      teamStats({
        members: [technician, office],
        tickets: openTickets,
        projects: [],
        now: new Date("2026-06-15T12:00:00Z"),
      }).length,
      4,
    );

    const queried: TicketStatus[][] = [];
    const allTickets = [
      ...openTickets,
      Object.assign(new Ticket(), { _id: "t4", status: "resolved" }),
    ];
    storeRows(TeamMemberModel, [technician, office]);
    storeRows(ProjectModel, []);
    storeRows(TicketModel, allTickets);
    mock.method(
      TicketModel.prototype,
      "getBy",
      async (index: string, ...values: TicketStatus[]) => {
        if (index === "status") queried.push(values);
        return allTickets.filter((ticket) => values.includes(ticket.status));
      },
    );
    const page = Object.assign(new PageHelioTeam(), { tenantId: "default" });
    const coverage = await page.workloadCoverage(new User());
    assert.strictEqual(coverage.max, 3);
    assert.deepStrictEqual(queried, [[...OPEN_TICKET_STATUSES]]);
  });
});
