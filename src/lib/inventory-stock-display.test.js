import { describe, expect, it } from "vitest";
import { stockQuantityForDisplay } from "@/lib/inventory-stock-display";

describe("stockQuantityForDisplay", () => {
  it("includes sales rep holdings in total stock when enabled", () => {
    expect(
      stockQuantityForDisplay(
        { shop_quantity: 32, shop_on_hand: 39, rep_allocated_shop: 7 },
        "shop",
        true,
      ),
    ).toBe(39);
  });

  it("keeps the available branch quantity when rep stock is disabled", () => {
    expect(
      stockQuantityForDisplay(
        { shop_quantity: 32, shop_on_hand: 39, rep_allocated_shop: 7 },
        "shop",
      ),
    ).toBe(32);
  });

  it("adds allocated quantity when an on-hand total is not provided", () => {
    expect(
      stockQuantityForDisplay(
        { store_quantity: 4, rep_allocated_store: 3 },
        "store",
        true,
      ),
    ).toBe(7);
  });
});
