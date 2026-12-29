import {
  equal,
  exitIs,
  type Journey,
  type JourneyContext,
} from "./harness.mts";
import { text, type Json } from "./json.mts";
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
} from "./project.mts";
import { provisioned } from "./provisioning.mts";
import type { Workspace } from "./walk-rows.mts";

/** How many rows each of the two servers creates at once. */
const BURST = 12;
/** The text or amount of the rows created here, which tells them from the seeded ones. */
const MARK = "two-servers";
const MARK_AMOUNT = 34_737;

/** A member of one workspace, and the servers that answer them. */
interface Office extends Workspace {
  context: JourneyContext;
  servers: [Api, Api];
}

/** What Helio numbers: where its rows are, how one is created, and which ones this journey created. */
interface Numbered {
  name: string;
  table: string;
  route: string;
  created: string;
  body: Record<string, Json>;
}

const INVOICES: Numbered = {
  name: "invoices",
  table: helioTable("helio_invoices"),
  route: "/api/helio/invoices/new",
  created: `"amountExcl" = ${MARK_AMOUNT}`,
  body: {
    status: "draft",
    issuedAt: new Date().toISOString(),
    vatRate: 0.21,
    paymentMethod: "transfer",
    amountExcl: MARK_AMOUNT,
  },
};

const QUOTES: Numbered = {
  name: "quotes",
  table: helioTable("helio_quotes"),
  route: "/api/helio/quotes/new",
  created: `subtotal = ${MARK_AMOUNT}`,
  body: {
    vatRate: 0.21,
    lines: [
      { product: "prod-01", label: MARK, qty: 1, unitPrice: MARK_AMOUNT },
    ],
  },
};

const TICKETS: Numbered = {
  name: "tickets",
  table: helioTable("helio_tickets"),
  route: "/api/helio/tickets/new",
  created: `subject = ${literal(MARK)}`,
  body: {
    subject: MARK,
    category: "other",
    priority: "normal",
    status: "new",
    channel: "phone",
  },
};

/** Creates `count` rows on each server, all at once, and answers the statuses, lowest first. */
async function createAtOnce(
  { context, servers, tenant, token }: Office,
  { name, route, body }: Numbered,
  count: number,
  fields: { number?: string },
): Promise<number[]> {
  const customer = await query(
    context,
    "psql finds a customer",
    `(select min(_id) from ${helioTable("helio_customers")} where _instance = ${literal(tenant)})`,
  );
  const replies = await Promise.all(
    servers.flatMap((server) =>
      Array.from({ length: count }, () =>
        call(context, server, `create one of the ${name}`, route, {
          token,
          body: { ...body, customer: text(customer.value), ...fields },
        }),
      ),
    ),
  );
  return replies.map(({ status }) => status).sort((a, b) => a - b);
}

/** Rows created without a number each get their own, and none is skipped. */
async function checkGivenNumbers(
  office: Office,
  numbered: Numbered,
): Promise<void> {
  const { name, table, created } = numbered;
  const statuses = await createAtOnce(office, numbered, BURST, {});
  const stored = await query(
    office.context,
    `psql reads the numbers of the ${name}`,
    `(select json_build_array(count(*), count(distinct number), max(right(number, 4)::int) - min(right(number, 4)::int) + 1) from ${table} where _instance = ${literal(office.tenant)} and ${created})`,
  );
  const total = 2 * BURST;
  office.context.expect(stored.step, [
    equal(
      `both servers create all the ${name}`,
      statuses,
      Array.from({ length: total }, () => 200),
    ),
    equal(
      `the ${name} have distinct numbers that follow each other`,
      stored.value,
      [total, total, total],
    ),
  ]);
}

/** Of two rows with one typed number, the first keeps it and the other is refused. */
async function checkTypedNumber(
  office: Office,
  numbered: Numbered,
): Promise<void> {
  const statuses = await createAtOnce(office, numbered, 1, {
    number: "T-SERVERS",
  });
  office.context.expect(
    `each server creates one of the ${numbered.name} with one number`,
    [equal("one of the two is refused", statuses, [200, 400])],
  );
}

const twoServers: Journey = {
  title:
    "two servers over one database number the invoices, the quotes and the tickets of a workspace as one: those created at once on both have distinct numbers",
  entryPoint: "two `pnpm dev` with one `DATABASE_URL`, as two replicas run",
  async run(context) {
    const project = await scaffolded(context);
    const env = { HELIO_SIMULATORS: "off" };
    const first = await startBackend(context, project, { env });
    await provisioned(
      context,
      first.app,
      "psql reads the default tenant's provisioning",
    );
    const copy = `${project}-second`;
    const copied = await context.command("copy the project", "cp", [
      "-a",
      "--reflink=auto",
      project,
      copy,
    ]);
    context.expect(copied.step, [exitIs(copied, 0)], { critical: true });
    const second = await startBackend(context, copy, { env });
    await createOwner(context, first);
    const member = await signUp(context, first, "servers");
    await execute(
      context,
      "psql gives the workspace a plan with the service desk",
      `update ${helioTable("tenant_subscriptions")} set "planId" = 'helio-plan-pro', status = 'active' where _instance = ${literal(member.tenant)}`,
    );
    await call(context, first, "seed", "/api/helio/customers/list?limit=1", {
      token: member.token,
    });
    const office: Office = { ...member, context, servers: [first, second] };
    for (const numbered of [INVOICES, QUOTES, TICKETS])
      await checkGivenNumbers(office, numbered);
    for (const numbered of [INVOICES, TICKETS])
      await checkTypedNumber(office, numbered);
  },
};

export const serverJourneys = { "two-servers": twoServers };
