import {
  equal,
  interrupted,
  sleep,
  type Journey,
  type JourneyContext,
} from "./harness.mts";
import { homeJourneys } from "./journeys-home.mts";
import { ruleJourneys } from "./journeys-rules.mts";
import { serverJourneys } from "./journeys-servers.mts";
import { execute, workspaceJourneys } from "./journeys-workspaces.mts";
import { items, keys, pick, text, type Json } from "./json.mts";
import { provisioned } from "./provisioning.mts";
import {
  call,
  createOwner,
  TENANT_SCHEMA,
  helioTable,
  literal,
  query,
  scaffolded,
  startBackend,
  type Backend,
  type Owner,
} from "./project.mts";

const CUSTOMERS = helioTable("helio_customers");
const SIMULATORS_OFF = { HELIO_SIMULATORS: "off" };
const NEW_CUSTOMER = {
  name: "Verify Solar SRL",
  kind: "business",
  contactName: "Grace Verify",
  email: "grace@verify-solar.example",
  phone: "+32 2 000 00 00",
  address: {
    streetName: "Rue de la Loi",
    houseNumber: "16",
    postalCode: "1000",
    city: "Bruxelles",
    countryCode: "BE",
  },
  segments: [],
  source: "website",
  isVip: false,
};

/** What a quote's PDF prints of its customer, each far longer than a document has room for. */
const LONG_TEXTS: [field: string, value: Json][] = [
  ["name", "W".repeat(5000)],
  ["contactName", "W".repeat(5000)],
  ["email", `verify@${"w".repeat(5000)}.example`],
  ["address", { ...NEW_CUSTOMER.address, city: "W".repeat(5000) }],
];

/** The ways a person writes the VAT number of the customer the journey creates. */
const VAT_SPELLINGS = ["BE0123.456.749", "BE0123456749", "BE 0123.456.749"];

/** The Helio tables, as a running project already holds them. */
const STORED_TABLES = [
  "helio_activity",
  "helio_customers",
  "helio_deals",
  "helio_invoices",
  "helio_mail_notices",
  "helio_product_categories",
  "helio_products",
  "helio_project_tasks",
  "helio_projects",
  "helio_quotes",
  "helio_retired_ticket_numbers",
  "helio_settings",
  "helio_sites",
  "helio_team",
  "helio_tickets",
];

/** The fields the stored customers hold between them, the keys of `_extra` included: the ones `Customer` declares. */
const CUSTOMER_FIELDS = [
  "_id",
  "_instance",
  "_internal",
  "address",
  "contactName",
  "createdAt",
  "email",
  "isArchived",
  "isVip",
  "kind",
  "name",
  "notes",
  "owner",
  "phone",
  "segments",
  "source",
  "vatNumber",
  "website",
];

/** Routes behind a permission guard: a request without a token must be refused, whatever the record. */
const GUARDED_ROUTES: { name: string; path: string; post: boolean }[] = [
  {
    name: "the customer delete dialog",
    path: "/api/helio/crm/customers/unknown/delete-confirm",
    post: false,
  },
  {
    name: "the project detail stats",
    path: "/api/helio/project-detail/unknown/stats",
    post: false,
  },
  {
    name: "closing a project",
    path: "/api/helio/project-detail/unknown/done",
    post: true,
  },
  {
    name: "the dashboard revenue figure",
    path: "/api/helio/dashboard/kpi/revenue",
    post: false,
  },
];

function customerIds(value: Json | undefined): Json[] {
  return items(value).map((row) => pick(row, "_id") ?? null);
}

async function checkStoredSchema(context: JourneyContext): Promise<void> {
  const tables = await query(
    context,
    "psql lists the Helio tables",
    `(select coalesce(json_agg(table_name order by table_name collate "C"), '[]') from information_schema.tables where table_schema = ${literal(TENANT_SCHEMA)} and table_name like 'helio\\_%')`,
  );
  const fields = await query(
    context,
    "psql lists the fields of the stored customers",
    `(select coalesce(json_agg(field order by field collate "C"), '[]') from (select jsonb_object_keys(jsonb_strip_nulls(to_jsonb(customer) - '_extra')) as field from ${CUSTOMERS} as customer union select jsonb_object_keys(_extra) from ${CUSTOMERS}) as fields)`,
  );
  context.expect(fields.step, [
    equal(
      "PostgreSQL holds the Helio tables in the tenant schema, under their names",
      tables.value,
      STORED_TABLES,
    ),
    equal(
      "the stored customers hold the fields Customer declares",
      fields.value,
      CUSTOMER_FIELDS,
    ),
  ]);
}

async function checkStoredCustomers(
  context: JourneyContext,
  backend: Backend,
  owner: Owner,
): Promise<string> {
  const anonymous = await call(
    context,
    backend,
    "customers without a token",
    "/api/helio/customers/list",
  );
  const listed = await call(
    context,
    backend,
    "the customers list",
    "/api/helio/customers/list?limit=1000",
    { token: owner.token },
  );
  const stored = await query(
    context,
    "psql reads the customers",
    `(select coalesce(json_agg(_id order by _id collate "C"), '[]') from ${CUSTOMERS})`,
  );
  const ids = customerIds(pick(listed.body, "results"));
  context.expect(stored.step, [
    equal("the customers list without a token is a 401", anonymous.status, 401),
    equal(
      "the list answers 200 with every row the collection holds",
      [listed.status, pick(listed.body, "total") ?? null],
      [200, items(stored.value).length],
    ),
    equal(
      "the listed ids are the stored ones",
      [...ids].map((id) => text(id)).sort(),
      items(stored.value).map((id) => text(id)),
    ),
    equal(
      "the sample data holds customers",
      items(stored.value).length > 0,
      true,
    ),
  ]);
  return text(items(stored.value)[0]);
}

/** The rows the Projects page asks for on its first load, how long the list may take, and how long to wait for a hung one. */
const PROJECTS_PAGE = { limit: 25, maxSeconds: 2, giveUpSeconds: 30 };

async function checkProjectsList(
  context: JourneyContext,
  backend: Backend,
  owner: Owner,
): Promise<void> {
  const listed = await call(
    context,
    backend,
    "the projects list the Projects page loads",
    `/api/helio/projects/list?limit=${PROJECTS_PAGE.limit}`,
    { token: owner.token, maxSeconds: PROJECTS_PAGE.giveUpSeconds },
  );
  context.expect(listed.step, [
    equal(
      `the projects list answers 200 with its first ${PROJECTS_PAGE.limit} rows`,
      [listed.status, items(pick(listed.body, "results")).length],
      [200, PROJECTS_PAGE.limit],
    ),
    equal(
      `the projects list answers within ${PROJECTS_PAGE.maxSeconds} s (took ${listed.seconds} s)`,
      listed.seconds < PROJECTS_PAGE.maxSeconds,
      true,
    ),
  ]);
}

async function checkGuards(
  context: JourneyContext,
  backend: Backend,
  owner: Owner,
  customerId: string,
): Promise<void> {
  const refusals: [string, number][] = [];
  for (const route of GUARDED_ROUTES) {
    const answer = await call(
      context,
      backend,
      `${route.name} without a token`,
      route.path,
      route.post ? { body: {} } : {},
    );
    refusals.push([route.name, answer.status]);
  }
  const allowed = await call(
    context,
    backend,
    "the customer delete dialog with the owner's token",
    `/api/helio/crm/customers/${customerId}/delete-confirm`,
    { token: owner.token },
  );
  context.expect(allowed.step, [
    equal(
      "every guarded Helio route refuses a request without a token with a 401 or 403",
      refusals.filter(([, status]) => status !== 401 && status !== 403),
      [],
    ),
    equal(
      "the owner's token opens the customer delete dialog",
      allowed.status,
      200,
    ),
  ]);
}

/** The ids of the customers a search finds for each of `VAT_SPELLINGS`. */
async function searchByVat(
  context: JourneyContext,
  backend: Backend,
  owner: Owner,
): Promise<[spelling: string, ids: Json[]][]> {
  const found: [string, Json[]][] = [];
  for (const spelling of VAT_SPELLINGS) {
    const path = `/api/helio/customers/list?search=${encodeURIComponent(spelling)}`;
    const search = await call(context, backend, path, path, {
      token: owner.token,
    });
    found.push([spelling, customerIds(pick(search.body, "results"))]);
  }
  return found;
}

async function checkCustomerWrites(
  context: JourneyContext,
  backend: Backend,
  owner: Owner,
): Promise<void> {
  const invalid = await call(
    context,
    backend,
    "a business with a wrong VAT number",
    "/api/helio/customers/new",
    {
      token: owner.token,
      body: { ...NEW_CUSTOMER, vatNumber: "BE0123.456.789" },
    },
  );
  const endless: [string, number][] = [];
  for (const [field, value] of LONG_TEXTS) {
    const refused = await call(
      context,
      backend,
      `a customer with a very long ${field}`,
      "/api/helio/customers/new",
      { token: owner.token, body: { ...NEW_CUSTOMER, [field]: value } },
    );
    endless.push([field, refused.status]);
  }
  const created = await call(
    context,
    backend,
    "a business with a valid VAT number",
    "/api/helio/customers/new",
    {
      token: owner.token,
      body: { ...NEW_CUSTOMER, vatNumber: "BE0123.456.749" },
    },
  );
  const id = text(pick(created.body, "_id"));
  const stored = await query(
    context,
    "psql reads the new customer",
    `(select coalesce(json_agg(json_build_object('_id', _id, 'kind', kind, 'vatNumber', "vatNumber", 'email', email)), '[]') from ${CUSTOMERS} where name = ${literal(NEW_CUSTOMER.name)})`,
  );
  const found = await searchByVat(context, backend, owner);
  context.expect(
    stored.step,
    [
      equal(
        "a VAT number with wrong check digits is a 400",
        invalid.status,
        400,
      ),
      equal(
        "a text too long for a quote's PDF is a 400",
        endless.filter(([, status]) => status !== 400),
        [],
      ),
      equal(
        "a valid VAT number creates the customer",
        [created.status, id !== ""],
        [200, true],
      ),
      equal("PostgreSQL holds only the valid one, VAT compact", stored.value, [
        {
          _id: id,
          kind: "business",
          vatNumber: "BE0123456749",
          email: NEW_CUSTOMER.email,
        },
      ]),
      equal(
        "a search finds the customer however its VAT number is written",
        found,
        VAT_SPELLINGS.map((spelling) => [spelling, [id]]),
      ),
    ],
    { critical: true },
  );
  const active = await call(
    context,
    backend,
    "delete the active customer",
    `/api/helio/customers/delete?id=${id}`,
    { token: owner.token, method: "DELETE" },
  );
  const archived = await call(
    context,
    backend,
    "archive the customer",
    `/api/helio/customers/archive?ids=${id}`,
    { token: owner.token, method: "PUT" },
  );
  const removed = await call(
    context,
    backend,
    "delete the archived customer",
    `/api/helio/customers/delete?id=${id}`,
    { token: owner.token, method: "DELETE" },
  );
  const gone = await query(
    context,
    "psql looks for the deleted customer",
    `(select count(*) from ${CUSTOMERS} where _id = ${literal(id)})`,
  );
  context.expect(gone.step, [
    equal("deleting an active customer is a 409", active.status, 409),
    equal(
      "archiving answers 200 and archives it",
      [archived.status, pick(archived.body, "archivedCount") ?? null],
      [200, 1],
    ),
    equal("deleting the archived customer answers 200", removed.status, 200),
    equal("PostgreSQL no longer holds it", gone.value, 0),
  ]);
}

const helioData: Journey = {
  title:
    "Helio's tables live in the DMS's tenant schema, as the `helio_*` tables the template names, and its customers hold the fields `Customer` declares: the list answers every stored row, the Projects page's first 25 projects answer within 2 s, the guarded routes refuse a request without a token, a business needs a valid VAT number and is found by it with or without its dots, and only an archived customer can be deleted",
  entryPoint:
    "`/api/helio/customers/list`, `new`, `archive` and `delete`, `/api/helio/projects/list`, and the guarded `/api/helio/crm`, `/api/helio/project-detail` and `/api/helio/dashboard` routes, which the pages of the dashboard call",
  async run(context) {
    const project = await scaffolded(context);
    const backend = await startBackend(context, project, {
      env: SIMULATORS_OFF,
    });
    await provisioned(
      context,
      backend.app,
      "psql reads the default tenant's provisioning",
    );
    const owner = await createOwner(context, backend);
    await checkStoredSchema(context);
    const customerId = await checkStoredCustomers(context, backend, owner);
    await checkProjectsList(context, backend, owner);
    await checkGuards(context, backend, owner, customerId);
    await checkCustomerWrites(context, backend, owner);
  },
};

/** The one Helio table a start leaves empty: a row of it is written when a ticket is deleted. */
const RETIRED_NUMBERS = `${TENANT_SCHEMA}.helio_retired_ticket_numbers`;

const COUNTS = `(select coalesce(json_object_agg(table_schema || '.' || table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text::int order by table_schema collate "C", table_name collate "C"), '{}') from information_schema.tables where (table_schema = ${literal(TENANT_SCHEMA)} and table_name like 'helio\\_%') or (table_schema, table_name) in (('dms-core', 'tenants'), ('dms-tenant', 'mailing_templates'), ('dms-tenant', 'media_folders'), ('dms-tenant', 'seeded_plan_offers'), ('dms-core', 'plans')))`;

/** A page an operator takes off the Starter plan, and one the plan was never offered, as if a new version had just registered it. */
const REMOVED_PAGE = "helio.invoices";
const NEW_PAGE = "helio.dashboard";
const STARTER = `_id = 'helio-plan-starter'`;
const GRANT_POLLS = 60;
const GRANT_POLL_MS = 500;

async function editStarterPlan(context: JourneyContext): Promise<void> {
  await execute(
    context,
    "psql takes a page off the Starter plan, and another one off all it was offered",
    `update "dms-core".plans set permissions = permissions - ${literal(REMOVED_PAGE)} - ${literal(NEW_PAGE)} where ${STARTER}; update ${helioTable("seeded_plan_offers")} set permissions = permissions - ${literal(NEW_PAGE)} where ${STARTER}`,
  );
}

/** Checks the edited plan once the start has gone through the plans, which it does in the background. */
async function checkStarterPlan(context: JourneyContext): Promise<void> {
  const holds = (page: string) =>
    `(select permissions ? ${literal(page)} from "dms-core".plans where ${STARTER})`;
  const readPlan = () =>
    query(
      context,
      "psql reads the Starter plan",
      `json_build_array(${holds(NEW_PAGE)}, ${holds(REMOVED_PAGE)})`,
    );
  let plan = await readPlan();
  for (
    let poll = 0;
    poll < GRANT_POLLS && items(plan.value)[0] !== true;
    poll++
  ) {
    await sleep(GRANT_POLL_MS);
    plan = await readPlan();
  }
  context.expect(plan.step, [
    equal(
      "the second start gives the plan the page it was never offered, and not the one an operator removed",
      plan.value,
      [true, false],
    ),
  ]);
}

const restart: Journey = {
  title:
    "the first start provisions the default tenant with every Helio step, and a second start on the same database writes no Helio data twice: every demo collection and the tenants, plans, e-mail templates and media folders Helio provisions keep their counts, a plan gets a page registered since but not one an operator removed, and the setup token the second start prints creates the owner",
  entryPoint:
    "Ctrl+C on `pnpm dev` with `HELIO_SIMULATORS=off`, then `pnpm dev` again before the onboarding",
  async run(context) {
    const project = await scaffolded(context);
    const first = await startBackend(context, project, { env: SIMULATORS_OFF });
    await provisioned(
      context,
      first.app,
      "psql reads the default tenant's provisioning",
    );
    const before = await query(
      context,
      "psql counts the rows after the first start",
      COUNTS,
    );
    const stopped = await context.stop("Ctrl+C", first.app);
    context.expect(stopped.step, [
      interrupted(stopped),
      equal(
        "the first start wrote rows in every table counted",
        [
          keys(before.value).length > 4,
          keys(before.value).filter(
            (table) =>
              pick(before.value, table) === 0 && table !== RETIRED_NUMBERS,
          ),
        ],
        [true, []],
      ),
    ]);
    await editStarterPlan(context);
    const second = await startBackend(context, project, {
      env: SIMULATORS_OFF,
    });
    await provisioned(
      context,
      second.app,
      "psql reads the default tenant's provisioning again",
    );
    const after = await query(
      context,
      "psql counts the rows after the second start",
      COUNTS,
    );
    context.expect(after.step, [
      equal("the second start changed no count", after.value, before.value),
    ]);
    await checkStarterPlan(context);
    await createOwner(context, second);
  },
};

export const backendJourneys = {
  ...homeJourneys,
  ...ruleJourneys,
  ...serverJourneys,
  ...workspaceJourneys,
  "helio-data": helioData,
  restart,
};
