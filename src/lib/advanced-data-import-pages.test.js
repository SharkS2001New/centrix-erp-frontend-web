import { describe, expect, it } from "vitest";
import {
  advancedDataImportPageOptionsForIndustry,
  advancedDataImportPagesFromApi,
  defaultAdvancedDataImportPages,
} from "@/lib/advanced-data-import-pages";

describe("historical sales import platform setting", () => {
  it("defaults off, accepts the API override, and is only offered for commerce", () => {
    expect(defaultAdvancedDataImportPages().sales).toBe(false);
    expect(advancedDataImportPagesFromApi({ sales: true }).sales).toBe(true);
    expect(advancedDataImportPageOptionsForIndustry("commerce").some((page) => page.key === "sales")).toBe(true);
    expect(advancedDataImportPageOptionsForIndustry("hospitality").some((page) => page.key === "sales")).toBe(false);
  });
});
