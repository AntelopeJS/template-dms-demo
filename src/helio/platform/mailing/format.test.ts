import assert from "node:assert";
import { describe, it } from "node:test";
import type { CustomerKind } from "../../crm/database";
import { customerLocale } from "./format";

const localeIn = (countrySubdivision: string, kind: CustomerKind) =>
  customerLocale({
    kind,
    address: {
      streetName: "Rue Haute",
      houseNumber: "1",
      postalCode: "1000",
      city: "Bruxelles",
      countryCode: "BE",
      countrySubdivision,
    },
  });

void describe("customerLocale", () => {
  void it("writes in English to the businesses of the Brussels region only", () => {
    assert.strictEqual(localeIn("Bruxelles-Capitale", "business"), "en");
    assert.strictEqual(localeIn("Brussels", "business"), "en");
    assert.strictEqual(localeIn("Bruxelles-Capitale", "residential"), "fr");
    assert.strictEqual(localeIn("Brabant wallon", "business"), "fr");
  });
});
