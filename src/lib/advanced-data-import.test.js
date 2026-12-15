import { describe, expect, it } from "vitest";
import { canUseAdvancedDataImport, isAdvancedDataImportPageEnabled } from "@/lib/advanced-data-import";

describe("product imports for sales-rep stock distribution", () => {
  const capabilities = {
    platform_advanced_data_import_enabled: false,
    advanced_data_import_pages: { products: false },
    module_settings: { sales: { sales_rep_stock_enabled: true } },
  };

  it("enables only product imports when sales-rep stock distribution is enabled", () => {
    expect(isAdvancedDataImportPageEnabled(capabilities, "products")).toBe(true);
    expect(isAdvancedDataImportPageEnabled(capabilities, "customers")).toBe(false);
    expect(isAdvancedDataImportPageEnabled({
      ...capabilities,
      module_settings: { sales: { sales_rep_stock_enabled: false } },
    }, "products")).toBe(false);
  });

  it("continues to require product-create access", () => {
    expect(canUseAdvancedDataImport({
      user: { is_admin: true },
      capabilities: {
        ...capabilities,
        permissions: { "catalogue.products.create": true },
      },
      permission: "catalogue.products.create",
      page: "products",
    })).toBe(true);
    expect(canUseAdvancedDataImport({
      user: { is_admin: true },
      capabilities: {
        ...capabilities,
        permissions: { "catalogue.products.create": false },
      },
      permission: "catalogue.products.create",
      page: "products",
    })).toBe(false);
    expect(canUseAdvancedDataImport({
      user: {},
      capabilities,
      permission: "catalogue.products.create",
      page: "products",
    })).toBe(false);
  });
});
