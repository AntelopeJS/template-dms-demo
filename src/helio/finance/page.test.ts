import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { User } from "@antelopejs/interface-dms/auth/db";
import { PageHelioInvoices } from "./page";

afterEach(() => mock.timers.reset());

void describe("the payment dialog", () => {
  void it("starts on the day of the office, already tomorrow for a server on UTC", () => {
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2026-12-28T23:30:00Z"),
    });
    const { fields } = PageHelioInvoices.prototype.markPaidConfirm(
      [],
      new User(),
    );
    const paidAt = fields?.find(({ id }) => id === "paidAt");
    assert.deepStrictEqual(
      paidAt?.defaultValue,
      new Date("2026-12-29T11:00:00Z"),
    );
  });
});
