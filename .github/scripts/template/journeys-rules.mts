import { equal, type Journey, type JourneyContext } from "./harness.mts";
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
} from "./project.mts";
import { provisioned } from "./provisioning.mts";
import type { Workspace } from "./walk-rows.mts";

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
    await checkProjectAccess(context, backend);
  },
};

export const ruleJourneys = { "member-rules": memberRules };
