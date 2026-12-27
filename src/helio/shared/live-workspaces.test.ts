import assert from "node:assert";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import {
  forgetWorkspace,
  liveWorkspaces,
  touchWorkspace,
} from "./live-workspaces";

const MINUTE_MS = 60_000;

void describe("liveWorkspaces", () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ["Date"], now: 0 });
    touchWorkspace(DEFAULT_TENANT_ID);
  });

  afterEach(() => {
    mock.timers.reset();
  });

  void it("serves at most 20 workspaces beside the publisher's, the last used, however many are open", () => {
    for (let index = 0; index < 500; index++) touchWorkspace(`tenant-${index}`);
    touchWorkspace("tenant-480");
    touchWorkspace("tenant-new");
    const live = liveWorkspaces();
    assert.strictEqual(live.length, 21);
    assert.strictEqual(live[0], DEFAULT_TENANT_ID);
    assert.ok(live.includes("tenant-480") && live.includes("tenant-new"));
    assert.ok(!live.includes("tenant-481"));
  });

  void it("stops serving a workspace ten minutes after its last use, the publisher's too, and a deleted one at once", () => {
    mock.timers.tick(60 * MINUTE_MS);
    touchWorkspace("left");
    touchWorkspace("deleted");
    forgetWorkspace("deleted");
    assert.deepStrictEqual(liveWorkspaces(), ["left"]);
    touchWorkspace(DEFAULT_TENANT_ID);
    assert.deepStrictEqual(liveWorkspaces(), [DEFAULT_TENANT_ID, "left"]);
    mock.timers.tick(11 * MINUTE_MS);
    assert.deepStrictEqual(liveWorkspaces(), []);
  });
});
