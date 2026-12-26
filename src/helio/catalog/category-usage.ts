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
