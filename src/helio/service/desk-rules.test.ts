import assert from "node:assert";
import { describe, it } from "node:test";
import { teamIdsByRole } from "../shared/roster";
import { createRng } from "../shared/seed";
import { assigneeFor } from "./desk-rules";

const CUSTOMER = "cust-001";
const DRAWS = Array.from({ length: 50 }, (_, seed) => createRng(seed));

void describe("who a live desk hands a ticket to", () => {
  const [technician = "", ...otherTechnicians] = teamIdsByRole("technician");
  const present = new Map([[technician, 12]]);

  void it("picks among the members the team still has, however loaded", () => {
    assert.ok(otherTechnicians.length > 0);
    for (const rng of DRAWS)
      assert.strictEqual(
        assigneeFor(rng, "no_production", CUSTOMER, present),
        technician,
      );
  });

  void it("picks nobody once the office is empty", () => {
    for (const rng of DRAWS)
      assert.strictEqual(
        assigneeFor(rng, "billing", CUSTOMER, present),
        undefined,
      );
  });
});
