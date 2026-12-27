import { HTTPResult } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { ProductCategoryModel, ProductModel } from "./database";

const CONFLICT = 409;

/** The ids of the ranges whose parent is the given family. */
async function rangesOf(tenantId: string, familyId: string): Promise<string[]> {
  const ranges = await GetModel(ProductCategoryModel, tenantId).getBy(
    "parent",
    familyId,
  );
  return ranges.map((range) => range._id);
}

/**
 * Counts the products filed under a range, or under every range of a family.
 * The category list shows this count.
 */
export async function countCategoryProducts(
  tenantId: string,
  id: string,
  isFamily: boolean,
): Promise<number> {
  const categories = isFamily ? [id, ...(await rangesOf(tenantId, id))] : [id];
  const products = await GetModel(ProductModel, tenantId).getBy(
    "category",
    ...categories,
  );
  return products.length;
}

/**
 * Refuses (409) a parent that would make the tree deeper than its two levels,
 * family and range: a category that is itself a range, the category being
 * written, or any parent for a family that has ranges. `id` is the category an
 * edit writes.
 */
export async function assertTwoLevels(
  tenantId: string,
  parent: string | null | undefined,
  id?: string,
): Promise<void> {
  if (!parent) return;
  const above = await GetModel(ProductCategoryModel, tenantId).get(parent);
  const ranges = id === undefined ? [] : await rangesOf(tenantId, id);
  if (parent === id || above?.parent || ranges.length > 0) {
    throw new HTTPResult(
      CONFLICT,
      "$helio.catalog.categories.errors.twoLevels",
    );
  }
}

/**
 * Refuses to delete a category that still holds products or ranges, so no
 * product nor range is left pointing at nothing.
 */
export async function refuseUsedCategories(
  tenantId: string,
  ids: string[],
): Promise<void> {
  const [products, ranges] = await Promise.all([
    GetModel(ProductModel, tenantId).getBy("category", ...ids),
    GetModel(ProductCategoryModel, tenantId).getBy("parent", ...ids),
  ]);
  if (products.length > 0) {
    throw new HTTPResult(CONFLICT, "$helio.catalog.categories.errors.inUse");
  }
  if (ranges.length > 0) {
    throw new HTTPResult(
      CONFLICT,
      "$helio.catalog.categories.errors.hasRanges",
    );
  }
}
