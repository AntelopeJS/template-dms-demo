import { equal, sleep, type Journey, type JourneyContext } from "./harness.mts";
import { items, pick, text, type Json } from "./json.mts";
import { execute, signUp } from "./journeys-workspaces.mts";
import {
  call,
  createOwner,
  helioTable,
  literal,
  query,
  scaffolded,
  startBackend,
  type Api,
  type Reply,
} from "./project.mts";
import { firstReminders, provisioned } from "./provisioning.mts";
import { rowId, type Workspace } from "./walk-rows.mts";

const ROLES = helioTable("roles");
const MEMBERS = helioTable("tenant_members");

/** A workspace of its own for each check, and the API it is called through. */
interface Member extends Workspace {
  context: JourneyContext;
  api: Api;
}

async function newMember(
  context: JourneyContext,
  api: Api,
  name: string,
): Promise<Member> {
  const member = { context, api, ...(await signUp(context, api, name)) };
  await read(member, "/api/helio/customers/list?limit=1");
  return member;
}

const read = ({ context, api, token }: Member, path: string) =>
  call(context, api, `GET ${path}`, path, { token });

/** Leaves the member of a workspace one role, which holds the ids of a full member matching `kept`. */
async function restrict(member: Member, kept: string): Promise<void> {
  const tenant = literal(member.tenant);
  await execute(
    member.context,
    "psql gives the member a narrower role",
    `insert into ${ROLES} (_id, _instance, name, permissions) select 'narrow', ${tenant}, 'Narrow', jsonb_agg(id) from (select jsonb_array_elements_text(permissions) as id from ${ROLES} where _id = 'helio-ws-enerlux:member') as held where ${kept}; update ${MEMBERS} set "isTenantOwner" = false, "roleIds" = '["narrow"]' where _instance = ${tenant}`,
  );
}

/** The parts of a project's page made of another table's rows, each a route of its own. */
const FOREIGN_PARTS = ["contact", "invoicing", "quote", "quote-lines"];

/** What the routes of a project's page tell of its customer, its quote and its invoices. */
async function projectView(member: Member, project: string) {
  const part = (name: string) =>
    read(member, `/api/helio/project-detail/${project}/${name}`);
  const ids = (body: Json) =>
    items(pick(body, "items")).map((item) => text(pick(item, "id")));
  const foreign: number[] = [];
  for (const name of FOREIGN_PARTS) foreign.push((await part(name)).status);
  const shown = [
    ...ids((await part("facts")).body),
    ...ids((await part("stats")).body),
  ];
  const events = ids((await part("activity")).body);
  return {
    foreign,
    figures: shown.filter((id) => id === "quote" || id === "invoiced"),
    documents: events.some((id) => /^(quote|invoice)_/.test(id)),
  };
}

async function checkProjectAccess(
  context: JourneyContext,
  api: Api,
): Promise<void> {
  const member = await newMember(context, api, "crew");
  const invoiced = await query(
    context,
    "psql finds a project with a quote and invoices",
    `(select to_json(min(project._id)) from ${helioTable("helio_projects")} as project join ${helioTable("helio_invoices")} as invoice on invoice.project = project._id and invoice._instance = project._instance where project._instance = ${literal(member.tenant)} and project.quote is not null and invoice.status = 'paid')`,
  );
  const project = text(invoiced.value);
  const full = await projectView(member, project);
  await restrict(
    member,
    "id in ('helio', 'helio.operations') or (id like 'helio.operations.project%' and id not like '%.tabs.invoices%')",
  );
  const narrow = await projectView(member, project);
  const page = await read(member, `/api/helio/project-detail/${project}`);
  context.expect(page.step, [
    equal("a full member reads the whole project", full, {
      foreign: [200, 200, 200, 200],
      figures: ["quote", "invoiced"],
      documents: true,
    }),
    equal(
      "a member who may list projects alone reads nothing of its customer's contact, its quote or its invoices",
      narrow,
      { foreign: [403, 403, 403, 403], figures: [], documents: false },
    ),
    equal("and still opens the project", page.status, 200),
  ]);
}

const post = ({ context, api, token }: Member, path: string, body: Json) =>
  call(context, api, `POST ${path}`, path, { token, body });

const QUOTES = helioTable("helio_quotes");

/** The id of a row of the member's workspace that `where` keeps. */
async function rowOf(
  { context, tenant }: Member,
  table: string,
  where: string,
): Promise<string> {
  const found = await query(
    context,
    `psql finds a row of ${table}`,
    `(select min(_id) from ${table} where _instance = ${literal(tenant)} and ${where})`,
  );
  return text(found.value);
}

const statusOf = async (
  { context, tenant }: Member,
  table: string,
  id: string,
) =>
  (
    await query(
      context,
      `psql reads the status of ${id}`,
      `(select status from ${table} where _instance = ${literal(tenant)} and _id = ${literal(id)})`,
    )
  ).value;

/** How long another connection keeps its transaction open. */
const HELD_SECONDS = 4;
const HOLD_POLLS = 50;

/** What `send` is answered when it is sent while another connection ran `sql` and has not committed it yet. */
async function whileHeld(
  context: JourneyContext,
  sql: string,
  send: () => Promise<Reply>,
): Promise<Reply> {
  const held = execute(
    context,
    "psql holds a transaction open",
    `begin; ${sql}; select pg_sleep(${HELD_SECONDS}); commit`,
  );
  for (let poll = 0; poll < HOLD_POLLS; poll++) {
    const waiting = await query(
      context,
      "psql looks for the open transaction",
      "(select exists(select 1 from pg_stat_activity where wait_event = 'PgSleep'))",
    );
    if (waiting.value === true) break;
    await sleep(50);
  }
  const reply = await send();
  await held;
  return reply;
}

/** Two colleagues answer for the same customer at once: the second is told, and writes nothing. */
async function checkQuoteRace(office: Member): Promise<void> {
  const quote = await rowOf(office, QUOTES, "status = 'sent'");
  const late = await whileHeld(
    office.context,
    `update ${QUOTES} set status = 'rejected' where _instance = ${literal(office.tenant)} and _id = ${literal(quote)}`,
    () => post(office, `/api/helio/quote-actions/accept?id=${quote}`, {}),
  );
  office.context.expect(late.step, [
    equal(
      "a quote rejected while a request accepts it is not accepted",
      [late.status, await statusOf(office, QUOTES, quote)],
      [409, "rejected"],
    ),
  ]);
}

const LONG_REASON = "x".repeat(201);

async function checkReason(office: Member): Promise<void> {
  const quote = await rowOf(office, QUOTES, "status = 'sent'");
  const path = `/api/helio/quote-actions/reject?id=${quote}`;
  const long = await post(office, path, { reason: LONG_REASON });
  const number = await post(office, path, { reason: 5 });
  office.context.expect(long.step, [
    equal(
      "a quote is not rejected with a reason its column could not hold",
      [long.status, number.status, await statusOf(office, QUOTES, quote)],
      [400, 400, "sent"],
    ),
  ]);
}

/** Midnight at the office, `days` from today, as SQL. */
const officeDay = (days: number) =>
  `(date_trunc('day', now() at time zone 'Europe/Brussels') + interval '${days} days') at time zone 'Europe/Brussels'`;

/** A quote is signed until the end of its last day of validity, and expires after it. */
async function checkQuoteExpiry(office: Member): Promise<void> {
  const { context, tenant } = office;
  const valid = async (from: string) => {
    const quote = await rowOf(office, QUOTES, "status = 'sent'");
    await execute(
      context,
      "psql moves the end of validity of a sent quote",
      `update ${QUOTES} set "validUntil" = ${from} where _instance = ${literal(tenant)} and _id = ${literal(quote)}`,
    );
    return quote;
  };
  const lapsed = await valid(`${officeDay(0)} - interval '1 minute'`);
  const listed = await read(office, `/api/helio/quotes/list?ids=${lapsed}`);
  const refused = await post(
    office,
    `/api/helio/quote-actions/accept?id=${lapsed}`,
    {},
  );
  const last = await valid(officeDay(0));
  const signed = await post(
    office,
    `/api/helio/quote-actions/accept?id=${last}`,
    {},
  );
  context.expect(refused.step, [
    equal(
      "a quote whose validity ended yesterday is listed as expired and cannot be signed",
      [text(pick(listed.body, "results", 0, "status")), refused.status],
      ["expired", 409],
    ),
    equal(
      "a quote on its last day is signed",
      [signed.status, await statusOf(office, QUOTES, last)],
      [200, "accepted"],
    ),
  ]);
}

/** A draft whose customer was deleted since is not marked as sent: nobody would receive it. */
async function checkOrphanQuote(office: Member): Promise<void> {
  const { context, tenant } = office;
  const quote = await rowOf(office, QUOTES, "status = 'draft'");
  await execute(
    context,
    "psql leaves a draft without its customer",
    `update ${QUOTES} set customer = 'deleted' where _instance = ${literal(tenant)} and _id = ${literal(quote)}`,
  );
  const dialog = await read(
    office,
    `/api/helio/quote-actions/send-confirm?id=${quote}`,
  );
  const sent = await post(
    office,
    `/api/helio/quote-actions/send?id=${quote}`,
    {},
  );
  context.expect(sent.step, [
    equal(
      "a quote whose customer was deleted stays a draft",
      [
        pick(dialog.body, "blocked") ?? false,
        sent.status,
        await statusOf(office, QUOTES, quote),
      ],
      [true, 409, "draft"],
    ),
  ]);
}

/** Two invoices created at once with the same typed number: the first one keeps it. */
async function checkInvoiceNumberRace(office: Member): Promise<void> {
  const table = helioTable("helio_invoices");
  const seeded = await rowOf(office, table, "status = 'draft'");
  const { body } = await read(office, `/api/helio/invoices/get?id=${seeded}`);
  const invoice = {
    number: "TYPED-1",
    customer: text(pick(body, "customer", "_id")),
    status: "draft",
    issuedAt: pick(body, "issuedAt") ?? null,
    dueAt: pick(body, "dueAt") ?? null,
    vatRate: pick(body, "vatRate") ?? null,
    paymentMethod: "transfer",
    amountExcl: pick(body, "amountExcl") ?? null,
  };
  const create = () => post(office, "/api/helio/invoices/new", invoice);
  const created = await Promise.all([create(), create()]);
  office.context.expect("two invoices take one number", [
    equal(
      "only one of two invoices created at once keeps the number both type",
      created.map(({ status }) => status).sort((a, b) => a - b),
      [200, 400],
    ),
  ]);
}

/** A product an import files straight under a family is listed in that family, as its figure counts it. */
async function checkProductFamily(office: Member): Promise<void> {
  const { context, tenant } = office;
  const table = helioTable("helio_products");
  const product = await rowOf(office, table, "category like '%cat-panels-%'");
  const family = await rowOf(
    office,
    helioTable("helio_product_categories"),
    "_id like '%cat-services'",
  );
  await execute(
    context,
    "psql files a product under the services family",
    `update ${table} set category = ${literal(family)} where _instance = ${literal(tenant)} and _id = ${literal(product)}`,
  );
  const listed = await read(
    office,
    "/api/helio/products/list?limit=100&filter_family=is:cat-services",
  );
  const ids = items(pick(listed.body, "results")).map((row) =>
    text(pick(row, "_id")),
  );
  context.expect(listed.step, [
    equal(
      "a product filed straight under a family is in that family's view",
      ids.includes(product),
      true,
    ),
  ]);
}

/** An invoice named three times by one request is reminded, and its customer mailed, once. */
async function checkReminders(office: Member): Promise<void> {
  const table = helioTable("helio_invoices");
  const invoice = await rowOf(office, table, "status = 'overdue'");
  const ids = Array(3).fill(`ids=${invoice}`).join("&");
  const reminded = await post(
    office,
    `/dms/pages/helio/invoices/remind?${ids}`,
    {},
  );
  office.context.expect(reminded.step, [
    equal(
      "an invoice a request names three times is reminded once",
      pick(reminded.body, "count"),
      1,
    ),
  ]);
}

/** A member who may not add projects is refused before the table is read for the next code. */
async function checkRefusedCreation(
  context: JourneyContext,
  api: Api,
): Promise<void> {
  const reader = await newMember(context, api, "reader");
  await restrict(
    reader,
    "(id = 'helio' or id like 'helio.operations%') and id not like '%.add'",
  );
  const refused = await whileHeld(
    context,
    `lock table ${helioTable("helio_projects")} in access exclusive mode`,
    () => post(reader, "/api/helio/projects/new", { name: "Refused" }),
  );
  context.expect(refused.step, [
    equal(
      "a member who may not add projects is refused without reading them",
      [refused.status, refused.seconds < HELD_SECONDS / 2],
      [403, true],
    ),
  ]);
}

/** The "Late" view holds a project from the midnight after its last day at the office, as the banner of its page does. */
async function checkLateView(office: Member): Promise<void> {
  const { context, tenant } = office;
  const table = helioTable("helio_projects");
  const project = await rowOf(office, table, "status = 'in_progress'");
  const isListed = async (plannedEnd: string) => {
    await execute(
      context,
      "psql moves the planned end of a project",
      `update ${table} set "plannedEnd" = ${plannedEnd} where _instance = ${literal(tenant)} and _id = ${literal(project)}`,
    );
    const { step, body } = await read(
      office,
      `/api/helio/projects/list?limit=100&filter_plannedEnd=${encodeURIComponent("less_than:{{now}}")}`,
    );
    const isLate = items(pick(body, "results")).some(
      (row) => text(pick(row, "_id")) === project,
    );
    return { step, isLate };
  };
  const midnight =
    "date_trunc('day', now() at time zone 'Europe/Brussels') at time zone 'Europe/Brussels'";
  const ended = await isListed(`${midnight} - interval '1 minute'`);
  const ending = await isListed(midnight);
  context.expect(ending.step, [
    equal(
      "a project is late once its last day is over, and not on that day",
      [ended.isLate, ending.isLate],
      [true, false],
    ),
  ]);
}

/** A code typed as "CH-1e30" is no number of the sequence, so the codes after it stay free. */
async function checkProjectCodes(office: Member): Promise<void> {
  const { context, tenant } = office;
  const table = helioTable("helio_projects");
  await execute(
    context,
    "psql gives a project a code in exponent notation",
    `update ${table} set code = 'CH-1e30' where _instance = ${literal(tenant)} and _id = ${literal(rowId(tenant, "proj-001"))}`,
  );
  const created: Json[] = [];
  for (const name of ["First", "Second"]) {
    const { status } = await post(office, "/api/helio/projects/new", {
      name,
      customer: rowId(tenant, "cust-001"),
      type: "commercial_pv",
      status: "planned",
      plannedStart: "2026-01-05",
      plannedEnd: "2026-01-06",
      address: {
        streetName: "Rue Royale",
        houseNumber: "1",
        postalCode: "4900",
        city: "Spa",
        countrySubdivision: "Liège",
        countryCode: "BE",
      },
    });
    created.push(status);
  }
  const codes = await query(
    context,
    "psql reads the codes given",
    `(select jsonb_agg(code order by code) from ${table} where _instance = ${literal(tenant)} and name in ('First', 'Second'))`,
  );
  context.expect(codes.step, [
    equal("both projects without a code are created", created, [200, 200]),
    equal(
      "their codes are digits",
      items(codes.value).map((code) => /^CH-\d{4}$/.test(text(code))),
      [true, true],
    ),
  ]);
}

/** A workspace whose subscription is suspended is refused by the hand-written ticket routes too. */
async function checkSuspended(office: Member): Promise<void> {
  const { context, tenant } = office;
  const subscribe = (status: string) =>
    execute(
      context,
      `psql gives the workspace a plan with the service desk, ${status}`,
      `update ${helioTable("tenant_subscriptions")} set "planId" = 'helio-plan-pro', status = ${literal(status)} where _instance = ${literal(tenant)}`,
    );
  const assign = () =>
    post(office, "/api/helio/tickets/bulk/assign", { assignee: "nobody" });
  await subscribe("active");
  const active = await assign();
  await subscribe("suspended");
  const refused = await assign();
  context.expect(refused.step, [
    equal(
      "an active workspace reaches the bulk ticket routes",
      active.status,
      400,
    ),
    equal(
      "a suspended one is refused",
      [refused.status, refused.body],
      [403, "saas.errors.workspace.access_blocked"],
    ),
  ]);
}

/** The routes only a form field reads, which no table of their own gives a permission. */
const PICKERS = [
  "catalog/products-on-sale",
  "product-families",
  "crm/sales-reps",
  "ticket-assignees",
];

/** The owner of a workspace, who is no platform owner, picks from every form; a member picks only from the forms they reach. */
async function checkPickers(context: JourneyContext, api: Api): Promise<void> {
  const member = await newMember(context, api, "picker");
  const statuses = async () => {
    const answered: number[] = [];
    for (const picker of PICKERS)
      answered.push((await read(member, `/api/helio/${picker}/select`)).status);
    return answered;
  };
  const owner = await statuses();
  await restrict(
    member,
    "id in ('helio', 'helio.sales') or id like 'helio.sales.catalog%'",
  );
  const cataloguer = await statuses();
  context.expect("the forms list what they pick from", [
    equal(
      "a workspace owner reads the options of every form field",
      owner,
      PICKERS.map(() => 200),
    ),
    equal(
      "a member who reaches the catalog alone reads the options of its forms alone",
      cataloguer,
      [403, 200, 403, 403],
    ),
  ]);
}

const memberRules: Journey = {
  title:
    "a member reads and writes what their role covers, whichever route answers it: a project's page tells of its customer, its quote and its invoices only what the member may list in their tables",
  entryPoint:
    "the hand-written routes of Helio, called with the token of a member of a workspace created at the public sign-up",
  async run(context) {
    const project = await scaffolded(context);
    const backend = await startBackend(context, project, {
      env: { HELIO_SIMULATORS: "off" },
    });
    await provisioned(
      context,
      backend.app,
      "psql reads the default tenant's provisioning",
    );
    await createOwner(context, backend);
    await firstReminders(context);
    await checkProjectAccess(context, backend);
    await checkPickers(context, backend);
    const office = await newMember(context, backend, "office");
    await checkQuoteRace(office);
    await checkReason(office);
    await checkQuoteExpiry(office);
    await checkOrphanQuote(office);
    await checkInvoiceNumberRace(office);
    await checkReminders(office);
    await checkProductFamily(office);
    await checkRefusedCreation(context, backend);
    await checkLateView(office);
    await checkProjectCodes(office);
    await checkSuspended(office);
  },
};

export const ruleJourneys = { "member-rules": memberRules };
