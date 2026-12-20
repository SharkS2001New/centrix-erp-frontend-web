import { describe, expect, it } from "vitest";
import {
  applyDiscountApprovalFormUpdates,
  canApproveDiscountRequests,
  defaultBackofficeCheckoutOnCreate,
  defaultOrderListPrintDocumentType,
  getCheckoutPaymentConfig,
  orderDocumentPrintLabel,
  orderListPrintAriaLabel,
  getPosSalesConfig,
  isServiceSalesEnabled,
  isCasualEarningsEnabled,
  isDiscountApprovalEnabled,
  isDiscountApprovalEnabledForChannel,
  loadingListNavHref,
  mergeSalesSettings,
  resolveCancelOrderStatuses,
  resolveCollectPaymentStatuses,
  resolveCustomerReturnStatuses,
  resolveEditOrderStatuses,
  resolveEnablePosCashRounding,
  resolveShowPosCheckoutOnCreate,
  resolveBackofficeProductSearchMode,
  resolvePrintInvoiceStatuses,
  saleAppliesRouteMarkupPricing,
  shouldShowDistributionLoadingLists,
  shouldShowLoadingListNav,
  shouldShowMobileLoadingSheets,
  shouldShowMobileTripCharts,
  shouldShowSalesDiscountColumn,
  showBackofficeLineDiscountEdit,
  showPosLineDiscountField,
  salesCartChannelForWorkspace,
  salesOrganizationFormFromApi,
  salesOrganizationPayloadFromForm,
  sanitizeSalesOrganizationFormForModules,
  posChannelFromStockSource,
} from "@/lib/sales-settings";

describe("order print format", () => {
  it("uses the configured thermal format without requiring External POS", () => {
    const settings = { sales: { order_document_type: "receipt" } };
    const capabilities = { modules: { "sales.pos": false } };

    expect(defaultOrderListPrintDocumentType(settings, capabilities)).toBe("receipt");
    expect(orderDocumentPrintLabel(settings, capabilities)).toBe("Print receipt");
    expect(orderListPrintAriaLabel(settings)).toBe("Print receipt");
  });

  it("offers both formats when both are configured", () => {
    const settings = { sales: { order_document_type: "both" } };

    expect(defaultOrderListPrintDocumentType(settings)).toBe("both");
    expect(orderDocumentPrintLabel(settings)).toBe("Print");
    expect(orderListPrintAriaLabel(settings)).toBe("Choose print format");
  });
});

describe("organization shop debtors setting", () => {
  it("defaults on for existing organizations and preserves an explicit off value", () => {
    expect(salesOrganizationFormFromApi({ sales: {} }).enable_shop_debtors).toBe(true);
    const form = salesOrganizationFormFromApi({
      sales: { enable_shop_debtors: false },
    });
    expect(form.enable_shop_debtors).toBe(false);
    expect(salesOrganizationPayloadFromForm(form).enable_shop_debtors).toBe(false);
  });

  it("sends the collect-small-payments setting when enabled", () => {
    const form = salesOrganizationFormFromApi({
      sales: { allow_credit_pay_now: false },
    });

    expect(
      salesOrganizationPayloadFromForm({
        ...form,
        allow_credit_pay_now: true,
      }).allow_credit_pay_now,
    ).toBe(true);
  });
});

describe("organization service selling setting", () => {
  it("requires the explicit platform capability instead of a legacy module flag", () => {
    expect(
      isServiceSalesEnabled({
        modules: { service_sales: true },
        service_sales_enabled: false,
      }),
    ).toBe(false);
    expect(isServiceSalesEnabled({ modules: { service_sales: true } })).toBe(false);
    expect(isServiceSalesEnabled({ service_sales_enabled: true })).toBe(true);
  });

  it("does not expose the platform-controlled flag in organization sales settings", () => {
    const form = salesOrganizationFormFromApi({
      sales: { service_sales_enabled: true },
    });

    expect(form).not.toHaveProperty("service_sales_enabled");
    expect(salesOrganizationPayloadFromForm(form)).not.toHaveProperty("service_sales_enabled");
  });
});

describe("organization casual earnings setting", () => {
  it("requires service selling and preserves legacy enabled behavior", () => {
    expect(isCasualEarningsEnabled({ service_sales_enabled: true })).toBe(true);
    expect(
      isCasualEarningsEnabled({
        service_sales_enabled: true,
        casual_earnings_enabled: false,
      }),
    ).toBe(false);
    expect(
      isCasualEarningsEnabled({
        service_sales_enabled: false,
        casual_earnings_enabled: true,
      }),
    ).toBe(false);
    expect(
      isCasualEarningsEnabled({
        service_sales_enabled: true,
        casual_earnings_enabled: true,
      }),
    ).toBe(true);
  });
});

describe("customer details checkout settings", () => {
  it("preserves credit checkout for Backoffice when External POS is disabled", () => {
    const form = salesOrganizationFormFromApi({
      sales: {
        enable_shop_debtors: true,
        enable_credit_payment: true,
      },
    });
    const moduleSettings = {
      sales: {
        show_checkout_on_create_order: true,
        show_pos_checkout_on_create: false,
        enable_shop_debtors: true,
        enable_credit_payment: true,
      },
    };
    const capabilities = {
      modules: { sales: true, "sales.pos": false, customers_suppliers: true },
      module_settings: moduleSettings,
    };

    expect(sanitizeSalesOrganizationFormForModules(form, capabilities).enable_credit_payment)
      .toBe(true);
    expect(salesOrganizationPayloadFromForm(form, capabilities).enable_credit_payment)
      .toBe(true);
    expect(
      getPosSalesConfig(moduleSettings, { capabilities }).payment.enableCreditPayment,
    ).toBe(true);
  });

  it("clears credit checkout when neither direct checkout flow is available", () => {
    const form = salesOrganizationFormFromApi({
      sales: { enable_credit_payment: true },
    });
    const capabilities = {
      modules: { sales: true, "sales.pos": false, customers_suppliers: true },
      module_settings: {
        sales: {
          show_checkout_on_create_order: false,
          show_pos_checkout_on_create: false,
        },
      },
    };

    expect(sanitizeSalesOrganizationFormForModules(form, capabilities).enable_credit_payment)
      .toBe(false);
  });

  it("preserves the setting for Backoffice and mobile-only sales organizations", () => {
    const form = salesOrganizationFormFromApi({
      sales: { enable_checkout_customer_name: true },
    });
    const capabilities = {
      modules: { sales: true, "sales.pos": false, "sales.mobile": true },
    };

    expect(sanitizeSalesOrganizationFormForModules(form, capabilities).enable_checkout_customer_name)
      .toBe(true);
    expect(salesOrganizationPayloadFromForm(form, capabilities).enable_checkout_customer_name)
      .toBe(true);
  });

  it("enables the customer-name prompt for direct checkout without External POS", () => {
    const config = getCheckoutPaymentConfig(
      { sales: { enable_checkout_customer_name: true } },
      {
        checkoutContext: "pos",
        capabilities: { modules: { sales: true, "sales.pos": false } },
      },
    );

    expect(config.enableCheckoutCustomerName).toBe(true);

    const collectPaymentConfig = getCheckoutPaymentConfig(
      { sales: { enable_checkout_customer_name: true } },
      {
        checkoutContext: "order_payment",
        capabilities: { modules: { sales: true, "sales.pos": false } },
      },
    );
    expect(collectPaymentConfig.enableCheckoutCustomerName).toBe(false);
  });

  it("only enables the customer phone request when the name request is enabled", () => {
    const invalidForm = salesOrganizationFormFromApi({
      sales: {
        enable_checkout_customer_name: false,
        enable_checkout_customer_phone: true,
      },
    });
    expect(invalidForm.enable_checkout_customer_phone).toBe(false);
    expect(
      salesOrganizationPayloadFromForm({
        ...invalidForm,
        enable_checkout_customer_phone: true,
      }).enable_checkout_customer_phone,
    ).toBe(false);

    const config = getCheckoutPaymentConfig(
      {
        sales: {
          enable_checkout_customer_name: true,
          enable_checkout_customer_phone: true,
        },
      },
      { checkoutContext: "pos" },
    );
    expect(config.enableCheckoutCustomerName).toBe(true);
    expect(config.enableCheckoutCustomerPhone).toBe(true);

    const nameOnlyConfig = getCheckoutPaymentConfig(
      {
        sales: {
          enable_checkout_customer_name: true,
          enable_checkout_customer_phone: false,
        },
      },
      { checkoutContext: "pos" },
    );
    expect(nameOnlyConfig.enableCheckoutCustomerName).toBe(true);
    expect(nameOnlyConfig.enableCheckoutCustomerPhone).toBe(false);
  });
});

describe("sales-settings discount approvals", () => {
  it("defaults discount approval to disabled on both channels", () => {
    expect(isDiscountApprovalEnabled({})).toBe(false);
    expect(isDiscountApprovalEnabledForChannel({}, "mobile")).toBe(false);
    expect(isDiscountApprovalEnabledForChannel({}, "backoffice")).toBe(false);
  });

  it("enables ERP manual line discounts only when backoffice approval is turned on", () => {
    expect(
      applyDiscountApprovalFormUpdates(
        {
          discount_approval_enabled: false,
          discount_approval_enabled_mobile: false,
          discount_approval_enabled_backoffice: false,
          allow_edit_line_discount: false,
          allow_pos_edit_line_discount: false,
        },
        { mobile: true, backoffice: false },
      ),
    ).toEqual({
      discount_approval_enabled: true,
      discount_approval_enabled_mobile: true,
      discount_approval_enabled_backoffice: false,
      allow_edit_line_discount: false,
      allow_pos_edit_line_discount: false,
    });
  });

  it("hides POS line discount when org discounts are disallowed", () => {
    const moduleSettings = {
      sales: {
        allow_discounts: false,
        allow_edit_line_discount: true,
        allow_pos_edit_line_discount: false,
        discount_approval_enabled_mobile: false,
        discount_approval_enabled_backoffice: false,
      },
    };
    expect(showPosLineDiscountField(moduleSettings)).toBe(false);
    expect(isDiscountApprovalEnabledForChannel(moduleSettings, "mobile")).toBe(false);
  });

  it("shows POS line discount when org discounts are allowed", () => {
    const moduleSettings = {
      sales: {
        allow_discounts: true,
        allow_edit_line_discount: false,
        allow_pos_edit_line_discount: false,
        discount_approval_enabled_mobile: false,
        discount_approval_enabled_backoffice: false,
      },
    };
    expect(showPosLineDiscountField(moduleSettings)).toBe(true);
  });

  it("unlocks POS line discounts when backoffice approval is enabled", () => {
    expect(
      applyDiscountApprovalFormUpdates(
        {
          discount_approval_enabled_mobile: false,
          discount_approval_enabled_backoffice: false,
          allow_edit_line_discount: false,
          allow_pos_edit_line_discount: false,
        },
        { mobile: false, backoffice: true },
      ).allow_pos_edit_line_discount,
    ).toBe(true);
  });

  it("keeps backoffice edit popup discounts when only mobile approval is on", () => {
    const moduleSettings = {
      sales: {
        allow_discounts: false,
        allow_edit_line_discount: false,
        allow_pos_edit_line_discount: false,
        discount_approval_enabled_mobile: true,
        discount_approval_enabled_backoffice: false,
      },
    };
    expect(showPosLineDiscountField(moduleSettings)).toBe(false);
    expect(
      showBackofficeLineDiscountEdit(moduleSettings, {
        hasPermission: () => false,
        sale: { status: "editable", can_edit_lines: true },
      }),
    ).toBe(true);
  });

  it("hides Edit order Disc/unit when line discounts and approval are both off", () => {
    const moduleSettings = {
      sales: {
        allow_discounts: false,
        // Defaults merge as true — must not force Disc/unit on.
        allow_edit_line_discount: true,
        allow_pos_edit_line_discount: true,
        discount_approval_enabled_mobile: false,
        discount_approval_enabled_backoffice: false,
        enable_order_discount: false,
      },
    };
    expect(
      showBackofficeLineDiscountEdit(moduleSettings, {
        hasPermission: () => true,
        sale: { status: "booked", can_edit_lines: true },
      }),
    ).toBe(false);
  });

  it("shows Edit order Disc/unit when product line discounts are enabled", () => {
    expect(
      showBackofficeLineDiscountEdit(
        { sales: { allow_discounts: true, allow_edit_line_discount: true } },
        { hasPermission: () => true, sale: { status: "booked" } },
      ),
    ).toBe(true);
  });

  it("respects per-channel enablement from module settings", () => {
    const moduleSettings = {
      sales: {
        discount_approval_enabled_mobile: true,
        discount_approval_enabled_backoffice: false,
      },
    };
    expect(isDiscountApprovalEnabled(moduleSettings)).toBe(true);
    expect(isDiscountApprovalEnabledForChannel(moduleSettings, "mobile")).toBe(true);
    expect(isDiscountApprovalEnabledForChannel(moduleSettings, "backoffice")).toBe(false);
  });

  it("uses approval_permissions.discount_requests from capabilities", () => {
    expect(
      canApproveDiscountRequests({
        hasPermission: () => false,
        capabilities: { approval_permissions: { discount_requests: true } },
      }),
    ).toBe(true);
  });

  it("falls back to admin.discount_approvals.approve permission", () => {
    expect(
      canApproveDiscountRequests({
        hasPermission: (code) => code === "admin.discount_approvals.approve",
      }),
    ).toBe(true);
  });
});

describe("sales-settings order action stages", () => {
  it("defaults edit / print / collect status lists", () => {
    expect(resolveEditOrderStatuses(null)).toEqual(["booked", "pending", "editable"]);
    expect(resolvePrintInvoiceStatuses(null)).toBeNull();
    expect(resolveCollectPaymentStatuses(null)).toEqual(["unpaid", "pending_payment"]);
    expect(resolveCancelOrderStatuses(null)).toEqual([
      "booked",
      "pending",
      "unpaid",
      "pending_payment",
      "paid",
      "processed",
      "delivered",
      "completed",
    ]);
    expect(resolveCustomerReturnStatuses(null)).toEqual([
      "paid",
      "processed",
      "delivered",
      "completed",
    ]);
  });

  it("uses configured lists and treats empty print as all stages", () => {
    expect(
      resolveEditOrderStatuses({
        edit_order_statuses: ["unpaid", "bogus", "unpaid"],
      }),
    ).toEqual(["unpaid"]);
    expect(
      resolvePrintInvoiceStatuses({
        print_invoice_statuses: ["paid", "completed"],
      }),
    ).toEqual(["paid", "completed"]);
    expect(resolvePrintInvoiceStatuses({ print_invoice_statuses: [] })).toBeNull();
    expect(
      resolveCollectPaymentStatuses({
        collect_payment_statuses: ["delivered"],
      }),
    ).toEqual(["delivered"]);
    expect(
      resolveCancelOrderStatuses({
        cancel_order_statuses: ["paid"],
      }),
    ).toEqual(["paid"]);
    expect(
      resolveCustomerReturnStatuses({
        customer_return_statuses: ["delivered"],
      }),
    ).toEqual(["delivered"]);
    expect(
      resolveEditOrderStatuses({
        edit_order_statuses: ["mobile", "bogus"],
      }),
    ).toEqual(["mobile"]);
  });
});

describe("sales-settings POS auto-continue after print", () => {
  it("defaults off", () => {
    expect(getPosSalesConfig({ sales: {} }).enablePosAutoContinueAfterPrint).toBe(false);
  });

  it("honours the organization flag", () => {
    expect(
      getPosSalesConfig({ sales: { enable_pos_auto_continue_after_print: true } })
        .enablePosAutoContinueAfterPrint,
    ).toBe(true);
  });
});

describe("retail package selling in POS configuration", () => {
  it("enables retail pricing when package selling is enabled", () => {
    const config = getPosSalesConfig({
      sales: {
        enable_retail_pricing: false,
        enable_retail_package_selling: true,
      },
    });

    expect(config.enableRetailPricing).toBe(true);
    expect(config.enableRetailPackageSelling).toBe(true);
  });
});

describe("sales-settings POS cash rounding", () => {
  it("defaults off for modern layout when the flag is unset", () => {
    expect(resolveEnablePosCashRounding({ sales: { external_pos_layout: "modern" } })).toBe(
      false,
    );
    expect(getPosSalesConfig({ sales: {} }).enablePosCashRounding).toBe(false);
  });

  it("normalizes backoffice_order_edit_layout in mergeSalesSettings", () => {
    expect(mergeSalesSettings({ sales: {} }).backoffice_order_edit_layout).toBe("modern");
    expect(
      mergeSalesSettings({ sales: { backoffice_order_edit_layout: "classic" } })
        .backoffice_order_edit_layout,
    ).toBe("classic");
  });

  it("keeps classic layout rounding on when the flag is unset (legacy)", () => {
    expect(
      resolveEnablePosCashRounding({ sales: { external_pos_layout: "classic" } }),
    ).toBe(true);
  });

  it("honours an explicit platform flag for both layouts", () => {
    expect(
      resolveEnablePosCashRounding({
        sales: { external_pos_layout: "modern", enable_pos_cash_rounding: true },
      }),
    ).toBe(true);
    expect(
      resolveEnablePosCashRounding({
        sales: { external_pos_layout: "classic", enable_pos_cash_rounding: false },
      }),
    ).toBe(false);
  });
});

describe("saleAppliesRouteMarkupPricing", () => {
  const moduleSettings = {
    sales: {
      add_route_markup_prices: true,
      pos_order_type_mode: "normal",
      backoffice_order_type_mode: "normal",
    },
  };

  it("applies route markup for mobile orders even when POS mode is normal", () => {
    expect(
      saleAppliesRouteMarkupPricing(
        { channel: "mobile", route_id: 12 },
        moduleSettings,
        { standalone: true },
      ),
    ).toBe(true);
  });

  it("requires prior markup for POS normal mode when not mobile", () => {
    expect(
      saleAppliesRouteMarkupPricing(
        { channel: "pos", route_id: 12 },
        moduleSettings,
        { standalone: true },
      ),
    ).toBe(false);
    expect(
      saleAppliesRouteMarkupPricing(
        {
          channel: "pos",
          route_id: 12,
          fulfillment_meta: { route_markup: { applied: true } },
        },
        moduleSettings,
        { standalone: true },
      ),
    ).toBe(true);
  });
});

describe("sales-settings checkout on create (POS vs backoffice)", () => {
  it("defaults distribution backoffice to save order", () => {
    expect(defaultBackofficeCheckoutOnCreate("distribution")).toBe(false);
    expect(defaultBackofficeCheckoutOnCreate("wholesale_retail")).toBe(true);
    expect(defaultBackofficeCheckoutOnCreate("supermarket")).toBe(true);
    expect(defaultBackofficeCheckoutOnCreate("small_shop")).toBe(true);
  });

  it("splits standalone external POS from backoffice Create order", () => {
    const moduleSettings = {
      sales: {
        show_checkout_on_create_order: false,
        show_pos_checkout_on_create: true,
      },
    };
    expect(getPosSalesConfig(moduleSettings, { standalone: true }).showCheckoutOnCreate).toBe(
      true,
    );
    expect(getPosSalesConfig(moduleSettings, { standalone: false }).showCheckoutOnCreate).toBe(
      false,
    );
  });

  it("falls back to legacy shared flag for external POS when unset", () => {
    expect(
      resolveShowPosCheckoutOnCreate({
        sales: { show_checkout_on_create_order: false },
      }),
    ).toBe(false);
    expect(
      resolveShowPosCheckoutOnCreate({
        sales: { show_checkout_on_create_order: true },
      }),
    ).toBe(true);
  });
});

describe("shouldShowSalesDiscountColumn", () => {
  it("hides the column when product discounts are off even if edit-line defaults merge as true", () => {
    expect(
      shouldShowSalesDiscountColumn({
        sales: {
          allow_discounts: false,
          discount_approval_enabled_mobile: false,
          discount_approval_enabled_backoffice: false,
          enable_order_discount: false,
        },
      }),
    ).toBe(false);
  });

  it("shows the column when product discounts or approval is enabled", () => {
    expect(shouldShowSalesDiscountColumn({ sales: { allow_discounts: true } })).toBe(true);
    expect(
      shouldShowSalesDiscountColumn({
        sales: {
          allow_discounts: false,
          discount_approval_enabled_mobile: true,
        },
      }),
    ).toBe(true);
  });
});

describe("sales-settings mobile loading sheets", () => {
  const mobileCaps = {
    modules: { "sales.mobile": true, distribution: false },
    module_settings: { sales: { enable_mobile_orders: true } },
    distribution_ops_enabled: false,
  };

  it("shows field-sales loading sheets when mobile is on and distribution ops are off", () => {
    expect(shouldShowMobileLoadingSheets(mobileCaps)).toBe(true);
    expect(shouldShowLoadingListNav(mobileCaps)).toBe(true);
    expect(shouldShowMobileTripCharts(mobileCaps)).toBe(true);
    expect(loadingListNavHref(mobileCaps)).toBe("/sales/loading-sheets");
  });

  it("hides field-sales loading sheets when distribution ops are enabled", () => {
    const caps = {
      ...mobileCaps,
      modules: { ...mobileCaps.modules, distribution: true },
      distribution_ops_enabled: true,
    };
    expect(shouldShowMobileLoadingSheets(caps)).toBe(false);
    expect(shouldShowMobileTripCharts(caps)).toBe(false);
    expect(shouldShowDistributionLoadingLists(caps)).toBe(true);
    expect(loadingListNavHref(caps)).toBe("/fulfillment/loading-lists");
  });

  it("hides loading sheets when mobile module or orders are off", () => {
    expect(
      shouldShowMobileLoadingSheets({
        ...mobileCaps,
        modules: { "sales.mobile": false, distribution: false },
      }),
    ).toBe(false);
    expect(
      shouldShowMobileLoadingSheets({
        ...mobileCaps,
        module_settings: { sales: { enable_mobile_orders: false } },
      }),
    ).toBe(false);
  });
});

describe("collect small / partial payments on order payment", () => {
  const caps = {
    modules: { sales: true, "sales.pos": true, customers_suppliers: true },
  };

  it("allows partial collect when allow_credit_pay_now is on", () => {
    const cfg = getCheckoutPaymentConfig(
      {
        sales: {
          allow_credit_pay_now: true,
          enable_credit_payment: false,
        },
      },
      { checkoutContext: "order_payment", capabilities: caps },
    );
    expect(cfg.allowPartialPayment).toBe(true);
    expect(cfg.checkoutContext).toBe("order_payment");
  });

  it("does not allow partial collect when allow_credit_pay_now is off (even if POS credit is on)", () => {
    const cfg = getCheckoutPaymentConfig(
      {
        sales: {
          allow_credit_pay_now: false,
          enable_credit_payment: true,
        },
      },
      { checkoutContext: "order_payment", capabilities: caps },
    );
    expect(cfg.allowPartialPayment).toBe(false);
  });

  it("does not allow partial pay-now on direct checkout credit (always fully unpaid)", () => {
    const withCredit = getCheckoutPaymentConfig(
      { sales: { enable_credit_payment: true, allow_credit_pay_now: true } },
      { checkoutContext: "pos", capabilities: caps },
    );
    expect(withCredit.allowPartialPayment).toBe(false);
    expect(withCredit.checkoutContext).toBe("pos");
    expect(withCredit.enableCreditPayment).toBe(true);

    const withoutCredit = getCheckoutPaymentConfig(
      { sales: { enable_credit_payment: false, allow_credit_pay_now: true } },
      { checkoutContext: "pos", capabilities: caps },
    );
    expect(withoutCredit.allowPartialPayment).toBe(false);
  });

  it("shows payment date only for collect payment, never on direct checkout", () => {
    const settings = { sales: { enable_payment_date: true } };
    const collect = getCheckoutPaymentConfig(settings, {
      checkoutContext: "order_payment",
      capabilities: caps,
    });
    const checkout = getCheckoutPaymentConfig(settings, {
      checkoutContext: "pos",
      capabilities: caps,
    });
    expect(collect.enablePaymentDate).toBe(true);
    expect(checkout.enablePaymentDate).toBe(false);
  });

  it("does not force credit checkout off when both settings are on", () => {
    const merged = mergeSalesSettings({
      sales: {
        allow_credit_pay_now: true,
        enable_credit_payment: true,
      },
    });
    expect(merged.enable_credit_payment).toBe(true);
    expect(merged.allow_credit_pay_now).toBe(true);
  });
});

describe("salesCartChannelForWorkspace", () => {
  const storeOnly = {
    allowShop: false,
    allowStore: true,
    perLineStockRouting: false,
    retailShopWholesaleStoreStock: false,
  };

  it("keeps External POS on pos TemporaryCart even for store-stock tills", () => {
    expect(
      salesCartChannelForWorkspace({
        standalone: true,
        sellFromShop: false,
        config: storeOnly,
      }),
    ).toBe("pos");
  });

  it("keeps backoffice Create order on backend TemporaryCart", () => {
    expect(
      salesCartChannelForWorkspace({
        standalone: false,
        sellFromShop: false,
        config: storeOnly,
      }),
    ).toBe("backend");
  });

  it("still maps store-only stock source helper to backend for callers that need it", () => {
    expect(posChannelFromStockSource(false, storeOnly)).toBe("backend");
  });
});

describe("resolveBackofficeProductSearchMode", () => {
  it("defaults to indexeddb", () => {
    expect(resolveBackofficeProductSearchMode({})).toBe("indexeddb");
    expect(resolveBackofficeProductSearchMode({ sales: {} })).toBe("indexeddb");
  });

  it("accepts live for Create Order server search + TemporaryCart selling", () => {
    expect(
      resolveBackofficeProductSearchMode({
        sales: { backoffice_product_search_mode: "live" },
      }),
    ).toBe("live");
    expect(
      getPosSalesConfig({
        sales: { backoffice_product_search_mode: "LIVE" },
      }).backofficeProductSearchMode,
    ).toBe("live");
  });
});
