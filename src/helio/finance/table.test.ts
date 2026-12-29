import assert from "node:assert";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import { HTTPResult, type RequestContext } from "@antelopejs/interface-api";
import { GetMetadata } from "@antelopejs/interface-core";
import { DataAPIMeta } from "@antelopejs/interface-data-api/metadata";
import { DuplicateKeyError } from "@antelopejs/interface-database";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";
import * as realtime from "@antelopejs/interface-dms/realtime";
import { Customer, CustomerModel } from "../crm/database";
import { type Activity, ActivityModel } from "../dashboard/database";
import { HelioSettings, HelioSettingsModel } from "../settings/database";
import { buildDefaultSettings } from "../settings/defaults";
import { settingsId } from "../settings/types";
import { isObject } from "../shared/json";
import { storeRows } from "../shared/stored-rows.test-helper";
import { invoiceController } from "./controller";
import { Invoice, InvoiceModel } from "./database";
import { inTurn } from "./numbering";
import { invoicesTable } from "./table";

const rawRequest = new IncomingMessage(new Socket());
const request: RequestContext = {
  rawRequest,
  rawResponse: new ServerResponse(rawRequest),
  url: new URL("http://localhost/api/helio/invoices/new"),
  routeParameters: {},
  response: new HTTPResult(),
};

assert.ok(invoicesTable);
const { controllerGuards: guards } = GetMetadata(
  invoiceController,
  TableViewMeta,
);

const add = async (body: Partial<Invoice>) => guards?.new?.(request, { body });

const edit = async (current: Partial<Invoice>, body: Partial<Invoice>) =>
  guards?.edit?.(request, { id: "i1", body, current });

/** The creation of an invoice of June 2025 without a number, stored by `store`. It answers the number stored. */
function creation(store: (invoice: Partial<Invoice>) => Promise<void>) {
  const route = inTurn({
    args: [],
    method: "post",
    func: async () => {
      const body: Partial<Invoice> = {
        issuedAt: new Date("2025-06-01T10:00:00Z"),
      };
      await add(body);
      await store(body);
      return body.number;
    },
  });
  return async () => route.func.call({}, request, {});
}

/** The invoices already stored; their customer "c1" is a business. */
function storeInvoices(...invoices: Partial<Invoice>[]) {
  storeRows(HelioSettingsModel, []);
  storeRows(CustomerModel, [
    Object.assign(new Customer(), { _id: "c1", kind: "business" }),
  ]);
  storeRows(
    InvoiceModel,
    invoices.map((invoice, index) =>
      Object.assign(new Invoice(), { _id: `i${index + 1}` }, invoice),
    ),
  );
}

afterEach(() => mock.restoreAll());

void describe("an invoice whose reference another one already had", () => {
  void it("is still edited, its number left as it is", async () => {
    const [current, other] = [
      { number: "F-2026-0001", customer: "c1", vatRate: 0.21 },
      { number: "FA-2026-0001", customer: "c1", vatRate: 0.21 },
    ];
    storeInvoices(current, other);
    await assert.doesNotReject(edit(current, { number: "F-2026-0001" }));
    await assert.rejects(edit(current, { number: "FA2026-0001" }), {
      status: 400,
    });
  });
});

void describe("a new invoice under another number pattern", () => {
  void it("is still numbered by a pattern that ends with ten digits of its own", async () => {
    storeInvoices({ number: "0001/BE0123456749" });
    storeRows(HelioSettingsModel, [
      Object.assign(new HelioSettings(), buildDefaultSettings("default"), {
        _id: settingsId("default"),
        invoiceNumberPattern: "{SEQ:4}/BE0123456749",
      }),
    ]);
    const body: Partial<Invoice> = { customer: "c1" };
    await add(body);
    assert.strictEqual(body.number, "0002/BE0123456749");
  });

  void it("is paid with a reference no other invoice has, once the pattern changed its letters", async () => {
    storeInvoices(
      { number: "F-2026-0001" },
      { number: "F-2026-0002" },
      { number: "FA-2025-0009" },
    );
    storeRows(HelioSettingsModel, [
      Object.assign(new HelioSettings(), buildDefaultSettings("default"), {
        _id: settingsId("default"),
        invoiceNumberPattern: "FA-{YYYY}-{SEQ:4}",
      }),
    ]);
    const issuedAt = new Date("2026-06-01T10:00:00Z");
    const body: Partial<Invoice> = { customer: "c1", issuedAt };
    await add(body);
    assert.strictEqual(body.number, "FA-2026-0003");
    await assert.rejects(add({ customer: "c1", number: "FA-2026-0001" }), {
      status: 400,
    });
    await assert.doesNotReject(add({ customer: "c1", number: "FA-2026-0101" }));
  });
});

void describe("a new invoice", () => {
  void it("gets the number, due date and VAT rate its row leaves empty", async () => {
    storeInvoices({ number: "F-2026-0041" });
    const body = { customer: "c1", issuedAt: new Date("2026-06-01T10:00:00Z") };
    await add(body);
    assert.deepStrictEqual(body, {
      customer: "c1",
      issuedAt: new Date("2026-06-01T10:00:00Z"),
      number: "F-2026-0042",
      dueAt: new Date("2026-07-01T00:00:00Z"),
      vatRate: 0.21,
    });
  });

  void it("is due on a day of the office's calendar, across a clock change too", async () => {
    storeInvoices();
    const dueOf = async (issuedAt: string) => {
      const body: Partial<Invoice> = { issuedAt: new Date(issuedAt) };
      await add(body);
      return body.dueAt?.toISOString();
    };
    assert.strictEqual(
      await dueOf("2026-09-30T22:30:00Z"),
      "2026-10-31T00:00:00.000Z",
    );
    assert.strictEqual(
      await dueOf("2026-03-15T00:00:00Z"),
      "2026-04-14T00:00:00.000Z",
    );
  });

  void it("compares its number without the spaces around it", async () => {
    storeInvoices({ number: "F-2024-0001" });
    await assert.rejects(add({ number: " F-2024-0001 " }), { status: 400 });
    const blank = { number: "   ", issuedAt: new Date("2024-06-01T10:00:00Z") };
    await add(blank);
    assert.strictEqual(blank.number, "F-2024-0002");
  });

  void it("accepts the number the longest pattern of the settings writes", async () => {
    storeInvoices();
    const invoiceNumberPattern = `${"H".repeat(32)}{SEQ:10}`;
    storeRows(HelioSettingsModel, [
      Object.assign(new HelioSettings(), buildDefaultSettings("default"), {
        _id: settingsId("default"),
        invoiceNumberPattern,
      }),
    ]);
    const body: Partial<Invoice> = {};
    await add(body);
    assert.strictEqual(body.number, `${"H".repeat(32)}0000000001`);
    const { validator } = GetMetadata(invoiceController, DataAPIMeta).fields
      .number;
    assert.deepStrictEqual(await validator?.(body.number), {
      success: true,
      data: body.number,
    });
  });

  void it("reaches the activity feed when it is created paid, as when it is paid later", async () => {
    storeInvoices(
      { number: "F-2026-0001", customer: "c1", status: "paid" },
      { number: "F-2026-0002", customer: "c1", status: "sent" },
    );
    const logged: Activity[] = [];
    storeRows(ActivityModel, logged);
    mock.method(realtime, "PublishMessage", async () => undefined);
    for (const { _id, status } of await GetModel(
      InvoiceModel,
      "default",
    ).getAll()) {
      const afterWrite = await add({ customer: "c1", status });
      await afterWrite?.({ _id, status });
    }
    assert.deepStrictEqual(
      logged.map(({ type, link }) => [type, link.includes("i1")]),
      [["invoice_paid", true]],
    );
  });

  void it("is refused to a business at the rate of a home renovation", async () => {
    storeInvoices();
    const reduced = { customer: "c1", vatRate: 0.06 };
    await assert.rejects(add(reduced), { status: 400 });
    await assert.rejects(edit({ customer: "c1" }, { vatRate: 0.06 }), {
      status: 400,
    });
  });
});

void describe("an invoice created at the same time as others", () => {
  void it("takes a number of its own when several are created at once", async () => {
    storeInvoices({ number: "F-2025-0007" });
    const create = creation(async (invoice) => {
      await GetModel(InvoiceModel, "default").insert(invoice);
    });
    assert.deepStrictEqual(await Promise.all([create(), create(), create()]), [
      "F-2025-0008",
      "F-2025-0009",
      "F-2025-0010",
    ]);
  });

  void it("takes the number after when another server stored its own first", async () => {
    storeInvoices({ number: "F-2025-0007" });
    let isLost = false;
    const create = creation(async (invoice) => {
      if (isLost) return;
      isLost = true;
      await GetModel(InvoiceModel, "default").insert(invoice);
      throw new DuplicateKeyError("number", ["number"]);
    });
    assert.strictEqual(await create(), "F-2025-0009");
  });

  void it("is refused, and never retried for good, while every number it takes is lost", async () => {
    storeInvoices();
    const create = creation(async () => {
      throw new DuplicateKeyError("number", ["number"]);
    });
    await assert.rejects(create(), { status: 400 });
  });

  void it("fails at once on another duplicate than its number", async () => {
    storeInvoices();
    let writes = 0;
    const create = creation(async () => {
      writes += 1;
      throw new DuplicateKeyError("_id", ["_id"]);
    });
    await assert.rejects(create(), DuplicateKeyError);
    assert.strictEqual(writes, 1);
  });
});

void describe("an issued invoice", () => {
  void it("never becomes a draft again", async () => {
    storeInvoices();
    for (const status of ["sent", "overdue"] as const)
      await assert.rejects(edit({ status }, { status: "draft" }), {
        status: 400,
      });
    await assert.doesNotReject(edit({ status: "draft" }, { status: "draft" }));
  });

  void it("is never deleted, unlike a draft once archived", () => {
    const { controllerRowActionRules: rules } = GetMetadata(
      invoiceController,
      TableViewMeta,
    );
    const { delete: remove, archive } = rules ?? {};
    assert.ok(isObject(remove) && isObject(archive));
    assert.deepStrictEqual(remove.rule, {
      and: [
        { field: "isArchived", equals: true },
        { field: "status", equals: "draft" },
      ],
    });
    assert.deepStrictEqual(archive.rule, {
      and: [
        { field: "isArchived", notEquals: true },
        { field: "status", in: ["draft", "paid", "cancelled"] },
      ],
    });
  });
});
