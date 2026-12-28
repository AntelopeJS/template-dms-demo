import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "node:test";

const PROCEDURES = join(__dirname, "procedures.js");
const SECRET = "a-monitoring-secret-of-32-chars!";

/** The monitoring procedure a start with this secret declares: whether it is on, and the secret its webhook asks for. */
function declaredWith(secret: string | undefined): string {
  const { HELIO_MONITORING_WEBHOOK_SECRET: _unset, ...env } = process.env;
  if (secret !== undefined) env.HELIO_MONITORING_WEBHOOK_SECRET = secret;
  const script = `const { HELIO_PROCEDURES } = require(${JSON.stringify(PROCEDURES)});
const { enabled, graph } = HELIO_PROCEDURES.find(({ id }) => id === "helio.monitoring-alert-ticket");
const { config } = graph.nodes.find(({ typeId }) => typeId === "webhook");
console.log(JSON.stringify([enabled, config.secret ?? null]));`;
  return execFileSync(process.execPath, ["-e", script], {
    env,
    encoding: "utf8",
  }).trim();
}

void describe("monitoring alert webhook", () => {
  void it("stays off while no secret protects it", () => {
    for (const secret of [undefined, "", "  "]) {
      assert.strictEqual(declaredWith(secret), "[false,null]");
    }
  });

  void it("asks the caller for the secret of the environment", () => {
    assert.strictEqual(declaredWith(SECRET), JSON.stringify([true, SECRET]));
  });
});
