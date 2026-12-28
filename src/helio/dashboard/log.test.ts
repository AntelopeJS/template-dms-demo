import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { storeRows } from "../shared/stored-rows.test-helper";
import { type Activity, ActivityModel } from "./database";
import { logActivity } from "./log";

afterEach(() => mock.restoreAll());

void describe("logActivity", () => {
  void it("stores every entry of one call as its own row, in order", async () => {
    const logged: Activity[] = [];
    mock.method(realtime, "PublishMessage", async () => undefined);
    storeRows(ActivityModel, logged);
    const subjects = Array.from({ length: 2500 }, (_, at) => `T-${at}`);
    await logActivity(
      "default",
      ...subjects.map((subject) => ({
        type: "ticket_resolved" as const,
        actor: "member",
        subject,
        record: { kind: "ticket" as const, id: subject },
      })),
    );
    assert.deepStrictEqual(
      logged.map((row) => row.subject),
      subjects,
    );
    assert.strictEqual(new Set(logged.map((row) => row._id)).size, 2500);
  });
});
