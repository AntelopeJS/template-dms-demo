import { HTTPResult } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { SiteModel } from "../monitoring/database";
import { isBlank } from "../shared/body-defaults";
import { isText } from "../shared/json";

/**
 * Refuses (400) a site of another customer than the ticket's. The form's site
 * picker already lists only the chosen customer's sites (`filterBy`), but that
 * only narrows what is offered, so the data routes enforce it with this check.
 */
export async function assertSiteOfCustomer(
  tenantId: string,
  customer: string | null | undefined,
  site: string | null | undefined,
): Promise<void> {
  if (isBlank(customer) || isBlank(site) || !isText(site)) return;
  const row = await GetModel(SiteModel, tenantId).get(site);
  if (row && row.customer !== customer) {
    throw new HTTPResult(400, {
      message: "$helio.service.rules.siteOfOtherCustomer",
      field: "site",
    });
  }
}
