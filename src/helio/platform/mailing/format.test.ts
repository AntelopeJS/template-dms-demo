import assert from "node:assert";
import { describe, it } from "node:test";
import type { CustomerKind } from "../../crm/database";
import { customerLocale, formatAddress } from "./format";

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

void describe("formatAddress", () => {
  void it("writes the box number, when there is one", () => {
    const address = {
      streetName: "Rue des Écoles",
      houseNumber: "10",
      postalCode: "4400",
      city: "Flémalle",
      countryCode: "BE",
    };
    assert.strictEqual(
      formatAddress({ ...address, boxNumber: "11" }),
      "Rue des Écoles 10 bte 11, 4400 Flémalle",
    );
    assert.strictEqual(
      formatAddress(address),
      "Rue des Écoles 10, 4400 Flémalle",
    );
  });
});

void describe("customerLocale", () => {
  void it("writes in English to the businesses of the Brussels region only", () => {
    assert.strictEqual(localeIn("Bruxelles-Capitale", "business"), "en");
    assert.strictEqual(localeIn("Brussels", "business"), "en");
    assert.strictEqual(localeIn("Bruxelles-Capitale", "residential"), "fr");
    assert.strictEqual(localeIn("Brabant wallon", "business"), "fr");
  });
});
