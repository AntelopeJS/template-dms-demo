import type { RequestContext } from "@antelopejs/interface-api";
import type { DataControllerCallback } from "@antelopejs/interface-data-api";
import type { Parameters } from "@antelopejs/interface-data-api/components";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { resolveRequestTenantId } from "@antelopejs/interface-dms/request-tenant";
import { isBlank, readBody } from "../shared/body-defaults";
import { DealModel } from "./database";

/** The reason of a deal lost without one: a card dropped on the board's Lost column. */
export const LOST_REASON_NOT_GIVEN = "not_given";

/**
 * The `edit` route, which refuses a lost deal without a reason. The form asks
 * for one, but the board cannot: a card dropped on its Lost column takes
 * `LOST_REASON_NOT_GIVEN`, to replace from the deal's form. A deal that has a
 * reason keeps it.
 */
export function withLostReason(
  route: DataControllerCallback,
): DataControllerCallback {
  return {
    ...route,
    func: async function (
      this: unknown,
      ctx: RequestContext,
      params: Parameters.EditParameters,
      raw: Buffer | string,
      ...rest: unknown[]
    ) {
      const body = readBody(raw);
      const isUnexplained = body?.stage === "lost" && isBlank(body.lostReason);
      if (isUnexplained) {
        const tenantId = await resolveRequestTenantId(ctx);
        const deal = await GetModel(DealModel, tenantId).get(params.id);
        if (isBlank(deal?.lostReason)) body.lostReason = LOST_REASON_NOT_GIVEN;
      }
      const edited: unknown = await route.func.call(
        this,
        ctx,
        params,
        isUnexplained ? body : raw,
        ...rest,
      );
      return edited;
    },
  };
}
