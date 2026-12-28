import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import * as mailing from "@antelopejs/interface-dms-mailing";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import { Customer, CustomerModel } from "../../crm/database";
import { Invoice } from "../../finance/database";
import { structuredReference } from "../../finance/document";
import { Ticket, TicketModel } from "../../service/database";
import { HelioSettings, HelioSettingsModel } from "../../settings/database";
import { buildDefaultSettings } from "../../settings/defaults";
import { settingsId } from "../../settings/types";
import { helioNow } from "../../shared/clock";
import { isObject, isText } from "../../shared/json";
import { DAY_MS } from "../../shared/seed";
import { storeRows } from "../../shared/stored-rows.test-helper";
import { mailInvoiceReminder, mailTicketsResolved } from "./send";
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

void describe("the notice of a resolved ticket", () => {
  void it("goes to the customer who asked, not to the one of a monitoring alert", async () => {
    storeRows(CustomerModel, [Object.assign(new Customer(), customer)]);
    storeRows(TicketModel, [
      Object.assign(new Ticket(), {
        _id: "alert",
        number: "T-1",
        channel: "monitoring_alert" as const,
        customer: customer._id,
      }),
      Object.assign(new Ticket(), {
        _id: "call",
        number: "T-2",
        channel: "phone" as const,
        customer: customer._id,
      }),
    ]);
    const numbers: unknown[] = [];
    mock.method(
      mailing,
      "SendTemplate",
      async (_slug: string, { variables }: mailing.SendTemplateParams) => {
        const ticket = variables?.ticket;
        if (isObject(ticket) && "number" in ticket) numbers.push(ticket.number);
        return { status: "sent" };
      },
    );
    await mailTicketsResolved(DEFAULT_TENANT_ID, ["alert", "call"]);
    assert.deepStrictEqual(numbers, ["T-2"]);
  });
});

void describe("the preview of the billing templates", () => {
  void it("shows the structured reference of its own invoice number", () => {
    for (const { testData } of BILLING_TEMPLATES) {
      const invoice = testData?.invoice;
      assert.ok(isObject(invoice) && "number" in invoice);
      assert.ok("reference" in invoice && isText(invoice.number));
      assert.strictEqual(
        invoice.reference,
        structuredReference(invoice.number),
      );
    }
  });
});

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
