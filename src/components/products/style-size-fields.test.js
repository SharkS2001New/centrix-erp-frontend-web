import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE_SIZE_OPTIONS } from "@/lib/catalog-mode";
import { resolveStyleSizeChipOptions } from "@/components/products/style-size-fields";

describe("resolveStyleSizeChipOptions", () => {
  it("uses provided org sizes when present", () => {
    expect(resolveStyleSizeChipOptions(["24", "26", "24", " 28 "])).toEqual(["24", "26", "28"]);
  });

  it("falls back to default style size options", () => {
    expect(resolveStyleSizeChipOptions(null)).toEqual([...DEFAULT_STYLE_SIZE_OPTIONS]);
    expect(resolveStyleSizeChipOptions([])).toEqual([...DEFAULT_STYLE_SIZE_OPTIONS]);
  });
});
