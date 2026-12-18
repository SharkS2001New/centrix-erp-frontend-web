import { describe, expect, it } from "vitest";
import { summarizeProductPerformance } from "./product-performance";

describe("summarizeProductPerformance", () => {
  it("sums matching lines and counts each order once", () => {
    const result = summarizeProductPerformance(
      [
        {
          items: [
            { product_code: "SKU-1", quantity: 2, amount: 30 },
            { product_code: "SKU-1", quantity: 1, amount: 15 },
            { product_code: "SKU-2", quantity: 9, amount: 90 },
          ],
        },
        { lines: [{ item_code: "sku-1", quantity: 3, selling_price: 10 }] },
      ],
      { product_code: "SKU-1", product_name: "Product 1" },
    );

    expect(result).toEqual({ quantitySold: 6, revenue: 75, orderCount: 2 });
  });

  it("uses the item name only when a sale line has no product code", () => {
    const result = summarizeProductPerformance(
      [
        {
          sale_items: [
            { product_name: "Product 1", quantity: 2, selling_price: 8, discount_given: 1 },
            { product_name: "Different item", quantity: 10, amount: 50 },
          ],
        },
      ],
      { product_code: "SKU-1", product_name: "Product 1" },
    );

    expect(result).toEqual({ quantitySold: 2, revenue: 15, orderCount: 1 });
  });
});
