import assert from "node:assert";
import { describe, it } from "node:test";
import { helioNow } from "../../shared/clock";
import { historyEvents } from "./history-events";

const ALWAYS = { openRate: 1, clickRate: 1 };

void describe("the events of an imported mail", () => {
  void it("stop at the time of the import, however late the mail was sent", () => {
    for (const secondsAgo of [30, 3 * 60 * 60, 26 * 60 * 60]) {
      const sentAt = new Date(helioNow() - secondsAgo * 1000);
      const types = new Set<string>();
      for (let id = 0; id < 5000; id++)
        for (const { type, at } of historyEvents(
          `mail-${id}`,
          "marie@example.com",
          sentAt,
          ALWAYS,
        )) {
          types.add(type);
          assert.ok(at.getTime() <= helioNow(), `${type} at ${String(at)}`);
        }
      assert.strictEqual(types.has("clicked"), secondsAgo > 60);
    }
  });
});
