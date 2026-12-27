import type {
  ControllerClass,
  RequestContext,
} from "@antelopejs/interface-api";
import type { User } from "@antelopejs/interface-dms/auth/db";
import type { DataControllerCallback } from "@antelopejs/interface-data-api";
import type { Parameters } from "@antelopejs/interface-data-api/components";
import {
  isBoolean,
  isNumber,
  isObject,
  isText,
  type JsonObject,
  type JsonValue,
} from "./json";
import { callerPermissions, mayRun } from "./table-access";
import { resolveRequestTenantId } from "@antelopejs/interface-dms/request-tenant";

/**
 * Whether a parsed body is a JSON object, with JSON data all the way down. It
 * walks the tree with a stack rather than recursion, so a deeply nested body
 * cannot overflow the call stack.
 */
function isJsonObject(value: unknown): value is JsonObject {
  if (!isObject(value) || Array.isArray(value)) return false;
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const next = pending.pop();
    if (isObject(next)) {
      for (const item of Object.values(next)) pending.push(item);
    } else if (
      next !== null &&
      !isText(next) &&
      !isNumber(next) &&
      !isBoolean(next)
    ) {
      return false;
    }
  }
  return true;
}

/** The JSON object a `new` or `edit` request sent, or undefined when it sent anything else: its route then refuses the body. */
export function readBody(raw: Buffer | string): JsonObject | undefined {
  try {
    const parsed: unknown = JSON.parse(raw.toString());
    return isJsonObject(parsed)
      ? Object.fromEntries(Object.entries(parsed))
      : undefined;
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** The text a body field holds, or undefined when it holds anything else. */
export function textOf(value: JsonValue | undefined): string | undefined {
  return isText(value) ? value : undefined;
}

/** Whether a body leaves a field empty (0 and false are values). */
export const isBlank = (value: JsonValue | undefined): boolean =>
  value === undefined || value === null || value === "";

/**
 * A data API route whose body gets the values `fill` writes in before the
 * route runs. A guard only gets a parsed copy of the body, so defaults that
 * need the database (the next number, the settings) are written here and the
 * amended object is handed on (the data API takes a parsed body since
 * interface-data-api#43); the route's permission check, guard and
 * validation then see them as sent. `fill` also gets the caller's workspace,
 * whose rows it reads: a caller who may not add a row goes to the route as they
 * came, which refuses them before anything is read.
 */
export function withBodyDefaults(
  route: DataControllerCallback,
  fill: (body: JsonObject, tenantId: string) => Promise<void>,
): DataControllerCallback {
  return {
    ...route,
    func: async function (
      this: { constructor: ControllerClass },
      ctx: RequestContext,
      params: Parameters.NewParameters,
      raw: Buffer | string,
      ...rest: [user: User, ...args: unknown[]]
    ) {
      const body = readBody(raw);
      const permissions = await callerPermissions(ctx, rest[0]);
      if (!body || !(await mayRun(permissions, this.constructor, "add"))) {
        const untouched: unknown = route.func.call(
          this,
          ctx,
          params,
          raw,
          ...rest,
        );
        return untouched;
      }
      await fill(body, await resolveRequestTenantId(ctx));
      const created: unknown = route.func.call(
        this,
        ctx,
        params,
        body,
        ...rest,
      );
      return created;
    },
  };
}
