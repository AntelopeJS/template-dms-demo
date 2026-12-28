import { pick, text, type Json } from "./json.mts";
import { rowId } from "./walk-rows.mts";

/** The name of the seeded record a route opens (see `rowId`), by the part of its path that names the collection. */
export const RECORDS: [part: string, id: string][] = [
  ["/project-detail/", "proj-001"],
  ["/operations/project/", "proj-001"],
  ["/crm/customers/", "cust-001"],
  ["/sales/customers/", "cust-001"],
  ["/sales/quotes/", "quote-001"],
  ["/monitoring/sites/", "site-01"],
  ["/invoices/", "inv-001"],
  ["/quotes/", "quote-001"],
  ["/tickets/", "ticket-001"],
  ["/project-tasks/", "task-0001"],
  ["/deals/", "deal-001"],
  ["/quote-actions/", "quote-001"],
  ["/crm/sales-reps", "team-02"],
  ["/ticket-assignees", "team-05"],
  ["/products-on-sale", "prod-01"],
];

/** What a new row of a collection needs beside the values of a seeded one. */
export const NEW_ROWS = new Map<string, Json>([
  ["product-categories", { name: { en: "Walk" } }],
  ["products", { sku: "WALK-1", description: { en: "Walk" } }],
  ["projects", { code: "CH-9999", status: "scheduled" }],
  ["tickets", { number: null }],
  ["quotes", { number: null, status: "draft" }],
  ["invoices", { number: null, status: "draft" }],
]);

/** The imports that accept no file: the DMS reads a cell as plain text, which the localized name of a category refuses. */
export const REFUSED_IMPORTS = ["/api/helio/product-categories/import"];

/** A cell of an imported file: a record as JSON, and nothing for a list, as the import reads no tags. */
function cellOf(value: Json): string {
  if (value === null || value === "" || Array.isArray(value)) return "";
  const cell = text(value) || JSON.stringify(value);
  return `"${cell.replaceAll('"', '""')}"`;
}

/** A file that creates `row`, with the columns of the file `exported` the row fills. */
export function importFile(exported: string, row: Json): string {
  const [header = ""] = exported.replace(/^\uFEFF/, "").split("\n");
  const cells = header
    .trim()
    .split(",")
    .map((column) => [column, cellOf(pick(row, column) ?? null)])
    .filter(([, cell]) => cell !== "");
  return [0, 1]
    .map((line) => cells.map((cell) => cell[line]).join(","))
    .join("\n");
}

/** The writes that are no table route, in the order they run, each on a record of B in the given status. */
export const ACTIONS: {
  route: string;
  method?: string;
  record?: [table: string, status: string];
  /** The body, for a member of the workspace `tenant`. */
  body?: (tenant: string) => Json;
}[] = [
  {
    route: "/api/helio/project-detail/:id/done",
    record: ["helio_projects", "inspection"],
  },
  {
    route: "/api/helio/quote-actions/portal-link",
    record: ["helio_quotes", "sent"],
  },
  {
    route: "/api/helio/quote-actions/accept",
    record: ["helio_quotes", "sent"],
  },
  {
    route: "/api/helio/quote-actions/reject",
    record: ["helio_quotes", "sent"],
    body: () => ({ reason: "walk" }),
  },
  {
    route: "/api/helio/quote-actions/send",
    record: ["helio_quotes", "draft"],
  },
  {
    route: "/dms/pages/helio/invoices/remind",
    record: ["helio_invoices", "overdue"],
  },
  {
    route: "/dms/pages/helio/invoices/mark-paid",
    body: () => ({ paymentMethod: "transfer" }),
    record: ["helio_invoices", "overdue"],
  },
  {
    route: "/dms/pages/helio/invoices/cancel",
    record: ["helio_invoices", "sent"],
  },
  {
    route: "/api/helio/tickets/bulk/assign",
    record: ["helio_tickets", "open"],
    body: (tenant) => ({ assignee: rowId(tenant, "team-05") }),
  },
  {
    route: "/api/helio/tickets/bulk/resolve",
    record: ["helio_tickets", "open"],
  },
  {
    route: "/api/helio/tickets/bulk/reopen",
    record: ["helio_tickets", "resolved"],
  },
  {
    route: "/dms/pages/helio/settings/values",
    method: "PUT",
    body: () => ({ companyName: "Walk SRL" }),
  },
  { route: "/dms/pages/helio/settings/api-key/rotate" },
  { route: "/dms/pages/helio/settings/reset" },
];

/** The write no member calls: the monitoring webhook, which works on the publisher's workspace. */
export const PUBLIC_WRITES = ["/hooks/helio/monitoring-alert"];

export const TABLE_WRITES = [
  "new",
  "edit",
  "archive",
  "restore",
  "delete",
  "import",
];
