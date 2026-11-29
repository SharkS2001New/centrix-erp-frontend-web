import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { SaleLineProductName } from "@/components/sales/sale-line-product-name";

describe("SaleLineProductName", () => {
  it("shows a red mixture badge alongside the combined product name", () => {
    const markup = renderToStaticMarkup(
      createElement(SaleLineProductName, {
        line: {
          _mixture_summary: true,
          product_name: "Perfume A + Perfume B",
        },
      }),
    );

    expect(markup).toContain("bg-red-600");
    expect(markup).toContain(">Mixture</span>");
    expect(markup).toContain("Perfume A + Perfume B");
  });

  it("shows the IMEIs for a serialized sale line", () => {
    const markup = renderToStaticMarkup(
      createElement(SaleLineProductName, {
        line: {
          product_name: "Phone",
          serial_unit: {
            imei: "123456789012345",
            imei_2: "987654321098765",
          },
        },
      }),
    );

    expect(markup).toContain("IMEI: 123456789012345");
    expect(markup).toContain("IMEI 2: 987654321098765");
  });
});
