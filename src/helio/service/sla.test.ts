import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { HelioSettings, HelioSettingsModel } from "../settings/database";
import { buildDefaultSettings } from "../settings/defaults";
import { storeRows } from "../shared/stored-rows.test-helper";
import { readServiceLevels, type ServiceLevels, slaDueAt } from "./sla";

const HOUR_MS = 60 * 60 * 1000;

const LEVELS: ServiceLevels = {
  hours: { urgent: 4, high: 24, normal: 72, low: 120 },
  closure: {
    range: {
      start: new Date("2026-12-24T00:00:00Z"),
      end: new Date("2027-01-02T00:00:00Z"),
    },
    workdayStart: 7.5 * HOUR_MS,
  },
};

const dueAt = (createdAt: string) =>
  slaDueAt(LEVELS, "urgent", new Date(createdAt)).toISOString();

void describe("the deadline of a ticket opened during the winter closure", () => {
  const { TZ } = process.env;

  for (const zone of ["UTC", "Europe/Brussels", "America/New_York"])
    void it(`counts from the reopening morning in Brussels on a server in ${zone}`, () => {
      process.env.TZ = zone;
      try {
        assert.strictEqual(
          dueAt("2026-12-27T10:00:00Z"),
          "2027-01-03T10:30:00.000Z",
        );
        assert.strictEqual(
          dueAt("2026-12-23T22:59:00Z"),
          "2026-12-24T02:59:00.000Z",
        );
        assert.strictEqual(
          dueAt("2026-12-23T23:30:00Z"),
          "2027-01-03T10:30:00.000Z",
        );
      } finally {
        if (TZ === undefined) delete process.env.TZ;
        else process.env.TZ = TZ;
      }
    });

  afterEach(() => mock.restoreAll());

  void it("reads service levels and closure from stored workspace settings", async () => {
    const settings = Object.assign(
      new HelioSettings(),
      buildDefaultSettings("default"),
      { slaUrgentHours: 2, workdayStart: 8 * HOUR_MS },
    );
    storeRows(HelioSettingsModel, [settings]);
    const levels = await readServiceLevels("default");
    assert.strictEqual(levels.hours.urgent, 2);
    assert.strictEqual(levels.closure.workdayStart, 8 * HOUR_MS);
    assert.deepStrictEqual(levels.closure.range, settings.winterClosure);
  });
});
