import { describe, expect, it } from "vitest";
import {
  advancedDataImportPageOptionsForIndustry,
  advancedDataImportPagesFromApi,
  defaultAdvancedDataImportPages,
} from "@/lib/advanced-data-import-pages";

describe("sales import platform setting", () => {
  it("defaults on, accepts the API override, and is only offered for commerce", () => {
    expect(defaultAdvancedDataImportPages().sales).toBe(true);
    expect(advancedDataImportPagesFromApi({ sales: false }).sales).toBe(false);
    expect(advancedDataImportPageOptionsForIndustry("commerce").some((page) => page.key === "sales")).toBe(true);
    expect(advancedDataImportPageOptionsForIndustry("hospitality").some((page) => page.key === "sales")).toBe(false);
  });
});
