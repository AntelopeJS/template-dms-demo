import { execFileSync } from "node:child_process";
import { describe, test } from "node:test";

import { JourneyAbort, JourneyContext, type Journey } from "./harness.mts";
import { DATABASE } from "./project.mts";
import { currentRun, postgresUrl, type Run } from "./run.mts";
import { inShard, parseShard } from "./shards.mts";

const JOURNEY_TIMEOUT_MS = 2_400_000;
const shard = parseShard(process.env.ANTELOPEJS_CI_SHARD);
function psql(run: Run, args: string[]): string {
  return execFileSync(
    "docker",
    [
      "exec",
      run.postgresContainer,
      "psql",
      "-U",
      "postgres",
      "-X",
      "-Atq",
      ...args,
    ],
    { encoding: "utf8" },
  );
}

/** Drops every database a journey made and recreates the default one, which `@antelopejs/postgres` does not create. */
function resetDatabases(run: Run): void {
  const names = psql(run, [
    "-c",
    "select datname from pg_database where datname not in ('postgres', 'template0', 'template1')",
  ])
    .split("\n")
    .filter((name) => name !== "");
  for (const name of names)
    psql(run, ["-c", `drop database "${name}" with (force)`]);
  psql(run, ["-c", `create database "${DATABASE}"`]);
}

async function runJourney(feature: string, id: string, journey: Journey) {
  const run = currentRun();
  const server = journey.withoutDatabase ? undefined : await postgresUrl();
  if (server !== undefined) resetDatabases(run);
  const context = new JourneyContext(run, server, feature, id);
  try {
    await journey.run(context);
  } catch (error) {
    if (!(error instanceof JourneyAbort)) throw error;
  } finally {
    await context.cleanup();
  }
  return context.failed();
}

/** Registers each journey as the test `<feature> › <id>`. */
export function journeyTests(
  feature: string,
  journeys: Record<string, Journey>,
): void {
  void describe(feature, () => {
    for (const [id, journey] of Object.entries(journeys)) {
      if (!inShard(`${feature} › ${id}`, shard)) continue;
      void test(id, { timeout: JOURNEY_TIMEOUT_MS }, async () => {
        const failed = await runJourney(feature, id, journey);
        const report = failed.map((failure) => failure.line).join("\n");
        if (report !== "") throw new Error(`${journey.title}\n${report}`);
      });
    }
  });
}
