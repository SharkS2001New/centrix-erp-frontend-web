import { describe, expect, it } from "vitest";

import { productExportColumnsFromVisibleIds } from "@/lib/catalog-list-export-columns";

describe("product export columns", () => {
  it("maps enabled organization attributes to the product's visible export columns", () => {
    expect(
      productExportColumnsFromVisibleIds(["extra:pv"], {
        extraAttributeDefinitions: [
          { attribute_key: "pv", label: "PV" },
          { attribute_key: "batch_ref", label: "Batch reference" },
        ],
      }),
    ).toEqual([{ key: "extra:pv", label: "PV", align: "right" }]);
  });
});
