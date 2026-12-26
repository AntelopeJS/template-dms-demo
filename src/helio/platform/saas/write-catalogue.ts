import { GetModel } from "@antelopejs/interface-database-decorators";
import {
  type Feature,
  FeatureModel,
  type Plan,
  PlanModel,
} from "@antelopejs/interface-dms-saas/db";
import { DEFAULT_TENANT_ID } from "@antelopejs/interface-dms/constants";
import { PlanOfferModel } from "./database";
import { FEATURES, type LocalizedText, type SeedFeature } from "./features";
import { permissionsOf } from "./permissions";
import { PLANS, type SeedPlan } from "./plans";
import { insertMissing, type SeedRow } from "./rows";

/** Every locale of a localized field is written at once. */
const ALL_LOCALES = "*";

/**
 * What a feature without a tooltip or a unit holds: one empty text per
 * language, as the DMS form writes it, because a localized field cannot be
 * read back from a null.
 */
const NO_TEXT: LocalizedText = { en: "", fr: "" };

function toFeatureRow(feature: SeedFeature): SeedRow<Feature> {
  const { id, ...fields } = feature;
  return {
    ...fields,
    tooltip: fields.tooltip ?? NO_TEXT,
    unit: fields.unit ?? NO_TEXT,
    _id: id,
  };
}

function localizeAll<Row extends Pick<Feature | Plan, "localize">>(
  row: Row,
): Row {
  return row.localize(ALL_LOCALES);
}

/**
 * A plan has no `borderLabel` field at all when it has no badge, for the same
 * reason as `NO_TEXT`: a localized field cannot be read back from a null.
 */
function toPlanRow(
  plan: SeedPlan,
  grantable: string[],
  createdAt: Date,
): SeedRow<Plan> {
  const { id, grant, features, borderLabel, ...fields } = plan;
  const row: SeedRow<Plan> = {
    ...fields,
    _id: id,
    features: Object.entries(features).map(([featureId, value]) => ({
      featureId,
      value,
    })),
    permissions: permissionsOf(grant, grantable),
    paymentProviderRefs: {},
    borderColor: null,
    isActive: true,
    isDeleted: false,
    createdAt,
    updatedAt: createdAt,
  };
  if (borderLabel) row.borderLabel = borderLabel;
  return row;
}

/**
 * Writes the features and plans that are not stored yet, each plan after what
 * it is offered (see `grantNewPermissions`). The payment provider references
 * stay dms-saas's to write.
 */
export async function writeCatalogue(
  grantable: string[],
  createdAt: Date,
): Promise<void> {
  await insertMissing(
    FeatureModel,
    FEATURES.map(toFeatureRow),
    undefined,
    localizeAll,
  );
  await insertMissing(
    PlanOfferModel,
    PLANS.map(({ id, grant }) => ({
      _id: id,
      permissions: permissionsOf(grant, grantable),
    })),
    DEFAULT_TENANT_ID,
  );
  await insertMissing(
    PlanModel,
    PLANS.map((plan) => toPlanRow(plan, grantable, createdAt)),
    undefined,
    localizeAll,
  );
}

/**
 * Adds to each seeded plan the ids its grant covers since the last boot, so a
 * page registered since the plan was written is not hidden from every
 * workspace owner by a stale catalogue. An id already offered is never added
 * again, so what an operator adds to a plan or removes from it stays. A plan
 * without a record, written before the records existed, is left as it is.
 */
export async function grantNewPermissions(grantable: string[]): Promise<void> {
  const plans = GetModel(PlanModel);
  const offers = GetModel(PlanOfferModel, DEFAULT_TENANT_ID);
  for (const { id, grant } of PLANS) {
    const plan = await plans.get(id);
    if (!plan || plan.isDeleted) continue;
    const covered = permissionsOf(grant, grantable);
    const offer = await offers.get(id);
    if (!offer) {
      const first = [{ _id: id, permissions: covered }];
      await insertMissing(PlanOfferModel, first, DEFAULT_TENANT_ID);
      continue;
    }
    const offered = new Set(offer.permissions);
    const added = covered.filter((permission) => !offered.has(permission));
    if (added.length === 0) continue;
    const held = new Set([...(plan.permissions ?? []), ...added]);
    await plans.update(id, { permissions: [...held] });
    await offers.update(id, { permissions: [...offered, ...added] });
  }
}
