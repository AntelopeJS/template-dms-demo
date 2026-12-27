import assert from "node:assert";
import { describe, it } from "node:test";
import { companyIdentity } from "../settings/company";
import { buildDefaultSettings } from "../settings/defaults";
import { Invoice } from "./database";
import { renderInvoiceDocument } from "./document";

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
