import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import * as mailing from "@antelopejs/interface-dms-mailing";
import { Customer, CustomerModel } from "../../crm/database";
import { InvoiceModel } from "../../finance/database";
import { Project, ProjectModel } from "../../projects/database";
import { QuoteModel } from "../../sales/database";
import { TicketModel } from "../../service/database";
import { HelioSettingsModel } from "../../settings/database";
import { storeRows } from "../../shared/stored-rows.test-helper";
import { TeamMemberModel } from "../../team/database";
import { importMailHistory } from "./history";

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

void describe("the imported confirmation of an installation", () => {
  void it("left at 14:00 by the office's clock, whatever zone the server runs in", async () => {
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2026-06-20T09:00:00Z"),
    });
    storeRows(CustomerModel, [Object.assign(new Customer(), { _id: "c1" })]);
    storeRows(ProjectModel, [
      Object.assign(new Project(), {
        _id: "p1",
        customer: "c1",
        status: "scheduled",
        plannedStart: new Date("2026-06-24T06:00:00Z"),
        plannedEnd: new Date("2026-06-25T15:00:00Z"),
      }),
    ]);
    for (const model of [QuoteModel, InvoiceModel, TicketModel])
      mock.method(model.prototype, "getAll", async () => []);
    storeRows(TeamMemberModel, []);
    storeRows(HelioSettingsModel, []);
    mock.method(mailing, "ImportSends", async () => ({}));
    mock.method(mailing, "RecordEmailEvent", async () => true);

    const { confirmedProjects } = await importMailHistory("default");

    assert.deepStrictEqual(confirmedProjects, [
      { projectId: "p1", sentAt: new Date("2026-06-15T12:00:00Z") },
    ]);
  });
});
