import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ImeiOnlyPosSearch } from "./imei-only-pos-search";

describe("ImeiOnlyPosSearch", () => {
  const props = {
    query: "1234",
    products: [{ product_code: "PHONE-1", product_name: "Phone" }],
    serializedUnits: [{ id: 8, imei: "123456789012345", product_name: "Phone" }],
  };

  it("keeps product matches view-only while showing matching IMEIs as addable", () => {
    const markup = renderToStaticMarkup(
      createElement(ImeiOnlyPosSearch, props),
    );

    expect(markup).toContain("Product matches · view only");
    expect(markup).toContain("IMEI required");
    expect(markup).toContain("Available devices by IMEI");
    expect(markup).toContain(">Add</span>");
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
