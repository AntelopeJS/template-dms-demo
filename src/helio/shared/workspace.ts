import { SetParameterProvider } from "@antelopejs/interface-api";
import { MakeParameterAndPropertyDecorator } from "@antelopejs/interface-core/decorators";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { resolveRequestTenantId } from "@antelopejs/interface-dms/request-tenant";
import { openWorkspace } from "../platform/workspace-data";

type WorkspaceModelClass = Parameters<typeof GetModel>[0];

/**
 * Injects the id of the caller's workspace, the tenant of the request's
 * verified credential, into a page or route that reads Helio's tables through
 * `GetModel(Model, tenantId)`. The workspace holds its sample data once the
 * handler runs.
 *
 * Every Helio table lives in the tenant schema: a query without a workspace id
 * reads and writes rows that belong to nobody.
 */
export const WorkspaceId = MakeParameterAndPropertyDecorator(
  (target, key, index) => {
    SetParameterProvider(target, key, index, async (ctx) =>
      openWorkspace(await resolveRequestTenantId(ctx)),
    );
  },
);

/**
 * Injects the model of a Helio table bound to the caller's workspace, as the
 * DMS's `TenantScopedModel` does, once the workspace holds its sample data.
 */
export const WorkspaceModel = MakeParameterAndPropertyDecorator(
  (target, key, index, model: WorkspaceModelClass) => {
    SetParameterProvider(target, key, index, async (ctx) =>
      GetModel(model, await openWorkspace(await resolveRequestTenantId(ctx))),
    );
  },
);
