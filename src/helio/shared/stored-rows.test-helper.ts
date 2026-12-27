import { mock } from "node:test";
import { RegisterSchema } from "@antelopejs/interface-database-decorators";
import { TENANT_SCHEMA_NAME } from "@antelopejs/interface-dms/constants";

interface Row {
  _id: string;
}

interface StoredModel<T extends Row> {
  prototype: {
    get(id: string): Promise<T | undefined>;
    getAll(): Promise<T[]>;
    getBy(...args: never[]): Promise<T[]>;
    insert(...args: never[]): object;
    update(...args: never[]): object;
  };
}

/**
 * Makes `model` answer from `rows` instead of a database, until
 * `mock.restoreAll()`. The rows are the store: an update changes them in place.
 */
export function storeRows<T extends Row>(model: StoredModel<T>, rows: T[]) {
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
  mock.method(prototype, "insert", async (row: T) => rows.push(row));
  mock.method(prototype, "update", async (id: string, changes: Partial<T>) =>
    Object.assign(find(id) ?? {}, changes),
  );
}
