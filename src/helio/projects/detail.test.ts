import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { Activity, ActivityModel } from "../dashboard/database";
import { helioNow } from "../shared/clock";
import { storeRows } from "../shared/stored-rows.test-helper";
import { Customer } from "../crm/database";
import { projectActivity } from "./detail-activity";
import type { ProjectBundle } from "./detail-data";
import { customerContact } from "./detail-facts";
import { Project, type ProjectStatus } from "./database";

const TENANT = "default";

const project = Object.assign(new Project(), {
  _id: "proj-001",
  code: "CH-0101",
  status: "done",
  leadTechnician: "team-05",
  plannedStart: new Date("2026-05-04"),
  plannedEnd: new Date("2026-05-06"),
});

const bundleOf = (changes: Partial<ProjectBundle>): ProjectBundle => ({
  access: { customers: true, quotes: true, invoices: true },
  project,
  tasks: [],
  invoices: [],
  team: new Map(),
  ...changes,
});

afterEach(() => mock.restoreAll());

void describe("the contact of a project page", () => {
  void it("shows a customer without a phone", () => {
    const customer = Object.assign(new Customer(), {
      contactName: "Marie",
      email: "marie@example.com",
      phone: null,
    });
    const phone = customerContact(bundleOf({ customer })).find(
      ({ id }) => id === "phone",
    );
    assert.deepStrictEqual([phone?.value, phone?.to], [null, undefined]);
  });
});

void describe("the history of a project page", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const inDays = (days: number) => new Date(helioNow() + days * DAY_MS);
  const started = Object.assign(new Activity(), {
    _id: "act-1",
    actor: "team-05",
    at: inDays(-1),
    link: `/helio/operations/project/${project._id}`,
  });
  started.type = "project_started";

  const historyOf = async (
    status: ProjectStatus,
    start: number,
    logged: Activity[],
  ) => {
    storeRows(ActivityModel, logged);
    const moved = Object.assign(new Project(), project, {
      plannedStart: inDays(start),
      plannedEnd: inDays(start + 2),
    });
    moved.status = status;
    const { items } = await projectActivity(
      TENANT,
      bundleOf({ project: moved }),
    );
    return items.map(({ id, date }) => [id, date]);
  };

  void it("dates a start from the day it was logged, even ahead of the plan", async () => {
    assert.deepStrictEqual(await historyOf("in_progress", 14, [started]), [
      [`project_started:${project._id}`, started.at.toISOString()],
    ]);
  });

  void it("says a paused project started only when it did", async () => {
    assert.deepStrictEqual(await historyOf("on_hold", -7, []), []);
    assert.strictEqual((await historyOf("on_hold", -7, [started])).length, 1);
  });
});
