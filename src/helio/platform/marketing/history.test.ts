import assert from "node:assert";
import { describe, it } from "node:test";
import { localTime } from "../../shared/office-time";
import { historyImports } from "./history";

void describe("historyImports", () => {
  void it("brings no visitor in the dead of the night of Brussels, in summer or in winter", () => {
    for (const now of ["2026-08-15T15:00:00Z", "2026-12-27T15:00:00Z"]) {
      const starts = historyImports(Date.parse(now)).flatMap(({ sessions }) =>
        sessions.map(
          ({ events: [visit] }) =>
            localTime(new Date(visit?.at ?? Number.NaN).getTime()).hour,
        ),
      );
      assert.ok(starts.length > 5000);
      assert.deepStrictEqual(
        starts.filter((hour) => hour >= 2 && hour <= 5),
        [],
      );
    }
  });
});
