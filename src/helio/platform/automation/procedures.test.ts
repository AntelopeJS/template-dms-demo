import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import * as automation from "@antelopejs/interface-dms-automation";
import { startHelioAutomation } from ".";
import { HELIO_PROCEDURES } from "./procedures";

afterEach(() => mock.restoreAll());

void describe("the procedures shipped as code", () => {
  void it("are all declared, even when the module refuses one", async () => {
    mock.method(automation, "ListActionTypes", async () =>
      HELIO_PROCEDURES.flatMap(({ graph }) =>
        graph.nodes.map(({ typeId }) => ({ id: typeId })),
      ),
    );
    const asked: string[] = [];
    mock.method(
      automation,
      "DeclareProcedure",
      async (declaration: { id: string }) => {
        asked.push(declaration.id);
        if (declaration.id === "helio.monitoring-alert-ticket")
          throw new Error("another procedure listens on this webhook");
        return { id: declaration.id, status: "kept", issues: [] };
      },
    );
    startHelioAutomation();
    for (let turn = 0; turn < 50; turn++) await nextTurn();
    assert.deepStrictEqual(
      asked,
      HELIO_PROCEDURES.map(({ id }) => id),
    );
  });
});
