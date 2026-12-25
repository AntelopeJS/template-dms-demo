import type { JourneyContext } from "./harness.mts";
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
 * workspace id reads, and each of the other workspaces gets a row under an id B does not have.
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
  const marks = values
    .filter(([name]) => name !== "_extra")
    .flatMap(markOf)
    .join(", ");
  const outside = `_instance <> ${literal(b.tenant)}`;
  return [
    `insert into ${target} (_instance, _id, ${names}) select '', _id, ${names} from ${target} where _instance = ${literal(a.tenant)}`,
    `insert into ${target} (_instance, _id, ${names}) select distinct on (_instance) _instance, ${literal(ELSEWHERE)}, ${names} from ${target} where ${outside}`,
    `update ${target} set ${marks} where ${outside}`,
  ].join(";\n");
}

/** One digest per Helio table of the rows `where` selects. */
export function digests(tables: string[], where: string): string {
  const each = tables.map(
    (table) =>
      `${literal(table)}, (select md5(string_agg(row::text, '' order by _instance, _id)) from ${helioTable(table)} as row where ${where})`,
  );
  return `json_build_object(${each.join(", ")})`;
}
