import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { storeRows } from "../../shared/stored-rows.test-helper";
import {
  type MailNotice,
  MailNoticeModel,
  noticedRecords,
  recordNotice,
} from "./notices";

const TENANT = "default";

afterEach(() => mock.restoreAll());

void describe("installation mail notices", () => {
  void it("records a notice once with its installation prefix and lists noticed records", async () => {
    const rows: MailNotice[] = [];
    storeRows(MailNoticeModel, rows);
    const at = new Date("2026-06-15T09:00:00Z");

    await recordNotice(TENANT, "proj-001", at);
    await recordNotice(TENANT, "proj-001", at);
    await recordNotice(TENANT, "proj-002", at);

    assert.strictEqual(rows.length, 2);
    assert.deepStrictEqual(
      rows.map(({ _id, kind, recordId }) => ({ _id, kind, recordId })),
      [
        {
          _id: "installation:proj-001",
          kind: "installation",
          recordId: "proj-001",
        },
        {
          _id: "installation:proj-002",
          kind: "installation",
          recordId: "proj-002",
        },
      ],
    );
    assert.deepStrictEqual([...(await noticedRecords(TENANT))].sort(), [
      "proj-001",
      "proj-002",
    ]);
  });
});
