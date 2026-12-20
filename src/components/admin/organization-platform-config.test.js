import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  OrganizationModuleToggles,
  OrganizationPlatformSalesSettings,
  OrganizationTenantProfile,
  defaultSalesPlatformState,
  payrollPlatformFromApi,
  payrollPlatformToApi,
  salesPlatformFromApi,
} from "@/components/admin/organization-platform-config";
import { businessTerminology } from "@/lib/business-terminology";
import { navSectionsForCapabilities } from "@/lib/nav-config";

describe("business-specific sales terminology", () => {
  it("uses general sales-person wording for other businesses and cashier wording for shops", () => {
    expect(businessTerminology({ business_category: "other" })).toMatchObject({
      salesPerson: "Sales Person",
      allSalesPeople: "All Sales People",
      salesByPeople: "Sales by sales person",
      customerBalances: "Customer Balances",
    });
    expect(businessTerminology({ business_category: "shop" })).toMatchObject({
      salesPerson: "Cashier",
      allSalesPeople: "All cashiers",
      salesByPeople: "Cashier sales",
      customerBalances: "Shop Debtors",
    });
    expect(businessTerminology()).toMatchObject({
      salesPerson: "Sales Person",
      allSalesPeople: "All Sales People",
    });
  });

  it("defaults AS Mobile quantity-popup price updates off and reads the organization setting", () => {
    expect(
      defaultSalesPlatformState("small_shop").as_mobile_allow_price_update,
    ).toBe(false);
    expect(
      salesPlatformFromApi({ as_mobile_allow_price_update: true })
        .as_mobile_allow_price_update,
    ).toBe(true);
    expect(
      salesPlatformFromApi({ as_mobile_allow_price_update: false })
        .as_mobile_allow_price_update,
    ).toBe(false);
  });

  it("defaults new AS Mobile orders to debtor behavior and reads the pending-order setting", () => {
    expect(defaultSalesPlatformState("small_shop").as_mobile_new_order_pending).toBe(false);
    expect(salesPlatformFromApi({}).as_mobile_new_order_pending).toBe(false);
    expect(
      salesPlatformFromApi({ as_mobile_new_order_pending: true }).as_mobile_new_order_pending,
    ).toBe(true);
  });
});

describe("business category navigation labels", () => {
  it("uses general labels by default and shop labels for shop organizations", () => {
    const other = navSectionsForCapabilities({ business_category: "other" });
    const shop = navSectionsForCapabilities({ business_category: "shop" });

    expect(other.find((section) => section.id === "pos").label).toBe("Sales Operations");
    expect(other.find((section) => section.id === "pos").items.find(
      (item) => item.href === "/sales/till-management",
    ).label).toBe("Sales Session Management");
    expect(other.find((section) => section.id === "shop_debtors").label).toBe("Customer Balances");
    expect(shop.find((section) => section.id === "pos").label).toBe("Till Operations");
    expect(shop.find((section) => section.id === "shop_debtors").label).toBe("Shop Debtors");
  });

  it("offers Other business type by default and Shop as a separate choice", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationTenantProfile, {
        mode: "register",
        values: { business_category: "other" },
        onChange: () => {},
        industries: [{ id: "commerce", label: "Retail & Distribution" }],
        industry: "commerce",
        profilePresets: [],
        salesPlatform: { serialized_inventory_enabled: false },
        onSalesPlatformChange: () => {},
      }),
    );

    expect(markup).toContain("Business type *");
    expect(markup).toContain("Other business type (not shop)");
    expect(markup).toContain('aria-label="Other business type (not shop)"');
    expect(markup).toContain('value="Other business type (not shop)"');
  });

  it("offers Normal Business, Size, and IMEI setup in one stock dropdown", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationTenantProfile, {
        mode: "register",
        values: { business_category: "other", product_catalogue_mode: "standard" },
        onChange: () => {},
        industries: [{ id: "commerce", label: "Retail & Distribution" }],
        industry: "commerce",
        profilePresets: [],
        salesPlatform: { serialized_inventory_enabled: false },
        onSalesPlatformChange: () => {},
      }),
    );

    expect(markup).toContain("Stock &amp; product setup *");
    expect(markup).toContain("Normal Business setup");
    expect(markup).toContain("Standard products and quantity stock");
  });
});

describe("OrganizationModuleToggles", () => {
  it("renders organization sidebar feature overrides when enabled", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationModuleToggles, {
        moduleOptions: [],
        enabledModules: {},
        deploymentProfile: "small_shop",
        profilePresets: [],
        salesPlatform: { limit_sidebar_features: true },
        onSalesChange: () => {},
      }),
    );

    expect(markup).toContain("Additional sidebar features for this organization");
  });

  it("shows the organization debtor and credit-report control in Backoffice settings", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationModuleToggles, {
        moduleOptions: [],
        enabledModules: { "sales.backend": true },
        deploymentProfile: "small_shop",
        profilePresets: [],
        salesPlatform: { enable_shop_debtors: false },
        onSalesChange: () => {},
      }),
    );

    expect(markup).toContain("Customer Balances and credit reports");
    expect(markup).toContain("disables new checkout credit sales.");
    expect(markup).toContain("Existing orders remain available in All Orders.");
    expect(markup).toContain("Allow debtor overpayments");
  });

  it("shows the AS Mobile quantity prompt control in organization settings", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: { enable_centrix_as_mobile: true },
        onChange: () => {},
      }),
    );

    expect(markup).toContain("Ask for quantity when adding to cart");
    expect(markup).toContain("products are added at quantity 1");
    expect(markup).toContain("Allow selling price updates in Mobile and web Create Order");
    expect(markup).toContain("change a line&#x27;s selling price");
  });

  it("shows service selling under platform organization Sales behaviour", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        salesPlatform: { service_sales_enabled: true },
        includeServiceSalesToggle: true,
        onChange: () => {},
      }),
    );

    expect(markup).toContain("Enable service selling");
    expect(markup).toContain("service products, labourer selection, and service materials");
    expect(markup).toContain("Enable casual earnings");
    expect(markup.indexOf("Enable casual earnings")).toBeGreaterThan(
      markup.indexOf("Enable service selling"),
    );
  });

  it("keeps service selling out of setup-type Sales behaviour defaults", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        salesPlatform: { service_sales_enabled: true },
        onChange: () => {},
      }),
    );

    expect(markup).not.toContain("Enable service selling");
  });

  it("shows the Platform-controlled pending-order option", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: { enable_centrix_as_mobile: true, as_mobile_new_order_pending: true },
        onChange: () => {},
      }),
    );

    expect(markup).toContain("Save new Centrix AS Mobile orders as pending");
    expect(markup).toContain("instead of immediately creating an unpaid debtor order");
  });

  it("does not allow organizations to hide AS Mobile order items", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: { enable_centrix_as_mobile: true },
        onChange: () => {},
      }),
    );

    expect(markup).not.toContain("List order items by line in Centrix AS Mobile");
  });

  it("shows the Platform-controlled AS Mobile organization switching option", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: { enable_centrix_as_mobile: true },
        onChange: () => {},
      }),
    );

    expect(markup).toContain("Allow organization changes on sign-in");
  });

  it("lets Platform Admin enable AS Mobile for Spa organizations without Sales", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { spa: true },
        deploymentProfile: "spa_kinyozi",
        salesPlatform: { enable_centrix_as_mobile: true },
        onChange: () => {},
      }),
    );

    expect(markup).toContain("Enable Centrix AS Mobile");
    expect(markup).toContain("Allow this SPA, Salon or Kinyozi organization");
    expect(markup).toContain("Enable the <strong>Sales</strong> module");
  });

  it("shows the platform-controlled sales-rep stock distribution setting", () => {
    const disabledMarkup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: { sales_rep_stock_enabled: false },
        onChange: () => {},
      }),
    );
    const enabledMarkup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: { sales_rep_stock_enabled: true },
        onChange: () => {},
      }),
    );

    expect(disabledMarkup).toContain("Distribute stock to sales reps");
    expect(disabledMarkup).not.toContain("Only show products assigned to sales reps");
    expect(disabledMarkup).not.toContain("Allow selling rep-assigned devices on behalf");
    expect(enabledMarkup).toContain("Allow selling rep-assigned devices on behalf");
    expect(enabledMarkup).toContain("Only show products assigned to sales reps");
  });

  it("shows the independent Platform-controlled IMEI inventory setting", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: { serialized_inventory_enabled: false },
        onChange: () => {},
      }),
    );

    expect(markup).toContain("IMEI / stock setup");
    expect(markup).toContain("Stock &amp; product setup");
    expect(markup).toContain("IMEI capability is currently");
  });

  it("shows the platform-controlled receipt product-code option", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: { show_product_code_on_receipt: false },
        onChange: () => {},
      }),
    );

    expect(markup).toContain("Print product codes on receipts");
    expect(markup).toContain("Off by default");
  });

  it("shows duplicate product-name import control only when product import is enabled", () => {
    const enabledMarkup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: {
          enable_advanced_data_import: true,
          advanced_data_import_pages: { products: true },
          allow_duplicate_product_names: true,
        },
        onChange: () => {},
      }),
    );
    const disabledMarkup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        enabledModules: { sales: true },
        deploymentProfile: "small_shop",
        salesPlatform: {
          enable_advanced_data_import: true,
          advanced_data_import_pages: { products: false },
        },
        onChange: () => {},
      }),
    );

    expect(enabledMarkup).toContain("Allow duplicate product names");
    expect(disabledMarkup).not.toContain("Allow duplicate product names");
  });
});

describe("defaultSalesPlatformState", () => {
  it("defaults LPO pricing to inclusive and reads the organization override", () => {
    expect(defaultSalesPlatformState("small_shop").lpo_cost_price_includes_vat).toBe(true);
    expect(salesPlatformFromApi({}).lpo_cost_price_includes_vat).toBe(true);
    expect(
      salesPlatformFromApi({ lpo_cost_price_includes_vat: false }).lpo_cost_price_includes_vat,
    ).toBe(false);
  });

  it("renders the per-organization LPO price mode control in platform settings", () => {
    const markup = renderToStaticMarkup(
      createElement(OrganizationPlatformSalesSettings, {
        salesPlatform: { lpo_cost_price_includes_vat: false },
        onChange: () => {},
        showLpoPriceMode: true,
      }),
    );

    expect(markup).toContain("Purchasing / LPO");
    expect(markup).toContain("LPO line prices include VAT");
    expect(markup).toContain("enter line prices before VAT");
  });

  it("defaults service selling off and reads the platform value", () => {
    expect(defaultSalesPlatformState("small_shop").service_sales_enabled).toBe(false);
    expect(salesPlatformFromApi({}).service_sales_enabled).toBe(false);
    expect(salesPlatformFromApi({ service_sales_enabled: true }).service_sales_enabled).toBe(true);
    expect(defaultSalesPlatformState("small_shop").casual_earnings_enabled).toBe(false);
    expect(salesPlatformFromApi({}).casual_earnings_enabled).toBe(false);
    expect(salesPlatformFromApi({ casual_earnings_enabled: true }).casual_earnings_enabled).toBe(true);
  });

  it("keeps duplicate product-name imports disabled unless configured", () => {
    expect(defaultSalesPlatformState("small_shop").allow_duplicate_product_names).toBe(false);
    expect(salesPlatformFromApi({}).allow_duplicate_product_names).toBe(false);
    expect(
      salesPlatformFromApi({ allow_duplicate_product_names: true })
        .allow_duplicate_product_names,
    ).toBe(true);
  });

  it("defaults receipt product codes off and reads the platform setting", () => {
    expect(defaultSalesPlatformState("small_shop").show_product_code_on_receipt).toBe(false);
    expect(salesPlatformFromApi({}).show_product_code_on_receipt).toBe(false);
    expect(
      salesPlatformFromApi({ show_product_code_on_receipt: true }).show_product_code_on_receipt,
    ).toBe(true);
  });

  it("keeps sales-rep stock distribution disabled unless enabled by platform admin", () => {
    expect(defaultSalesPlatformState("small_shop").sales_rep_stock_enabled).toBe(false);
    expect(salesPlatformFromApi({}).sales_rep_stock_enabled).toBe(false);
    expect(salesPlatformFromApi({ sales_rep_stock_enabled: true }).sales_rep_stock_enabled).toBe(
      true,
    );
  });

  it("defaults on-behalf selling to automatic and preserves an explicit platform opt-out", () => {
    expect(defaultSalesPlatformState("small_shop").sales_rep_stock_on_behalf_enabled).toBe(null);
    expect(
      salesPlatformFromApi({ sales_rep_stock_enabled: true }).sales_rep_stock_on_behalf_enabled,
    ).toBe(null);
    expect(
      salesPlatformFromApi({ sales_rep_stock_on_behalf_enabled: false })
        .sales_rep_stock_on_behalf_enabled,
    ).toBe(false);
  });

  it("defaults assigned-product visibility off and reads the platform setting", () => {
    expect(defaultSalesPlatformState("small_shop").sales_rep_stock_only_assigned_products).toBe(
      false,
    );
    expect(salesPlatformFromApi({}).sales_rep_stock_only_assigned_products).toBe(false);
    expect(
      salesPlatformFromApi({ sales_rep_stock_only_assigned_products: true })
        .sales_rep_stock_only_assigned_products,
    ).toBe(true);
  });

  it("defaults assigned-product visibility off and reads the platform setting", () => {
    expect(defaultSalesPlatformState("small_shop").sales_rep_stock_only_assigned_products).toBe(
      false,
    );
    expect(salesPlatformFromApi({}).sales_rep_stock_only_assigned_products).toBe(false);
    expect(
      salesPlatformFromApi({ sales_rep_stock_only_assigned_products: true })
        .sales_rep_stock_only_assigned_products,
    ).toBe(true);
  });

  it("keeps IMEI-tracked inventory disabled unless enabled by platform admin", () => {
    expect(defaultSalesPlatformState("small_shop").serialized_inventory_enabled).toBe(false);
    expect(salesPlatformFromApi({}).serialized_inventory_enabled).toBe(false);
    expect(
      salesPlatformFromApi({ serialized_inventory_enabled: true }).serialized_inventory_enabled,
    ).toBe(true);
  });

  it("enables the touch search keypad only for Hotel POS setup profiles", () => {
    expect(defaultSalesPlatformState("wholesale_retail").pos_touch_search_keypad).toBe(false);
    expect(defaultSalesPlatformState("distribution").pos_touch_search_keypad).toBe(false);
    expect(defaultSalesPlatformState("hotel_bar").pos_touch_search_keypad).toBe(true);
    expect(
      defaultSalesPlatformState("wholesale_retail", {}).pos_touch_search_keypad,
    ).toBe(false);
    expect(defaultSalesPlatformState("hotel_bar", {}).pos_touch_search_keypad).toBe(true);
  });

  it("uses the selected setup profile's server-provided defaults", () => {
    const defaults = defaultSalesPlatformState("small_shop", {
      enable_mobile_orders: false,
      order_workflow: {
        steps: [
          { status: "booked", label: "Booked", enabled: true },
          { status: "unpaid", label: "Unpaid", enabled: true },
          { status: "completed", label: "Completed", enabled: true },
        ],
      },
    });

    expect(defaults.enable_mobile_orders).toBe(false);
    expect(defaults.order_workflow.steps.map((step) => step.status)).toEqual([
      "booked",
      "unpaid",
      "completed",
    ]);
  });

  it("keeps the AS Mobile till-float setting in platform state", () => {
    expect(defaultSalesPlatformState("small_shop").require_as_mobile_till_float).toBe(false);
    expect(
      salesPlatformFromApi({ require_as_mobile_till_float: true }).require_as_mobile_till_float,
    ).toBe(true);
  });

  it("defaults the debtor feature on and reads an organization-level override", () => {
    expect(defaultSalesPlatformState("small_shop").enable_shop_debtors).toBe(true);
    expect(salesPlatformFromApi({ enable_shop_debtors: false }).enable_shop_debtors).toBe(false);
    expect(salesPlatformFromApi({}).enable_shop_debtors).toBe(true);
  });

  it("defaults debtor overpayment off and reads the platform override", () => {
    expect(defaultSalesPlatformState("small_shop").allow_debtors_overpayment).toBe(false);
    expect(salesPlatformFromApi({ allow_debtors_overpayment: true }).allow_debtors_overpayment).toBe(true);
    expect(salesPlatformFromApi({}).allow_debtors_overpayment).toBe(false);
  });

  it("defaults AS Mobile home cards on and reads per-card overrides", () => {
    const defaults = defaultSalesPlatformState("small_shop").as_mobile_home_cards;
    expect(defaults.products).toBe(true);
    expect(defaults.reports).toBe(true);
    expect(defaults.returns).toBe(true);
    expect(defaults.debtors).toBe(true);
    expect(defaults.receive_stock).toBe(true);
    expect(defaults.stock_take).toBe(true);
    expect(defaults.intermediaries).toBe(true);
    expect(defaults.my_intermediary_sales).toBe(true);

    const fromApi = salesPlatformFromApi({
      as_mobile_home_cards: {
        products: false,
        reports: false,
        returns: false,
        debtors: false,
        receive_stock: false,
        stock_take: false,
        intermediaries: false,
        my_intermediary_sales: false,
      },
    }).as_mobile_home_cards;
    expect(fromApi.products).toBe(false);
    expect(fromApi.reports).toBe(false);
    expect(fromApi.returns).toBe(false);
    expect(fromApi.debtors).toBe(false);
    expect(fromApi.receive_stock).toBe(false);
    expect(fromApi.stock_take).toBe(false);
    expect(fromApi.intermediaries).toBe(false);
    expect(fromApi.my_intermediary_sales).toBe(false);
    expect(fromApi.sales).toBe(true);
  });

  it("defaults AS Mobile product codes to automatic and supports an org override", () => {
    expect(
      defaultSalesPlatformState("small_shop").as_mobile_auto_generate_product_code,
    ).toBe(true);
    expect(
      salesPlatformFromApi({ as_mobile_auto_generate_product_code: false })
        .as_mobile_auto_generate_product_code,
    ).toBe(false);
    expect(
      salesPlatformFromApi({}).as_mobile_auto_generate_product_code,
    ).toBe(true);
  });

  it("defaults AS Mobile quantity prompts off and reads the organization setting", () => {
    expect(defaultSalesPlatformState("small_shop").as_mobile_ask_quantity_on_add).toBe(false);
    expect(
      salesPlatformFromApi({ as_mobile_ask_quantity_on_add: true })
        .as_mobile_ask_quantity_on_add,
    ).toBe(true);
    expect(
      salesPlatformFromApi({ as_mobile_ask_quantity_on_add: false })
        .as_mobile_ask_quantity_on_add,
    ).toBe(false);
  });

  it("keeps AS Mobile legacy POS mode off unless enabled by platform admin", () => {
    expect(defaultSalesPlatformState("small_shop").as_mobile_legacy_pos_mode).toBe(false);
    expect(salesPlatformFromApi({}).as_mobile_legacy_pos_mode).toBe(false);
    expect(
      salesPlatformFromApi({ as_mobile_legacy_pos_mode: true }).as_mobile_legacy_pos_mode,
    ).toBe(true);
  });

  it("uses one mobile POS mode and preserves existing settings", () => {
    expect(defaultSalesPlatformState("small_shop").as_mobile_pos_mode).toBe("modern");
    expect(salesPlatformFromApi({ as_mobile_legacy_pos_mode: true }).as_mobile_pos_mode).toBe("legacy");
    expect(salesPlatformFromApi({ as_mobile_show_order_items_by_line: true }).as_mobile_pos_mode).toBe("line_items");
    expect(salesPlatformFromApi({ as_mobile_show_order_items_by_line: false }).as_mobile_pos_mode).toBe("line_items");
    expect(salesPlatformFromApi({ as_mobile_pos_mode: "modern", as_mobile_show_order_items_by_line: true }).as_mobile_pos_mode).toBe("modern");
  });

  it("shows AS Mobile order items by line for every organization", () => {
    expect(defaultSalesPlatformState("small_shop").as_mobile_show_order_items_by_line).toBe(true);
    expect(salesPlatformFromApi({}).as_mobile_show_order_items_by_line).toBe(true);
    expect(salesPlatformFromApi({ as_mobile_show_order_items_by_line: false }).as_mobile_show_order_items_by_line).toBe(true);
    expect(
      salesPlatformFromApi({ as_mobile_show_order_items_by_line: true })
        .as_mobile_show_order_items_by_line,
    ).toBe(true);
  });

  it("keeps AS Mobile organization switching locked unless enabled by platform admin", () => {
    expect(defaultSalesPlatformState("small_shop").as_mobile_allow_org_switch).toBe(false);
    expect(salesPlatformFromApi({}).as_mobile_allow_org_switch).toBe(false);
    expect(
      salesPlatformFromApi({ as_mobile_allow_org_switch: true }).as_mobile_allow_org_switch,
    ).toBe(true);
  });

  it("keeps the AS Mobile Approvals module off unless enabled by platform admin", () => {
    expect(defaultSalesPlatformState("small_shop").as_mobile_approvals_enabled).toBe(false);
    expect(salesPlatformFromApi({}).as_mobile_approvals_enabled).toBe(false);
    expect(
      salesPlatformFromApi({ as_mobile_approvals_enabled: true }).as_mobile_approvals_enabled,
    ).toBe(true);
  });
});

describe("payrollPlatformFromApi", () => {
  it("normalizes setup-profile payroll defaults for provisioning", () => {
    const payroll = payrollPlatformFromApi({
      payroll_month_days_basis: "fixed_30",
      shif_minimum_monthly: 2500,
    });

    expect(payroll).toEqual({
      payroll_month_days_basis: "fixed_30",
      shif_minimum_monthly: "2500",
    });
    expect(payrollPlatformToApi(payroll)).toEqual({
      payroll_month_days_basis: "fixed_30",
      shif_minimum_monthly: 2500,
    });
  });
});
