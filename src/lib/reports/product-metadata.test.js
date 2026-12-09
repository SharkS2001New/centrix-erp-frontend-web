import { describe, expect, it } from "vitest";
import {
  mergeReportProductMetadata,
  reportRowsWithDisplayProductNames,
} from "@/lib/reports/product-metadata";

describe("report product metadata", () => {
  it("adds SKU size and style metadata without replacing report values", () => {
    const rows = mergeReportProductMetadata(
      [
        {
          product_code: "FJ-24",
          product_name: "Fleece Jacket",
          qty_sold: 3,
        },
      ],
      [
        {
          product_code: "FJ-24",
          product_name: "Fleece Jacket",
          style_code: "FJ",
          size_label: "24",
        },
      ],
    );

    expect(rows[0]).toMatchObject({
      product_code: "FJ-24",
      product_name: "Fleece Jacket",
      style_code: "FJ",
      size_label: "24",
      qty_sold: 3,
    });
  });

  it("formats exported product names with the size while preserving other row fields", () => {
    expect(
      reportRowsWithDisplayProductNames([
        { product_code: "FJ-24", product_name: "Fleece Jacket", size_label: "24", qty_sold: 3 },
        { product_code: "BADGE", product_name: "Badge", qty_sold: 1 },
      ]),
    ).toEqual([
      {
        product_code: "FJ-24",
        product_name: "Fleece Jacket · Size 24",
        size_label: "24",
        qty_sold: 3,
      },
      { product_code: "BADGE", product_name: "Badge", qty_sold: 1 },
    ]);
  });
});
