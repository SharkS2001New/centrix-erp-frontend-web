import { describe, expect, it } from "vitest";
import { productCatalogColumnsWithAttributes } from "@/lib/product-catalog-columns";

describe("product catalog columns", () => {
  it("places all custom attribute columns immediately before VAT", () => {
    const columns = [
      { id: "product" },
      { id: "supplier" },
      { id: "vat" },
      { id: "updated" },
      { id: "actions" },
    ];

    const result = productCatalogColumnsWithAttributes(columns, [
      { attribute_key: "pv", label: "PV" },
      { attribute_key: "batch_ref", label: "Batch reference" },
    ]);

    expect(result.map((column) => column.id)).toEqual([
      "product",
      "supplier",
      "extra:pv",
      "extra:batch_ref",
      "vat",
      "updated",
      "actions",
    ]);
  });
});
