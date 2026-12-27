import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import { storeRows } from "../shared/stored-rows.test-helper";
import { assertTwoLevels, countCategoryProducts } from "./category-usage";
import {
  Product,
  ProductCategory,
  ProductCategoryModel,
  ProductModel,
} from "./database";

const TENANT = "default";
const categoryOf = (_id: string, parent?: string) =>
  Object.assign(new ProductCategory(), { _id, parent });

const productOf = (_id: string, category: string) =>
  Object.assign(new Product(), { _id, category });

afterEach(() => mock.restoreAll());

void describe("the product counts of a listed page", () => {
  void it("add the ranges of each family to it, in one read of the products", async () => {
    storeRows(ProductCategoryModel, [
      categoryOf("panels"),
      categoryOf("mono", "panels"),
      categoryOf("poly", "panels"),
      categoryOf("storage"),
      categoryOf("battery", "storage"),
      categoryOf("services"),
    ]);
    storeRows(ProductModel, [
      productOf("p1", "mono"),
      productOf("p2", "mono"),
      productOf("p3", "poly"),
      productOf("p4", "panels"),
      productOf("p5", "battery"),
    ]);
    const read = mock.method(ProductModel.prototype, "getBy").mock;
    const counts = await Promise.all([
      countCategoryProducts(TENANT, "panels", true),
      countCategoryProducts(TENANT, "mono", false),
      countCategoryProducts(TENANT, "storage", true),
      countCategoryProducts(TENANT, "services", true),
    ]);
    assert.deepStrictEqual(counts, [4, 2, 1, 0]);
    assert.strictEqual(read.callCount(), 1);
  });
});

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
