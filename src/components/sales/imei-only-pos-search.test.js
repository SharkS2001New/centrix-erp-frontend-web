import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ImeiOnlyPosSearch } from "./imei-only-pos-search";

describe("ImeiOnlyPosSearch", () => {
  const props = {
    query: "1234",
    products: [
      { product_code: "PHONE-1", product_name: "Phone", track_imei: true },
      { product_code: "CASE-1", product_name: "Phone case", track_imei: false },
    ],
    serializedUnits: [{ id: 8, imei: "123456789012345", product_name: "Phone" }],
  };

  it("shows IMEI devices as addable and keeps tracked product matches IMEI-required", () => {
    const markup = renderToStaticMarkup(
      createElement(ImeiOnlyPosSearch, props),
    );

    expect(markup).toContain("Available devices by IMEI");
    expect(markup).toContain(">Add</span>");
    expect(markup).toContain("IMEI-tracked products · search by device IMEI to add");
    expect(markup).toContain("IMEI required");
  });

  it("allows adding non-IMEI quantity products from search", () => {
    const markup = renderToStaticMarkup(
      createElement(ImeiOnlyPosSearch, props),
    );

    expect(markup).toContain("Accessories &amp; quantity products");
    expect(markup).toContain("Phone case");
    expect(markup).toContain("Search by IMEI or product");
  });

  it("disables IMEI additions outside the standard POS", () => {
    const markup = renderToStaticMarkup(
      createElement(ImeiOnlyPosSearch, {
        ...props,
        canSellSerializedUnits: false,
      }),
    );

    expect(markup).toContain('disabled=""');
    expect(markup).toContain("IMEI device sales must use the standard POS.");
    expect(markup).toContain("Standard POS only");
  });
});
