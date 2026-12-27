import assert from "node:assert";
import { describe, it } from "node:test";
import { readBody } from "./body-defaults";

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
});
