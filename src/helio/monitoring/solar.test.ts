import assert from "node:assert";
import { describe, it } from "node:test";
import { DAY_MS } from "../shared/seed";
import { irradiance } from "./solar";

const MINUTE_MS = 60 * 1000;

void describe("the sun over the year", () => {
  void it("shines longest around 21 June", () => {
    const litMinutes = (day: number) =>
      Array.from({ length: DAY_MS / MINUTE_MS }, (_, minute) =>
        irradiance(day + minute * MINUTE_MS),
      ).filter((output) => output > 0).length;
    const days = Array.from({ length: 60 }, (_, at) => {
      const day = Date.UTC(2026, 4, 20 + at);
      return { day, lit: litMinutes(day) };
    });
    const longest = Math.max(...days.map(({ lit }) => lit));
    const peak = days.filter(({ lit }) => lit === longest);
    const middle = peak[Math.floor(peak.length / 2)]?.day ?? 0;
    assert.ok(Math.abs(middle - Date.UTC(2026, 5, 21)) <= 2 * DAY_MS);
  });
});
