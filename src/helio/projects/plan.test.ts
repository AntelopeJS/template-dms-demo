import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { DAY_MS, renewSeed } from "../shared/seed";
import { projectPlans } from "./plan";

afterEach(() => mock.timers.reset());

void describe("the crews of the seeded projects", () => {
  void it("are never on two sites the same day, whenever the demo is installed", () => {
    const first = Date.parse("2027-01-04T10:00:00Z");
    mock.timers.enable({ apis: ["Date"], now: first });
    for (let week = 0; week < 52; week += 1) {
      mock.timers.setTime(first + week * 7 * DAY_MS);
      renewSeed();
      const sites = projectPlans().filter(({ status }) => status !== "on_hold");
      const clashes = sites.flatMap((site, at) =>
        sites
          .slice(at + 1)
          .filter(
            (other) =>
              site.start <= other.end &&
              other.start <= site.end &&
              [site.leadTechnician, ...site.crew].some((id) =>
                [other.leadTechnician, ...other.crew].includes(id),
              ),
          ),
      );
      assert.deepStrictEqual(clashes, []);
    }
  });
});
