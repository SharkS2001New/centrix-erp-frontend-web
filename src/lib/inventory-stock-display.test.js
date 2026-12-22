import { describe, expect, it } from "vitest";
import {
  formatStockAmountSummary,
  formatStockQuantitySummary,
  stockLocationValue,
  stockQuantityForDisplay,
} from "@/lib/inventory-stock-display";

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

describe("stockLocationValue", () => {
  it("values available quantity at unit price", () => {
    expect(stockLocationValue(74, 1, 800)).toBe(59200);
  });

  it("returns zero when the product has no unit price", () => {
    expect(stockLocationValue(11, 1, 0)).toBe(0);
  });

  it("converts base quantity to pack quantity before applying unit price", () => {
    expect(stockLocationValue(48, 24, 1500)).toBe(3000);
  });
});

describe("stock location summaries", () => {
  const money = (value) => `KES ${value}`;
  const qty = (value) => String(value);

  it("omits store and combined totals when only shop stock is enabled", () => {
    expect(formatStockAmountSummary({ shop: 61340.67, store: 0 }, ["shop"], money)).toBe("KES 61340.67");
    expect(formatStockQuantitySummary({ shop: 15145, store: 0 }, ["shop"], qty)).toBe("Shop 15145");
  });

  it("shows shop, store, and combined totals when both locations are enabled", () => {
    expect(formatStockAmountSummary({ shop: 100, store: 40 }, ["shop", "store"], money)).toBe(
      "Shop: KES 100 · Store: KES 40 · Combined: KES 140",
    );
    expect(formatStockQuantitySummary({ shop: 10, store: 4 }, ["shop", "store"], qty)).toBe(
      "Shop 10, Store 4, Combined 14",
    );
  });
});
