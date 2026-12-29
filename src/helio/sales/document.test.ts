import assert from "node:assert";
import { describe, it } from "node:test";
import { companyIdentity } from "../settings/company";
import { buildDefaultSettings } from "../settings/defaults";
import { Quote } from "./database";
import { renderQuoteDocument } from "./document";

const DEFAULT_COMPANY = companyIdentity(buildDefaultSettings("default"));

const printed = (vatRate: number, company = DEFAULT_COMPANY): string => {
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
    company,
    skus: new Map([["prod-new", "SKU-NEW"]]),
  });
};

void describe("the quote document", () => {
  void it("prints the reference the catalog gives a product", () => {
    assert.match(printed(0.21), /\(SKU-NEW\) Tj/);
  });

  void it("cuts the company's lines short of the customer panel and the page number", () => {
    const long = "Helio Installations de la Région de Liège ".repeat(3);
    const pdf = printed(0.21, { ...DEFAULT_COMPANY, name: long, street: long });
    const cut = [...pdf.matchAll(/\((Helio Inst[^)]*)\) Tj/g)];
    assert.strictEqual(cut.length, 3);
    for (const [, text = ""] of cut) assert.match(text, /\\205$/);
  });

  void it("asks for the certificate of the 6 % rate, whole, at that rate only", () => {
    const certificate = /\(6% VAT: [^)]* signed by the customer\.\) Tj/;
    assert.match(printed(0.06), certificate);
    assert.match(printed(0.12), /\(VAT at 12%\.\) Tj/);
    assert.match(printed(0.21), /\(VAT at 21%\.\) Tj/);
    assert.doesNotMatch(printed(0.12), /6% VAT/);
  });
});
