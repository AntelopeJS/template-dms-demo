import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { daysFromNow } from "./seed";

afterEach(() => mock.timers.reset());

void describe("daysFromNow", () => {
  void it("counts the days and the hour of the office, clock changes included", () => {
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2026-03-28T22:30:00Z"),
    });
    assert.deepStrictEqual(
      [0, 1, 2].map((days) => daysFromNow(days, 10).toISOString()),
      [
        "2026-03-28T09:00:00.000Z",
        "2026-03-29T08:00:00.000Z",
        "2026-03-30T08:00:00.000Z",
      ],
    );
  });
});
