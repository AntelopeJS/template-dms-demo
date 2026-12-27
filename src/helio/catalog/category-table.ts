import type { ProductCategoryRow } from "./category-controller";
import type { TableViewOptions } from "@antelopejs/interface-dms/base/table-view";
import { assertTwoLevels, refuseUsedCategories } from "./category-usage";
import { getRequestTenantId } from "@antelopejs/interface-dms/request-tenant";

/**
 * The ranges products are filed under, managed on the catalog page below the
 * products: a compact list sorted by name and edited in a small modal. The
 * family quick filter narrows it to one family, every write keeps the tree two
 * levels deep, and deleting a category goes through `refuseUsedCategories`.
 */
export const categoryTableOptions: TableViewOptions<ProductCategoryRow> = {
  caption: "$helio.catalog.categories.caption",
  labelKey: "name",
  layout: "compact",
  searchPlaceholder: "$helio.catalog.categories.search",
  defaultSort: { field: "name" },
  pageSize: 15,
  quickFilters: [{ field: "parent", icon: "i-ph-tree-structure" }],
  footer: { countLabel: "$helio.catalog.categories.footer.count" },
  emptyStates: {
    firstRun: {
      title: "$helio.catalog.categories.empty.title",
      description: "$helio.catalog.categories.empty.description",
      icon: "i-ph-tree-structure",
    },
  },
  formContainer: {
    type: "modal",
    size: "md",
    pages: {
      new: {
        displayName: "$helio.catalog.categories.form.newTitle",
        description: "$helio.catalog.categories.form.newDescription",
      },
      edit: { displayName: "$helio.catalog.categories.form.editTitle" },
    },
  },
  rowActions: {
    add: true,
    edit: true,
    delete: {
      isEnabled: true,
      confirm: {
        title: "$helio.catalog.categories.delete.title",
        description: "$helio.catalog.categories.delete.description",
        icon: "i-ph-trash",
        color: "error",
        confirmLabel: "$helio.catalog.categories.delete.confirm",
      },
    },
  },
  guards: {
    new: (ctx, { body }) =>
      assertTwoLevels(getRequestTenantId(ctx), body.parent),
    edit: (ctx, { id, body }) =>
      assertTwoLevels(getRequestTenantId(ctx), body.parent, id),
    delete: (ctx, { ids }) =>
      refuseUsedCategories(getRequestTenantId(ctx), ids),
  },
};
