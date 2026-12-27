import assert from "node:assert";
import { describe, it } from "node:test";
import { Project } from "../projects/database";
import { isLate } from "../projects/detail-data";
import { Ticket, type TicketStatus } from "../service/database";
import { TeamMember } from "./database";
import { onSiteMeter, ticketCoverageMeter } from "./workload";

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
  void it("counts only the open tickets it is given", () => {
    const statuses: TicketStatus[] = ["new", "waiting", "resolved", "closed"];
    const tickets = statuses.map((status) =>
      Object.assign(new Ticket(), { status, assignee: technician._id }),
    );
    const meter = ticketCoverageMeter({ members: [technician], tickets });
    assert.strictEqual(meter.max, 2);
    assert.strictEqual(meter.segments?.[0]?.value, 2);
  });
});
