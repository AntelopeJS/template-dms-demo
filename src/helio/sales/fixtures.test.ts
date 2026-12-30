import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildInvoices } from "../finance/fixtures";
import { buildQuotes } from "./fixtures";

/** The dates of the sample quotes later than `now`, built by a process whose clock stands there. */
function futureDates(now: string): string {
  const script = `const { buildQuotes } = require(${JSON.stringify(join(__dirname, "fixtures.js"))});
const now = Date.parse(process.env.HELIO_NOW);
const late = buildQuotes().filter(({ issuedAt, sentAt }) => issuedAt > now || sentAt > now);
console.log(late.map(({ number }) => number).join());`;
  return execFileSync(process.execPath, ["-e", script], {
    env: { ...process.env, HELIO_NOW: now },
    encoding: "utf8",
  }).trim();
}

void describe("the sample quotes", () => {
  void it("are never dated in the future, whatever the hour of the install", () => {
    for (const now of ["2026-06-15T00:30:00Z", "2026-12-27T07:00:00Z"])
      assert.strictEqual(futureDates(now), "");
  });

  void it("number quotes and invoices sequentially per year in chronological order", () => {
    for (const [prefix, rows] of [
      ["Q", buildQuotes()],
      ["F", buildInvoices()],
    ] as const) {
      const seen = new Map<number, number>();
      const ordered = [...rows].sort(
        (a, b) => a.issuedAt.getTime() - b.issuedAt.getTime(),
      );
      for (const row of ordered) {
        const year = row.issuedAt.getFullYear();
        const next = (seen.get(year) ?? 0) + 1;
        seen.set(year, next);
        assert.strictEqual(
          row.number,
          `${prefix}-${year}-${String(next).padStart(4, "0")}`,
        );
      }
    }
  });
});
