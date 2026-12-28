import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { Invoice, InvoiceModel, type InvoiceStatus } from "../finance/database";
import { guardNew } from "../shared/new-guard.test-helper";
import { storeRows } from "../shared/stored-rows.test-helper";
import {
  Project,
  ProjectModel,
  ProjectTask,
  ProjectTaskModel,
} from "./database";
import "./list-page";
import { projectController } from "./project-controller";
import {
  assertClosable,
  assertEndAfterStart,
  assertNotInvoiced,
  assertPlanned,
  assertUniqueCode,
  deleteTasksOfDeleted,
} from "./project-rules";

const TENANT = "default";
const projectOf = (_id: string, code: string) =>
  Object.assign(new Project(), { _id, code });

afterEach(() => mock.restoreAll());

void describe("the code of a project", () => {
  void it("is taken whatever its case and the spaces around it", async () => {
    storeRows(ProjectModel, [
      projectOf("p1", "CH-0101"),
      projectOf("p2", "REV-1 "),
    ]);
    for (const code of ["ch-0101", " CH-0101", "REV-1"])
      await assert.rejects(assertUniqueCode(TENANT, code), { status: 400 });
    await assert.doesNotReject(assertUniqueCode(TENANT, "ch-0101", "p1"));
    await assert.doesNotReject(assertUniqueCode(TENANT, "CH-01010"));
  });

  void it("may be left empty by a new project and not by an edit", async () => {
    storeRows(ProjectModel, []);
    await assert.doesNotReject(assertUniqueCode(TENANT, " "));
    await assert.rejects(assertUniqueCode(TENANT, " ", "p1"), { status: 400 });
  });
});

void describe("an imported project", () => {
  void it("takes the next code when its row has none", async () => {
    storeRows(ProjectModel, [projectOf("p1", "CH-0101")]);
    const day = new Date("2026-12-28");
    const { code } = await guardNew(
      projectController,
      Object.assign(projectOf("p2", ""), {
        plannedStart: day,
        plannedEnd: day,
      }),
    );
    assert.strictEqual(code, "CH-0102");
  });
});

void describe("the dates and the closing of a project", () => {
  void it("refuses a project without a start or an end", () => {
    const day = "2026-12-28";
    assert.throws(() => assertPlanned(null, day), { status: 400 });
    assert.throws(() => assertPlanned(day, null), { status: 400 });
    assert.doesNotThrow(() => assertPlanned(day, day));
  });

  void it("refuses an end the day before the start, on a server west of the office too", () => {
    const { TZ } = process.env;
    process.env.TZ = "America/New_York";
    try {
      const start = new Date("2026-10-20T00:00:00Z");
      assert.throws(() => assertEndAfterStart(start, "2026-10-19"), {
        status: 400,
      });
      assert.doesNotThrow(() => assertEndAfterStart(start, "2026-10-20"));
    } finally {
      if (TZ === undefined) delete process.env.TZ;
      else process.env.TZ = TZ;
    }
  });

  void it("closes a project under way or paused only", () => {
    for (const status of ["in_progress", "inspection", "on_hold"])
      assert.doesNotThrow(() => assertClosable(status));
    for (const status of ["planned", "scheduled", "done"])
      assert.throws(() => assertClosable(status), { status: 409 });
  });
});

void describe("the deletion of projects", () => {
  void it("takes the tasks of those really deleted along", async () => {
    storeRows(ProjectModel, [projectOf("refused", "CH-1")]);
    const tasks = ["refused", "gone", "gone", "other"].map((project, index) =>
      Object.assign(new ProjectTask(), { _id: `t${index}`, project }),
    );
    storeRows(ProjectTaskModel, tasks);
    await deleteTasksOfDeleted(TENANT, ["refused", "gone"]);
    assert.deepStrictEqual(
      tasks.map(({ project }) => project),
      ["refused", "other"],
    );
  });

  void it("is refused once an invoice was issued", async () => {
    const invoiceOf = (project: string, status: InvoiceStatus) =>
      Object.assign(new Invoice(), { _id: `i-${project}`, project, status });
    storeRows(InvoiceModel, [
      invoiceOf("p1", "draft"),
      invoiceOf("p2", "cancelled"),
    ]);
    await assert.doesNotReject(assertNotInvoiced(TENANT, ["p1", "p3"]));
    await assert.rejects(assertNotInvoiced(TENANT, ["p1", "p2"]), {
      status: 409,
    });
  });
});
