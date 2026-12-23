import { describe, expect, it } from "vitest";
import {
  EMPTY_PRODUCT_FORM,
  availableProductUoms,
  buildRetailPackageBody,
  buildProductBody,
  parseImeiRows,
  productToForm,
  productRetailControlVisibility,
  serializedOpeningStockFields,
  validateRetailPackage,
} from "@/components/products/product-form";
import { stockBaseFromForm } from "@/components/products/product-inventory-fields";

const liquidUom = {
  id: 8,
  conversion_factor: 150,
  full_name: "Bottle",
  small_packaging_label: "ml",
  uom_type: "bottle",
};
const pieceUom = {
  id: 1,
  conversion_factor: 1,
  full_name: "Piece",
  small_packaging_label: "pcs",
  uom_type: "piece",
};
const fullOnlyPieceUom = {
  ...pieceUom,
  uses_small_packaging: false,
};
const areaUom = {
  id: 15,
  conversion_factor: 1,
  full_name: "Square centimetre",
  small_packaging_label: "cm²",
  measure_name: "Area",
  uom_type: "area",
};

describe("intermediary wholesale product price", () => {
  it("omits the product cost price when the editor lacks visibility permission", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      product_code: "PRIVATE-COST",
      product_name: "Private cost item",
      subcategory_id: "1",
      unit_id: "1",
      unit_price: "25",
      last_cost_price: "12",
      vat_id: "1",
    };

    expect(
      buildProductBody(form, pieceUom, { includeCostPrice: false }),
    ).not.toHaveProperty("last_cost_price");
  });

  it("round-trips an optional intermediary price without changing legacy product defaults", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      product_code: "WHOLESALE-1",
      product_name: "Wholesale item",
      subcategory_id: "1",
      unit_id: "1",
      unit_price: "25",
      intermediary_wholesale_price: "18.5",
      vat_id: "1",
    };

    expect(
      buildProductBody(form, pieceUom, { intermediaryPriceEnabled: true })
        .intermediary_wholesale_price,
    ).toBe(18.5);
    expect(buildProductBody(form, pieceUom)).not.toHaveProperty("intermediary_wholesale_price");
    expect(
      productToForm(
        {
          product_code: "WHOLESALE-1",
          product_name: "Wholesale item",
          intermediary_wholesale_price: 18.5,
        },
        null,
        pieceUom,
      ).intermediary_wholesale_price,
    ).toBe("18.5");
    expect(
      buildProductBody(
        { ...form, intermediary_wholesale_price: "" },
        pieceUom,
        { intermediaryPriceEnabled: true },
      ).intermediary_wholesale_price,
    ).toBeNull();
    expect(
      productToForm({ product_code: "LEGACY-1", product_name: "Legacy item" }, null, pieceUom)
        .intermediary_wholesale_price,
    ).toBe("");
  });
});

describe("organization product attributes", () => {
  it("round-trips branch-specific custom values through the product form body", () => {
    const form = productToForm({
      product_code: "PV-001",
      product_name: "Custom product",
      extra_attributes: { pv: "120" },
    });

    expect(form.extra_attributes).toEqual({ pv: "120" });
    expect(
      buildProductBody(
        {
          ...EMPTY_PRODUCT_FORM,
          ...form,
          product_code: "PV-001",
          product_name: "Custom product",
          subcategory_id: "1",
          unit_id: "1",
          unit_price: "25",
          vat_id: "1",
        },
        pieceUom,
      ).extra_attributes,
    ).toEqual({ pv: "120" });
    expect(
      buildProductBody(
        {
          ...EMPTY_PRODUCT_FORM,
          ...form,
          product_code: "PV-001",
          product_name: "Custom product",
          subcategory_id: "1",
          unit_id: "1",
          unit_price: "25",
          vat_id: "1",
        },
        pieceUom,
        { includeExtraAttributes: false },
      ),
    ).not.toHaveProperty("extra_attributes");
  });
});

describe("retail package-only configuration", () => {
  it("shows retail controls when either retail pricing or package selling is enabled", () => {
    expect(
      productRetailControlVisibility({
        retailPricingEnabled: true,
        retailPackageSellingEnabled: false,
        sellOnRetail: true,
        sellByAmount: false,
      }),
    ).toEqual({
      showRetailCard: true,
      showPackageOnlyOption: false,
    });
    expect(
      productRetailControlVisibility({
        retailPricingEnabled: false,
        retailPackageSellingEnabled: true,
        sellOnRetail: true,
        sellByAmount: false,
      }),
    ).toEqual({
      showRetailCard: true,
      showPackageOnlyOption: true,
    });
    expect(
      productRetailControlVisibility({
        retailPricingEnabled: true,
        retailPackageSellingEnabled: true,
        sellOnRetail: true,
        sellByAmount: false,
      }).showPackageOnlyOption,
    ).toBe(true);
  });

  it("persists and restores the organization-admin package-only setting", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      sell_on_retail: true,
      sell_retail_packages_only: true,
    };
    const body = buildRetailPackageBody(form, "CARTON");
    const editForm = productToForm(
      { product_code: "CARTON", sell_on_retail: true },
      {
        sell_retail_packages_only: true,
        pricing_tiers: [],
      },
      { ...pieceUom, conversion_factor: 24, full_name: "carton" },
    );

    expect(body.sell_retail_packages_only).toBe(true);
    expect(body).not.toHaveProperty("enable_retail_package_quantity_selection");
    expect(editForm.sell_retail_packages_only).toBe(true);
    expect(editForm).not.toHaveProperty("enable_retail_package_quantity_selection");
    expect(EMPTY_PRODUCT_FORM).not.toHaveProperty("enable_retail_package_quantity_selection");
  });

  it("always submits products as branch-scoped", () => {
    const body = buildProductBody(
      {
        ...EMPTY_PRODUCT_FORM,
        product_code: "BRANCH-ONLY",
        product_name: "Branch-only item",
        subcategory_id: "1",
        unit_id: "1",
        unit_price: "10",
        vat_id: "1",
        catalog_scope: "organization",
        branch_id: "24",
      },
      pieceUom,
    );

    expect(body.catalog_scope).toBe("branch");
    expect(body.branch_id).toBe(24);
  });
});

describe("product UOM options", () => {
  it("allows non-liquid measurement UOMs for amount-based products when retail is off", () => {
    expect(
      availableProductUoms([pieceUom, fullOnlyPieceUom, liquidUom, areaUom], {
        retailPricingEnabled: false,
        hotelCatalogue: false,
      }),
    ).toEqual([pieceUom, fullOnlyPieceUom, liquidUom, areaUom]);
  });

  it("keeps every UOM selectable for existing products", () => {
    expect(
      availableProductUoms([pieceUom, fullOnlyPieceUom, liquidUom], {
        retailPricingEnabled: false,
        hotelCatalogue: false,
        existingUomId: liquidUom.id,
      }),
    ).toEqual([pieceUom, fullOnlyPieceUom, liquidUom]);
  });

  it("does not apply the retail UOM restriction to hotel catalogues", () => {
    expect(
      availableProductUoms([pieceUom, fullOnlyPieceUom], {
        retailPricingEnabled: false,
        hotelCatalogue: true,
      }),
    ).toEqual([pieceUom, fullOnlyPieceUom]);
  });

  it("keeps all active UOM choices when retail pricing is enabled", () => {
    expect(
      availableProductUoms([pieceUom, fullOnlyPieceUom], {
        retailPricingEnabled: true,
        hotelCatalogue: false,
      }),
    ).toEqual([pieceUom, fullOnlyPieceUom]);
  });
});

describe("product sell-by-amount configuration", () => {
  it("forces service products out of retail and amount-based selling", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      product_code: "SERVICE-1",
      product_name: "Haircut",
      subcategory_id: "1",
      unit_id: "1",
      unit_price: "50",
      vat_id: "1",
      is_service: true,
      sell_on_retail: true,
      sell_by_amount: true,
      sell_by_amount_quantity: "2",
      sell_by_amount_price: "100",
      sell_retail_packages_only: true,
    };
    const body = buildProductBody(form, pieceUom);

    expect(body.is_service).toBe(true);
    expect(body.sell_on_retail).toBe(false);
    expect(body.sell_by_amount).toBe(false);
    expect(body.sell_by_amount_quantity).toBeNull();
    expect(body.sell_by_amount_price).toBeNull();
    expect(body.unit_price).toBe(50);
    expect(validateRetailPackage(form)).toBeNull();
  });

  it("round-trips the optional service-expense setting only for services", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      product_code: "SERVICE-EXPENSES",
      product_name: "Spa treatment",
      subcategory_id: "1",
      unit_id: "1",
      unit_price: "50",
      vat_id: "1",
      is_service: true,
      uses_expenses: true,
    };

    expect(buildProductBody(form, pieceUom).uses_expenses).toBe(true);
    expect(
      productToForm(
        { product_code: "SERVICE-EXPENSES", is_service: true, uses_expenses: 1 },
        null,
        pieceUom,
      ).uses_expenses,
    ).toBe(true);
    expect(
      productToForm(
        { product_code: "LEGACY-SERVICE", is_service: true },
        null,
        pieceUom,
      ).uses_expenses,
    ).toBe(true);
    expect(
      buildProductBody({ ...form, is_service: false }, pieceUom).uses_expenses,
    ).toBe(false);
  });

  it("requires a positive minimum price for a service", () => {
    expect(() =>
      buildProductBody(
        {
          ...EMPTY_PRODUCT_FORM,
          is_service: true,
          unit_price: "0",
        },
        pieceUom,
      ),
    ).toThrow("Enter a minimum service price greater than zero.");
  });

  it("submits non-liquid amount-sale quantities in their selected UOM", () => {
    const body = buildProductBody(
      {
        ...EMPTY_PRODUCT_FORM,
        product_code: "STICKER-AREA",
        product_name: "Printed sticker",
        subcategory_id: "1",
        unit_id: String(areaUom.id),
        unit_price: "",
        vat_id: "1",
        sell_by_amount: true,
        sell_by_amount_quantity: "200",
        sell_by_amount_price: "500",
        manage_stock: false,
      },
      areaUom,
    );

    expect(body.sell_by_amount).toBe(true);
    expect(body.sell_by_amount_quantity).toBe(200);
    expect(body.sell_by_amount_price).toBe(500);
    expect(body.unit_price).toBeNull();
  });

  it("derives shop and store opening quantities from their IMEI lists", () => {
    const imeis = "356789012345678\n356789012345679";
    const shopFields = serializedOpeningStockFields(imeis, "shop", pieceUom);
    const storeFields = serializedOpeningStockFields(imeis, "store", pieceUom);

    expect(shopFields).toEqual({
      shop_stock_full: "0",
      shop_stock_middle: "0",
      shop_stock_small: "2",
    });
    expect(storeFields).toEqual({
      store_stock_full: "0",
      store_stock_middle: "0",
      store_stock_small: "2",
    });

    const body = buildProductBody(
      {
        ...EMPTY_PRODUCT_FORM,
        product_code: "PHONE-1",
        product_name: "Phone",
        subcategory_id: "1",
        unit_id: "1",
        unit_price: "500",
        vat_id: "1",
        track_imei: true,
        manage_stock: true,
        opening_shop_imeis: imeis,
        opening_store_imeis: imeis,
        ...shopFields,
        ...storeFields,
      },
      pieceUom,
      { openingStockBranchId: 3 },
    );

    expect(body.opening_stock.shop_quantity).toBe(2);
    expect(body.opening_stock.store_quantity).toBe(2);
  });

  it("counts full-package-only piece stock as the serialized device quantity", () => {
    const imeis = "356789012345678\n356789012345679";
    const shopFields = serializedOpeningStockFields(imeis, "shop", fullOnlyPieceUom);

    expect(shopFields).toEqual({
      shop_stock_full: "2",
      shop_stock_middle: "0",
      shop_stock_small: "0",
    });

    const body = buildProductBody(
      {
        ...EMPTY_PRODUCT_FORM,
        product_code: "PHONE-FULL-ONLY",
        product_name: "Phone",
        subcategory_id: "1",
        unit_id: "1",
        unit_price: "500",
        vat_id: "1",
        track_imei: true,
        manage_stock: true,
        opening_shop_imeis: imeis,
        ...shopFields,
      },
      fullOnlyPieceUom,
      { openingStockBranchId: 3 },
    );

    expect(body.opening_stock.shop_quantity).toBe(2);
    expect(body.opening_stock.shop_units).toHaveLength(2);
  });

  it("builds opening stock device rows without changing ordinary product bodies", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      product_code: "PHONE-1",
      product_name: "Phone",
      subcategory_id: "1",
      unit_id: "1",
      unit_price: "500",
      vat_id: "1",
      track_imei: true,
      shop_stock_small: "2",
      opening_shop_imeis: "356789012345678\n356789012345679",
    };
    const body = buildProductBody(
      form,
      { id: 1, conversion_factor: 1 },
      { openingStockBranchId: 3 },
    );

    expect(body.track_imei).toBe(true);
    expect(body.opening_stock.shop_units).toEqual([
      { imei: "356789012345678" },
      { imei: "356789012345679" },
    ]);
    expect(parseImeiRows("")).toEqual([]);
    expect(parseImeiRows("\uFEFFimei\n356789012345678")).toEqual([
      { imei: "356789012345678" },
    ]);
    expect(() => parseImeiRows("356789012345678,867530900000001"))
      .toThrow("IMEI line 1 must contain one IMEI only.");
    expect(() =>
      buildProductBody(
        { ...form, opening_shop_imeis: "356789012345678" },
        { id: 1, conversion_factor: 1 },
        { openingStockBranchId: 3 },
      ),
    ).toThrow(/one IMEI record/i);
  });

  it("defaults stock management off for amount products", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      product_code: "PERFUME",
      product_name: "Refill perfume",
      subcategory_id: "1",
      unit_id: "8",
      unit_price: "",
      vat_id: "1",
      sell_on_retail: false,
      sell_by_amount: true,
      sell_by_amount_quantity: "300",
      sell_by_amount_price: "100",
      reorder_packs: "75",
    };

    const body = buildProductBody(form, liquidUom);
    const editForm = productToForm(
      {
        product_code: "PERFUME",
        product_name: "Refill perfume",
        unit_id: 8,
        sell_by_amount: true,
        sell_by_amount_quantity: "300",
        sell_by_amount_price: "100",
      },
      null,
      liquidUom,
    );

    expect(EMPTY_PRODUCT_FORM.manage_stock).toBe(false);
    expect(body.sell_on_retail).toBe(false);
    expect(body.sell_by_amount).toBe(true);
    expect(body.manage_stock).toBe(false);
    expect(editForm.manage_stock).toBe(false);
  });

  it("round-trips service materials and keeps services out of inventory", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      product_code: "CAR-WRAP",
      product_name: "Car wrap",
      subcategory_id: "1",
      unit_id: "1",
      unit_price: "12000",
      last_cost_price: "8000",
      product_weight: "2",
      supplier_id: "5",
      intermediary_wholesale_price: "9000",
      discount_type: "fixed",
      discount_value: "250",
      discount_percentage: "10",
      vat_id: "1",
      is_service: true,
      manage_stock: true,
      service_components: [
        { product_code: "GLUE-1", quantity: "0.5" },
        { product_code: "SCREW-2", quantity: "8" },
      ],
    };
    const body = buildProductBody(form, pieceUom, {
      intermediaryPriceEnabled: true,
      openingStockBranchId: 7,
    });
    const editForm = productToForm({
      product_code: "CAR-WRAP",
      product_name: "Car wrap",
      is_service: true,
      service_components: [
        { product_code: "GLUE-1", quantity: "0.5000" },
      ],
    });

    expect(body.is_service).toBe(true);
    expect(body.manage_stock).toBe(false);
    expect(body.last_cost_price).toBeNull();
    expect(body.product_weight).toBeNull();
    expect(body.supplier_id).toBeNull();
    expect(body).not.toHaveProperty("intermediary_wholesale_price");
    expect(body.discount_type).toBe("percentage");
    expect(body.discount_percentage).toBe(0);
    expect(body.discount_value).toBe(0);
    expect(body).not.toHaveProperty("opening_stock");
    expect(body.service_components).toEqual([
      { product_code: "GLUE-1", quantity: 0.5 },
      { product_code: "SCREW-2", quantity: 8 },
    ]);
    expect(editForm.is_service).toBe(true);
    expect(editForm.service_components).toEqual([
      { product_code: "GLUE-1", quantity: "0.5000" },
    ]);
  });

  it("persists the mode and keeps reorder points in liquid base units", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      product_code: "PERFUME",
      product_name: "Refill perfume",
      subcategory_id: "1",
      unit_id: "8",
      unit_price: "",
      vat_id: "1",
      sell_on_retail: false,
      sell_by_amount: true,
      manage_stock: true,
      sell_by_amount_quantity: "3",
      sell_by_amount_price: "100",
      reorder_packs: "75",
    };

    const body = buildProductBody(form, liquidUom);
    const editForm = productToForm(
      {
        product_code: "PERFUME",
        product_name: "Refill perfume",
        unit_id: 8,
        unit_price: 0,
        sell_on_retail: false,
        sell_by_amount: true,
        manage_stock: true,
        sell_by_amount_quantity: "3.0000",
        sell_by_amount_price: "100.00",
        reorder_point: 75,
        vat_id: 1,
      },
      null,
      liquidUom,
    );

    expect(body.sell_by_amount).toBe(true);
    expect(body.sell_on_retail).toBe(false);
    expect(body.unit_price).toBeNull();
    expect(body.last_selling_price).toBeNull();
    expect(body.sell_by_amount_quantity).toBe(3);
    expect(body.sell_by_amount_price).toBe(100);
    expect(body.manage_stock).toBe(true);
    expect(body.reorder_point).toBe(75);
    expect(editForm.sell_by_amount).toBe(true);
    expect(editForm.sell_on_retail).toBe(false);
    expect(editForm.manage_stock).toBe(true);
    expect(editForm.sell_by_amount_quantity).toBe("3.0000");
    expect(editForm.sell_by_amount_price).toBe("100.00");
    expect(editForm.reorder_packs).toBe("75");
  });

  it("keeps opening stock counts in millilitres when the liquid UOM hides small packaging", () => {
    const fullOnlyUom = { ...liquidUom, uses_small_packaging: false };
    const form = {
      ...EMPTY_PRODUCT_FORM,
      sell_by_amount: true,
      shop_stock_full: "1",
      shop_stock_small: "3",
    };
    const editForm = productToForm(
      {
        sell_by_amount: true,
        stock_in_shop: 153,
        stock_in_store: 0,
      },
      null,
      fullOnlyUom,
    );

    expect(stockBaseFromForm(form, "shop", fullOnlyUom)).toBe(153);
    expect(editForm.shop_stock_full).toBe("1");
    expect(editForm.shop_stock_small).toBe("3");
  });

  it("does not require tier pricing when amount sales is enabled", () => {
    expect(
      validateRetailPackage({
        sell_on_retail: true,
        sell_by_amount: true,
        retail_pricing_tiers: [],
      }),
    ).toBeNull();
  });

  it("only allows stock opt-out for amount products", () => {
    const amountBody = buildProductBody(
      {
        ...EMPTY_PRODUCT_FORM,
        sell_by_amount: true,
        sell_by_amount_quantity: "300",
        sell_by_amount_price: "100",
        manage_stock: false,
        reorder_packs: "75",
        last_cost_price: "25",
        discount_percentage: "10",
      },
      liquidUom,
    );
    const regularBody = buildProductBody(
      {
        ...EMPTY_PRODUCT_FORM,
        sell_by_amount: false,
        manage_stock: false,
        unit_price: "500",
      },
      liquidUom,
    );

    expect(amountBody.manage_stock).toBe(false);
    expect(amountBody.reorder_point).toBeUndefined();
    expect(amountBody.last_cost_price).toBe(25);
    expect(amountBody.discount_percentage).toBe(10);
    expect(regularBody.manage_stock).toBe(true);
  });

  it("includes an optional size on a single product payload", () => {
    const form = {
      ...EMPTY_PRODUCT_FORM,
      product_code: "BATH-1",
      product_name: "Bathrobe",
      size_label: "Adult",
      subcategory_id: "1",
      unit_id: "1",
      unit_price: "800",
      vat_id: "1",
    };

    expect(buildProductBody(form, pieceUom).size_label).toBe("Adult");
    expect(buildProductBody({ ...form, size_label: "" }, pieceUom).size_label).toBeUndefined();
  });
});

describe("opening stock batch tracking", () => {
  const openingForm = {
    ...EMPTY_PRODUCT_FORM,
    product_code: "LOT-1",
    product_name: "Tracked item",
    subcategory_id: "1",
    unit_id: "1",
    unit_price: "25",
    vat_id: "1",
    shop_stock_small: "4",
    opening_batch_no: "LOT-01",
    opening_expiry_date: "2027-12-31",
  };

  it("sends opening batch and expiry when batch tracking is enabled", () => {
    const body = buildProductBody(openingForm, pieceUom, {
      openingStockBranchId: 3,
      batchTrackingEnabled: true,
    });

    expect(body.track_batch_expiry).toBe(true);
    expect(body.opening_stock).toEqual({
      branch_id: 3,
      shop_quantity: 4,
      store_quantity: 0,
      batch_no: "LOT-01",
      expiry_date: "2027-12-31",
    });
  });

  it("requires batch and expiry when opening stock is entered", () => {
    expect(() =>
      buildProductBody(
        { ...openingForm, opening_batch_no: "", opening_expiry_date: "" },
        pieceUom,
        { openingStockBranchId: 3, batchTrackingEnabled: true },
      ),
    ).toThrow("Enter a batch number and expiry date for the opening stock.");
  });

  it("omits batch fields when the product does not track batches", () => {
    const body = buildProductBody(
      { ...openingForm, track_batch_expiry: false },
      pieceUom,
      { openingStockBranchId: 3, batchTrackingEnabled: true },
    );

    expect(body.track_batch_expiry).toBe(false);
    expect(body.opening_stock).toEqual({
      branch_id: 3,
      shop_quantity: 4,
      store_quantity: 0,
    });
  });
});
