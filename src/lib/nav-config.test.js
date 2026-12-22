import { describe, expect, it } from "vitest";
import { isNavItemActive, isNavItemVisible, navSections } from "./nav-config";
import { formatNavLabel } from "./nav-label-format";

describe("products navigation active state", () => {
  it("keeps deleted products separate from the catalogue nav item", () => {
    const catalogueItem = {
      href: "/products",
      excludePaths: ["/products/deleted"],
    };
    const deletedItem = { href: "/products/deleted" };

    expect(isNavItemActive(catalogueItem, "/products/deleted")).toBe(false);
    expect(isNavItemActive(deletedItem, "/products/deleted")).toBe(true);
    expect(isNavItemActive(catalogueItem, "/products")).toBe(true);
    expect(isNavItemActive(catalogueItem, "/products/ABC123")).toBe(true);
  });

  describe("intermediary management navigation", () => {
    it("allows organization admins when the stock distribution feature is enabled", () => {
      const section = navSections.find((row) => row.id === "sales_orders");
      const item = section.items.find((row) => row.href === "/sales/intermediaries");

      expect(
        isNavItemVisible(item, {
          user: { is_admin: true },
          capabilities: {
            modules: { "sales.backend": true },
            module_settings: { sales: { sales_rep_stock_enabled: true } },
          },
          isModuleEnabled: (key) => key === "sales.backend",
          hasPermission: () => false,
        }),
      ).toBe(true);
    });
  });

  describe("retail package settings navigation", () => {
    const item = navSections
      .find((section) => section.id === "products")
      .items.find((navItem) => navItem.href === "/retail-package-settings");

    it("hides the link when both retail pricing and package selling are disabled", () => {
      expect(
        isNavItemVisible(item, {
          capabilities: {
            module_settings: {
              sales: {
                enable_retail_pricing: false,
                enable_retail_package_selling: false,
              },
            },
          },
          hasPermission: () => true,
        }),
      ).toBe(false);
    });

    it("shows the link when retail pricing is enabled and permission is granted", () => {
      expect(
        isNavItemVisible(item, {
          capabilities: {
            module_settings: {
              sales: {
                enable_retail_pricing: true,
                enable_retail_package_selling: false,
              },
            },
          },
          hasPermission: () => true,
        }),
      ).toBe(true);

      expect(
        isNavItemVisible(item, {
          capabilities: {
            module_settings: {
              sales: {
                enable_retail_pricing: true,
                enable_retail_package_selling: false,
              },
            },
          },
          hasPermission: () => false,
        }),
      ).toBe(false);
    });

    it("also shows the link when package selling is enabled and permission is granted", () => {
      expect(
        isNavItemVisible(item, {
          capabilities: {
            module_settings: {
              sales: {
                enable_retail_pricing: false,
                enable_retail_package_selling: true,
              },
            },
          },
          hasPermission: () => true,
        }),
      ).toBe(true);

      expect(
        isNavItemVisible(item, {
          capabilities: {
            module_settings: {
              sales: {
                enable_retail_pricing: false,
                enable_retail_package_selling: true,
              },
            },
          },
          hasPermission: () => false,
        }),
      ).toBe(false);
    });
  });

  describe("casual payments navigation", () => {
    const item = navSections
      .find((section) => section.id === "casual_payments")
      .items.find((navItem) => navItem.href === "/sales/casual-payments");

    it("shows a separate module only when service selling and casual earnings are enabled", () => {
      expect(
        isNavItemVisible(item, {
          capabilities: {
            service_sales_enabled: true,
            casual_earnings_enabled: true,
          },
          hasPermission: () => true,
        }),
      ).toBe(true);

      expect(
        isNavItemVisible(item, {
          capabilities: {
            service_sales_enabled: true,
            casual_earnings_enabled: false,
          },
          hasPermission: () => true,
        }),
      ).toBe(false);
    });
  });

  describe("size and style navigation", () => {
    const item = navSections
      .find((section) => section.id === "products")
      .items.find((navItem) => navItem.href === "/product-sizes");

    it("labels the product size management link Add Product Sizes", () => {
      expect(item.label).toBe("Add Product Sizes");
    });

    it("hides the link for Normal and IMEI catalogues", () => {
      expect(
        isNavItemVisible(item, {
          capabilities: { product_catalogue_mode: "standard" },
          hasPermission: () => true,
        }),
      ).toBe(false);
    });

    it("shows the link only for Size setup catalogues", () => {
      expect(
        isNavItemVisible(item, {
          capabilities: { product_catalogue_mode: "style_size" },
          hasPermission: () => true,
        }),
      ).toBe(true);
    });

  });

  describe("Backoffice till operations navigation", () => {
    const capabilities = {
      modules: { "sales.backend": true, "sales.pos": false },
      module_settings: { sales: { show_checkout_on_create_order: true } },
    };
    const context = {
      capabilities,
      isModuleEnabled: (key) => Boolean(capabilities.modules[key]),
      hasPermission: () => true,
      isSuperAdmin: () => false,
    };

    it("shows End of day and Payments breakdown without External POS", () => {
      const section = navSections.find((row) => row.id === "pos");
      for (const href of ["/sales/end-of-day", "/sales/payments-breakdown"]) {
        expect(isNavItemVisible(section.items.find((item) => item.href === href), context)).toBe(true);
      }
    });

    it("shows both links to users with Create Order permission", () => {
      const section = navSections.find((row) => row.id === "pos");
      const createOrderContext = {
        ...context,
        hasNavPermission: (code) => code === "sales.orders.create",
      };
      for (const href of ["/sales/end-of-day", "/sales/payments-breakdown"]) {
        expect(
          isNavItemVisible(section.items.find((item) => item.href === href), createOrderContext),
        ).toBe(true);
      }
    });

    it("hides those links when Backoffice create-order checkout is disabled", () => {
      const section = navSections.find((row) => row.id === "pos");
      const disabledContext = {
        ...context,
        capabilities: {
          ...capabilities,
          module_settings: { sales: { show_checkout_on_create_order: false } },
        },
      };
      for (const href of ["/sales/end-of-day", "/sales/payments-breakdown"]) {
        expect(
          isNavItemVisible(section.items.find((item) => item.href === href), disabledContext),
        ).toBe(false);
      }
    });
  });

  describe("sidebar labels", () => {
    it("renames the stock and orders navigation labels", () => {
      const inventory = navSections.find((section) => section.id === "inventory");
      const hospitalityStock = navSections.find((section) => section.id === "hospitality_stock");
      const distributionOrders = navSections.find((section) => section.id === "distribution_orders");

      expect(inventory.items.find((item) => item.href === "/inventory/stock").label).toBe("Items Currently in Stock");
      expect(hospitalityStock.items.find((item) => item.href === "/inventory/stock").label).toBe("Items Currently in Stock");
      expect(distributionOrders.label).toBe("Today's Orders");
    });

    it("preserves apostrophes in title-cased navigation labels", () => {
      expect(formatNavLabel("Today's Orders")).toBe("Today's Orders");
    });
  });
});
