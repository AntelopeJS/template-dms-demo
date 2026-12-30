import type {
  ControllerClass,
  RequestContext,
} from "@antelopejs/interface-api";
import { GetMetadata } from "@antelopejs/interface-core";
import { GetModel } from "@antelopejs/interface-database-decorators";
import type { User } from "@antelopejs/interface-dms/auth/db";
import type { Action } from "@antelopejs/interface-dms/component";
import {
  type TableView,
  TableViewMeta,
  type TableViewTab,
} from "@antelopejs/interface-dms/base/table-view";
import { RoleModel, TenantMemberModel } from "@antelopejs/interface-dms/db";
import {
  GetEffectiveUserPermissions,
  HasAnyPermission,
} from "@antelopejs/interface-dms/permissions";
import { getRequestTenantId } from "@antelopejs/interface-dms/request-tenant";
import { AssertTenantAccess } from "@antelopejs/interface-dms/tenant-access";

/**
 * The permissions a caller holds in the workspace of the request. Refuses (403)
 * every caller of a workspace the product is shut off for, such as one whose
 * subscription is suspended, as the DMS's own guards do.
 */
export async function callerPermissions(
  ctx: RequestContext,
  user: User,
): Promise<Set<string>> {
  const tenantId = getRequestTenantId(ctx);
  await AssertTenantAccess(user._id, tenantId);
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
  action: "list" | "add" | "edit",
): Promise<boolean> {
  const meta = GetMetadata(controller, TableViewMeta);
  return HasAnyPermission(permissions, meta.actionPermissionIds(action));
}

/** Looks up one of `table`'s built-in actions (`list`, `edit`, `delete`…) or throws. */
export function requireTableAction(
  table: ReturnType<typeof TableView>,
  id: string,
): Action {
  const action = table.getAction(id);
  if (!action) throw new Error(`The table has no "${id}" action`);
  return action;
}

type TabOption = Pick<
  TableViewTab,
  "label" | "icon" | "iconColor" | "textColor"
> & { value: string };

/** Builds one filter tab per select option on `field`. */
export function tabsOf(
  field: string,
  options: readonly TabOption[],
): TableViewTab[] {
  return options.map((item) => ({
    id: item.value,
    label: item.label,
    icon: item.icon,
    iconColor: item.iconColor,
    textColor: item.textColor,
    filter: { accessorKey: field, value: item.value, mode: "is" },
  }));
}

/**
 * Serves the read routes of a `picker` controller, one only a form field reads,
 * to whoever may list `table` or open a page whose form picks from it. The DMS
 * takes the permission of a data route from the tables over its controller, and
 * answers 403 to everyone but a platform owner when there is none.
 */
export function servePickerWith(
  picker: ControllerClass,
  table: ReturnType<typeof TableView>,
): void {
  GetMetadata(picker, TableViewMeta).addComponentBuilder(table, "read");
}
