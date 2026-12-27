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

/** A product defect a journey shows: the one check it fails, what that check observes, and the finding that explains it. */
export interface KnownFailure {
  check: string;
  detail: string;
  finding: string;
}

/**
 * Registers each journey as the test `<feature> › <id>`. A journey with a known failure passes only while exactly
 * that check fails with exactly that detail, so fixing the product, or breaking it further, fails the test.
 */
export function journeyTests(
  feature: string,
  journeys: Record<string, Journey>,
  knownFailures = new Map<string, KnownFailure>(),
): void {
  void describe(feature, () => {
    for (const [id, journey] of Object.entries(journeys)) {
      if (!inShard(`${feature} › ${id}`, shard)) continue;
      void test(id, { timeout: JOURNEY_TIMEOUT_MS }, async (t) => {
        const failed = await runJourney(feature, id, journey);
        const known = knownFailures.get(id);
        const report = failed.map((failure) => failure.line).join("\n");
        if (known === undefined) {
          if (report !== "") throw new Error(`${journey.title}\n${report}`);
          return;
        }
        t.diagnostic(`known failure: ${known.finding}`);
        const [only, ...others] = failed;
        if (
          only === undefined ||
          others.length > 0 ||
          only.name !== known.check ||
          only.detail !== known.detail
        )
          throw new Error(
            `${id} must fail only "${known.check}: ${known.detail}" (${known.finding}); it failed:\n${report || "nothing"}`,
          );
      });
    }
  });
}
