import assert from "node:assert";
import { describe, it } from "node:test";
import { localTime, startOfLocalDay } from "../../shared/office-time";
import { CAMPAIGNS } from "./audience";
import { historyImports } from "./history";

const NOW = Date.parse("2026-12-27T10:00:00Z");

/** Each campaign the visits of the history name, with the time of its first visit. */
function firstVisits(): Map<string, number> {
  const first = new Map<string, number>();
  for (const { sessions } of historyImports(NOW))
    for (const { events } of sessions)
      for (const { url, at } of events) {
        const campaign = url && new URL(url).searchParams.get("utm_campaign");
        if (!campaign) continue;
        const time = new Date(at).getTime();
        first.set(campaign, Math.min(first.get(campaign) ?? time, time));
      }
  return first;
}

void describe("historyImports", () => {
  void it("brings nobody from a newsletter before it is sent", () => {
    const first = firstVisits();
    for (const { day, campaign } of CAMPAIGNS.newsletters) {
      const visit = first.get(campaign);
      assert.ok(visit && visit >= startOfLocalDay(NOW, -day), campaign);
    }
  });

  void it("names no campaign after a month or a year, as its dates follow the install", () => {
    const names = [...firstVisits().keys()].join(" ");
    assert.doesNotMatch(
      names,
      /janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|20\d\d/,
    );
  });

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
