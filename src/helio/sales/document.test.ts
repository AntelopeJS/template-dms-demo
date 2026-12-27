import assert from "node:assert";
import { describe, it } from "node:test";
import { DEFAULT_COMPANY } from "../settings/company";
import { Quote } from "./database";
import { renderQuoteDocument } from "./document";

const printed = (vatRate: number): string => {
  const quote = Object.assign(new Quote(), {
    number: "Q-2026-0001",
    status: "sent" as const,
    lines: [{ product: "prod-new", label: "Pose", qty: 1, unitPrice: 10_000 }],
    subtotal: 10_000,
    vatRate,
    total: 10_000 * (1 + vatRate),
    issuedAt: new Date("2026-06-15"),
    validUntil: new Date("2026-07-15"),
  });
  return renderQuoteDocument({
    quote,
    language: "en",
    company: DEFAULT_COMPANY,
    skus: new Map([["prod-new", "SKU-NEW"]]),
  });
};

void describe("the quote document", () => {
  void it("prints the reference the catalog gives a product", () => {
    assert.match(printed(0.21), /\(SKU-NEW\) Tj/);
  });

  void it("asks for the certificate of the 6 % rate, whole, at that rate only", () => {
    const certificate = /\(6% VAT: [^)]* signed by the customer\.\) Tj/;
    assert.match(printed(0.06), certificate);
    assert.match(printed(0.12), /\(VAT at 12%\.\) Tj/);
    assert.match(printed(0.21), /\(VAT at 21%\.\) Tj/);
    assert.doesNotMatch(printed(0.12), /6% VAT/);
  });
});
