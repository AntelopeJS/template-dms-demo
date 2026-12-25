import type {
  ControllerClass,
  RequestContext,
} from "@antelopejs/interface-api";
import { GetMetadata } from "@antelopejs/interface-core";
import { GetModel } from "@antelopejs/interface-database-decorators";
import type { User } from "@antelopejs/interface-dms/auth/db";
import { TableViewMeta } from "@antelopejs/interface-dms/base/table-view";
import { RoleModel, TenantMemberModel } from "@antelopejs/interface-dms/db";
import {
  GetEffectiveUserPermissions,
  HasAnyPermission,
} from "@antelopejs/interface-dms/permissions";
import { getRequestTenantId } from "@antelopejs/interface-dms/request-tenant";

/** The permissions a caller holds in the workspace of the request. */
export async function callerPermissions(
  ctx: RequestContext,
  user: User,
): Promise<Set<string>> {
  const tenantId = getRequestTenantId(ctx);
  const member = await GetModel(TenantMemberModel, tenantId).getByUser(
    user._id,
  );
  return GetEffectiveUserPermissions(
    user,
    tenantId,
    member?.roleIds ?? [],
    GetModel(RoleModel, tenantId),
  );
}

/**
 * Whether `permissions` lets its holder run `action` on the rows of
 * `controller`, as the controller's own route decides: the permission of that
 * action on one of the tables showing them. Code that reads those rows another
 * way, or before the route runs, asks it too.
 */
export function mayRun(
  permissions: Set<string>,
  controller: ControllerClass,
  action: "list" | "add",
): Promise<boolean> {
  const meta = GetMetadata(controller, TableViewMeta);
  return HasAnyPermission(permissions, meta.actionPermissionIds(action));
}
