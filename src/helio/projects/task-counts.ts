import { GetModel } from "@antelopejs/interface-database-decorators";
import { batchPerTick } from "../shared/batch-per-tick";
import { ProjectTaskModel } from "./database";

/** The task counts of a project. */
export interface ProjectTaskTally {
  done: number;
  total: number;
}

/** The task counts of the listed projects that have tasks, by project id. */
const readTallies = batchPerTick(
  async (tenantId: string, projectIds: string[]) => {
    const tasks = await GetModel(ProjectTaskModel, tenantId).getBy(
      "project",
      ...new Set(projectIds),
    );
    const byProject = new Map<string, ProjectTaskTally>();
    for (const task of tasks) {
      const tally = byProject.get(task.project) ?? { done: 0, total: 0 };
      tally.total += 1;
      if (task.status === "done") tally.done += 1;
      byProject.set(task.project, tally);
    }
    return byProject;
  },
);

/**
 * One tally per listed row, shared by the getters that need it: the row object
 * a list hands to the getters is the key.
 */
const tallies = new WeakMap<object, Promise<ProjectTaskTally>>();

/** How many tasks a project has, and how many are done. */
export function projectTaskCounts(
  tenantId: string,
  row: {
    _id: string;
  },
): Promise<ProjectTaskTally> {
  let tally = tallies.get(row);
  if (!tally) {
    tally = readTallies(tenantId, row._id).then(
      (byProject) => byProject.get(row._id) ?? { done: 0, total: 0 },
    );
    tallies.set(row, tally);
  }
  return tally;
}
