import assert from "node:assert";
import { mock } from "node:test";
import {
  GetModel,
  RegisterSchema,
} from "@antelopejs/interface-database-decorators";
import {
  DEFAULT_TENANT_ID,
  TENANT_SCHEMA_NAME,
} from "@antelopejs/interface-dms/constants";

interface Row {
  _id: string;
}

/** A change of `status`, as the page actions write it. */
interface Transition {
  expectedRevision: string;
  nextRevision: string;
  patch?: object;
}

interface StoredModel<T extends Row> {
  prototype: {
    get(id: string): Promise<T | undefined>;
    getAll(): Promise<T[]>;
    getBy(...args: never[]): Promise<T[]>;
    insert(...args: never[]): object;
    update(...args: never[]): object;
    delete(id: string): object;
  };
}

/**
 * Makes `model` answer from `rows` instead of a database, until
 * `mock.restoreAll()`. The rows are the store: a write changes them in place.
 * A `pluck` of its table answers in the default workspace only.
 */
export function storeRows<T extends Row>(
  model: StoredModel<T> & Parameters<typeof GetModel>[0],
  rows: T[],
) {
  void RegisterSchema(TENANT_SCHEMA_NAME);
  const { prototype } = model;
  const find = (id: string) => rows.find((row) => row._id === id);
  mock.method(prototype, "get", async (id: string) => find(id));
  mock.method(prototype, "getAll", async () => [...rows]);
  mock.method(
    prototype,
    "getBy",
    async (field: keyof T, ...values: unknown[]) =>
      rows.filter((row) => values.includes(row[field])),
  );
  mock.method(prototype, "insert", async (row: T | T[]) =>
    rows.push(...(Array.isArray(row) ? row : [row])),
  );
  mock.method(prototype, "delete", async (id: string) =>
    rows.splice(0, rows.length, ...rows.filter((row) => row._id !== id)),
  );
  mock.method(prototype, "update", async (id: string, changes: Partial<T>) =>
    Object.assign(find(id) ?? {}, changes),
  );
  const { table } = GetModel(model, DEFAULT_TENANT_ID);
  mock.method(table, "pluck", (...fields: (keyof T)[]) => ({
    run: async () =>
      rows.map((row) =>
        Object.fromEntries(fields.map((field) => [field, row[field]])),
      ),
  }));
}

/**
 * Makes the `atomicMutation` of `table` move the status of the row of `rows` it
 * names, as a database does: only from the status it expects, and to another.
 */
export function storeTransitions(
  table: { atomicMutation(...args: never[]): object },
  rows: (Row & { status: string })[],
) {
  mock.method(
    table,
    "atomicMutation",
    (id: string, { expectedRevision, nextRevision, patch }: Transition) => ({
      run: async () => {
        assert.notStrictEqual(nextRevision, expectedRevision);
        const row = rows.find(({ _id }) => _id === id);
        if (row?.status !== expectedRevision) return "conflict";
        Object.assign(row, patch, { status: nextRevision });
        return "applied";
      },
    }),
  );
}

/** Makes `table` read and insert the rows of `rows`, for the code that writes stored rows itself. */
export function storeTable(
  table: {
    get(...args: never[]): object;
    insert(...args: never[]): object;
  },
  rows: Row[],
) {
  mock.method(table, "get", (id: string) => ({
    run: async () => rows.find(({ _id }) => _id === id),
  }));
  mock.method(table, "insert", (row: Row) => ({
    run: async () => {
      rows.push(row);
      return [row._id];
    },
  }));
}
