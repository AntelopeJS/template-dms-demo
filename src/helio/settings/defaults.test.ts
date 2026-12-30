import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "node:test";
import { defaultVatRate } from "../sales/vat-rate";
import { companyIdentity } from "./company";
import { buildDefaultSettings } from "./defaults";
import { isNumberPattern, nextNumber } from "./number-pattern";

const DEFAULTS = join(__dirname, "defaults.js");
const KEY = /^hk_live_[0-9a-f]{40}$/;

function seededKey(env: Record<string, string>): string {
  const { HELIO_NOW: _unset, ...inherited } = process.env;
  return execFileSync(
    process.execPath,
    [
      "-e",
      `console.log(require(${JSON.stringify(DEFAULTS)}).buildDefaultSettings('default').apiKey)`,
    ],
    { env: { ...inherited, ...env }, encoding: "utf8" },
  ).trim();
}

void describe("the seeded API key", () => {
  void it("is the same on every run when HELIO_NOW fixes the instant", () => {
    const env = { HELIO_NOW: "2026-06-15T09:00:00Z" };
    const first = seededKey(env);
    assert.match(first, KEY);
    assert.strictEqual(seededKey(env), first);
    assert.notStrictEqual(
      seededKey({ HELIO_NOW: "2026-06-16T09:00:00Z" }),
      first,
    );
  });

  void it("is random on every run otherwise", () => {
    const first = seededKey({});
    assert.match(first, KEY);
    assert.notStrictEqual(seededKey({}), first);
  });
});

void describe("default settings and numbering patterns", () => {
  void it("builds complete default settings accepted by identity and VAT helpers", async () => {
    const settings = buildDefaultSettings("default");
    assert.strictEqual(settings._id, "company");
    assert.strictEqual(settings.companyName, "Helio SRL");
    assert.strictEqual(companyIdentity(settings).name, "Helio SRL");
    assert.strictEqual(
      await defaultVatRate("default", undefined, settings),
      0.21,
    );
    assert.strictEqual(isNumberPattern(settings.invoiceNumberPattern), true);
    assert.strictEqual(isNumberPattern(settings.quoteNumberPattern), true);
  });

  void it("numbers documents sequentially and skips taken candidates", () => {
    const date = new Date("2026-06-15T10:00:00Z");
    assert.strictEqual(
      nextNumber("F-{YYYY}-{SEQ:4}", date, ["F-2026-0001", "F-2026-0003"]),
      "F-2026-0004",
    );
    assert.strictEqual(
      nextNumber(
        "Q-{YY}{MM}-{SEQ:3}",
        date,
        ["Q-2606-001"],
        (candidate) => candidate !== "Q-2606-002",
      ),
      "Q-2606-003",
    );
    assert.strictEqual(isNumberPattern(""), false);
    assert.strictEqual(isNumberPattern("F-{BAD}-{SEQ:4}"), false);
  });
});
