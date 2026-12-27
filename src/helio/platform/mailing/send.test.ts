import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import * as mailing from "@antelopejs/interface-dms-mailing";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import { Customer, CustomerModel } from "../../crm/database";
import { Invoice } from "../../finance/database";
import { HelioSettings, HelioSettingsModel } from "../../settings/database";
import { buildDefaultSettings } from "../../settings/defaults";
import { settingsId } from "../../settings/types";
import { helioNow } from "../../shared/clock";
import { isObject } from "../../shared/json";
import { DAY_MS } from "../../shared/seed";
import { storeRows } from "../../shared/stored-rows.test-helper";
import { mailInvoiceReminder } from "./send";
import { BILLING_TEMPLATES } from "./templates-billing";

afterEach(() => mock.restoreAll());

const customer = { _id: "c1", name: "Marie", email: "marie@example.com" };

/** The text of the French reminder number `reminderNumber` of an invoice one day late, under the given settings. */
async function reminder(
  settings: Partial<HelioSettings>,
  reminderNumber = 1,
): Promise<string> {
  storeRows(CustomerModel, [Object.assign(new Customer(), customer)]);
  storeRows(HelioSettingsModel, [
    Object.assign(
      new HelioSettings(),
      buildDefaultSettings(DEFAULT_TENANT_ID),
      { _id: settingsId(DEFAULT_TENANT_ID) },
      settings,
    ),
  ]);
  const send = mock.method(
    mailing,
    "SendTemplate",
    async (_slug: string, _params: mailing.SendTemplateParams) => ({
      status: "sent",
    }),
  );
  const invoice = Object.assign(new Invoice(), {
    number: "F-2026-0001",
    customer: customer._id,
    dueAt: new Date(helioNow() - DAY_MS),
    amountDue: 12_100,
  });
  await mailInvoiceReminder(DEFAULT_TENANT_ID, invoice, reminderNumber);
  const [slug, params] = send.mock.calls[0]?.arguments ?? [];
  const template = BILLING_TEMPLATES.find((each) => each.slug === slug);
  const variables = params?.variables?.invoice;
  assert.ok(isObject(variables));
  const values = new Map(
    Object.entries(variables).map(([key, value]) => [
      `{{invoice.${key}}}`,
      String(value),
    ]),
  );
  const isShown = ({ visibleIf }: mailing.Block) =>
    visibleIf?.operator !== "ne" ||
    values.get(`{{${visibleIf.path}}}`) !== visibleIf.value;
  const texts = template?.content.locales.fr?.blocks.flatMap((block) =>
    block.type === "paragraph" && isShown(block) ? [block.text] : [],
  );
  return (texts ?? [])
    .join("\n")
    .replace(/\{\{[\w.]+\}\}/g, (token) => values.get(token) ?? token);
}

void describe("the reminder of an invoice", () => {
  void it("asks for the payment on the account of the settings", async () => {
    const text = await reminder({ iban: "BE68 5390 0754 7034", bic: null });
    assert.match(text, /sur le compte BE68 5390 0754 7034 en mentionnant/);
  });

  void it("does not write one day late in the plural", async () => {
    assert.match(await reminder({}), /Retard : 1 jour\(s\)\./);
  });

  void it("uses the letter its step of the settings names", async () => {
    const channel = "email";
    const reminders = [
      { afterDays: 21, channel, template: "friendly" },
      { afterDays: 7, channel, template: "firm" },
    ];
    const formal = /intérêts de retard/;
    assert.match(await reminder({ reminders }, 1), formal);
    assert.doesNotMatch(await reminder({ reminders }, 2), formal);
  });
});
