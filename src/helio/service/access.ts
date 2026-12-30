import type {
  ControllerClass,
  RequestContext,
} from "@antelopejs/interface-api";
import { HTTPResult } from "@antelopejs/interface-api";
import type { User } from "@antelopejs/interface-dms/auth/db";
import { callerPermissions, mayRun } from "../shared/table-access";

/** Refuses (403) a caller who may not run `action` on `controller`. */
export async function assertCan(
  controller: ControllerClass,
  action: "list" | "edit",
  ctx: RequestContext,
  user: User,
): Promise<void> {
  const permissions = await callerPermissions(ctx, user);
  if (!(await mayRun(permissions, controller, action))) {
    throw new HTTPResult(403, { message: "$helio.service.errors.forbidden" });
  }
}
