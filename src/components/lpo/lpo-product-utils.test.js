import { describe, expect, it } from "vitest";
import { lineFromEnrichedProduct } from "./lpo-product-utils";

describe("lineFromEnrichedProduct", () => {
  it("preserves style and size identity on inventory order lines", () => {
    expect(
      lineFromEnrichedProduct({
        product_code: "DRESS-22",
        product_name: "Dress",
        style_code: "DRESS",
        size_label: "22",
      }),
    ).toMatchObject({
      product_code: "DRESS-22",
      product_name: "Dress",
      style_code: "DRESS",
      size_label: "22",
    });
  });
});
