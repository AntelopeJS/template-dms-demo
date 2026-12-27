import assert from "node:assert";
import { describe, it } from "node:test";
import { setImmediate as yieldToEventLoop } from "node:timers/promises";
import { batchPerTick } from "./batch-per-tick";

void describe("batchPerTick", () => {
  void it("reads once per tenant for the keys of one tick, never mixing two tenants", async () => {
    const reads: string[] = [];
    const ask = batchPerTick((tenantId: string, keys: string[]) => {
      const read = `${tenantId}:${keys.join("+")}`;
      reads.push(read);
      return Promise.resolve(read);
    });
    const answers = await Promise.all([
      ask("north", "a"),
      ask("south", "b"),
      ask("north", "c"),
      ask("south", "d"),
    ]);
    assert.deepStrictEqual(reads, ["north:a+c", "south:b+d"]);
    assert.deepStrictEqual(answers, [
      "north:a+c",
      "south:b+d",
      "north:a+c",
      "south:b+d",
    ]);
  });

  void it("reads again for a later ask, whether the earlier read is still running or answered", async () => {
    const reads: string[][] = [];
    const release: (() => void)[] = [];
    const ask = batchPerTick((_tenantId: string, keys: string[]) => {
      reads.push(keys);
      return new Promise<number>((resolve) => {
        const answer = reads.length;
        release.push(() => resolve(answer));
      });
    });
    const first = ask("north", "a");
    await yieldToEventLoop();
    const whileRunning = ask("north", "a");
    await yieldToEventLoop();
    for (const resolve of release) resolve();
    assert.deepStrictEqual(await Promise.all([first, whileRunning]), [1, 2]);

    const afterAnswer = ask("north", "a");
    await yieldToEventLoop();
    for (const resolve of release) resolve();
    assert.strictEqual(await afterAnswer, 3);
    assert.deepStrictEqual(reads, [["a"], ["a"], ["a"]]);
  });

  void it("rejects every caller of a read that throws, and reads again for the next ask", async () => {
    let reads = 0;
    const ask = batchPerTick((_tenantId: string, keys: string[]) => {
      reads += 1;
      if (reads === 1) throw new Error("database down");
      return Promise.resolve(keys);
    });
    const failed = await Promise.allSettled([
      ask("north", "a"),
      ask("north", "b"),
    ]);
    assert.deepStrictEqual(
      failed.map(({ status }) => status),
      ["rejected", "rejected"],
    );
    assert.deepStrictEqual(await ask("north", "c"), ["c"]);
    assert.strictEqual(reads, 2);
  });
});
