import assert from "node:assert";
import { describe, it } from "node:test";
import { fitText, textWidth } from "./pdf";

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

  void it("leaves no space before the ellipsis and splits no character", () => {
    assert.strictEqual(fitText("WW  WWWW", width("WW  …"), SIZE, FONT), "WW…");
    assert.strictEqual(fitText("☀☀☀☀", width("☀☀…"), SIZE, FONT), "☀☀…");
    assert.strictEqual(
      fitText("🔆🔆🔆🔆", width("🔆🔆…"), SIZE, FONT),
      "🔆🔆…",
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
