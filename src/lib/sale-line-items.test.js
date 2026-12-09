import { describe, expect, it } from "vitest";
import { setActiveGeneralSettings } from "@/lib/general-settings";
import {
  enrichSaleLinesForQtyPrint,
  groupMixtureSaleLinesForDisplay,
  resolveSaleLinePrintColumns,
  saleLinePrintQtyPackage,
  saleLineQtyLabel,
  saleLineSoldUnitPrice,
  saleLineDiscountTotalFromEntered,
  saleLineEnteredDiscountPerUnit,
  saleLineListRowAmount,
  saleLinePreviewRowAmount,
  saleLinePackQtyForDiscount,
  saleLineEntryQtyToBase,
  saleLineUom,
  saleLineProductName,
} from "@/lib/sale-line-items";

describe("sized sale line labels", () => {
  it("shows the selected size in parentheses on cart and receipt labels", () => {
    expect(
      saleLineProductName({
        product_name: "Dress",
        style_code: "DRESS",
        size_label: "25",
      }),
    ).toBe("Dress (Size 25)");
    expect(saleLineProductName({ product_name: "Dress" })).toBe("Dress");
    expect(
      saleLineProductName(
        { product_code: "DRESS-26", product_name: "Dress" },
        { "DRESS-26": { size_label: "26" } },
      ),
    ).toBe("Dress (Size 26)");
  });
});

describe("groupMixtureSaleLinesForDisplay", () => {
  it("shows grouped components as one priced mixture without changing component data", () => {
    const components = [
      {
        id: 11,
        product_code: "PERFUME-A",
        product_name: "Perfume A",
        quantity: 33.33,
        amount: 50,
        mixture_group_id: "mixture-1",
        mixture_group_label: "Mixture: Perfume A + Perfume B",
        sell_by_amount: true,
      },
      {
        id: 12,
        product_code: "PERFUME-B",
        product_name: "Perfume B",
        quantity: 0.33,
        amount: 50,
        mixture_group_id: "mixture-1",
        mixture_group_label: "Mixture: Perfume A + Perfume B",
        sell_by_amount: true,
      },
    ];

    const displayLines = groupMixtureSaleLinesForDisplay(components);

    expect(displayLines).toHaveLength(1);
    expect(displayLines[0]).toMatchObject({
      product_name: "Perfume A + Perfume B",
      quantity: 1,
      amount: 100,
      display_amount: 100,
      uom: "mixture",
      product_code: null,
      _mixture_amount_sale: true,
    });
    expect(saleLineQtyLabel(displayLines[0], null)).toBe("Amount");
    expect(saleLinePrintQtyPackage(displayLines[0], null)).toEqual({
      quantity: "Amount",
      package: "",
    });
    expect(components).toHaveLength(2);
    expect(components.map((line) => line.quantity)).toEqual([33.33, 0.33]);
  });
});

describe("sale line discount display qty", () => {
  const uomById = new Map([
    [
      1,
      {
        id: 1,
        conversion_factor: 25,
        full_name: "bag",
        small_packaging_label: "kg",
        uses_small_packaging: true,
        uom_type: "bag",
      },
    ],
  ]);

  const line = {
    product_code: "RICE25",
    quantity: 25,
    discount_given: 14,
    on_wholesale_retail: 0,
    product: {
      unit_id: 1,
      unit: uomById.get(1),
    },
  };

  it("shows the cashier-entered per-pack discount, not total ÷ base qty", () => {
    expect(saleLineEnteredDiscountPerUnit(line, uomById, {})).toBe(14);
  });

  it("stores line discount as per-pack × pack qty", () => {
    expect(
      saleLineDiscountTotalFromEntered(10, line, 5, uomById, {}),
    ).toBe(50);
  });

  it("reverses unit price from line amount ÷ qty as a whole number", () => {
    const pricedLine = {
      ...line,
      display_unit_price: 137,
      selling_price: 137,
      quantity: 25,
      amount: 3465,
      discount_given: 0,
      on_wholesale_retail: 1,
      product: { unit_id: 1, unit: uomById.get(1) },
    };
    // 3465 ÷ 25 → 138.6 → 139 (not the stale catalog/display 137)
    expect(saleLineSoldUnitPrice(pricedLine, uomById)).toBe(139);
  });

  it("falls back to gross from priced amount so markups are preserved", () => {
    const pricedLine = {
      ...line,
      selling_price: 91.44,
      quantity: 25,
      amount: 2272,
      discount_given: 14,
      product: {
        unit_id: 1,
        unit_price: 120,
        unit: uomById.get(1),
      },
    };
    // (2272 + 14) ÷ 1 pack (bag entry) — pack qty from UOM entry is 1 bag for 25kg wholesale
    expect(saleLineSoldUnitPrice(pricedLine, uomById)).toBe(
      Math.round((2272 + 14) / saleLinePackQtyForDiscount(pricedLine, uomById, {})),
    );
  });

  it("returns stored line amount from the database", () => {
    const pricedLine = {
      ...line,
      quantity: 25,
      amount: 2272,
      discount_given: 14,
      product: {
        unit_id: 1,
        unit_price: 91.44,
        unit: uomById.get(1),
      },
    };
    expect(saleLineListRowAmount(pricedLine)).toBe(2272);
  });

  it("prefers API display_amount when present", () => {
    expect(saleLineListRowAmount({ amount: 999, display_amount: 2272 })).toBe(2272);
  });

  it("edit preview returns stored amount when qty and discount are unchanged", () => {
    const pricedLine = {
      ...line,
      quantity: 25,
      amount: 2272,
      discount_given: 14,
      draftQty: "1",
      draftDiscount: 14,
      product: {
        unit_id: 1,
        unit: uomById.get(1),
      },
    };
    expect(
      saleLinePreviewRowAmount(pricedLine, "1", uomById, {
        draftDiscount: 14,
        discountEditEnabled: true,
      }),
    ).toBe(2272);
  });

  it("edit preview scales stored amount when qty changes", () => {
    const pricedLine = {
      ...line,
      quantity: 25,
      amount: 2272,
      discount_given: 14,
      draftQty: "1",
      product: {
        unit_id: 1,
        unit: uomById.get(1),
      },
    };
    expect(
      saleLinePreviewRowAmount(pricedLine, "2", uomById, {
        draftDiscount: 14,
        discountEditEnabled: true,
      }),
    ).toBe(4544);
  });
});

describe("sale line receipt packaging qty", () => {
  const bagUom = {
    id: 1,
    conversion_factor: 25,
    full_name: "bag",
    small_packaging_label: "kg",
    uses_small_packaging: true,
    uom_type: "bag",
  };
  const uomById = new Map([[1, bagUom]]);

  it("prints the selected retail package level instead of the base-unit quantity", () => {
    const cartonUom = {
      id: 2,
      conversion_factor: 24,
      full_name: "carton",
      middle_factor: 12,
      middle_packaging_label: "dozen",
      small_packaging_label: "piece",
      uses_small_packaging: true,
      uom_type: "carton",
    };
    const line = {
      product_code: "CARTON",
      quantity: 12,
      amount: 1200,
      on_wholesale_retail: 1,
      retail_measure_level: "middle",
      product: { unit_id: 2, unit: cartonUom, unit_price: 2400 },
    };
    const units = new Map([[2, cartonUom]]);

    expect(saleLinePrintQtyPackage(line, units)).toEqual({
      quantity: "1",
      package: "dozen",
    });
    expect(saleLineQtyLabel(line, units)).toBe("1 dozen");
    expect(saleLinePackQtyForDiscount(line, units)).toBe(1);
    expect(saleLineEntryQtyToBase(line, "1", units)).toBe(12);
    expect(
      resolveSaleLinePrintColumns(line, { uom: cartonUom }),
    ).toMatchObject({
      qty: 1,
      unitPrice: 1200,
      basePrice: 1200,
      markup: 0,
    });
  });

  it("prints whole base qty as full packages (25 kg → 1 bag wholesale)", () => {
    const line = {
      product_code: "SUGAR25",
      quantity: 25,
      on_wholesale_retail: 0,
      uom: "bag",
      product: { unit_id: 1, unit: bagUom },
    };
    expect(saleLinePrintQtyPackage(line, uomById)).toEqual({
      quantity: "1",
      package: "bag",
    });
    expect(saleLineQtyLabel(line, uomById)).toBe("1 bag");
  });

  it("prints retail merged kg as small units (75 kg retail)", () => {
    const line = {
      product_code: "SUGAR25",
      quantity: 75,
      on_wholesale_retail: 1,
      product: { unit_id: 1, unit: bagUom },
    };
    expect(saleLinePrintQtyPackage(line, uomById)).toEqual({
      quantity: "75",
      package: "kg",
    });
    expect(saleLineQtyLabel(line, uomById)).toBe("75 kg");
  });

  it("prints sell-by-amount quantity in millilitres using org precision", () => {
    setActiveGeneralSettings({ decimal_places: 0 });
    try {
      const line = {
        product_code: "OIL",
        quantity: 0.9,
        on_wholesale_retail: 1,
        product: {
          sell_by_amount: true,
          unit_id: 3,
          unit: {
            small_packaging_label: "l",
            conversion_factor: 1,
          },
        },
      };

      expect(saleLineQtyLabel(line, new Map())).toBe("900 ml");
      expect(saleLinePrintQtyPackage(line, new Map())).toEqual({
        quantity: "900",
        package: "ml",
      });
    } finally {
      setActiveGeneralSettings(null);
    }
  });

  it("prints wholesale fractional packs (37.5 kg → 1.5 bag)", () => {
    const line = {
      product_code: "SUGAR25",
      quantity: 37.5,
      on_wholesale_retail: 0,
      product: { unit_id: 1, unit: bagUom },
    };
    expect(saleLinePrintQtyPackage(line, uomById)).toEqual({
      quantity: "1.5",
      package: "bag",
    });
    expect(saleLineQtyLabel(line, uomById)).toBe("1.5 bag");
  });

  it("prints wholesale as pack count not loose hierarchy", () => {
    const line = {
      product_code: "SUGAR25",
      quantity: 30,
      on_wholesale_retail: 0,
      product: { unit_id: 1, unit: bagUom },
    };
    expect(saleLinePrintQtyPackage(line, uomById)).toEqual({
      quantity: "1.2",
      package: "bag",
    });
  });

  it("resolves UOM from productByCode enrichment when checkout omits product.unit", () => {
    const bare = {
      product_code: "SUGAR25",
      quantity: 25,
      uom: "bag",
    };
    expect(saleLineUom(bare, uomById)).toBeNull();
    const enriched = enrichSaleLinesForQtyPrint(
      { items: [bare] },
      {
        productByCode: {
          SUGAR25: { product_code: "SUGAR25", unit_id: 1, uom: bagUom },
        },
        uomById,
      },
    );
    expect(saleLinePrintQtyPackage(enriched.items[0], uomById)).toEqual({
      quantity: "1",
      package: "bag",
    });
  });

  it("falls back to nested product.unit when uomById misses the id", () => {
    const line = {
      product_code: "SUGAR25",
      quantity: 50,
      product: { unit_id: 99, unit: bagUom },
    };
    expect(saleLinePrintQtyPackage(line, new Map())).toEqual({
      quantity: "2",
      package: "bag",
    });
  });

  it("omits full-package-only UOM label on documents by default", () => {
    const baleUom = {
      id: 2,
      full_name: "bale",
      uom_type: "bale",
      conversion_factor: 1,
      uses_small_packaging: false,
    };
    const uoms = new Map([[2, baleUom]]);
    const line = {
      product_code: "ASIS50G",
      quantity: 1,
      on_wholesale_retail: 0,
      product: { unit_id: 2, unit: baleUom },
    };
    expect(saleLinePrintQtyPackage(line, uoms)).toEqual({
      quantity: "1",
      package: "",
    });
    expect(saleLineQtyLabel(line, uoms)).toBe("1");
  });

  it("shows full-package-only UOM when org enables it on documents", () => {
    const baleUom = {
      id: 2,
      full_name: "bale",
      uom_type: "bale",
      conversion_factor: 1,
      uses_small_packaging: false,
    };
    const uoms = new Map([[2, baleUom]]);
    const line = {
      product_code: "ASIS50G",
      quantity: 1,
      on_wholesale_retail: 0,
      product: { unit_id: 2, unit: baleUom },
    };
    expect(
      saleLinePrintQtyPackage(line, uoms, { showFullPackageUomOnDocuments: true }),
    ).toEqual({
      quantity: "1",
      package: "bale",
    });
    expect(saleLineQtyLabel(line, uoms, { showFullPackageUomOnDocuments: true })).toBe(
      "1 bale",
    );
  });
});

describe("resolveSaleLinePrintColumns", () => {
  const bagUom = {
    id: 1,
    conversion_factor: 50,
    full_name: "bag",
    small_packaging_label: "kg",
    uses_small_packaging: true,
    uom_type: "bag",
  };

  it("keeps cents on unit price so qty × price can match amount", () => {
    const cols = resolveSaleLinePrintColumns(
      {
        quantity: 100,
        amount: 305,
        on_wholesale_retail: 0,
        display_unit_price: 152.5,
      },
      { uom: bagUom },
    );
    expect(cols.qty).toBe(2);
    expect(cols.unitPrice).toBe(152.5);
    expect(cols.amount).toBe(305);
  });

  it("derives unit price from amount ÷ pack qty when display_unit_price is missing", () => {
    const cols = resolveSaleLinePrintColumns(
      {
        quantity: 100,
        amount: 305,
        on_wholesale_retail: 0,
      },
      { uom: bagUom },
    );
    expect(cols.qty).toBe(2);
    expect(cols.unitPrice).toBe(152.5);
  });

  it("still derives sold unit from amount when uom is missing (A4 fallback path)", () => {
    const cols = resolveSaleLinePrintColumns(
      {
        quantity: 2,
        amount: 305,
        on_wholesale_retail: 0,
        selling_price: 100,
        unit_price: 100,
      },
      { uom: null },
    );
    expect(cols.unitPrice).toBe(152.5);
  });

  it("applies Light Stores cash rounding to receipt line amount", () => {
    const cols = resolveSaleLinePrintColumns(
      {
        quantity: 12.5,
        amount: 1592,
        on_wholesale_retail: 1,
        display_unit_price: 127.4,
      },
      { cashRound: true },
    );
    expect(cols.amount).toBe(1595);
    expect(cols.unitPrice).toBe(127.4);
  });
});
