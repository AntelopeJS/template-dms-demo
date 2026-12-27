import { HTTPResult } from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import { batchPerTick } from "../shared/batch-per-tick";
import { ProductCategoryModel, ProductModel } from "./database";

const CONFLICT = 409;

interface CategoryRequest {
  id: string;
  isFamily: boolean;
}

async function rangesOf(
  tenantId: string,
  ...familyIds: string[]
): Promise<{ _id: string; parent?: string }[]> {
  if (familyIds.length === 0) return [];
  return GetModel(ProductCategoryModel, tenantId).getBy("parent", ...familyIds);
}

/**
 * The ranges of the requested families, and the category of every product
 * filed under a requested category or one of those ranges.
 */
const readUsage = batchPerTick(
  async (tenantId: string, requests: CategoryRequest[]) => {
    const familyIds = new Set(
      requests.filter(({ isFamily }) => isFamily).map(({ id }) => id),
    );
    const ranges = await rangesOf(tenantId, ...familyIds);
    const products = await GetModel(ProductModel, tenantId).getBy(
      "category",
      ...new Set([
        ...requests.map(({ id }) => id),
        ...ranges.map((range) => range._id),
      ]),
    );
    return { ranges, filedUnder: products.map((product) => product.category) };
  },
);

/**
 * Counts the products filed under a range, or under a family and every range
 * of it. The category list shows this count.
 */
export async function countCategoryProducts(
  tenantId: string,
  id: string,
  isFamily: boolean,
): Promise<number> {
  const { ranges, filedUnder } = await readUsage(tenantId, { id, isFamily });
  const counted = new Set([id]);
  if (isFamily) {
    for (const range of ranges) if (range.parent === id) counted.add(range._id);
  }
  return filedUnder.filter((category) => counted.has(category)).length;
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
