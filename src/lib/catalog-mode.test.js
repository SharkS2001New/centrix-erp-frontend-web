import { describe, expect, it } from "vitest";
import {
  applyBusinessStockSetup,
  groupProductsByStyle,
  groupProductSearchResults,
  isStyleSizeCatalogue,
  productCatalogueMode,
  productDisplayName,
  reportProductLabel,
  resolveBusinessStockSetup,
  styleSizePickerRequest,
} from "@/lib/catalog-mode";

describe("style & size catalogue helpers", () => {
  it("reads catalogue mode from capabilities", () => {
    expect(productCatalogueMode({ product_catalogue_mode: "style_size" })).toBe("style_size");
    expect(isStyleSizeCatalogue({ product_catalogue_mode: "standard" })).toBe(false);
    expect(isStyleSizeCatalogue({ product_catalogue_mode: "style_size" })).toBe(true);
  });

  it("falls back to organization.product_catalogue_mode when capabilities omit it", () => {
    expect(isStyleSizeCatalogue({}, { product_catalogue_mode: "style_size" })).toBe(true);
    expect(isStyleSizeCatalogue(null, { product_catalogue_mode: "style_size" })).toBe(true);
    expect(isStyleSizeCatalogue({ product_catalogue_mode: "standard" }, { product_catalogue_mode: "style_size" })).toBe(
      false,
    );
  });

  it("requests a size choice for style products only in size catalogues", () => {
    expect(
      styleSizePickerRequest(
        { style_code: "FJ", product_name: "Fleece Jacket" },
        true,
      ),
    ).toEqual({ styleCode: "FJ", styleName: "Fleece Jacket" });
    expect(styleSizePickerRequest({ style_code: "FJ" }, false)).toBeNull();
    expect(styleSizePickerRequest({ product_code: "SKU" }, true)).toBeNull();
  });

  it("maps platform stock setup dropdown to catalogue mode and IMEI flag", () => {
    expect(resolveBusinessStockSetup({})).toBe("normal");
    expect(
      resolveBusinessStockSetup({
        productCatalogueMode: "style_size",
        serializedInventoryEnabled: true,
      }),
    ).toBe("size");
    expect(
      resolveBusinessStockSetup({
        productCatalogueMode: "standard",
        serializedInventoryEnabled: true,
      }),
    ).toBe("imei");
    expect(applyBusinessStockSetup("normal")).toEqual({
      product_catalogue_mode: "standard",
      serialized_inventory_enabled: false,
    });
    expect(applyBusinessStockSetup("size")).toEqual({
      product_catalogue_mode: "style_size",
      serialized_inventory_enabled: false,
    });
    expect(applyBusinessStockSetup("imei")).toEqual({
      product_catalogue_mode: "standard",
      serialized_inventory_enabled: true,
    });
  });

  it("formats display names with size", () => {
    expect(productDisplayName({ product_name: "Fleece Jacket", size_label: "24" })).toBe(
      "Fleece Jacket · Size 24",
    );
    expect(productDisplayName({ product_name: "Beard oil" })).toBe("Beard oil");
    expect(
      productDisplayName(
        { product_code: "FJ-26", product_name: "Fleece Jacket" },
        new Map([["FJ-26", { product_name: "Fleece Jacket", size_label: "26" }]]),
      ),
    ).toBe("Fleece Jacket · Size 26");
  });

  it("formats report product labels from flat and nested rows", () => {
    expect(reportProductLabel({ product_name: "Fleece Jacket", size_label: "24" })).toBe(
      "Fleece Jacket · Size 24",
    );
    expect(
      reportProductLabel({
        product_code: "FLEECE-26",
        product: { product_name: "Fleece Jacket", size_label: "26" },
      }),
    ).toBe("Fleece Jacket · Size 26");
    expect(reportProductLabel({ product_code: "SKU-1" })).toBe("SKU-1");
  });

  it("groups size SKUs under one style", () => {
    const groups = groupProductsByStyle([
      { product_code: "FJ-24", product_name: "Fleece Jacket", style_code: "FJ", size_label: "24", unit_price: 1500 },
      { product_code: "FJ-26", product_name: "Fleece Jacket", style_code: "FJ", size_label: "26", unit_price: 1500 },
      { product_code: "SOLO", product_name: "Badge", unit_price: 100 },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].style_code).toBe("FJ");
    expect(groups[0].products).toHaveLength(2);
    expect(groups[1].style_code).toBeNull();
  });

  it("shows one search row per style only in size catalogues", () => {
    const products = [
      { product_code: "FJ-24", product_name: "Fleece Jacket", style_code: "FJ", size_label: "24" },
      { product_code: "FJ-26", product_name: "Fleece Jacket", style_code: "FJ", size_label: "26" },
      { product_code: "SOLO", product_name: "Badge" },
    ];

    const sizeRows = groupProductSearchResults(products, true);
    expect(sizeRows).toHaveLength(2);
    expect(sizeRows[0]).toMatchObject({
      styleCode: "FJ",
      isStyleGroup: true,
      productCodes: ["FJ-24", "FJ-26"],
    });
    expect(sizeRows[1].isStyleGroup).toBe(false);
    expect(groupProductSearchResults(products, false)).toHaveLength(3);
    expect(groupProductSearchResults([products[0]], true)[0]).toMatchObject({
      styleCode: "FJ",
      isStyleGroup: true,
      productCodes: ["FJ-24"],
    });
  });
});
