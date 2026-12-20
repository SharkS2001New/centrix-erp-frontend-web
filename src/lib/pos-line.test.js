import { describe, expect, it } from "vitest";
import {
  applyCatalogPricesToCart,
  cartLineDisplayUnitPrice,
  computePosLine,
  defaultRetailPackageQuantityUnit,
  defaultPosEntryQty,
  posCartLineEntryUnitLabel,
  posEntryQtyFromCartLine,
  posEntryQtyForSessionMode,
  posEntryQtyFromBaseQty,
  posRetailQuantityUnitFromCartLine,
  posEntryToBaseQty,
  posLineWholesaleRetailFlag,
  posQuantityFieldMeta,
  posListUnitPrice,
  posUnitPriceFieldLabel,
  productSellsByAmount,
  productSellsRetailPackagesOnly,
  retailPackageOnlyMeasureOptions,
  retailPackageQuantityOptions,
  resolvePosQuantity,
  shouldUseMixtureForBelowMinimumAmount,
} from "@/lib/pos-line";

const sugarUom = {
  conversion_factor: 50,
  measure_name: "kg",
  package_name: "bag",
  uom_type: "bag",
  full_name: "bag",
};

const sugarProduct = {
  product_code: "SUGAR",
  unit_price: 6250,
  sell_on_retail: true,
  uom: sugarUom,
};

const sugarRetailPackage = {
  pricing_tiers: [
    {
      min_qty: 1,
      max_qty: 12.5,
      measure_level: "small",
      price_mode: "retail",
      markup_price: 5,
    },
    {
      min_qty: 13,
      max_qty: 50,
      measure_level: "full",
      price_mode: "wholesale",
      markup_price: 30,
    },
  ],
};

describe("below-minimum amount mixture", () => {
  const product = { sell_by_amount: true, sell_by_amount_price: 100 };

  it("uses a positive below-minimum amount as a mixture component when enabled", () => {
    expect(
      shouldUseMixtureForBelowMinimumAmount({
        mixturesEnabled: true,
        product,
        amount: 25,
        minimumAmount: 100,
      }),
    ).toBe(true);
  });

  it.each([
    ["disabled", { mixturesEnabled: false, product, amount: 25, minimumAmount: 100 }],
    ["not amount-priced", { mixturesEnabled: true, product: {}, amount: 25, minimumAmount: 100 }],
    ["IMEI-tracked", { mixturesEnabled: true, product: { ...product, track_imei: true }, amount: 25, minimumAmount: 100 }],
    ["zero amount", { mixturesEnabled: true, product, amount: 0, minimumAmount: 100 }],
    ["minimum reached", { mixturesEnabled: true, product, amount: 100, minimumAmount: 100 }],
  ])("does not use a mixture for %s", (_label, input) => {
    expect(shouldUseMixtureForBelowMinimumAmount(input)).toBe(false);
  });
});

describe("F12 qty Enter keeps typed quantity", () => {
  it("retail session uses typed qty as kg (never × conversion factor)", () => {
    expect(posEntryToBaseQty("5", sugarProduct, false, sugarRetailPackage)).toBe(5);
    expect(posEntryToBaseQty("5", sugarProduct, false, null)).toBe(5);
    expect(resolvePosQuantity("5", sugarProduct, null, false).baseQty).toBe(5);
  });

  it("wholesale session keeps typed pack count (5 bags → 5 × factor base)", () => {
    expect(posEntryToBaseQty("5", sugarProduct, true, sugarRetailPackage)).toBe(250);
    expect(resolvePosQuantity("5", sugarProduct, sugarRetailPackage, true).packQty).toBe(5);
  });

  it("switching modes does not rescale the number the cashier typed", () => {
    expect(posEntryToBaseQty("5", sugarProduct, false, sugarRetailPackage)).toBe(5);
    expect(posEntryToBaseQty("5", sugarProduct, true, sugarRetailPackage)).toBe(250);
  });

  it("mode switch reprices when unit override is cleared (wholesale ↔ retail)", () => {
    const wholesaleLine = computePosLine({
      product: sugarProduct,
      entryQty: "5",
      sellWholesale: true,
      retailPackage: sugarRetailPackage,
    });
    const retailLine = computePosLine({
      product: sugarProduct,
      entryQty: "5",
      sellWholesale: false,
      retailPackage: sugarRetailPackage,
    });
    expect(wholesaleLine.displayUnitPrice).not.toBe(retailLine.displayUnitPrice);
    expect(wholesaleLine.lineAmount).not.toBe(retailLine.lineAmount);

    // Pack-sized wholesale lock must not be treated as per-kg (would do 6280×50).
    const stuckWholesalePrice = computePosLine({
      product: sugarProduct,
      entryQty: "5",
      sellWholesale: false,
      retailPackage: sugarRetailPackage,
      unitPriceOverride: wholesaleLine.displayUnitPrice,
    });
    expect(stuckWholesalePrice.lineAmount).toBe(retailLine.lineAmount);
    expect(stuckWholesalePrice.displayUnitPrice).toBe(retailLine.displayUnitPrice);
  });
});

describe("pack price lock must not inflate retail amounts", () => {
  it("does not multiply per-bag lock by conversion (BanjaB-style 3600×25 bug)", () => {
    const riceUom = {
      conversion_factor: 25,
      measure_name: "kg",
      package_name: "bag",
      uom_type: "bag",
      full_name: "bag",
    };
    const rice = {
      product_code: "BANJAB",
      unit_price: 3600,
      sell_on_retail: true,
      uom: riceUom,
    };
    const pkg = {
      pricing_tiers: [
        {
          min_qty: 1,
          max_qty: 25,
          measure_level: "full",
          price_mode: "wholesale",
          markup_price: 2000,
        },
      ],
    };
    const wholesale = computePosLine({
      product: rice,
      entryQty: "1",
      sellWholesale: true,
      retailPackage: pkg,
    });
    expect(wholesale.lineAmount).toBe(5600);

    // Reprice 25kg retail while locking the per-bag API/display unit (3600 or 5600).
    const withPackLock = computePosLine({
      product: rice,
      entryQty: "25",
      sellWholesale: false,
      retailPackage: pkg,
      unitPriceOverride: wholesale.displayUnitPrice,
    });
    expect(withPackLock.lineAmount).toBeLessThan(10000);
    expect(withPackLock.lineAmount).not.toBe(92000);
  });
});
describe("sell_on_retail gate", () => {
  const wholesaleOnly = { ...sugarProduct, sell_on_retail: false };

  it("forces wholesale pricing in retail session when product is wholesale-only", () => {
    const retailLine = computePosLine({
      product: wholesaleOnly,
      entryQty: "1",
      sellWholesale: false,
      retailPackage: sugarRetailPackage,
    });
    const wholesaleLine = computePosLine({
      product: wholesaleOnly,
      entryQty: "1",
      sellWholesale: true,
      retailPackage: sugarRetailPackage,
    });
    expect(retailLine.displayUnitPrice).toBe(6280);
    expect(wholesaleLine.displayUnitPrice).toBe(6280);
    expect(retailLine.isRetail).toBe(false);
  });

  it("does not set on_wholesale_retail when product is wholesale-only", () => {
    expect(
      posLineWholesaleRetailFlag(wholesaleOnly, false, true, { perLineStockRouting: false }),
    ).toBe(false);
    expect(
      posLineWholesaleRetailFlag(wholesaleOnly, false, true, { perLineStockRouting: true }),
    ).toBe(false);
  });
});

describe("sell by customer-entered amount", () => {
  const perfume = {
    product_code: "PERFUME",
    unit_price: 9000,
    sell_on_retail: false,
    sell_by_amount: true,
    sell_by_amount_quantity: 3,
    sell_by_amount_price: 100,
    uom: {
      conversion_factor: 150,
      full_name: "Bottle",
      small_packaging_label: "ml",
      uom_type: "bottle",
    },
  };

  it("converts a VAT-inclusive amount into liquid stock while forcing retail pricing", () => {
    const resolved = resolvePosQuantity("100", perfume, sugarRetailPackage, true);
    const doubleAmount = resolvePosQuantity("200", perfume, sugarRetailPackage, true);
    const arbitraryAmount = resolvePosQuantity("350", perfume, sugarRetailPackage, true);
    const line = computePosLine({
      product: perfume,
      entryQty: "100",
      sellWholesale: true,
      retailPackage: sugarRetailPackage,
      routeMarkupPerUnit: 80,
      discount: 10,
    });

    expect(productSellsByAmount(perfume)).toBe(true);
    expect(posLineWholesaleRetailFlag(perfume, true, false, { perLineStockRouting: false })).toBe(true);
    expect(posLineWholesaleRetailFlag(perfume, false, false, { perLineStockRouting: true })).toBe(true);
    expect(resolved.baseQty).toBe(3);
    expect(doubleAmount.baseQty).toBe(6);
    expect(arbitraryAmount.baseQty).toBe(10.5);
    expect(resolved.isRetail).toBe(true);
    expect(line.baseQty).toBe(3);
    expect(line.lineAmount).toBe(100);
    expect(line.discountApplied).toBe(0);
    expect(line.qtyLabel).toBe("3 ml");
  });

  it("uses the entered total for the POS amount field and restores it when editing", () => {
    expect(defaultPosEntryQty(perfume, true)).toBe("");
    expect(posQuantityFieldMeta(perfume, true).label).toBe("Customer amount (KES)");
    expect(posQuantityFieldMeta(perfume, true).min).toBe("100");
    expect(
      posEntryQtyFromCartLine(
        { quantity: 3, amount: 100, on_wholesale_retail: 1 },
        perfume,
        null,
      ),
    ).toBe("100");
    expect(posEntryQtyFromBaseQty(3, perfume, null, true)).toBe("100");
    expect(posEntryQtyFromBaseQty(6, perfume, null, true)).toBe("200");
    expect(posListUnitPrice(perfume, true, null)).toBe(100);
  });
});

describe("retail package-only sales", () => {
  const cartonUom = {
    conversion_factor: 24,
    full_name: "carton",
    middle_factor: 12,
    middle_packaging_label: "dozen",
    small_packaging_label: "piece",
    uses_small_packaging: true,
    uom_type: "carton",
  };
  const carton = {
    product_code: "CARTON",
    unit_price: 2400,
    sell_on_retail: true,
    uom: cartonUom,
    retail_package: { sell_retail_packages_only: true },
  };

  it("converts a selected package quantity to base stock and restores it for edits", () => {
    expect(productSellsRetailPackagesOnly(carton)).toBe(true);
    expect(retailPackageOnlyMeasureOptions(carton)).toEqual([
      { level: "small", label: "piece" },
      { level: "middle", label: "dozen" },
    ]);

    const dozen = resolvePosQuantity("1", carton, null, false, "middle");
    const wholesaleCarton = resolvePosQuantity("1", carton, null, true);
    expect(dozen.baseQty).toBe(12);
    expect(dozen.packagingLabel).toBe("dozen");
    expect(wholesaleCarton.baseQty).toBe(24);
    expect(wholesaleCarton.packagingLabel).toBe("carton");
    expect(posEntryQtyFromCartLine(
      { quantity: 12, on_wholesale_retail: 1, retail_measure_level: "middle" },
      carton,
      null,
    )).toBe("1");
  });

  it("prices the converted stock quantity and prints its package-level quantity", () => {
    const dozen = computePosLine({
      product: carton,
      entryQty: "1",
      sellWholesale: false,
      retailPackage: null,
      retailMeasureLevel: "middle",
    });
    expect(dozen.baseQty).toBe(12);
    expect(dozen.lineAmount).toBe(1200);
    expect(dozen.displayUnitPrice).toBe(100);
    expect(dozen.qtyLabel).toBe("1 dozen");
    expect(posQuantityFieldMeta(carton, false, null, "1", "middle").step).toBe("1");
  });

  it("uses the middle package as one stock unit when it is the UOM base", () => {
    const uom = {
      ...cartonUom,
      uses_small_packaging: false,
    };
    const product = { ...carton, uom };
    const resolved = resolvePosQuantity("1", product, null, false, "middle");
    expect(resolved.baseQty).toBe(1);
    expect(resolved.packagingLabel).toBe("dozen");
  });
});

describe("retail package quantity selection", () => {
  const product = {
    product_code: "SELECTOR-CARTON",
    unit_price: 2400,
    sell_on_retail: true,
    uom: {
      conversion_factor: 24,
      full_name: "carton",
      middle_factor: 12,
      middle_packaging_label: "dozen",
      small_packaging_label: "piece",
      uses_small_packaging: true,
      uom_type: "carton",
    },
  };
  const retailPackage = {
    quantity_options: [
      { unit: "small", label: "piece", units_per_package: 1 },
      { unit: "middle", label: "dozen", units_per_package: 12 },
      { unit: "full", label: "carton", units_per_package: 24 },
    ],
  };

  it("uses configured package choices whenever organization-level selection is enabled", () => {
    expect(retailPackageQuantityOptions(product, retailPackage).map((option) => option.unit))
      .toEqual(["small", "middle"]);
    expect(
      retailPackageQuantityOptions(product, {
        ...retailPackage,
        sell_retail_packages_only: true,
      }).map((option) => option.unit),
    ).toEqual(["small", "middle"]);
    expect(
      retailPackageQuantityOptions(product, {
        ...retailPackage,
        enable_retail_package_quantity_selection: false,
        organization_retail_package_selling_enabled: true,
      }),
    ).toHaveLength(2);
    expect(
      retailPackageQuantityOptions(
        { ...product, sell_on_retail: false },
        retailPackage,
      ),
    ).toEqual([]);
    expect(
      posQuantityFieldMeta(product, false, retailPackage, "1", "full", "middle")
        .unit,
    ).toBe("dozen");
  });

  it("does not show a package selector for a single-unit UOM", () => {
    expect(
      retailPackageQuantityOptions(
        { ...product, uom: { small_packaging_label: "piece", conversion_factor: 1 } },
        { quantity_options: [{ unit: "small", label: "piece", units_per_package: 1 }] },
      ),
    ).toEqual([]);
  });

  it("disables package quantity modes when organization-level selling is off", () => {
    const disabledPackage = {
      ...retailPackage,
      sell_retail_packages_only: true,
      organization_retail_package_selling_enabled: false,
    };

    expect(retailPackageQuantityOptions(product, disabledPackage)).toEqual([]);
    expect(productSellsRetailPackagesOnly(product, disabledPackage)).toBe(false);
    expect(
      retailPackageQuantityOptions(product, retailPackage, false),
    ).toEqual([]);
    expect(
      computePosLine({
        product,
        entryQty: "1",
        sellWholesale: false,
        retailPackage: disabledPackage,
      }).baseQty,
    ).toBe(1);
    const savedPackageLine = {
      quantity: 24,
      on_wholesale_retail: 1,
      retail_measure_level: "full",
    };
    expect(posEntryQtyFromCartLine(savedPackageLine, product, disabledPackage)).toBe("24");
    expect(posCartLineEntryUnitLabel(savedPackageLine, product, disabledPackage)).toBe("piece");
  });

  it("defaults to small units, or middle packages for package-only products", () => {
    expect(defaultRetailPackageQuantityUnit(product, retailPackage)).toBe("small");
    expect(
      defaultRetailPackageQuantityUnit(
        { ...product, retail_package: { sell_retail_packages_only: true } },
        retailPackage,
      ),
    ).toBe("middle");
    expect(
      defaultRetailPackageQuantityUnit(
        { ...product, retail_package: { sell_retail_packages_only: true } },
        { quantity_options: [{ unit: "small", label: "piece", units_per_package: 1 }] },
      ),
    ).toBeNull();
  });

  it("converts package counts for stock and price while retaining the selected label", () => {
    const dozen = computePosLine({
      product,
      entryQty: "2",
      sellWholesale: false,
      retailPackage,
      retailQuantityUnit: "middle",
    });

    expect(dozen.baseQty).toBe(24);
    expect(dozen.packQty).toBe(2);
    expect(dozen.lineAmount).toBe(2400);
    expect(dozen.displayUnitPrice).toBe(1200);
    expect(dozen.qtyLabel).toBe("2 dozen");
    expect(dozen.uomLabel).toBe("dozen");

    expect(
      retailPackageQuantityOptions(product, retailPackage).map((option) => option.unit),
    ).toEqual(["small", "middle"]);
  });

  it("prices selected packages from the overall wholesale price plus configured tier markup", () => {
    const tieredPackage = {
      ...retailPackage,
      pricing_tiers: [
        {
          min_qty: 1,
          max_qty: 12,
          measure_level: "middle",
          price_mode: "retail",
          markup_price: 10,
        },
        {
          min_qty: 13,
          max_qty: 24,
          measure_level: "full",
          price_mode: "wholesale",
          markup_price: 15,
        },
      ],
    };

    const dozen = computePosLine({
      product,
      entryQty: "1",
      sellWholesale: false,
      retailPackage: tieredPackage,
      retailQuantityUnit: "middle",
    });
    const carton = computePosLine({
      product,
      entryQty: "1",
      sellWholesale: true,
      retailPackage: tieredPackage,
    });

    expect(dozen.lineAmount).toBe(1210);
    expect(dozen.displayUnitPrice).toBe(1210);
    expect(carton.baseQty).toBe(24);
    expect(carton.lineAmount).toBe(2415);
    expect(carton.displayUnitPrice).toBe(2415);
  });

  it("preserves the selected package when repricing a saved retail cart line", () => {
    const tieredPackage = {
      ...retailPackage,
      pricing_tiers: [
        {
          min_qty: 1,
          max_qty: 12,
          measure_level: "middle",
          price_mode: "retail",
          markup_price: 10,
        },
        {
          min_qty: 13,
          max_qty: 24,
          measure_level: "full",
          price_mode: "retail",
          markup_price: 15,
        },
      ],
    };
    const cartLine = {
      quantity: 12,
      amount: 1210,
      on_wholesale_retail: 1,
      retail_measure_level: "middle",
    };
    const entryQty = posEntryQtyFromCartLine(cartLine, product, tieredPackage);
    const retailQuantityUnit = posRetailQuantityUnitFromCartLine(
      cartLine,
      product,
      tieredPackage,
    );
    const repriced = computePosLine({
      product,
      entryQty,
      sellWholesale: false,
      retailPackage: tieredPackage,
      retailQuantityUnit,
    });

    expect(entryQty).toBe("1");
    expect(retailQuantityUnit).toBe("middle");
    expect(repriced.baseQty).toBe(12);
    expect(repriced.lineAmount).toBe(1210);
    expect(repriced.displayUnitPrice).toBe(1210);
  });

  it("shows cart and wholesale prices per selected dozen or carton", () => {
    const dozenLine = {
      quantity: 24,
      amount: 2400,
      on_wholesale_retail: 1,
      retail_measure_level: "middle",
    };
    const cartonLine = {
      ...dozenLine,
      retail_measure_level: "full",
    };

    expect(cartLineDisplayUnitPrice(dozenLine, product.uom, true)).toBe(1200);
    expect(cartLineDisplayUnitPrice(cartonLine, product.uom, true)).toBe(2400);

    const tieredPackage = {
      ...retailPackage,
      pricing_tiers: [
        {
          min_qty: 1,
          max_qty: 24,
          measure_level: "middle",
          price_mode: "retail",
          markup_price: 0,
        },
      ],
    };
    const priceLabel = posUnitPriceFieldLabel(
      product,
      false,
      tieredPackage,
      "1",
      0,
      null,
      "middle",
    );
    expect(priceLabel).toContain("Wholesale");
    expect(priceLabel).not.toContain("100");
  });
});

describe("computePosLine retail amount vs unit", () => {
  it("shows marked-up unit price (amount ÷ qty) for 25/50/75 kg", () => {
    const cases = [
      { qty: "25", amount: 3155, unit: 126.2 },
      { qty: "50", amount: 6310, unit: 126.2 },
      { qty: "75", amount: 9465, unit: 126.2 },
    ];
    for (const { qty, amount, unit } of cases) {
      const line = computePosLine({
        product: sugarProduct,
        entryQty: qty,
        sellWholesale: false,
        retailPackage: sugarRetailPackage,
      });
      expect(line.displayUnitPrice).toBe(unit);
      expect(line.lineAmount).toBe(amount);
      expect(Math.round(line.displayUnitPrice * Number(qty) * 100) / 100).toBe(amount);
    }
  });

  it("applies cashier unit override as wholesale/kg then shows marked-up unit", () => {
    const line = computePosLine({
      product: sugarProduct,
      entryQty: "25",
      sellWholesale: false,
      retailPackage: sugarRetailPackage,
      unitPriceOverride: 125,
    });
    expect(line.lineAmount).toBe(3155);
    expect(line.displayUnitPrice).toBe(126.2);
  });

  it("prices legacy retail package settings for 25kg sugar", () => {
    const legacyPackage = {
      max_qty_measure: 50,
      markup_price: 30,
      wholesale_qty_measure: 0,
    };
    const line = computePosLine({
      product: sugarProduct,
      entryQty: "25",
      sellWholesale: false,
      retailPackage: legacyPackage,
    });
    expect(line.lineAmount).toBe(3155);
    expect(line.displayUnitPrice).toBe(126.2);
  });

  it("cash-rounds line amount only; unit price keeps decimals", () => {
    const product = {
      product_code: "ITEM89",
      unit_price: 89,
      sell_on_retail: true,
      uom: { conversion_factor: 1, measure_name: "pcs", package_name: "pcs", uom_type: "pcs" },
    };
    const line = computePosLine({
      product,
      entryQty: "1",
      sellWholesale: false,
      retailPackage: null,
      cashRound: true,
    });
    expect(line.displayUnitPrice).toBe(89);
    expect(line.lineAmount).toBe(90);
  });

  it("keeps fractional unit prices when cash rounding is on", () => {
    const product = {
      product_code: "POLISHED",
      unit_price: 8300,
      sell_on_retail: true,
      uom: { conversion_factor: 90, measure_name: "KG", package_name: "BAG", uom_type: "WEIGHT" },
    };
    const line = computePosLine({
      product,
      entryQty: "45",
      sellWholesale: false,
      retailPackage: {
        product_code: "POLISHED",
        package_qty: 1,
        selling_price: 8300,
        markup_apps: [
          { min_qty: 1, max_qty: 44, markup: 2.777, markup_type: "per_unit" },
          { min_qty: 45, max_qty: 90, markup: 0, markup_type: "per_unit" },
        ],
      },
      cashRound: true,
    });
    // 45kg × ~92.22 = 4150; amount may cash-round, unit stays decimal
    expect(line.displayUnitPrice).toBeCloseTo(92.22, 2);
    expect(Number.isInteger(line.displayUnitPrice)).toBe(false);
  });
});

describe("posListUnitPrice search display", () => {
  it("includes retail markup for qty 1 in retail session", () => {
    expect(posListUnitPrice(sugarProduct, false, sugarRetailPackage)).toBe(130);
  });

  it("shows per-bag wholesale price for qty 1 pack", () => {
    expect(posListUnitPrice(sugarProduct, true, null)).toBe(6250);
  });
});

describe("posEntryQtyFromCartLine retail lines", () => {
  it("keeps base qty for retail-flagged lines without tiers", () => {
    expect(
      posEntryQtyFromCartLine(
        { quantity: 25, on_wholesale_retail: 1 },
        sugarProduct,
        null,
      ),
    ).toBe("25");
  });
});

describe("posEntryQtyForSessionMode", () => {
  it("converts wholesale packs to retail kg when F12 flips mode", () => {
    expect(
      posEntryQtyForSessionMode(2, sugarUom, { fromRetail: false, toRetail: true }),
    ).toBe(100);
    expect(
      posEntryQtyForSessionMode(100, sugarUom, { fromRetail: true, toRetail: false }),
    ).toBe(2);
  });

  it("leaves qty unchanged when mode does not flip", () => {
    expect(
      posEntryQtyForSessionMode(2, sugarUom, { fromRetail: false, toRetail: false }),
    ).toBe(2);
  });
});

describe("applyCatalogPricesToCart per-line mode", () => {
  it("reprices retail and wholesale lines independently", () => {
    const cart = {
      lines: [
        { product_code: "SUGAR", quantity: 25, on_wholesale_retail: 1, unit_price: 100, amount: 100 },
        { product_code: "SUGAR", quantity: 50, on_wholesale_retail: 0, unit_price: 100, amount: 100 },
      ],
    };
    const { cart: priced, updatedCount } = applyCatalogPricesToCart(cart, {
      productByCode: { SUGAR: sugarProduct },
      retailByCode: { SUGAR: sugarRetailPackage },
      sellWholesale: true,
    });
    expect(updatedCount).toBe(2);
    expect(priced.lines[0].display_unit_price).toBe(126.2);
    expect(priced.lines[1].display_unit_price).toBe(6280);
  });

  it("does not reprice lines when revising an existing order", () => {
    const cart = {
      held_order_num: 42,
      superseded_sale_id: 99,
      lines: [
        {
          product_code: "SUGAR",
          quantity: 50,
          on_wholesale_retail: 0,
          unit_price: 6300,
          display_unit_price: 6300,
          amount: 6300,
        },
      ],
    };
    const { cart: priced, updatedCount } = applyCatalogPricesToCart(cart, {
      productByCode: { SUGAR: sugarProduct },
      retailByCode: { SUGAR: sugarRetailPackage },
      sellWholesale: true,
    });
    expect(updatedCount).toBe(0);
    expect(priced.lines[0].unit_price).toBe(6300);
    expect(priced.lines[0].display_unit_price).toBe(6300);
  });

  it("does not reprice lines restored from a local held park", () => {
    const cart = {
      restored_from_local_held_id: "local-held:wimbi",
      lines: [
        {
          product_code: "SUGAR",
          quantity: 1,
          on_wholesale_retail: 1,
          unit_price: 110,
          display_unit_price: 110,
          amount: 110,
        },
      ],
    };
    const { cart: priced, updatedCount } = applyCatalogPricesToCart(cart, {
      productByCode: { SUGAR: sugarProduct },
      retailByCode: { SUGAR: sugarRetailPackage },
      sellWholesale: false,
    });
    expect(updatedCount).toBe(0);
    expect(priced.lines[0].unit_price).toBe(110);
    expect(priced.lines[0].amount).toBe(110);
  });

  it("keeps route markup when live-repricing an open cart", () => {
    const cart = {
      lines: [
        {
          product_code: "SUGAR",
          quantity: 50,
          on_wholesale_retail: 0,
          unit_price: 100,
          display_unit_price: 100,
          amount: 100,
        },
      ],
    };
    const withoutRoute = applyCatalogPricesToCart(cart, {
      productByCode: { SUGAR: sugarProduct },
      retailByCode: { SUGAR: sugarRetailPackage },
      sellWholesale: true,
    });
    const withRoute = applyCatalogPricesToCart(cart, {
      productByCode: { SUGAR: sugarProduct },
      retailByCode: { SUGAR: sugarRetailPackage },
      sellWholesale: true,
      routeMarkupPerUnit: 10,
    });
    expect(withRoute.updatedCount).toBeGreaterThan(0);
    expect(withRoute.cart.lines[0].amount).toBe(withoutRoute.cart.lines[0].amount + 10);
  });
});

describe("locked sold unit must not double route markup", () => {
  it("skips route when unitPriceOverride is the already-marked-up sold unit", () => {
    const withRoute = computePosLine({
      product: sugarProduct,
      entryQty: "1",
      sellWholesale: true,
      retailPackage: sugarRetailPackage,
      routeMarkupPerUnit: 10,
    });
    // Catalog 6250 + wholesale tier markup 30 + route 10
    expect(withRoute.lineAmount).toBe(6290);

    // Qty merge/edit locks display_unit_price (includes the 10 route) and still
    // passes routeMarkupPerUnit — must not become 6300 (route twice).
    const locked = computePosLine({
      product: sugarProduct,
      entryQty: "2",
      sellWholesale: true,
      retailPackage: sugarRetailPackage,
      unitPriceOverride: withRoute.displayUnitPrice,
      routeMarkupPerUnit: 10,
    });
    expect(locked.lineAmount).toBe(withRoute.displayUnitPrice * 2);
    expect(locked.displayUnitPrice).toBe(withRoute.displayUnitPrice);
    expect(locked.lineAmount).not.toBe(withRoute.displayUnitPrice * 2 + 20);
  });
});

describe("applyCatalogPricesToCart VAT", () => {
  it("recomputes product_vat when amount changes", () => {
    const product = { ...sugarProduct, vat_rate: 16 };
    const cart = {
      lines: [
        {
          product_code: "SUGAR",
          quantity: 50,
          on_wholesale_retail: 0,
          unit_price: 100,
          display_unit_price: 100,
          amount: 100,
          product_vat: 1,
        },
      ],
    };
    const next = applyCatalogPricesToCart(cart, {
      productByCode: { SUGAR: product },
      retailByCode: { SUGAR: sugarRetailPackage },
      sellWholesale: true,
    });
    const amount = next.cart.lines[0].amount;
    const expectedVat = Math.round(((amount * 16) / 116) * 100) / 100;
    expect(next.cart.lines[0].product_vat).toBe(expectedVat);
    expect(next.cart.lines[0].product_vat).not.toBe(1);
  });
});

describe("cartLineDisplayUnitPrice wholesale", () => {
  it("does not multiply API pack unit_price by conversion factor", () => {
    // Backend stores wholesale unit_price as amount ÷ bag qty (6,250), not per kg.
    expect(
      cartLineDisplayUnitPrice(
        {
          unit_price: 6250,
          display_unit_price: 6250,
          quantity: 25,
          amount: 3125,
          on_wholesale_retail: 0,
        },
        sugarUom,
        false,
      ),
    ).toBe(6250);
  });

  it("uses amount ÷ pack qty when display_unit_price is missing", () => {
    expect(
      cartLineDisplayUnitPrice(
        {
          unit_price: 6250,
          quantity: 25,
          amount: 3125,
          on_wholesale_retail: 0,
        },
        sugarUom,
        false,
      ),
    ).toBe(6250);
  });

  it("scales local per-base unit_price only when it matches amount", () => {
    expect(
      cartLineDisplayUnitPrice(
        {
          unit_price: 125,
          quantity: 25,
          amount: 3125,
          on_wholesale_retail: 0,
        },
        sugarUom,
        false,
      ),
    ).toBe(6250);
  });

  it("does not cash-round stored display unit price", () => {
    expect(
      cartLineDisplayUnitPrice(
        {
          display_unit_price: 89,
          unit_price: 89,
          quantity: 1,
          amount: 90,
          on_wholesale_retail: 1,
        },
        { conversion_factor: 1 },
        true,
        { cashRound: true },
      ),
    ).toBe(89);
  });
});
