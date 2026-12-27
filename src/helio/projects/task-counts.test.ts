import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { storeRows } from "../shared/stored-rows.test-helper";
import { ProjectTask, ProjectTaskModel } from "./database";
import { projectTaskCounts } from "./task-counts";

const taskOf = (
  _id: string,
  project: string,
  status: ProjectTask["status"],
): ProjectTask => Object.assign(new ProjectTask(), { _id, project, status });

afterEach(() => mock.restoreAll());

void describe("the task counts of a listed page", () => {
  void it("give each project its own tasks, in one read of the tasks", async () => {
    storeRows(ProjectTaskModel, [
      taskOf("t1", "north", "done"),
      taskOf("t2", "north", "todo"),
      taskOf("t3", "north", "done"),
      taskOf("t4", "south", "doing"),
      taskOf("t5", "unlisted", "done"),
    ]);
    const read = mock.method(ProjectTaskModel.prototype, "getBy").mock;
    const counts = await Promise.all(
      ["north", "south", "empty"].map((_id) =>
        projectTaskCounts("default", { _id }),
      ),
    );
    assert.deepStrictEqual(counts, [
      { done: 2, total: 3 },
      { done: 0, total: 1 },
      { done: 0, total: 0 },
    ]);
    assert.strictEqual(read.callCount(), 1);
  });
});
