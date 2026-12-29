import type { HTTPResult, RequestContext } from "@antelopejs/interface-api";
import type { DataControllerCallback } from "@antelopejs/interface-data-api";
import { IsDuplicateKeyError } from "@antelopejs/interface-database";
import { resolveRequestTenantId } from "@antelopejs/interface-dms/request-tenant";

/** How often a write runs again because another server stored its number first. */
const MAX_ATTEMPTS = 20;

/**
 * The writes of a table that numbers its rows. The unique index on its
 * `number` stores one row per number and workspace, whichever server writes
 * it, and nothing of a refused write is kept.
 *
 * `untilNumbered` runs a write again while another one stores its number
 * first. The next run reads the numbers again: it takes the number after, or
 * refuses a typed one as taken. `numberTaken` is the answer once every number
 * tried was lost.
 *
 * `inTurn` makes a route that writes the table run once the write before it in
 * the same workspace ended, so the requests of one server never compete for a
 * number. Those of several servers do: the one that loses runs again.
 */
export function numberedWrites(numberTaken: () => HTTPResult) {
  async function untilNumbered<T>(write: () => Promise<T> | T): Promise<T> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        return await write();
      } catch (error) {
        if (!IsDuplicateKeyError(error) || !error.fields.includes("number"))
          throw error;
      }
    }
    throw numberTaken();
  }

  const lastWrites = new Map<string, Promise<unknown>>();

  function inTurn(route: DataControllerCallback): DataControllerCallback {
    return {
      ...route,
      func: async function (
        this: unknown,
        ctx: RequestContext,
        ...rest: [params?: unknown, ...args: unknown[]]
      ) {
        const tenantId = await resolveRequestTenantId(ctx);
        const previous = lastWrites.get(tenantId);
        const write = Promise.allSettled([previous]).then<unknown>(() =>
          untilNumbered(() => route.func.call(this, ctx, ...rest)),
        );
        lastWrites.set(tenantId, write);
        try {
          return await write;
        } finally {
          if (lastWrites.get(tenantId) === write) lastWrites.delete(tenantId);
        }
      },
    };
  }

  return { untilNumbered, inTurn };
}
