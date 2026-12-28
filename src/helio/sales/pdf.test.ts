import assert from "node:assert";
import { describe, it } from "node:test";
import { fitText, PdfDocument, textWidth } from "./pdf";

const SIZE = 10;
const FONT = "regular";
const width = (text: string) => textWidth(text, SIZE, FONT);

void describe("fitText", () => {
  void it("leaves a text exactly as wide as the space whole", () => {
    assert.strictEqual(fitText("Liège", width("Liège"), SIZE, FONT), "Liège");
  });

  void it("keeps every character that fits beside the ellipsis", () => {
    const room = width("WWWW…");
    assert.strictEqual(fitText("WWWWWWWW", room, SIZE, FONT), "WWWW…");
    assert.strictEqual(fitText("WWWWWWWW", room - 0.01, SIZE, FONT), "WWW…");
  });

  void it("measures a text whose accents are characters of their own as it is drawn", () => {
    const name = "Hélène Hélène";
    assert.strictEqual(
      fitText(name.normalize("NFD"), width(name), SIZE, FONT),
      name,
    );
  });

  void it("leaves no space before the ellipsis and splits no character", () => {
    assert.strictEqual(fitText("WW  WWWW", width("WW  …"), SIZE, FONT), "WW…");
    assert.strictEqual(fitText("☀☀☀☀", width("☀☀…"), SIZE, FONT), "☀☀…");
    assert.strictEqual(
      fitText("🔆🔆🔆🔆", width("🔆🔆…"), SIZE, FONT),
      "🔆🔆…",
    );
  });

  void it("keeps room for the ellipsis Helvetica draws, a whole em wide", () => {
    const [w, ellipsis] = [0.944, 1];
    assert.strictEqual(
      fitText("W".repeat(80), (9 * w + ellipsis) * SIZE - 1, SIZE, "bold"),
      `${"W".repeat(8)}…`,
    );
  });

  void it("cuts a very long text without measuring it again for each character", () => {
    const started = performance.now();
    assert.strictEqual(
      fitText("W".repeat(40_000), width("WWWW…"), SIZE, FONT),
      "WWWW…",
    );
    const elapsed = performance.now() - started;
    assert.ok(elapsed < 1000, `took ${Math.round(elapsed)} ms`);
  });
});

/** The text a reader sees, read back from the WinAnsi codes of the file. */
const drawn = (text: string): string => {
  const doc = new PdfDocument("test");
  doc.addPage().text(0, 0, text, { size: SIZE });
  const [, literal = ""] =
    /\(((?:\\.|[^\\)])*)\) Tj/.exec(doc.toString()) ?? [];
  const codes = literal.replace(/\\(\d{3})/g, (_, code: string) =>
    String.fromCharCode(parseInt(code, 8)),
  );
  return new TextDecoder("windows-1252").decode(Buffer.from(codes, "latin1"));
};

void describe("the characters of a PDF text", () => {
  void it("keeps the letters of WinAnsi, however they are composed", () => {
    for (const name of ["Škoda", "Žižek", "Hélène", "Ÿ ‹œ› 5 ‰ †"])
      assert.strictEqual(drawn(name), name);
    assert.strictEqual(drawn("Hélène".normalize("NFD")), "Hélène");
  });

  void it("draws the base letter of the others, and ? for a sign without one", () => {
    assert.strictEqual(drawn("Dvořák, Łukasz, Đorđe"), "Dvorák, Lukasz, Dorde");
    assert.strictEqual(drawn("☀"), "?");
  });
});
