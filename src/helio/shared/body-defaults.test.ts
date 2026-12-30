import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { ProjectModel } from "../projects/database";
import {
  assertQuoteOfCustomer,
  fillProjectCode,
} from "../projects/project-rules";
import { Quote, QuoteModel } from "../sales/database";
import { isBlank, readBody } from "./body-defaults";
import { storeRows } from "./stored-rows.test-helper";

afterEach(() => mock.restoreAll());

void describe("readBody", () => {
  void it("reads a JSON object, and nothing from any other body", () => {
    assert.deepStrictEqual(readBody('{"name":"Hélène","tags":[1,null]}'), {
      name: "Hélène",
      tags: [1, null],
    });
    assert.deepStrictEqual(readBody(Buffer.from('{"name":"é"}')), {
      name: "é",
    });
    for (const body of ["", "{bad", "[1]", "null", '"text"'])
      assert.strictEqual(readBody(body), undefined);
  });

  void it("recognises empty values in isBlank and project rules", async () => {
    for (const empty of [undefined, null, ""])
      assert.strictEqual(isBlank(empty), true);
    for (const value of [0, false, "x"])
      assert.strictEqual(isBlank(value), false);
    storeRows(ProjectModel, []);
    storeRows(QuoteModel, [
      Object.assign(new Quote(), { _id: "q1", customer: "c-other" }),
    ]);
    const body = { code: "   " };
    await fillProjectCode("default", body);
    assert.strictEqual(body.code, "CH-0001");
    await assert.doesNotReject(assertQuoteOfCustomer("default", "c1", "   "));
    await assert.rejects(assertQuoteOfCustomer("default", "c1", "q1"), {
      status: 400,
    });
  });
});
