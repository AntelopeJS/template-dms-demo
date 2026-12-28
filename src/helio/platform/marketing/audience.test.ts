import assert from "node:assert";
import { describe, it } from "node:test";
import { startOfLocalDay } from "../../shared/office-time";
import { CAMPAIGNS } from "./audience";
import { historyImports } from "./history";

const NOW = Date.parse("2026-12-27T10:00:00Z");

void describe("the visits from the energy fair", () => {
  void it("start with the fair, whose code nobody can scan before", () => {
    const visits = historyImports(NOW)
      .flatMap(({ sessions }) => sessions.flatMap(({ events }) => events))
      .filter(({ url }) => url?.includes("utm_source=salon-energie-namur"))
      .map(({ at }) => new Date(at).getTime());
    assert.notStrictEqual(visits.length, 0);
    const opening = startOfLocalDay(NOW, -CAMPAIGNS.fair.start);
    assert.deepStrictEqual(
      visits.filter((at) => at < opening),
      [],
    );
  });
});
