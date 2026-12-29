import {
  equal,
  exitIs,
  type Journey,
  type JourneyContext,
} from "./harness.mts";
import { text } from "./json.mts";
import { signUp } from "./journeys-workspaces.mts";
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

const INVOICES = helioTable("helio_invoices");
const NEW_INVOICE = "/api/helio/invoices/new";
/** How many invoices each of the two servers creates at once. */
const BURST = 12;
/** The amount of those invoices, which tells them from the seeded ones. */
const BURST_AMOUNT = 34_737;

/** A member of one workspace, and the servers that answer them. */
interface Office extends Workspace {
  context: JourneyContext;
  servers: [Api, Api];
}

/** Creates `count` invoices on each server, all at once, and answers the statuses, lowest first. */
async function createAtOnce(
  { context, servers, tenant, token }: Office,
  count: number,
  fields: { number?: string },
): Promise<number[]> {
  const customer = await query(
    context,
    "psql finds a customer",
    `(select min(customer) from ${INVOICES} where _instance = ${literal(tenant)} and status = 'draft')`,
  );
  const body = {
    customer: text(customer.value),
    status: "draft",
    issuedAt: new Date().toISOString(),
    vatRate: 0.21,
    paymentMethod: "transfer",
    amountExcl: BURST_AMOUNT,
    ...fields,
  };
  const replies = await Promise.all(
    servers.flatMap((server) =>
      Array.from({ length: count }, () =>
        call(context, server, "create an invoice", NEW_INVOICE, {
          token,
          body,
        }),
      ),
    ),
  );
  return replies.map(({ status }) => status).sort((a, b) => a - b);
}

/** Invoices created without a number each get their own, and none is skipped. */
async function checkGivenNumbers(office: Office): Promise<void> {
  const statuses = await createAtOnce(office, BURST, {});
  const stored = await query(
    office.context,
    "psql reads the numbers given",
    `(select json_build_array(count(*), count(distinct number), max(right(number, 4)::int) - min(right(number, 4)::int) + 1) from ${INVOICES} where _instance = ${literal(office.tenant)} and "amountExcl" = ${BURST_AMOUNT})`,
  );
  const created = 2 * BURST;
  office.context.expect(stored.step, [
    equal(
      "both servers create every invoice",
      statuses,
      Array.from({ length: created }, () => 200),
    ),
    equal(
      "the invoices have distinct numbers that follow each other",
      stored.value,
      [created, created, created],
    ),
  ]);
}

/** Of two invoices with one typed number, the first keeps it and the other is refused. */
async function checkTypedNumber(office: Office): Promise<void> {
  const statuses = await createAtOnce(office, 1, { number: "TYPED-SERVERS" });
  office.context.expect("each server creates an invoice with one number", [
    equal("one of the two is refused", statuses, [200, 400]),
  ]);
}

const twoServers: Journey = {
  title:
    "two servers over one database number the invoices of a workspace as one: those created at once on both have distinct numbers",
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
    await call(context, first, "seed", "/api/helio/customers/list?limit=1", {
      token: member.token,
    });
    const office: Office = { ...member, context, servers: [first, second] };
    await checkGivenNumbers(office);
    await checkTypedNumber(office);
  },
};

export const serverJourneys = { "two-servers": twoServers };
