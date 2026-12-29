import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  equal,
  exitIs,
  sleep,
  type Journey,
  type JourneyContext,
} from "./harness.mts";
import { isNumber, items, keys, pick, text, type Json } from "./json.mts";
import { firstReminders, provisioned } from "./provisioning.mts";
import {
  call,
  createOwner,
  DATABASE,
  helioTable,
  literal,
  PASSWORD,
  query,
  scaffolded,
  startBackend,
  type Api,
  type Reply,
} from "./project.mts";
import {
  ACTIONS,
  importFile,
  NEW_ROWS,
  PUBLIC_WRITES,
  RECORDS,
  REFUSED_IMPORTS,
  TABLE_WRITES,
} from "./walk-recipes.mts";
import {
  checkIds,
  digests,
  ELSEWHERE,
  helioColumns,
  LEAK_NUMBER,
  LEAK_TEXT,
  plant,
  rowId,
  type Workspace,
} from "./walk-rows.mts";

const EXPORT_ATTEMPTS = 50;
const EXPORT_POLL_MS = 100;

/** The instant the backend's clock is fixed at, so two readings of a route differ only by the rows they read. */
const NOW = "2026-06-15T09:00:00Z";

/** Fixes the clock and lists the routes the running project registered; the journey adds it to its copy of the template. */
const ROUTE_LIST = `import "./capture-clock";
import { Controller, Get, getRegisteredRoutes } from "@antelopejs/interface-api";

export class RouteList extends Controller("/walk/routes") {
  @Get("list")
  list() {
    return getRegisteredRoutes().map(({ method, location }) => ({ method, location }));
  }
}
`;

/** The PostgreSQL schemas of the DMS and its modules: a table under another one belongs to no workspace. */
const MODULE_SCHEMAS = [
  "__antelope",
  "dms-api",
  "dms-core",
  "dms-database",
  "dms-tenant",
  "dms_automation",
  "event-store",
  "event-store-database",
];

export interface Route {
  method: string;
  location: string;
}

/** What a walk needs: the API, workspace B, and the Helio routes the backend registered. */
interface Walk {
  context: JourneyContext;
  api: Api;
  member: Workspace;
  routes: Route[];
}

/** One answered route. */
interface Answer {
  route: string;
  status: number;
  body: string;
  /** How many rows a list counts, all its pages together; 0 for any other answer. */
  total: number;
}

function answerOf(route: string, { status, body }: Reply): Answer {
  const total = pick(body, "total");
  return {
    route,
    status,
    body: JSON.stringify(body),
    total: isNumber(total) ? total : 0,
  };
}

const isMarked = ({ body }: Answer): boolean =>
  body.includes(LEAK_TEXT) || body.includes(String(LEAK_NUMBER));

/** What a table answers to an action it does not have. */
const NOT_SERVED = /Archive field not configured|unknown_footer_summary/;

/** Whether a route refused B's member an action it has. */
const isRefused = ({ status, body }: Answer): boolean =>
  (status < 200 || status > 299) && !NOT_SERVED.test(body);

/** The Helio routes among `listed`, each once. */
export function helioRoutes(listed: Json): Route[] {
  const routes = new Map<string, Route>();
  for (const entry of items(listed)) {
    const method = text(pick(entry, "method")).toUpperCase();
    const location = text(pick(entry, "location"));
    if (location.split("/").includes("helio"))
      routes.set(`${method} ${location}`, { method, location });
  }
  return [...routes.values()];
}

function send(
  walk: Walk,
  method: string,
  path: string,
  content: { body?: Json; raw?: string } = {},
): Promise<Reply> {
  return call(walk.context, walk.api, `${method} ${path}`, path, {
    token: walk.member.token,
    language: "en",
    method,
    ...content,
  });
}

/** The tables of Helio that list their rows, such as `/api/helio/quotes`. */
function listedTables(routes: Route[]): string[] {
  return routes
    .filter(({ location }) => /^\/api\/.*\/list$/.test(location))
    .map(({ location }) => location.slice(0, -"/list".length));
}

/** The most rows a list answers. */
const PAGE = 100;

async function firstId(walk: Walk, table: string): Promise<string> {
  const listed = await send(walk, "GET", `${table}/list?limit=${PAGE}`);
  const rows = items(pick(listed.body, "results"));
  return rows.map((row) => text(pick(row, "_id"))).sort()[0] ?? "";
}

/** Starts an export, waits for it and downloads it, as the table's Export button does. */
async function readExport(walk: Walk, table: string): Promise<Reply> {
  const started = await send(walk, "GET", `${table}/export/start`);
  const job = text(pick(started.body, "jobId"));
  for (let attempt = 0; attempt < EXPORT_ATTEMPTS; attempt += 1) {
    const status = await send(walk, "GET", `${table}/export/status/${job}`);
    if (text(pick(status.body, "status")) !== "pending") break;
    await sleep(EXPORT_POLL_MS);
  }
  return send(walk, "GET", `${table}/export/download/${job}`);
}

/** The path of a GET route, opened on the record `id`. */
function readingPath(location: string, id: string): string {
  const path = location
    .replace(":family/:label", "panel/Walk")
    .replace(":id", id);
  if (location.endsWith("/summary")) return `${path}?ids=0`;
  if (location.endsWith("/count/batch")) return `${path}?query=all%3F`;
  return `${path}?limit=${PAGE}&id=${id}&ids=${id}`;
}

/** Calls every GET route of Helio as a member of B, on the record `id`, or on a seeded one of B without it. */
async function readAll(walk: Walk, id?: string): Promise<Answer[]> {
  const answers: Answer[] = [];
  const firstIds = new Map<string, string>();
  for (const table of listedTables(walk.routes))
    firstIds.set(table, await firstId(walk, table));
  for (const { method, location } of walk.routes) {
    if (method !== "GET" || location.includes(":exportId")) continue;
    if (location.endsWith("/export/start")) {
      const table = location.slice(0, -"/export/start".length);
      answers.push(answerOf(location, await readExport(walk, table)));
      continue;
    }
    const table = [...firstIds.keys()].find((name) =>
      location.startsWith(`${name}/`),
    );
    const seeded = RECORDS.find(([part]) => location.includes(part))?.[1];
    const own =
      seeded === undefined
        ? (firstIds.get(table ?? "") ?? "none")
        : rowId(walk.member.tenant, seeded);
    const path = readingPath(location, id ?? own);
    answers.push(answerOf(location, await send(walk, "GET", path)));
  }
  return answers;
}

/**
 * The values of an answer in a fixed order: rows that sort equal come back in any. A list of more than one page holds
 * any of them, so its count stands for it. A sum is rounded: its last digits follow the order it adds in.
 */
function valuesOf({ body, total }: Answer): string[] {
  if (total > PAGE) return [String(total)];
  const rounded = body.replace(/\d+\.\d{6,}/g, (sum) => Number(sum).toFixed(5));
  return rounded.split(/[[\]{},\\"]+/).sort();
}

/** The routes B reads differently once the rows of the others changed, each with the values it lost and gained. */
function changedRoutes(before: Answer[], after: Answer[]): string[] {
  return before.flatMap((answer, index) => {
    const again = after[index];
    const then = valuesOf(answer);
    const now = again === undefined ? [] : valuesOf(again);
    if (then.join() === now.join()) return [];
    const lost = then.filter((value) => !now.includes(value)).slice(0, 3);
    const gained = now.filter((value) => !then.includes(value)).slice(0, 3);
    return [`${answer.route}: ${lost.join(" ")} -> ${gained.join(" ")}`];
  });
}

/** A value as the form of a table sends it: a related record is its id. */
function formValue(value: Json): Json {
  if (Array.isArray(value)) return value.map(formValue);
  const fields = keys(value);
  if (fields.includes("_id")) return pick(value, "_id") ?? null;
  if (fields.length === 0) return value;
  return Object.fromEntries(
    fields.map((key) => [key, formValue(pick(value, key) ?? null)]),
  );
}

/** The body that creates a row like the first one of `table`. */
async function newRow(walk: Walk, table: string): Promise<Json> {
  const id = await firstId(walk, table);
  const { body } = await send(walk, "GET", `${table}/get?id=${id}`);
  const extra = NEW_ROWS.get(table.split("/").at(-1) ?? "") ?? {};
  const fields = new Map<string, Json>();
  for (const key of keys(body))
    fields.set(key, formValue(pick(body, key) ?? null));
  for (const key of keys(extra)) fields.set(key, pick(extra, key) ?? null);
  fields.delete("_id");
  return Object.fromEntries([...fields].filter(([, value]) => value !== null));
}

/** Runs the writes a table serves on a row it creates, then on a row only the other workspaces have. */
async function writeTable(walk: Walk, table: string): Promise<Answer[]> {
  const answers: Answer[] = [];
  const isServed = (name: string) =>
    walk.routes.some(
      ({ method, location }) =>
        method !== "GET" && location === `${table}/${name}`,
    );
  const write = async (
    method: string,
    name: string,
    parameters = "",
    body?: Json,
  ) => {
    if (!isServed(name)) return undefined;
    const path = `${table}/${name}${parameters}`;
    const reply = await send(walk, method, path, { body });
    answers.push(answerOf(path, reply));
    return reply;
  };
  const row = await newRow(walk, table);
  const created = await write("POST", "new", "", row);
  const id = text(pick(created?.body, "_id"));
  await write("PUT", "edit", `?id=${id}`, row);
  await write("PUT", "archive", `?ids=${id}`);
  await write("PUT", "restore", `?ids=${id}`);
  await write("PUT", "archive", `?ids=${id}`);
  await write("DELETE", "delete", `?id=${id}`);
  const accepted = answers.length;
  await write("PUT", "edit", `?id=${ELSEWHERE}`, row);
  await write("PUT", "archive", `?ids=${ELSEWHERE}`);
  await write("PUT", "restore", `?ids=${ELSEWHERE}`);
  await write("DELETE", "delete", `?id=${ELSEWHERE}`);
  if (!isServed("import")) return answers.slice(0, accepted);
  const path = `${table}/import`;
  const exported = text((await readExport(walk, table)).body);
  const raw = importFile(exported, row);
  const imported = await send(walk, "POST", path, { raw });
  return [...answers.slice(0, accepted), answerOf(path, imported)];
}

/** Runs every write that is no table route on a record only the other workspaces have, then on one of B. */
async function writeActions(walk: Walk): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (const { route, method = "POST", record, body } of ACTIONS) {
    const run = (id: string) =>
      send(walk, method, `${route.replace(":id", id)}?id=${id}&ids=${id}`, {
        body: body?.(walk.member.tenant) ?? {},
      });
    if (record === undefined) {
      answers.push(answerOf(route, await run("none")));
      continue;
    }
    const [table, status] = record;
    await run(ELSEWHERE);
    const found = await query(
      walk.context,
      `psql finds a ${status} row of ${table}`,
      `(select min(_id) from ${helioTable(table)} where _instance = ${literal(walk.member.tenant)} and status = ${literal(status)})`,
    );
    answers.push(answerOf(route, await run(text(found.value))));
  }
  return answers;
}

/** The writes Helio registers that the walk does not know: add them to `ACTIONS`. */
function unknownWrites(routes: Route[]): string[] {
  const known = [...ACTIONS.map(({ route }) => route), ...PUBLIC_WRITES];
  const tables = listedTables(routes);
  return routes
    .filter(({ method }) => method !== "GET")
    .map(({ location }) => location)
    .filter(
      (location) =>
        !known.includes(location) &&
        !tables.some((table) =>
          TABLE_WRITES.some((name) => location === `${table}/${name}`),
        ),
    );
}

/** Creates a workspace as the public sign-up form does, and logs its owner in. */
export async function signUp(
  context: JourneyContext,
  api: Api,
  name: string,
): Promise<Workspace> {
  const email = `${name}@example.com`;
  const signed = await call(context, api, `${name} signs up`, SIGN_UP, {
    body: {
      email,
      name,
      password: PASSWORD,
      workspaceName: `Workspace ${name}`,
      hasAcceptedLegal: true,
      extras: {},
    },
  });
  const login = await call(context, api, `${name} logs in`, "/api/auth/login", {
    body: { email, password: PASSWORD },
  });
  const tenant = text(pick(signed.body, "tenantId"));
  const token = text(pick(login.body, "access_token"));
  context.expect(
    signed.step,
    [
      equal(
        "the sign-up creates a workspace, and its owner logs in",
        [signed.status, tenant !== "", token !== ""],
        [200, true, true],
      ),
    ],
    { critical: true },
  );
  return { tenant, token };
}

const SIGN_UP = "/api/saas/register";

/** Runs SQL in the project's database; the journey ends when it fails. */
export async function execute(
  context: JourneyContext,
  name: string,
  sql: string,
): Promise<void> {
  const done = await context.psql(name, [
    "-v",
    "ON_ERROR_STOP=1",
    "-d",
    DATABASE,
    "-c",
    sql,
  ]);
  context.expect(done.step, [exitIs(done, 0)], { critical: true });
}

/** Checks what B's member reads before and after the rows of every other workspace are marked. */
async function checkReads(
  walk: Walk,
  mark: () => Promise<void>,
): Promise<void> {
  const before = await readAll(walk);
  await mark();
  const after = await readAll(walk);
  const elsewhere = await readAll(walk, ELSEWHERE);
  walk.context.expect("B's member calls every GET route", [
    equal(
      "every GET route of Helio answers B's member",
      before
        .filter(isRefused)
        .map(({ route, status, body }) => `${status} ${route} ${body}`),
      [],
    ),
    equal(
      "B reads the same once the rows of the others changed",
      changedRoutes(before, after),
      [],
    ),
    equal(
      "no route answers B a value of another workspace",
      [...after, ...elsewhere].filter(isMarked).map(({ route }) => route),
      [],
    ),
  ]);
}

/** Runs every write as B's member, and checks which rows it changed. */
async function checkWrites(walk: Walk, tables: string[]): Promise<void> {
  const { context, member, routes } = walk;
  const b = literal(member.tenant);
  const read = (whose: string, where: string) =>
    query(context, `psql reads ${whose} rows`, digests(tables, where));
  const others = await read("the others'", `_instance <> ${b}`);
  const own = await read("B's", `_instance = ${b}`);
  const answers: Answer[] = [];
  for (const table of listedTables(routes))
    answers.push(...(await writeTable(walk, table)));
  answers.push(...(await writeActions(walk)));
  const othersAfter = await read("the others'", `_instance <> ${b}`);
  const ownAfter = await read("B's", `_instance = ${b}`);
  const changed = (before: Json, after: Json) =>
    keys(before).filter((table) => pick(before, table) !== pick(after, table));
  context.expect(othersAfter.step, [
    equal(
      "the walk knows every write Helio registers",
      unknownWrites(routes),
      [],
    ),
    equal(
      "every write succeeds on B's own rows, but the imports the DMS refuses",
      answers
        .filter(
          (answer) =>
            isRefused(answer) !== REFUSED_IMPORTS.includes(answer.route),
        )
        .map(({ route, status, body }) => `${status} ${route} ${body}`),
      [],
    ),
    equal(
      "no write answers B a value of another workspace",
      answers.filter(isMarked).map(({ route }) => route),
      [],
    ),
    equal(
      "B's writes change no row of another workspace, nor one of no workspace",
      changed(others.value, othersAfter.value),
      [],
    ),
    equal(
      "B's writes change its own rows",
      changed(own.value, ownAfter.value).length > 0,
      true,
    ),
  ]);
}

async function checkSchemas(context: JourneyContext): Promise<void> {
  const schemas = await query(
    context,
    "psql lists the schemas that hold tables",
    "(select json_agg(distinct table_schema) from information_schema.tables where table_schema not in ('pg_catalog', 'information_schema'))",
  );
  context.expect(schemas.step, [
    equal(
      "the template registers no table outside of the tenant schema",
      items(schemas.value).filter(
        (name) => !MODULE_SCHEMAS.includes(text(name)),
      ),
      [],
    ),
  ]);
}

/**
 * Walks every Helio route as a member of workspace B: its reads before and after every row of the other workspaces is
 * marked, then its writes. An action a plan can lock and one no role grants stay open to a platform owner alone, so
 * B's member is made one; the workspace of a request stays the one of its token.
 */
export async function walkWorkspaces(
  context: JourneyContext,
  api: Api,
  routes: Route[],
): Promise<void> {
  const a = await signUp(context, api, "walk-a");
  const b = await signUp(context, api, "walk-b");
  await execute(
    context,
    "psql gives B's member every permission",
    `update "dms-core".users set owner = true where email = 'walk-b@example.com'; delete from "dms-tenant".tenant_subscriptions where _instance = ${literal(b.tenant)}`,
  );
  const walk: Walk = { context, api, member: b, routes };
  const columns = await helioColumns(context);
  const tables = [...columns.keys()];
  await checkSchemas(context);
  await checkReads(walk, async () => {
    await send({ ...walk, member: a }, "GET", "/api/helio/customers/list");
    await checkIds(context, tables, b, "once seeded");
    const sql = [...columns].map(([table, names]) => plant(table, names, a, b));
    await execute(context, "psql marks the rows outside of B", sql.join(";\n"));
  });
  await checkWrites(walk, tables);
  await checkIds(context, tables, b, "after its writes");
}

const isolation: Journey = {
  title:
    "a member of a workspace reads and changes only that workspace's Helio data, whichever route it calls: once every row of the other workspaces is marked, no route answers a mark, and after every write no row outside of the workspace has changed; no id of its rows exists in another workspace",
  entryPoint:
    "every route Helio registers, called with the token of a workspace created at the public sign-up",
  async run(context) {
    const project = await scaffolded(context);
    const home = join(project, "src", "home.ts");
    context.edit(
      "add the route list",
      join(project, "src", "route-list.ts"),
      ROUTE_LIST,
    );
    context.edit(
      "load the route list",
      home,
      `import "./route-list";\n${readFileSync(home, "utf8")}`,
    );
    const backend = await startBackend(context, project, {
      env: { HELIO_SIMULATORS: "off", HELIO_NOW: NOW },
    });
    await provisioned(
      context,
      backend.app,
      "psql reads the default tenant's provisioning",
    );
    await createOwner(context, backend);
    await firstReminders(context);
    const listed = await call(context, backend, "routes", "/walk/routes/list");
    const routes = helioRoutes(listed.body);
    context.expect(
      listed.step,
      [equal("the backend lists its Helio routes", routes.length > 0, true)],
      { critical: true },
    );
    await walkWorkspaces(context, backend, routes);
  },
};

export const workspaceJourneys = { "workspace-isolation": isolation };
