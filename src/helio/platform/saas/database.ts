import {
  BasicDataModel,
  Field,
  RegisterTable,
  Table,
} from "@antelopejs/interface-database-decorators";
import { TENANT_SCHEMA_NAME } from "@antelopejs/interface-dms/constants";

const TABLE_NAME = "seeded_plan_offers";

/**
 * What the showcase has offered a seeded plan, in the publisher's workspace. A
 * permission offered and missing from the plan was removed by an operator.
 */
@RegisterTable(TABLE_NAME, TENANT_SCHEMA_NAME)
export class PlanOffer extends Table {
  /** The plan's id. */
  @Field("string") declare _id: string;
  @Field(["string"]) declare permissions: string[];
}

export class PlanOfferModel extends BasicDataModel(PlanOffer, TABLE_NAME) {}
