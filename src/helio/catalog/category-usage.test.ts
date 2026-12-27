import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { storeRows } from "../shared/stored-rows.test-helper";
import { assertTwoLevels } from "./category-usage";
import { ProductCategory, ProductCategoryModel } from "./database";

const TENANT = "default";
const categoryOf = (_id: string, parent?: string) =>
  Object.assign(new ProductCategory(), { _id, parent });

afterEach(() => mock.restoreAll());

void describe("the product tree", () => {
  void it("stays two levels deep, families then ranges", async () => {
    storeRows(ProductCategoryModel, [
      categoryOf("storage"),
      categoryOf("panels"),
      categoryOf("mono", "panels"),
    ]);
    const refused = { status: 409 };
    await assert.rejects(assertTwoLevels(TENANT, "mono"), refused);
    await assert.rejects(
      assertTwoLevels(TENANT, "storage", "storage"),
      refused,
    );
    await assert.rejects(assertTwoLevels(TENANT, "storage", "panels"), refused);
    await assert.doesNotReject(assertTwoLevels(TENANT, "panels"));
    await assert.doesNotReject(assertTwoLevels(TENANT, "storage", "mono"));
    await assert.doesNotReject(assertTwoLevels(TENANT, null, "panels"));
  });
});
