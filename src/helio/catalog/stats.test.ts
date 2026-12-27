import assert from "node:assert";
import { describe, it } from "node:test";
import { Product } from "./database";
import { catalogStats } from "./stats";

/** A product as the form stores it: an emptied number is null. */
const productOf = (
  cost: number | null,
  stock: number | null,
  stockMin: number | null,
) =>
  Object.assign(new Product(), {
    name: "Produit",
    category: "cat-panels",
    isActive: true,
    price: 10_000,
    cost,
    stock,
    stockMin,
  });

const figure = (products: Product[], id: string) => {
  const links = { active: "", toReorder: "" };
  return catalogStats("default", products, [], links).find(
    (item) => item.id === id,
  )?.value;
};

void describe("the figures above the catalog", () => {
  const panel = productOf(6000, 5, 1);

  void it("take a product whose stock was emptied for a service", () => {
    const products = [panel, productOf(0, null, null)];
    assert.deepStrictEqual(
      figure(products, "margin"),
      figure([panel], "margin"),
    );
    assert.strictEqual(figure([productOf(0, null, 4)], "to-reorder"), 0);
  });

  void it("leave a product without a purchase cost out of the margin", () => {
    assert.deepStrictEqual(
      figure([panel, productOf(null, 5, 1)], "margin"),
      figure([panel], "margin"),
    );
  });
});
