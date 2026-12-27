import assert from "node:assert";
import { afterEach, describe, it, mock } from "node:test";
import {
  Product,
  ProductCategory,
  ProductCategoryModel,
  ProductModel,
} from "../catalog/database";
import { Quote, QuoteModel } from "../sales/database";
import { storeRows } from "../shared/stored-rows.test-helper";
import { productMix } from "./sales-metrics";

const TENANT = "default";
const DAY = Date.parse("2026-06-15T10:00:00Z");

const categoryOf = (_id: string, name: string, parent?: string) => {
  const category = Object.assign(new ProductCategory(), { _id, parent });
  category.localize("en").name = name;
  return category;
};

const lineOf = (product: string, unitPrice: number) => ({
  product,
  label: product,
  qty: 2,
  unitPrice,
});

afterEach(() => mock.restoreAll());

void describe("the product mix of the dashboard", () => {
  void it("files each product where the catalog does now", async () => {
    storeRows(ProductCategoryModel, [
      categoryOf("cat-storage", "Storage"),
      categoryOf("cat-storage-home", "Home batteries", "cat-storage"),
      categoryOf("cat-services", "Services"),
    ]);
    storeRows(ProductModel, [
      Object.assign(new Product(), {
        _id: "added-by-hand",
        category: "cat-storage-home",
      }),
      Object.assign(new Product(), {
        _id: "left-behind",
        category: "cat-deleted",
      }),
    ]);
    storeRows(QuoteModel, [
      Object.assign(new Quote(), {
        _id: "quote-1",
        status: "accepted" as const,
        signedAt: new Date(DAY),
        lines: [
          lineOf("added-by-hand", 50_000),
          lineOf("deleted", 10_000),
          lineOf("left-behind", 5000),
        ],
      }),
    ]);
    const { series } = await productMix(
      TENANT,
      { range: { from: DAY - 1, to: DAY + 1 } },
      "en",
    );
    assert.deepStrictEqual(series[0]?.data, [
      { x: "Storage", y: 100_000 },
      { x: "Other products", y: 30_000 },
    ]);
  });
});
