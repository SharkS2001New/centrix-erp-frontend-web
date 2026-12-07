import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE_SIZE_OPTIONS } from "@/lib/catalog-mode";
import {
  resolveStyleSizeChipOptions,
  sizeLabelsFromStyleOptions,
} from "@/components/products/style-size-fields";

describe("resolveStyleSizeChipOptions", () => {
  it("uses provided org sizes when present", () => {
    expect(resolveStyleSizeChipOptions(["24", "26", "24", " 28 "])).toEqual(["24", "26", "28"]);
  });

  it("falls back to default style size options", () => {
    expect(resolveStyleSizeChipOptions(null)).toEqual([...DEFAULT_STYLE_SIZE_OPTIONS]);
    expect(resolveStyleSizeChipOptions([])).toEqual([...DEFAULT_STYLE_SIZE_OPTIONS]);
  });
});

describe("sizeLabelsFromStyleOptions", () => {
  it("keeps only labels for the active organisation", () => {
    expect(
      sizeLabelsFromStyleOptions(
        {
          organization_id: 4,
          sizes: [
            { size_label: "24", organization_id: 4 },
            { size_label: "EXEC", organization_id: 9 },
          ],
        },
        4,
      ),
    ).toEqual(["24"]);
  });

  it("drops another organisation's catalogue", () => {
    expect(
      sizeLabelsFromStyleOptions(
        { organization_id: 9, sizes: ["SECRET", "24"] },
        4,
      ),
    ).toEqual([]);
  });

  it("does not stringify unrelated object fields", () => {
    expect(
      sizeLabelsFromStyleOptions(
        { sizes: [{ size_label: "26", organization_name: "Other Org" }] },
        4,
      ),
    ).toEqual(["26"]);
  });
});
