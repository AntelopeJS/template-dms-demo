import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { JourneyAbort, JourneyContext, sleep } from "./harness.mts";
import type { Run } from "./run.mts";

function fakeRun(dir: string): Run {
  return {
    dir,
    manifestUrl: "file:///unused",
    postgresContainer: "unused",
  };
}

void test("sleep resolves to undefined", async () => {
  assert.equal(await sleep(1), undefined);
});

void test("JourneyContext.prepared builds once, reuses the cached copy, and does not cache after a critical abort", async () => {
  const dir = mkdtempSync(join(tmpdir(), "harness-test-"));
  try {
    const run = fakeRun(dir);
    let builds = 0;

    const first = new JourneyContext(run, undefined, "unit", "first");
    const firstFolder = await first.prepared(async (folder) => {
      builds += 1;
      writeFileSync(join(folder, "marker.txt"), "built");
    });
    assert.equal(builds, 1);
    assert.equal(existsSync(join(firstFolder, "marker.txt")), true);

    const second = new JourneyContext(run, undefined, "unit", "second");
    const secondFolder = await second.prepared(async () => {
      builds += 1;
    });
    assert.equal(builds, 1);
    assert.equal(existsSync(join(secondFolder, "marker.txt")), true);

    const failingRun = fakeRun(join(dir, "failing"));
    const third = new JourneyContext(failingRun, undefined, "unit", "third");
    await assert.rejects(
      third.prepared(async () => {
        third.expect("boom", [{ name: "bad", pass: false, detail: "failed" }], {
          critical: true,
        });
      }),
      JourneyAbort,
    );
    assert.equal(failingRun.prepared, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
