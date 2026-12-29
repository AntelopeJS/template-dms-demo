import { equal, type JourneyContext } from "./harness.mts";
import { items, keys, pick, text } from "./json.mts";
import { helioTable, literal, query, TENANT_SCHEMA } from "./project.mts";

/** The marks of every row outside of workspace B once `plant` ran: what its texts start with, and its numbers. */
export const LEAK_TEXT = "LEAK-";
export const LEAK_NUMBER = 900_000_001;
/** The id of a row every other workspace holds in each table, and B does not. */
export const ELSEWHERE = "walk-elsewhere";

/** A workspace of the walk: its tenant and the token of its owner. */
export interface Workspace {
  tenant: string;
  token: string;
}

/** The `_id` of the seeded row `name` in a workspace that signed up. */
export const rowId = (tenant: string, name: string): string =>
  `${tenant}_${name}`;

/** The columns of every Helio table, by table: `[name, type]` each. */
export async function helioColumns(
  context: JourneyContext,
): Promise<Map<string, [name: string, type: string][]>> {
  const read = await query(
    context,
    "psql lists the columns of the Helio tables",
    `(select json_object_agg(table_name, columns) from (select table_name, json_agg(json_build_array(column_name, data_type)) as columns from information_schema.columns where table_schema = ${literal(TENANT_SCHEMA)} and table_name like 'helio\\_%' group by table_name) as tables)`,
  );
  return new Map(
    keys(read.value).map((table) => [
      table,
      items(pick(read.value, table)).map((column) => [
        text(pick(column, 0)),
        text(pick(column, 1)),
      ]),
    ]),
  );
}

/** The SQL that marks a column of a row outside of B, or nothing for a type that carries no mark. */
function markOf([name, type]: [name: string, type: string]): string[] {
  const column = `"${name}"`;
  if (type === "text")
    return [`${column} = ${literal(LEAK_TEXT)} || ${column}`];
  if (type === "jsonb")
    return [`${column} = jsonb_build_array(${literal(LEAK_TEXT)})`];
  if (/^(integer|bigint|numeric|double precision)$/.test(type))
    return [`${column} = ${column} * 0 + ${LEAK_NUMBER}`];
  return [];
}

/**
 * Marks the rows of `table` outside of B. A's rows are first copied to no workspace, where a query without a
 * workspace id reads, and each of the other workspaces gets a row under an id B does not have, a copy but for its
 * number, which no two invoices of a workspace share.
 */
export function plant(
  table: string,
  columns: [name: string, type: string][],
  a: Workspace,
  b: Workspace,
): string {
  const target = helioTable(table);
  const values = columns.filter(
    ([name]) => !["_id", "_instance"].includes(name),
  );
  const names = values.map(([name]) => `"${name}"`).join(", ");
  const copied = values
    .map(([name]) =>
      name === "number" ? `${literal(ELSEWHERE)} || "number"` : `"${name}"`,
    )
    .join(", ");
  const marks = values
    .filter(([name]) => name !== "_extra")
    .flatMap(markOf)
    .join(", ");
  const outside = `_instance <> ${literal(b.tenant)}`;
  return [
    `insert into ${target} (_instance, _id, ${names}) select '', _id, ${names} from ${target} where _instance = ${literal(a.tenant)}`,
    `insert into ${target} (_instance, _id, ${names}) select distinct on (_instance) _instance, ${literal(ELSEWHERE)}, ${copied} from ${target} where ${outside}`,
    `update ${target} set ${marks} where ${outside}`,
  ].join(";\n");
}

/**
 * What ties B's rows to another workspace: `shared`, the ids it has in common with one, and `foreign`, the values of
 * B's rows that are the id of a row only the others hold, alone or at the end of a link.
 */
function strays(tables: string[], b: Workspace): string {
  const every = tables
    .map(
      (table) =>
        `select ${literal(table)} as name, _instance = ${literal(b.tenant)} as own, _id as id, to_jsonb(row) - '_instance' as row from ${helioTable(table)} as row`,
    )
    .join(" union all ");
  return `(with rows as materialized (${every}),
    shared as (select distinct mine.name || ' ' || mine.id as entry from rows as mine join rows as other using (name, id) where mine.own and not other.own),
    named as (select distinct name || ' ' || (value #>> '{}') as entry, regexp_replace(value #>> '{}', '^.*[/=]', '') as id from rows, jsonb_path_query(row, 'strict $.** ? (@.type() == "string")') as value where own),
    alien as (select id from rows where not own except select id from rows where own)
    select json_build_object('shared', (select coalesce(json_agg(entry), '[]') from shared), 'foreign', (select coalesce(json_agg(entry), '[]') from named join alien using (id))))`;
}

/** Checks that no other workspace holds the id of a row of B, and that B's rows name no row of another workspace. */
export async function checkIds(
  context: JourneyContext,
  tables: string[],
  b: Workspace,
  when: string,
): Promise<void> {
  const found = await query(
    context,
    `psql compares the ids of B's rows with the others' ${when}`,
    strays(tables, b),
  );
  context.expect(found.step, [
    equal(
      "no row of another workspace has the id of a row of B",
      items(pick(found.value, "shared")).slice(0, 5),
      [],
    ),
    equal(
      "B's rows name no row of another workspace",
      items(pick(found.value, "foreign")).slice(0, 5),
      [],
    ),
  ]);
}

/** One digest per Helio table of the rows `where` selects. */
export function digests(tables: string[], where: string): string {
  const each = tables.map(
    (table) =>
      `${literal(table)}, (select md5(string_agg(row::text, '' order by _instance, _id)) from ${helioTable(table)} as row where ${where})`,
  );
  return `json_build_object(${each.join(", ")})`;
}
