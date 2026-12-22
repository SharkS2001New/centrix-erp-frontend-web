import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_STYLE_SIZE_OPTIONS } from "@/lib/catalog-mode";
import { previewStyleSizeSkuCode } from "@/lib/style-size-code";
import {
  matchingStyleSizeLabel,
  OptionalSingleSizeFields,
  resolveStyleSizeChipOptions,
  StyleSizeFields,
} from "@/components/products/style-size-fields";
import {
  formatStyleSizeStock,
  mergeStyleSizeProducts,
} from "@/components/products/style-size-picker-modal";

describe("resolveStyleSizeChipOptions", () => {
  it("uses provided org sizes when present", () => {
    expect(resolveStyleSizeChipOptions(["24", "26", "24", " 28 "])).toEqual(["24", "26", "28"]);
  });

  describe("matchingStyleSizeLabel", () => {
    it("returns the catalogue spelling for a case-insensitive match", () => {
      expect(matchingStyleSizeLabel("xl", ["S", "XL"])).toBe("XL");
      expect(matchingStyleSizeLabel("XXL", ["S", "XL"])).toBeNull();
    });
  });

  it("falls back to default style size options", () => {
    expect(resolveStyleSizeChipOptions(null)).toEqual([...DEFAULT_STYLE_SIZE_OPTIONS]);
    expect(resolveStyleSizeChipOptions([])).toEqual([...DEFAULT_STYLE_SIZE_OPTIONS]);
  });

  it("does not nest a form inside the style product form", () => {
    const markup = renderToStaticMarkup(
      createElement("form", null, createElement(StyleSizeFields, { sizes: [], onChange: () => {} })),
    );
    expect(markup.match(/<form\b/g)).toHaveLength(1);
    expect(markup).toContain('type="button"');
  });
});

describe("previewStyleSizeSkuCode", () => {
  it("uses the style and normalized size parts for the SKU preview", () => {
    expect(previewStyleSizeSkuCode("fleece", "24 / Tall")).toBe("FLEECE-24TALL");
  });

  it("returns no preview until both style and size are supplied", () => {
    expect(previewStyleSizeSkuCode("FLEECE", "")).toBe("");
    expect(previewStyleSizeSkuCode("", "24")).toBe("");
  });
});

describe("mergeStyleSizeProducts", () => {
  it("keeps the selected SKU's full pricing and stock data and excludes unavailable products", () => {
    expect(mergeStyleSizeProducts(
      [
        { product_code: "F-24", style_code: "F", size_label: "24", stock_in_shop: 8 },
        { product_code: "F-26", style_code: "F", size_label: "26" },
      ],
      [{ product_code: "F-24", unit_id: 3, sell_on_retail: true, stock_available_shop: 2 }],
    )).toEqual([{
      product_code: "F-24",
      style_code: "F",
      size_label: "24",
      stock_in_shop: 8,
      stock_available_shop: 2,
      unit_id: 3,
      sell_on_retail: true,
    }]);
  });
});

describe("formatStyleSizeStock", () => {
  const row = {
    stock_available_shop: 20,
    stock_available_store: 8,
    uom_name: "pieces",
    conversion_factor: 1,
  };

  it("shows only configured locations and includes the stock unit", () => {
    expect(formatStyleSizeStock(row, ["shop"])).toBe("Shop 20 pieces");
  });

  it("includes both locations when the organization uses them", () => {
    expect(formatStyleSizeStock(row, ["shop", "store"])).toBe(
      "Shop 20 pieces · Store 8 pieces",
    );
  });
});

describe("OptionalSingleSizeFields", () => {
  it("marks size as optional on the single product form", () => {
    const html = renderToStaticMarkup(
      createElement(OptionalSingleSizeFields, {
        sizeLabel: "",
        sizeOptions: ["Adult", "Kids"],
      }),
    );
    expect(html).toContain("Size (optional)");
    expect(html).toContain("Adult");
    expect(html).toContain("Kids");
    expect(html).toContain("Selected: none");
  });
});
