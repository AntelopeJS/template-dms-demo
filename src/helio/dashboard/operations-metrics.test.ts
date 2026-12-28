import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import {
  Project,
  ProjectModel,
  type ProjectStatus,
} from "../projects/database";
import { storeRows } from "../shared/stored-rows.test-helper";
import { installations } from "./operations-metrics";

const START = new Date("2026-06-08T08:00:00Z");
const WEEK = {
  from: Date.parse("2026-06-08T00:00:00Z"),
  to: Date.parse("2026-06-15T00:00:00Z"),
};

afterEach(() => mock.restoreAll());

void describe("the installations card of the dashboard", () => {
  void it("leaves out a worksite still waiting after its planned start", async () => {
    const statuses: ProjectStatus[] = [
      "planned",
      "scheduled",
      "on_hold",
      "in_progress",
      "done",
    ];
    storeRows(
      ProjectModel,
      statuses.map((status) =>
        Object.assign(new Project(), {
          _id: status,
          type: "battery" as const,
          status,
          plannedStart: START,
        }),
      ),
    );
    const { value } = await installations("default", { range: WEEK }, "en");
    assert.strictEqual(value, 2);
  });
});
