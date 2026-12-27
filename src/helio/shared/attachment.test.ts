import assert from "node:assert";
import { validateHeaderValue } from "node:http";
import { describe, it } from "node:test";
import { attachment } from "./attachment";

void describe("attachment", () => {
  void it("writes a valid header for any number typed by hand", () => {
    for (const name of ["FAC€1.html", 'F"1\\.pdf', "F\n1.pdf"])
      assert.doesNotThrow(() =>
        validateHeaderValue("Content-Disposition", attachment(name)),
      );
    assert.strictEqual(
      attachment("F-2026-0001.pdf"),
      'attachment; filename="F-2026-0001.pdf"',
    );
    assert.strictEqual(attachment('F"1.pdf'), 'attachment; filename="F_1.pdf"');
  });
});
