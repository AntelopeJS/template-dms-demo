import assert from "node:assert";
import { describe, it } from "node:test";
import { companyIdentity } from "../settings/company";
import { buildDefaultSettings } from "../settings/defaults";
import { nextNumber } from "../settings/number-pattern";
import { Invoice } from "./database";
import { renderInvoiceDocument, structuredReference } from "./document";
import { daysLate } from "./due";

const settings = buildDefaultSettings("default");
const invoice = Object.assign(new Invoice(), {
  number: "2026-0001",
  status: "sent",
  issuedAt: new Date("2026-06-01"),
  dueAt: new Date("2026-07-01"),
  amountExcl: 10_000,
  vatRate: 0.21,
  vatAmount: 2100,
  total: 12_100,
  amountDue: 12_100,
});

/** An invoice document in English, with what `changes` replaces. */
const print = (
  changes: Partial<Parameters<typeof renderInvoiceDocument>[0]>,
): string =>
  renderInvoiceDocument(
    {
      invoice,
      company: companyIdentity(settings),
      terms: settings,
      customer: { name: "Alice Martin", kind: "residential" },
      ...changes,
    },
    "en",
  );

/** The Settings page's footer as the invoice document prints it. */
function printedFooter(invoiceFooter: string): string | undefined {
  const html = print({ terms: { ...settings, invoiceFooter } });
  return /<div class="custom">([\s\S]*)<\/div>\n/.exec(html)?.[1];
}

void describe("the footer of an invoice document", () => {
  void it("prints a formatted footer byte for byte", () => {
    const formatted =
      '<p><strong>Énergie & Cie</strong> · l\'été "2026" <em>a</em><br><u>b</u> <s>c</s> <b>d</b> <i>e</i></p><p>5 &lt; 6 &amp; 7&nbsp;&gt; 2 &#39;&eacute;&#39; €</p>';
    for (const footer of [settings.invoiceFooter, formatted]) {
      assert.strictEqual(printedFooter(footer), footer);
    }
  });

  void it("never joins what is left around a removed tag into a tag", () => {
    assert.strictEqual(
      printedFooter("<<a>script>alert(1)<<a>/script>"),
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
    assert.strictEqual(
      printedFooter("<scr<!-- -->ipt>alert(1)</scr<b>ipt>"),
      "&lt;scr&lt;!-- --&gt;ipt&gt;alert(1)&lt;/scr<b>ipt&gt;",
    );
  });

  void it("escapes a tag that is never closed", () => {
    assert.strictEqual(
      printedFooter("<p>Merci</p><img src=x onerror=alert(1) "),
      "<p>Merci</p>&lt;img src=x onerror=alert(1)",
    );
  });

  void it("keeps an allowed tag without its attributes", () => {
    assert.strictEqual(
      printedFooter(
        '<P style="text-align: right" onclick="alert(1)">Merci<br/></P>',
      ),
      "<p>Merci<br></p>",
    );
    assert.strictEqual(
      printedFooter('<b title="><img src=x onerror=alert(1)>">Merci</b>'),
      '<b>"&gt;Merci</b>',
    );
  });

  void it("escapes a comment", () => {
    assert.strictEqual(
      printedFooter("<!-- <p>a</p> --><p>b</p><!--"),
      "&lt;!-- <p>a</p> --&gt;<p>b</p>&lt;!--",
    );
  });

  void it("keeps the text of the editor's other tags", () => {
    assert.strictEqual(
      printedFooter(
        '<h2>Merci</h2><ul><li><p>a</p></li></ul><p><a href="https://helio.example">b</a></p>',
      ),
      "Merci<p>a</p><p>b</p>",
    );
  });
});

void describe("the company of an invoice document", () => {
  void it("leaves out the phone, the website and the BIC once cleared", () => {
    const company = companyIdentity({
      ...settings,
      phone: null,
      website: null,
      bic: null,
    });
    const html = print({ company });
    assert.match(html, /to account BE71 0961 2345 6769\.</);
    assert.match(html, /contact@helio\.example<\/p>/);
  });
});

void describe("the addresses of an invoice document", () => {
  void it("name the box, which else reads as a second house number", () => {
    const address = {
      ...settings.address,
      streetName: "Rue X",
      houseNumber: "1",
      boxNumber: "3",
    };
    const html = print({
      company: companyIdentity({ ...settings, address }),
      customer: { name: "Alice Martin", kind: "residential", address },
    });
    assert.strictEqual(html.match(/Rue X 1 bte 3</g)?.length, 2);
  });
});

void describe("the account of an invoice document", () => {
  void it("is the one of the settings alone", () => {
    const iban = "BE68 5390 0754 7034";
    const html = print({
      company: companyIdentity({ ...settings, iban }),
      terms: settings,
    });
    const accounts = html.match(/BE\d{2}( \d{4}){3}/g);
    assert.deepStrictEqual(accounts, [iban]);
  });
});

void describe("the structured reference of an invoice", () => {
  void it("differs from one number of a pattern to the next", () => {
    for (const [first, second] of [
      ["F-2026-1000", "F-2026-10000"],
      ["F-2026-1", "F-2026-10"],
      ["F-2026-12-000001", "F-2026-12-000002"],
    ] as const)
      assert.notStrictEqual(
        structuredReference(first),
        structuredReference(second),
      );
  });

  void it("stays the one already given for a number of the default pattern", () => {
    assert.strictEqual(
      structuredReference("F-2026-1000"),
      "+++202/6100/00084+++",
    );
  });
});

void describe("the totals of an invoice document", () => {
  const totalsOf = (changes: Partial<Invoice>): string =>
    print({ invoice: Object.assign(new Invoice(), invoice, changes) });

  void it("say nothing was paid on a cancelled invoice", () => {
    const cancelled = totalsOf({ status: "cancelled", amountDue: 0 });
    assert.doesNotMatch(cancelled, /Already paid/);
    assert.match(totalsOf({ amountDue: 100 }), /Already paid/);
  });

  void it("name the VAT rate as it is, decimals included", () => {
    assert.match(totalsOf({ vatRate: 0.055 }), /VAT 5\.5 %/);
    assert.match(totalsOf({ vatRate: 0.21 }), /VAT 21 %/);
  });
});

void describe("the days of an invoice, on a server in any time zone", () => {
  const NEW_YEAR = new Date("2026-12-31T23:30:00Z");

  void it("are those of the office", () => {
    const issued = Object.assign(new Invoice(), invoice, {
      issuedAt: NEW_YEAR,
    });
    assert.match(print({ invoice: issued }), /1 January 2027/);
    assert.strictEqual(
      nextNumber("F-{YYYY}-{MM}-{SEQ:2}", NEW_YEAR, [], ""),
      "F-2027-01-01",
    );
    assert.strictEqual(
      daysLate(new Date("2026-12-31T12:00:00Z"), NEW_YEAR.getTime()),
      1,
    );
  });
});
