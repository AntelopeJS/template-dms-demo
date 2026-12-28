import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { Activity, ActivityModel } from "../dashboard/database";
import { Invoice, InvoiceModel, type InvoiceStatus } from "../finance/database";
import { helioNow } from "../shared/clock";
import { storeRows } from "../shared/stored-rows.test-helper";
import { Customer } from "../crm/database";
import { countActivity, projectActivity } from "./detail-activity";
import {
  addressLine,
  invoiceTotals,
  loadInvoices,
  type ProjectBundle,
} from "./detail-data";
import { customerContact, invoicingMeter, projectFacts } from "./detail-facts";
import { Project, type ProjectStatus } from "./database";
import { TeamMember } from "../team/database";

const TENANT = "default";

const project = Object.assign(new Project(), {
  _id: "proj-001",
  code: "CH-0101",
  status: "done",
  budget: 30_000,
  leadTechnician: "team-05",
  plannedStart: new Date("2026-05-04"),
  plannedEnd: new Date("2026-05-06"),
});

const invoiceOf = (_id: string, status: InvoiceStatus, amountExcl: number) =>
  Object.assign(new Invoice(), {
    _id,
    project: project._id,
    number: _id,
    status,
    isArchived: false,
    issuedAt: new Date("2026-05-10"),
    dueAt: new Date("2026-06-10"),
    amountExcl,
    total: amountExcl * 1.21,
    amountDue: status === "paid" ? 0 : amountExcl * 1.21,
  });

const bundleOf = (changes: Partial<ProjectBundle>): ProjectBundle => ({
  access: { customers: true, quotes: true, invoices: true, team: true },
  project,
  tasks: [],
  invoices: [],
  team: new Map(),
  ...changes,
});

afterEach(() => mock.restoreAll());

void describe("the address of a site", () => {
  void it("leads the crew to the box", () => {
    const address = {
      streetName: "Rue des Écoles",
      houseNumber: "10",
      boxNumber: "11",
      postalCode: "4400",
      city: "Flémalle",
      countryCode: "BE",
    };
    assert.strictEqual(
      addressLine(Object.assign(new Project(), { address })),
      "Rue des Écoles 10 bte 11, 4400 Flémalle",
    );
  });
});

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

void describe("the lead technician of a project page", () => {
  void it("shows the phone only to a caller who may list the team", () => {
    const lead = Object.assign(new TeamMember(), {
      _id: "team-05",
      name: "Jan Peeters",
      phone: "+32 470 00 00 05",
    });
    const leadFor = (mayListTeam: boolean) => {
      const { access, ...bundle } = bundleOf({
        team: new Map([[lead._id, lead]]),
      });
      const fact = projectFacts({
        ...bundle,
        access: { ...access, team: mayListTeam },
      }).find(({ id }) => id === "lead");
      return [fact?.value, fact?.detail];
    };
    assert.deepStrictEqual(leadFor(true), [lead.name, lead.phone]);
    assert.deepStrictEqual(leadFor(false), [lead.name, undefined]);
  });
});

void describe("the invoiced figures of a project page", () => {
  void it("count an archived invoice, and neither a draft nor a cancelled one", async () => {
    const archived = Object.assign(invoiceOf("inv-1", "paid", 10_000), {
      isArchived: true,
    });
    storeRows(InvoiceModel, [
      archived,
      invoiceOf("inv-2", "sent", 4000),
      invoiceOf("inv-3", "draft", 2000),
      invoiceOf("inv-4", "cancelled", 1000),
    ]);
    const invoices = await loadInvoices(TENANT, project._id);
    assert.deepStrictEqual(invoiceTotals(invoices), {
      invoiced: 16_940,
      paid: 12_100,
      due: 4840,
      overdue: 0,
    });
    assert.strictEqual(invoicingMeter(bundleOf({ invoices })).value, 14_000);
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
    const bundle = bundleOf({ project: moved });
    const { items } = await projectActivity(TENANT, bundle);
    assert.strictEqual(await countActivity(TENANT, bundle), items.length);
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
