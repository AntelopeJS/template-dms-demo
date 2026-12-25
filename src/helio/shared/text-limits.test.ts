import assert from "node:assert";
import { describe, it } from "node:test";
import { DefaultDataTypes } from "@antelopejs/interface-dms/base/data-types/default-types";
import { limited } from "./text-limits";

const ADDRESS = {
  streetName: "Rue de l'Énergie",
  postalCode: "4040",
  city: "Herstal",
  countryCode: "BE",
};

void describe("limited", () => {
  void it("refuses a text one character too long and still checks its format", () => {
    const type = limited(new DefaultDataTypes.EmailType(), 10);
    const accepts = (value: string) =>
      type.getValidation().safeParse(value).success;
    assert.strictEqual(accepts("abcd@ef.be"), true);
    assert.strictEqual(accepts("abcde@ef.be"), false);
    assert.strictEqual(accepts("abcd.ef.be"), false);
  });

  void it("refuses an address with one part too long, under that part", () => {
    const type = limited(new DefaultDataTypes.AddressType(), 20);
    assert.strictEqual(type.getValidation().safeParse(ADDRESS).success, true);
    const long = { ...ADDRESS, city: "W".repeat(21) };
    assert.deepStrictEqual(
      type
        .getValidation()
        .safeParse(long)
        .error?.issues.map(({ code, path }) => ({ code, path })),
      [{ code: "too_big", path: ["city"] }],
    );
  });
});
