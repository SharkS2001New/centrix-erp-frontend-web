import { describe, expect, it } from "vitest";
import {
  resolveSellingPriceAdjustmentPolicy,
  sellingPriceAdjustmentBounds,
  sellingPriceAdjustmentError,
  sellingPriceAdjustmentMultiplier,
} from "./price-adjustment";

describe("selling price adjustment policy", () => {
  it("uses the mobile defaults when settings are absent", () => {
    expect(resolveSellingPriceAdjustmentPolicy({})).toEqual({
      enabled: false,
      percent: 20,
      decreaseAllowed: true,
    });
  });

  it("resolves configured limits and accepts prices at both 20% bounds", () => {
    const policy = resolveSellingPriceAdjustmentPolicy({
      as_mobile_allow_price_update: true,
      as_mobile_price_adjustment_percent: 20,
      as_mobile_allow_price_decrease: true,
    });

    expect(sellingPriceAdjustmentBounds(100, policy)).toEqual({
      min: 80,
      max: 120,
    });
    expect(sellingPriceAdjustmentError(80, 100, policy)).toBeNull();
    expect(sellingPriceAdjustmentError(120, 100, policy)).toBeNull();
    expect(sellingPriceAdjustmentError(120.01, 100, policy)).toContain("within 20%");
    expect(sellingPriceAdjustmentMultiplier(120, 100)).toBe(1.2);
  });

  it("disallows decreases when configured and supports an uncapped price", () => {
    const noDecrease = resolveSellingPriceAdjustmentPolicy({
      module_settings: {
        sales: {
          as_mobile_allow_price_update: true,
          as_mobile_price_adjustment_percent: 20,
          as_mobile_allow_price_decrease: false,
        },
      },
    });
    const uncapped = resolveSellingPriceAdjustmentPolicy({
      as_mobile_allow_price_update: true,
      as_mobile_price_adjustment_percent: null,
    });

    expect(sellingPriceAdjustmentError(99, 100, noDecrease)).toContain(
      "at or above",
    );
    expect(sellingPriceAdjustmentError(1000, 100, uncapped)).toBeNull();
  });
});
