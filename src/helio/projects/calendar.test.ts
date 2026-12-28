import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "node:test";

const CALENDAR = join(__dirname, "calendar.js");

/** The days of the month `dayAt` answers for today and the two days after, on a Brussels server at `now`. */
const daysFrom = (now: string): string =>
  execFileSync(
    process.execPath,
    [
      "-e",
      `const { dayAt } = require(${JSON.stringify(CALENDAR)}); console.log([0, 1, 2].map((offset) => dayAt(offset).getDate()).join(" "))`,
    ],
    {
      env: { ...process.env, TZ: "Europe/Brussels", HELIO_NOW: now },
      encoding: "utf8",
    },
  ).trim();

void describe("the days of the seeded calendar", () => {
  void it("skip none and repeat none when the clocks change", () => {
    assert.strictEqual(daysFrom("2026-03-28T22:30:00Z"), "28 29 30");
    assert.strictEqual(daysFrom("2026-10-24T22:30:00Z"), "25 26 27");
  });
});
