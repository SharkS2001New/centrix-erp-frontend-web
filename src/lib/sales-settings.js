import {
  DEFAULT_INVOICE_DELIVERY_TERMS,
  DEFAULT_INVOICE_FOOTER_LINES,
  invoicePrintFormFromApi,
} from "@/lib/invoice-print-settings";
import {
  PROFORMA_PRINT_DEFAULTS,
  proformaPrintFormFromApi,
} from "@/lib/proforma-print-settings";
import { CREDIT_NOTE_PRINT_DEFAULTS, creditNotePrintFormFromApi } from "@/lib/credit-note-print-settings";
import { defaultDateRange } from "@/lib/datetime";
import {
  DEFAULT_POS_RECEIPT_PAYMENT_LINES,
  receiptPaymentDetailsFromApi,
} from "@/lib/receipt-payment-details";
import { isDistributionOpsEnabled } from "@/lib/distribution-settings";
import { defaultCancelOrderStatusesFromWorkflow } from "@/lib/order-action-stages-defaults";
import { normalizePricingFormulas } from "@/lib/pricing-formula";
import { normalizeOrgPrintFontSizePx } from "@/lib/print-font-normalize";
import { P } from "@/lib/permission-codes";

const SALES_DEFAULTS = {
  allow_sell_from_shop: true,
  allow_sell_from_store: false,
  enable_retail_pricing: false,
  enable_retail_package_selling: false,
  allow_discounts: true,
  allow_edit_line_discount: true,
  allow_pos_edit_line_discount: true,
  enable_order_discount: false,
  discount_approval_enabled: false,
  discount_approval_enabled_mobile: false,
  discount_approval_enabled_backoffice: false,
  discount_approval_threshold_percent: 10,
  order_cancellation_approval_enabled: false,
  enable_vouchers: false,
  enable_redeemable_points: false,
  point_cash_value: 1,
  points_earn_per_kes: 1000,
  allow_edit_unit_price: true,
  allow_pos_edit_unit_price: false,
  enable_barcode_scanner: false,
  enable_vat: true,
  default_tax_rate: 16,
  enable_cash_amount: true,
  enable_mpesa_amount: true,
  enable_mpesa_code: false,
  enable_bank_select: false,
  enable_equity_bank: true,
  enable_kcb_bank: true,
  enable_other_bank: false,
  other_bank_name: "Other bank",
  enable_bank_amount: true,
  enable_cheque: true,
  enable_cheque_number: false,
  enable_payment_date: false,
  enable_credit_payment: true,
  enable_shop_debtors: true,
  /** Collect small / partial payments on outstanding orders (backoffice Collect payment). */
  allow_credit_pay_now: true,
  show_checkout_on_create_order: true,
  /** External POS (/pos) — complete sale with checkout. Independent of backoffice Create order. */
  show_pos_checkout_on_create: true,
  enable_checkout_customer_name: false,
  enable_checkout_customer_phone: false,
  /** External POS: after F10 checkout, skip “Press Ok” once the receipt has printed. */
  enable_pos_auto_continue_after_print: false,
  retail_shop_wholesale_store_stock: false,
  add_route_markup_prices: false,
  pricing_formulas: {
    retail_line: "{wholesale_total} + {tier_markup} * {markup_apps}",
    wholesale_line: "{wholesale_total} + {tier_markup}",
    route_retail: "{line_total} + {route_markup}",
    route_wholesale: "{line_total} + {route_markup} * {pack_qty}",
  },
  backoffice_order_type_mode: "toggle",
  pos_order_type_mode: "normal",
  enable_mobile_orders: true,
  enable_mobile_orders_returns_card: false,
  enable_mobile_orders_payments_card: false,
  enable_mobile_orders_expenses_card: false,
  mobile_enable_checkout_location_verification: false,
  mobile_allow_offline_orders: false,
  mobile_checkout_location_radius_metres: 5,
  mobile_checkout_mode: 'save_only',
  mobile_product_list_mode: 'in_stock_only',
  mobile_enable_field_attendance: false,
  mobile_show_customer_phone: false,
  /** Default From/To window for mobile picking & loading sheets (1 = today only). */
  mobile_sheets_default_days: 5,
  require_pos_till_float: false,
  require_as_mobile_till_float: false,
  external_pos_layout: "modern",
  /** Backoffice Create order: indexeddb (fast) or live (server stock). */
  backoffice_product_search_mode: "indexeddb",
  /** Light Stores–style last-digit cash rounding on external POS (/pos). */
  enable_pos_cash_rounding: false,
  /** Show all payment method rows on thermal receipt (Cash, M-Pesa, Equity, KCB) even when zero. */
  receipt_show_all_payment_methods: true,
  receipt_title_font_size: 14,
  require_backoffice_till_float: false,
  blind_till_close: false,
  enable_pos_order_edit: false,
  /** Hold dialog: capture Amount Paid + payment method (C/M/…) and restore into checkout. */
  enable_held_order_amount_paid: false,
  /**
   * When true (default), POS merges the same product into one cart line and re-prices
   * for the combined qty. When false, each add stays separate (preserves qty markups);
   * receipts/invoices still print one combined line with summed amounts.
   */
  pos_combine_identical_lines: true,
  append_same_day_customer_orders: false,
  enable_backoffice_order_edit: true,
  /** Sales → Edit order popup: modern (default) or classic POS-style. */
  backoffice_order_edit_layout: "modern",
  order_document_type: "receipt",
  invoice_valid_days: 7,
  show_invoice_extra_header_details: true,
  receipt_copies: 1,
  show_branch_on_receipt: true,
  show_full_package_uom_on_documents: false,
  show_receipt_payment_details: true,
  show_receipt_payment_section: true,
  show_invoice_payment_details: true,
  use_same_payment_details_for_routes: true,
  pos_receipt_payment_details: {
    title: "Payment details",
    blocks: [{ title: "", lines: [{ label: "", value: "" }] }],
    lines: [{ label: "", value: "" }],
    note: "",
  },
  route_receipt_payment_details: {
    title: "Payment details",
    blocks: [{ title: "", lines: [{ label: "", value: "" }] }],
    lines: [{ label: "", value: "" }],
    note: "",
  },
  invoice_print_delivery_terms: DEFAULT_INVOICE_DELIVERY_TERMS.join("\n"),
  invoice_print_footer_lines: DEFAULT_INVOICE_FOOTER_LINES.join("\n"),
  ...PROFORMA_PRINT_DEFAULTS,
  ...CREDIT_NOTE_PRINT_DEFAULTS,
  stock_deduct_on: {
    pos: "order_created",
    mobile: "order_completed",
    backend: "order_completed",
  },
  orders_list_default_days: 14,
  /** Shop Debtors Unpaid / Partial / Paid — often wider than orders (1–2 months). */
  shop_debtors_default_days: 30,
  // Align with Sales overview speed — 7 inclusive days (was 30).
  reports_default_date_range_days: 7,
  orders_list_search_days: 30,
  orders_list_sort: "-created_at",
  orders_list_visible_columns: [
    "order",
    "customer",
    "branch",
    "route",
    "delivery_date",
    "connectivity",
    "amount",
    "amount_paid",
    "balance",
    "discount",
    "vat",
    "status",
    "method",
    "source",
    "placed_by",
  ],
  orders_list_visible_columns_by_queue: {},
  edit_order_statuses: ["booked", "pending", "editable"],
  print_invoice_statuses: null,
  collect_payment_statuses: ["unpaid", "pending_payment"],
  cancel_order_statuses: defaultCancelOrderStatusesFromWorkflow(),
  convert_to_paid_statuses: [],
  convert_to_unpaid_statuses: [],
  customer_return_statuses: ["paid", "processed", "delivered", "completed"],
};

export const ORDERS_LIST_SORT_OPTIONS = [
  { value: "-created_at", label: "Newest first (order date)" },
  { value: "created_at", label: "Oldest first (order date)" },
  { value: "-order_num", label: "Highest order number first" },
  { value: "order_num", label: "Lowest order number first" },
];

export const ORDER_LIST_COLUMN_OPTIONS = [
  { id: "order", label: "Order" },
  { id: "customer", label: "Customer" },
  { id: "branch", label: "Branch" },
  { id: "route", label: "Route" },
  { id: "delivery_date", label: "Delivery date" },
  { id: "connectivity", label: "Connectivity" },
  { id: "amount", label: "Amount" },
  { id: "amount_paid", label: "Amount paid" },
  { id: "balance", label: "Balance" },
  { id: "discount", label: "Discount" },
  { id: "vat", label: "VAT" },
  { id: "status", label: "Status" },
  { id: "method", label: "Method" },
  { id: "source", label: "Source" },
  { id: "placed_by", label: "Placed by" },
];

export const ORDER_LIST_COLUMN_QUEUE_OPTIONS = [
  { id: "all", label: "Default / View all" },
  { id: "booked", label: "Booked" },
  { id: "pending", label: "Pending" },
  { id: "unpaid", label: "Unpaid" },
  { id: "pending_payment", label: "Partially paid" },
  { id: "paid", label: "Paid" },
  { id: "processed", label: "Processed" },
  { id: "delivered", label: "Delivered" },
  { id: "completed", label: "Completed" },
  { id: "mobile", label: "Mobile" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "pending_approval", label: "Pending approval" },
  { id: "editable", label: "Editable" },
  { id: "cancelled", label: "Cancelled" },
  { id: "expired", label: "Expired" },
];

const ORDER_LIST_COLUMN_ID_SET = new Set(ORDER_LIST_COLUMN_OPTIONS.map((option) => option.id));
const ORDER_LIST_QUEUE_ID_SET = new Set(ORDER_LIST_COLUMN_QUEUE_OPTIONS.map((option) => option.id));
const DEFAULT_ORDER_LIST_VISIBLE_COLUMNS = [
  "order",
  "customer",
  "branch",
  "route",
  "delivery_date",
  "connectivity",
  "amount",
  "amount_paid",
  "balance",
  "discount",
  "vat",
  "status",
  "method",
  "source",
  "placed_by",
];

const ORDERS_LIST_SORT_VALUES = new Set(ORDERS_LIST_SORT_OPTIONS.map((option) => option.value));

export function normalizeOrdersListDefaultDays(value) {
  const days = Number(value);
  if (!Number.isFinite(days)) return SALES_DEFAULTS.orders_list_default_days;
  return Math.min(90, Math.max(1, Math.round(days)));
}

/** Inclusive calendar days for Shop Debtors Unpaid / Partial / Paid defaults. */
export function normalizeShopDebtorsDefaultDays(value) {
  const days = Number(value);
  if (!Number.isFinite(days)) return SALES_DEFAULTS.shop_debtors_default_days;
  return Math.min(90, Math.max(1, Math.round(days)));
}

/** Default From/To for Sales → Shop Debtors (Unpaid, Partially paid, Paid). */
export function getShopDebtorsDefaultDateRange(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  return defaultDateRange(normalizeShopDebtorsDefaultDays(sales.shop_debtors_default_days));
}

export function getShopDebtorsDefaultDays(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  return normalizeShopDebtorsDefaultDays(sales.shop_debtors_default_days);
}

/** Inclusive calendar days for report From/To defaults (1 = today only). */
export function normalizeReportsDefaultDateRangeDays(value) {
  const days = Number(value);
  if (!Number.isFinite(days)) return SALES_DEFAULTS.reports_default_date_range_days;
  return Math.min(90, Math.max(1, Math.round(days)));
}

/** Default From/To for structured reports (KRA, sales, compliance, etc.). */
export function getReportsDefaultDateRange(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  return defaultDateRange(normalizeReportsDefaultDateRangeDays(sales.reports_default_date_range_days));
}

export function getReportsDefaultDateRangeDays(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  return normalizeReportsDefaultDateRangeDays(sales.reports_default_date_range_days);
}

export function normalizeOrdersListVisibleColumns(value) {
  const incoming = Array.isArray(value) ? value : DEFAULT_ORDER_LIST_VISIBLE_COLUMNS;
  const seen = new Set();
  const allowed = [];
  for (const item of incoming) {
    const key = String(item ?? "").trim();
    if (!ORDER_LIST_COLUMN_ID_SET.has(key) || seen.has(key)) continue;
    seen.add(key);
    allowed.push(key);
  }
  return allowed;
}

export function normalizeOrdersListVisibleColumnsByQueue(value) {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const out = {};
  for (const [queueId, columns] of Object.entries(raw)) {
    if (!ORDER_LIST_QUEUE_ID_SET.has(queueId)) continue;
    out[queueId] = normalizeOrdersListVisibleColumns(columns);
  }
  return out;
}

export function getOrdersListVisibleColumns(moduleSettings, queueSlug = "all") {
  const sales = mergeSalesSettings(moduleSettings);
  const defaults = normalizeOrdersListVisibleColumns(sales.orders_list_visible_columns);
  const byQueue = normalizeOrdersListVisibleColumnsByQueue(
    sales.orders_list_visible_columns_by_queue,
  );
  const key = String(queueSlug ?? "all").trim() || "all";
  return byQueue[key]?.length ? byQueue[key] : defaults;
}

/** Inclusive calendar days for mobile picking / loading sheet lists (1 = today only). */
export function normalizeMobileSheetsDefaultDays(value) {
  const days = Number(value);
  if (!Number.isFinite(days)) return SALES_DEFAULTS.mobile_sheets_default_days;
  return Math.min(90, Math.max(1, Math.round(days)));
}

/** Default From/To for Sales → Picking list and Loading sheets. */
export function getMobileSheetsDefaultDateRange(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  return defaultDateRange(normalizeMobileSheetsDefaultDays(sales.mobile_sheets_default_days));
}

/** Search window days — never narrower than the list date filter window. */
export function normalizeOrdersListSearchDays(value, defaultListDays = SALES_DEFAULTS.orders_list_default_days) {
  const minDays = Math.max(1, normalizeOrdersListDefaultDays(defaultListDays));
  const days = Number(value);
  if (!Number.isFinite(days) || days < 1) {
    return Math.max(SALES_DEFAULTS.orders_list_search_days, minDays);
  }
  return Math.min(90, Math.max(minDays, Math.round(days)));
}

export function normalizeOrdersListSort(value) {
  const sort = String(value ?? "").trim();
  return ORDERS_LIST_SORT_VALUES.has(sort) ? sort : SALES_DEFAULTS.orders_list_sort;
}

/** Default / hot working window for order lists (calendar days, including today). */
export const ORDERS_HOT_WINDOW_DAYS = 14;

/** Fallback search window when platform has not set orders_list_search_days. */
export const ORDERS_SEARCH_WINDOW_DAYS = 30;

/**
 * True when the list From date is older than the hot window — UI can show
 * “loading from archives” while the same /sales API still returns the rows.
 */
export function orderListDateRangeUsesArchive(fromDate, hotDays = ORDERS_HOT_WINDOW_DAYS) {
  if (!fromDate) return true;
  const hotFrom = defaultDateRange(Math.max(1, Number(hotDays) || ORDERS_HOT_WINDOW_DAYS)).from;
  return String(fromDate) < String(hotFrom);
}

export function getOrdersListDefaultDateRange(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  return defaultDateRange(normalizeOrdersListDefaultDays(sales.orders_list_default_days));
}

export function getOrdersListSearchDays(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  const listDays = normalizeOrdersListDefaultDays(sales.orders_list_default_days);
  return normalizeOrdersListSearchDays(sales.orders_list_search_days, listDays);
}

export function getOrdersListSort(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  return normalizeOrdersListSort(sales.orders_list_sort);
}

export function sortOrdersForList(orders, sortKey = "-created_at") {
  const sort = String(sortKey ?? "-created_at").trim() || "-created_at";
  const items = [...(orders ?? [])];
  const label = (sale) =>
    String(
      sale?.customer?.customer_name ??
        sale?.customer_display_name ??
        sale?.customer_name_override ??
        sale?.customer_name ??
        "",
    ).toLowerCase();
  /** Prefer placed time so newly created orders stay above older completed ones. */
  const placedAt = (sale) =>
    new Date(sale?.created_at ?? sale?.completed_at ?? 0).getTime();

  if (sort === "created_at") {
    return items.sort((a, b) => {
      const delta = placedAt(a) - placedAt(b);
      if (delta !== 0) return delta;
      return Number(a.order_num ?? a.id ?? 0) - Number(b.order_num ?? b.id ?? 0);
    });
  }

  if (sort === "-order_num") {
    return items.sort(
      (a, b) => Number(b.order_num ?? b.id ?? 0) - Number(a.order_num ?? a.id ?? 0),
    );
  }

  if (sort === "order_num") {
    return items.sort(
      (a, b) => Number(a.order_num ?? a.id ?? 0) - Number(b.order_num ?? b.id ?? 0),
    );
  }

  if (sort === "-order_total") {
    return items.sort((a, b) => Number(b.order_total ?? 0) - Number(a.order_total ?? 0));
  }
  if (sort === "order_total") {
    return items.sort((a, b) => Number(a.order_total ?? 0) - Number(b.order_total ?? 0));
  }
  if (sort === "-status") {
    return items.sort((a, b) => String(b.status ?? "").localeCompare(String(a.status ?? "")));
  }
  if (sort === "status") {
    return items.sort((a, b) => String(a.status ?? "").localeCompare(String(b.status ?? "")));
  }
  if (sort === "-channel") {
    return items.sort((a, b) =>
      String(b.channel ?? b.order_source ?? "").localeCompare(String(a.channel ?? a.order_source ?? "")),
    );
  }
  if (sort === "channel") {
    return items.sort((a, b) =>
      String(a.channel ?? a.order_source ?? "").localeCompare(String(b.channel ?? b.order_source ?? "")),
    );
  }
  if (sort === "-customer_name") {
    return items.sort((a, b) => label(b).localeCompare(label(a)));
  }
  if (sort === "customer_name") {
    return items.sort((a, b) => label(a).localeCompare(label(b)));
  }

  // Default / -created_at: newest placed first.
  return items.sort((a, b) => {
    const delta = placedAt(b) - placedAt(a);
    if (delta !== 0) return delta;
    return Number(b.order_num ?? b.id ?? 0) - Number(a.order_num ?? a.id ?? 0);
  });
}

export const STOCK_DEDUCT_TIMING_OPTIONS = [
  { value: "order_created", label: "When order is placed (checkout)" },
  { value: "order_completed", label: "When order reaches workflow status" },
  { value: "trip_pick", label: "When picking list is marked complete (distribution)" },
  { value: "trip_load", label: "When loading list is locked (distribution)" },
  { value: "trip_depart", label: "When trip departs (distribution)" },
];

/** Whether org has mobile sales enabled at platform level. */
export function isOrgMobileSalesEnabled(capabilities) {
  if (capabilities?.mobile_orders_enabled === false) return false;
  if (!capabilities?.modules?.["sales.mobile"]) return false;
  return isMobileOrdersEnabled(capabilities?.module_settings);
}

/** Whether Mobile Orders appears in the sales sidebar and queue routes. */
export function isMobileOrdersEnabled(moduleSettings) {
  return Boolean(mergeSalesSettings(moduleSettings).enable_mobile_orders);
}

/** Platform-gated Returns shortcut on the Mobile orders queue. */
export function isMobileOrdersReturnsCardEnabled(capabilities) {
  if (!isOrgMobileSalesEnabled(capabilities)) return false;
  return Boolean(mergeSalesSettings(capabilities?.module_settings).enable_mobile_orders_returns_card);
}

/** Platform-gated Payments shortcut on the Mobile orders queue. */
export function isMobileOrdersPaymentsCardEnabled(capabilities) {
  if (!isOrgMobileSalesEnabled(capabilities)) return false;
  return Boolean(mergeSalesSettings(capabilities?.module_settings).enable_mobile_orders_payments_card);
}

/** Platform-gated Expenses shortcut on the Mobile orders queue. */
export function isMobileOrdersExpensesCardEnabled(capabilities) {
  if (!isOrgMobileSalesEnabled(capabilities)) return false;
  return Boolean(mergeSalesSettings(capabilities?.module_settings).enable_mobile_orders_expenses_card);
}

/** Mobile checkout GPS verification settings for the field sales app. */
export function getMobileCheckoutLocationConfig(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  const enabled = Boolean(sales.mobile_enable_checkout_location_verification);
  const radius = Number(sales.mobile_checkout_location_radius_metres ?? 5);

  return {
    enabled,
    allowOfflineOrders: enabled && Boolean(sales.mobile_allow_offline_orders),
    radiusMetres: Number.isFinite(radius) ? Math.min(500, Math.max(1, radius)) : 5,
  };
}

export const MOBILE_CHECKOUT_MODES = [
  {
    value: "save_only",
    label: "Save order only",
    description:
      "Reps save orders without collecting payment on the app. Payment is recorded later in the ERP.",
  },
  {
    value: "payment",
    label: "Collect payment at checkout",
    description:
      "Reps must enter payment details when completing an order on the mobile app.",
  },
  {
    value: "ask",
    label: "Ask rep each time",
    description:
      "Reps choose whether the customer is paying now (payment form) or the order is saved for later payment.",
  },
];

export function normalizeMobileCheckoutMode(value) {
  const mode = String(value ?? "save_only");
  return MOBILE_CHECKOUT_MODES.some((option) => option.value === mode) ? mode : "save_only";
}

export const MOBILE_PRODUCT_LIST_MODES = [
  {
    value: "in_stock_only",
    label: "Show only products in stock",
    description:
      "Reps only see products with available quantity at their branch. Out-of-stock items are hidden from search and browse.",
  },
  {
    value: "all_products",
    label: "Show all products",
    description:
      "Reps can browse and search the full catalogue. Stock levels are still shown; out-of-stock items can be ordered if your sales rules allow it.",
  },
];

export function normalizeMobileProductListMode(value) {
  const mode = String(value ?? "in_stock_only");
  return MOBILE_PRODUCT_LIST_MODES.some((option) => option.value === mode) ? mode : "in_stock_only";
}

export const EMPTY_MOBILE_APPLICATION_FORM = {
  mobile_enable_checkout_location_verification: false,
  mobile_allow_offline_orders: false,
  mobile_checkout_location_radius_metres: "5",
  mobile_checkout_mode: "save_only",
  mobile_product_list_mode: "in_stock_only",
  mobile_show_customer_phone: false,
  mobile_sheets_default_days: "5",
};

export function mobileApplicationFormFromApi(res) {
  const sales = mergeSalesSettings({ sales: res?.sales ?? res });
  return {
    mobile_enable_checkout_location_verification: Boolean(
      sales.mobile_enable_checkout_location_verification,
    ),
    mobile_allow_offline_orders: Boolean(sales.mobile_allow_offline_orders),
    mobile_checkout_location_radius_metres: String(
      sales.mobile_checkout_location_radius_metres ?? 5,
    ),
    mobile_checkout_mode: normalizeMobileCheckoutMode(sales.mobile_checkout_mode),
    mobile_product_list_mode: normalizeMobileProductListMode(sales.mobile_product_list_mode),
    mobile_show_customer_phone: sales.mobile_show_customer_phone === true,
    mobile_sheets_default_days: String(
      normalizeMobileSheetsDefaultDays(sales.mobile_sheets_default_days),
    ),
  };
}

export function mobileApplicationPayloadFromForm(form) {
  return {
    mobile_enable_checkout_location_verification: Boolean(
      form.mobile_enable_checkout_location_verification,
    ),
    mobile_allow_offline_orders: Boolean(form.mobile_allow_offline_orders),
    mobile_checkout_location_radius_metres:
      Number(form.mobile_checkout_location_radius_metres) || 5,
    mobile_checkout_mode: normalizeMobileCheckoutMode(form.mobile_checkout_mode),
    mobile_product_list_mode: normalizeMobileProductListMode(form.mobile_product_list_mode),
    mobile_show_customer_phone: form.mobile_show_customer_phone === true,
    mobile_sheets_default_days: normalizeMobileSheetsDefaultDays(form.mobile_sheets_default_days),
  };
}

/** Whether the mobile app should display customer phone numbers (off by default). */
export function isMobileCustomerPhoneVisible(moduleSettings) {
  return mergeSalesSettings(moduleSettings).mobile_show_customer_phone === true;
}

/** Org-admin sales settings form (excludes mobile application keys — see Mobile application tab). */
export const EMPTY_SALES_ORGANIZATION_FORM = {
  allow_discounts: true,
  allow_edit_line_discount: true,
  allow_pos_edit_line_discount: true,
  enable_order_discount: false,
  discount_approval_enabled: false,
  discount_approval_enabled_mobile: false,
  discount_approval_enabled_backoffice: false,
  discount_approval_threshold_percent: "10",
  order_cancellation_approval_enabled: false,
  enable_vouchers: false,
  enable_redeemable_points: false,
  point_cash_value: "1",
  points_earn_per_kes: "1000",
  allow_edit_unit_price: true,
  allow_pos_edit_unit_price: false,
  enable_barcode_scanner: false,
  enable_vat: true,
  default_tax_rate: "16",
  enable_cash_amount: true,
  enable_mpesa_amount: true,
  enable_mpesa_code: false,
  enable_bank_select: false,
  enable_equity_bank: true,
  enable_kcb_bank: true,
  enable_other_bank: false,
  other_bank_name: "Other bank",
  enable_bank_amount: true,
  enable_cheque: true,
  enable_cheque_number: false,
  enable_payment_date: false,
  enable_credit_payment: true,
  enable_shop_debtors: true,
  allow_credit_pay_now: true,
  show_checkout_on_create_order: true,
  enable_checkout_customer_name: false,
  enable_checkout_customer_phone: false,
  /** External POS: after F10 checkout, skip “Press Ok” once the receipt has printed. */
  enable_pos_auto_continue_after_print: false,
  add_route_markup_prices: false,
  pricing_formulas: {
    retail_line: "{wholesale_total} + {tier_markup} * {markup_apps}",
    wholesale_line: "{wholesale_total} + {tier_markup}",
    route_retail: "{line_total} + {route_markup}",
    route_wholesale: "{line_total} + {route_markup} * {pack_qty}",
  },
  backoffice_order_type_mode: "toggle",
  pos_order_type_mode: "normal",
  blind_till_close: false,
  require_backoffice_till_float: false,
  order_document_type: "receipt",
  show_invoice_receipt_title: false,
  receipt_title_alignment: "center",
  receipt_show_all_payment_methods: true,
  receipt_print_show_all_payment_methods: null,
  receipt_title_font_size: "14",
  invoice_valid_days: "7",
  show_invoice_extra_header_details: true,
  show_branch_on_receipt: true,
  show_full_package_uom_on_documents: false,
  receipt_copies: "1",
  show_receipt_payment_details: true,
  show_receipt_payment_section: true,
  show_invoice_payment_details: true,
  use_same_payment_details_for_routes: true,
  pos_receipt_payment_details: {
    title: "Payment details",
    blocks: [
      {
        title: "",
        lines: [
          { label: "M-Pesa Paybill", value: "" },
          { label: "Account no.", value: "" },
        ],
      },
    ],
    lines: [
      { label: "M-Pesa Paybill", value: "" },
      { label: "Account no.", value: "" },
    ],
    note: "",
  },
  route_receipt_payment_details: {
    title: "Payment details",
    blocks: [
      {
        title: "",
        lines: [
          { label: "M-Pesa Paybill", value: "" },
          { label: "Account no.", value: "" },
        ],
      },
    ],
    lines: [
      { label: "M-Pesa Paybill", value: "" },
      { label: "Account no.", value: "" },
    ],
    note: "",
  },
  invoice_print_delivery_terms: DEFAULT_INVOICE_DELIVERY_TERMS.join("\n"),
  invoice_print_footer_lines: DEFAULT_INVOICE_FOOTER_LINES.join("\n"),
  stock_deduct_on: "order_created",
  orders_list_default_days: "14",
  shop_debtors_default_days: "30",
  reports_default_date_range_days: "7",
  orders_list_search_days: "30",
  orders_list_sort: "-created_at",
};

export function salesOrganizationFormFromApi(res) {
  const sales = mergeSalesSettings({ sales: res?.sales ?? res });
  return {
    allow_discounts: Boolean(sales.allow_discounts),
    allow_edit_line_discount: Boolean(sales.allow_edit_line_discount),
    allow_pos_edit_line_discount: Boolean(sales.allow_pos_edit_line_discount),
    enable_order_discount: Boolean(sales.enable_order_discount),
    discount_approval_enabled: Boolean(sales.discount_approval_enabled),
    discount_approval_enabled_mobile: Boolean(sales.discount_approval_enabled_mobile),
    discount_approval_enabled_backoffice: Boolean(sales.discount_approval_enabled_backoffice),
    discount_approval_threshold_percent: String(sales.discount_approval_threshold_percent ?? 10),
    order_cancellation_approval_enabled: Boolean(sales.order_cancellation_approval_enabled),
    enable_vouchers: Boolean(sales.enable_vouchers),
    enable_redeemable_points: Boolean(sales.enable_redeemable_points),
    point_cash_value: String(sales.point_cash_value ?? 1),
    points_earn_per_kes: String(sales.points_earn_per_kes ?? 1000),
    allow_edit_unit_price: Boolean(sales.allow_edit_unit_price),
    allow_pos_edit_unit_price: Boolean(sales.allow_pos_edit_unit_price),
    enable_barcode_scanner: Boolean(sales.enable_barcode_scanner),
    enable_vat: sales.enable_vat !== false,
    default_tax_rate: String(sales.default_tax_rate ?? 16),
    enable_cash_amount: sales.enable_cash_amount !== false,
    enable_mpesa_amount: Boolean(sales.enable_mpesa_amount),
    enable_mpesa_code: Boolean(sales.enable_mpesa_code),
    enable_bank_select: Boolean(sales.enable_bank_select),
    enable_equity_bank: Boolean(sales.enable_equity_bank),
    enable_kcb_bank: Boolean(sales.enable_kcb_bank),
    enable_other_bank: Boolean(sales.enable_other_bank),
    other_bank_name: String(sales.other_bank_name ?? "Other bank"),
    enable_bank_amount: Boolean(sales.enable_bank_amount),
    enable_cheque: Boolean(sales.enable_cheque),
    enable_cheque_number: Boolean(sales.enable_cheque_number),
    enable_payment_date: Boolean(sales.enable_payment_date),
    enable_credit_payment: Boolean(sales.enable_credit_payment),
    enable_shop_debtors: sales.enable_shop_debtors !== false,
    allow_credit_pay_now: Boolean(sales.allow_credit_pay_now),
    show_checkout_on_create_order: Boolean(sales.show_checkout_on_create_order),
    enable_checkout_customer_name: Boolean(sales.enable_checkout_customer_name),
    enable_checkout_customer_phone:
      Boolean(sales.enable_checkout_customer_name) &&
      Boolean(sales.enable_checkout_customer_phone),
    enable_pos_auto_continue_after_print: Boolean(sales.enable_pos_auto_continue_after_print),
    add_route_markup_prices: Boolean(sales.add_route_markup_prices),
    pricing_formulas: normalizePricingFormulas(
      sales.pricing_formulas ?? sales.pricing_formula_defaults,
    ),
    pricing_formula_defaults: normalizePricingFormulas(sales.pricing_formula_defaults),
    pricing_formula_placeholders: sales.pricing_formula_placeholders ?? null,
    pricing_formula_examples: sales.pricing_formula_examples ?? null,
    backoffice_order_type_mode: resolveBackofficeOrderTypeMode(sales),
    pos_order_type_mode: resolvePosOrderTypeMode(sales),
    blind_till_close: Boolean(sales.blind_till_close),
    require_backoffice_till_float: Boolean(sales.require_backoffice_till_float),
    order_document_type: ["receipt", "invoice", "both"].includes(sales.order_document_type)
      ? sales.order_document_type
      : "receipt",
    show_invoice_receipt_title: sales.show_invoice_receipt_title === true,
    receipt_title_alignment: ["left", "center", "right"].includes(
      String(sales.receipt_title_alignment ?? "").trim().toLowerCase(),
    )
      ? String(sales.receipt_title_alignment).trim().toLowerCase()
      : "center",
    receipt_show_all_payment_methods: sales.receipt_show_all_payment_methods !== false,
    receipt_print_show_all_payment_methods: sales.receipt_print_show_all_payment_methods ?? null,
    receipt_title_font_size: String(normalizeOrgPrintFontSizePx(sales.receipt_title_font_size)),
    invoice_valid_days: String(sales.invoice_valid_days ?? 7),
    show_branch_on_receipt: Boolean(sales.show_branch_on_receipt),
    show_full_package_uom_on_documents: sales.show_full_package_uom_on_documents === true,
    receipt_copies: String(sales.receipt_copies ?? 1),
    show_receipt_payment_details: sales.show_receipt_payment_details !== false,
    show_receipt_payment_section: sales.show_receipt_payment_section !== false,
    show_invoice_payment_details: sales.show_invoice_payment_details !== false,
    use_same_payment_details_for_routes: sales.use_same_payment_details_for_routes !== false,
    pos_receipt_payment_details: receiptPaymentDetailsFromApi(
      sales.pos_receipt_payment_details ?? {
        title: "Payment details",
        lines: DEFAULT_POS_RECEIPT_PAYMENT_LINES,
        note: "",
      },
    ),
    route_receipt_payment_details: receiptPaymentDetailsFromApi(
      sales.route_receipt_payment_details ?? {
        title: "Payment details",
        lines: DEFAULT_POS_RECEIPT_PAYMENT_LINES.map((line) => ({ ...line })),
        note: "",
      },
    ),
    ...invoicePrintFormFromApi(sales),
    ...proformaPrintFormFromApi(sales),
    ...creditNotePrintFormFromApi(sales),
    stock_deduct_on: sales.stock_deduct_on || "order_created",
    orders_list_default_days: String(normalizeOrdersListDefaultDays(sales.orders_list_default_days)),
    shop_debtors_default_days: String(
      normalizeShopDebtorsDefaultDays(sales.shop_debtors_default_days),
    ),
    reports_default_date_range_days: String(
      normalizeReportsDefaultDateRangeDays(sales.reports_default_date_range_days),
    ),
    orders_list_search_days: String(
      normalizeOrdersListSearchDays(
        sales.orders_list_search_days,
        normalizeOrdersListDefaultDays(sales.orders_list_default_days),
      ),
    ),
    orders_list_sort: normalizeOrdersListSort(sales.orders_list_sort),
  };
}

/** Clear sales form keys that do not apply to the organization's enabled modules. */
export function sanitizeSalesOrganizationFormForModules(form, capabilities) {
  const next = {
    ...form,
    enable_checkout_customer_phone:
      Boolean(form.enable_checkout_customer_name) &&
      Boolean(form.enable_checkout_customer_phone),
  };
  const modules = capabilities?.modules;
  // Incomplete/stale capabilities (empty modules map) must not uncheck saved toggles.
  if (!modules || typeof modules !== "object" || Object.keys(modules).length === 0) {
    return next;
  }
  const hasPosSales = Boolean(modules["sales.pos"]);
  const hasCustomers = Boolean(modules.customers_suppliers);

  if (!hasPosSales) {
    next.enable_pos_auto_continue_after_print = false;
    next.allow_pos_edit_line_discount = false;
    next.allow_pos_edit_unit_price = false;
    next.enable_barcode_scanner = false;
    next.blind_till_close = false;
    next.pos_order_type_mode = "normal";
  }

  const hasDirectCheckout =
    resolveShowBackofficeCheckoutOnCreate(capabilities?.module_settings) ||
    resolveShowPosCheckoutOnCreate(capabilities?.module_settings);
  if (!hasDirectCheckout) {
    next.enable_credit_payment = false;
  }

  if (!hasCustomers) {
    next.enable_credit_payment = false;
    next.add_route_markup_prices = false;
    next.enable_redeemable_points = false;
  }

  return next;
}

/** When discount approval is on for a channel, unlock manual line entry for that channel only. */
export function applyDiscountApprovalFormUpdates(form, patch) {
  const mobile =
    typeof patch === "boolean"
      ? patch
      : Boolean(patch?.mobile ?? form.discount_approval_enabled_mobile);
  const backoffice =
    typeof patch === "boolean"
      ? patch
      : Boolean(patch?.backoffice ?? form.discount_approval_enabled_backoffice);

  return {
    ...form,
    discount_approval_enabled_mobile: mobile,
    discount_approval_enabled_backoffice: backoffice,
    discount_approval_enabled: mobile || backoffice,
    // Backoffice create-order / POS only — do not unlock these when only mobile approval is on.
    ...(backoffice
      ? {
          allow_edit_line_discount: true,
          allow_pos_edit_line_discount: true,
        }
      : {}),
  };
}

export function salesOrganizationPayloadFromForm(form, capabilities = null) {
  const sanitized = sanitizeSalesOrganizationFormForModules(form, capabilities);
  const withDiscountApproval = applyDiscountApprovalFormUpdates(sanitized, {
    mobile: sanitized.discount_approval_enabled_mobile,
    backoffice: sanitized.discount_approval_enabled_backoffice,
  });
  const {
    service_sales_enabled: _serviceSalesEnabled,
    order_document_type: _orderDocumentType,
    show_invoice_receipt_title: _showInvoiceReceiptTitle,
    receipt_title_alignment: _receiptTitleAlignment,
    receipt_show_all_payment_methods: _receiptShowAllPaymentMethods,
    receipt_print_show_all_payment_methods: _receiptPrintShowAllPaymentMethods,
    receipt_title_font_size: _receiptTitleFontSize,
    receipt_copies: _receiptCopies,
    show_branch_on_receipt: _showBranchOnReceipt,
    show_full_package_uom_on_documents: _showFullPackageUomOnDocuments,
    show_receipt_payment_details: _showReceiptPaymentDetails,
    show_receipt_payment_section: _showReceiptPaymentSection,
    show_invoice_payment_details: _showInvoicePaymentDetails,
    use_same_payment_details_for_routes: _useSamePaymentDetailsForRoutes,
    pos_receipt_payment_details: _posReceiptPaymentDetails,
    route_receipt_payment_details: _routeReceiptPaymentDetails,
    invoice_valid_days: _invoiceValidDays,
    show_invoice_extra_header_details: _showInvoiceExtraHeaderDetails,
    receipt_document_template: _receiptDocumentTemplate,
    invoice_document_template: _invoiceDocumentTemplate,
    invoice_print_delivery_terms: _invoicePrintDeliveryTerms,
    invoice_print_footer_lines: _invoicePrintFooterLines,
    invoice_payment_details: _invoicePaymentDetails,
    proforma_valid_days: _proformaValidDays,
    show_print_proforma_invoice_option: _showPrintProformaInvoiceOption,
    proforma_document_template: _proformaDocumentTemplate,
    credit_note_document_template: _creditNoteDocumentTemplate,
    show_proforma_payment_details: _showProformaPaymentDetails,
    proforma_payment_details: _proformaPaymentDetails,
    use_same_print_phones_for_proforma: _useSamePrintPhonesForProforma,
    proforma_print_phones: _proformaPrintPhones,
    show_proforma_terms: _showProformaTerms,
    proforma_print_terms: _proformaPrintTerms,
    show_proforma_vat_note: _showProformaVatNote,
    proforma_vat_note: _proformaVatNote,
    show_proforma_signatures: _showProformaSignatures,
    proforma_confirmed_by: _proformaConfirmedBy,
    show_proforma_banner: _showProformaBanner,
    proforma_banner_text: _proformaBannerText,
    show_proforma_customer_pin: _showProformaCustomerPin,
    show_proforma_our_pin: _showProformaOurPin,
    show_proforma_valid_until: _showProformaValidUntil,
    show_proforma_payment_terms: _showProformaPaymentTerms,
    show_proforma_totals_breakdown: _showProformaTotalsBreakdown,
    ...checkoutForm
  } = withDiscountApproval;

  return {
    ...checkoutForm,
    enable_vat: withDiscountApproval.enable_vat !== false,
    default_tax_rate: Number(withDiscountApproval.default_tax_rate) || 0,
    point_cash_value: Number(withDiscountApproval.point_cash_value) || 0,
    points_earn_per_kes: Number(withDiscountApproval.points_earn_per_kes) || 0,
    orders_list_default_days: normalizeOrdersListDefaultDays(
      withDiscountApproval.orders_list_default_days,
    ),
    shop_debtors_default_days: normalizeShopDebtorsDefaultDays(
      withDiscountApproval.shop_debtors_default_days,
    ),
    reports_default_date_range_days: normalizeReportsDefaultDateRangeDays(
      withDiscountApproval.reports_default_date_range_days,
    ),
    orders_list_search_days: normalizeOrdersListSearchDays(
      withDiscountApproval.orders_list_search_days,
      withDiscountApproval.orders_list_default_days,
    ),
    orders_list_sort: normalizeOrdersListSort(withDiscountApproval.orders_list_sort),
    discount_approval_threshold_percent:
      Number(withDiscountApproval.discount_approval_threshold_percent) || 10,
    pricing_formulas: normalizePricingFormulas(withDiscountApproval.pricing_formulas),
  };
}

/**
 * Backoffice loading lists for mobile route orders when Distribution ops are off.
 * When Distribution ops are on, loading lists live under Distribution → Loading list.
 */
export function shouldShowMobileLoadingSheets(capabilities) {
  if (!capabilities?.modules?.["sales.mobile"]) return false;
  if (!isOrgMobileSalesEnabled(capabilities)) return false;
  if (isDistributionOpsEnabled(capabilities)) return false;
  return true;
}

/** Loading list hub for dispatch trips when Distribution operations are enabled. */
export function shouldShowDistributionLoadingLists(capabilities) {
  return isDistributionOpsEnabled(capabilities);
}

/**
 * Field Sales (Backoffice) loading lists — only when Distribution is off.
 * When Distribution is enabled, loading lists live under the Distribution module.
 */
export function shouldShowLoadingListNav(capabilities) {
  return shouldShowMobileLoadingSheets(capabilities);
}

/** When Distribution ops are off, field-sales loading lists use the mobile route API. */
export function fieldSalesLoadingSheetsHref() {
  return "/sales/loading-sheets";
}

/** Preferred route for the Field Sales loading list nav item. */
export function loadingListNavHref(capabilities) {
  return isDistributionOpsEnabled(capabilities)
    ? "/fulfillment/loading-lists"
    : fieldSalesLoadingSheetsHref();
}

/** Backoffice picking list for mobile route orders when Distribution is not enabled. */
export function shouldShowMobilePickingLists(capabilities) {
  return shouldShowMobileLoadingSheets(capabilities);
}

/** Backoffice trip chart lists for mobile route orders when Distribution is not enabled. */
export function shouldShowMobileTripCharts(capabilities) {
  return shouldShowMobileLoadingSheets(capabilities);
}

/** Vehicles and drivers in Field sales when Distribution is off. */
export function shouldShowMobileFleetNav(capabilities) {
  return shouldShowMobileLoadingSheets(capabilities);
}

export function shouldShowMobileFieldAttendance(capabilities) {
  if (!capabilities?.modules?.["sales.mobile"]) return false;
  if (!isOrgMobileSalesEnabled(capabilities)) return false;
  const sales = mergeSalesSettings(capabilities?.module_settings);
  return Boolean(sales.mobile_enable_field_attendance);
}

/** When true, cashiers must open a till session with operating float before external POS sales. */
export function isPosTillFloatRequired(moduleSettings) {
  return Boolean(mergeSalesSettings(moduleSettings).require_pos_till_float);
}

/** When true, backoffice create order requires an open till session with operating float. */
export function isBackofficeTillFloatRequired(moduleSettings) {
  return Boolean(mergeSalesSettings(moduleSettings).require_backoffice_till_float);
}

/** When true, AS Mobile checkout requires an open till session with operating float. */
export function isAsMobileTillFloatRequired(moduleSettings) {
  return Boolean(mergeSalesSettings(moduleSettings).require_as_mobile_till_float);
}

/**
 * Till float for the active sales UI — external POS (/pos) and backoffice create order (/sales/pos)
 * use separate admin settings and must not be conflated.
 */
export function isWorkspaceTillFloatRequired(moduleSettings, { standalone = false } = {}) {
  return standalone
    ? isPosTillFloatRequired(moduleSettings)
    : isBackofficeTillFloatRequired(moduleSettings);
}

/** Nav + till admin screens when any sales till-float workflow is enabled. */
export function isTillFloatWorkflowEnabled(moduleSettings) {
  return isPosTillFloatRequired(moduleSettings)
    || isAsMobileTillFloatRequired(moduleSettings)
    || isBackofficeTillFloatRequired(moduleSettings);
}

/** When true, cashiers count cash without seeing expected amount during close. */
export function isBlindTillCloseEnabled(moduleSettings) {
  return Boolean(mergeSalesSettings(moduleSettings).blind_till_close);
}

/** Org-level sales discount toggles (aligned with backend DiscountApprovalService). */
export function orgSalesDiscountFeaturesActive(sales) {
  const s = sales ?? {};
  return Boolean(
    s.allow_discounts ||
      s.allow_edit_line_discount ||
      s.allow_pos_edit_line_discount ||
      s.discount_approval_enabled ||
      s.discount_approval_enabled_mobile ||
      s.discount_approval_enabled_backoffice ||
      s.enable_order_discount,
  );
}

/** True when any org-level sales discount feature is enabled. */
export function areSalesDiscountFeaturesEnabled(moduleSettings) {
  return orgSalesDiscountFeaturesActive(mergeSalesSettings(moduleSettings));
}

/** True when any sales discount feature is enabled in settings. */
export function areSalesDiscountsEnabled(moduleSettings) {
  return areSalesDiscountFeaturesEnabled(moduleSettings);
}

export function isVouchersEnabled(moduleSettings) {
  return Boolean(mergeSalesSettings(moduleSettings).enable_vouchers);
}

export function isRedeemablePointsEnabled(moduleSettings) {
  return Boolean(mergeSalesSettings(moduleSettings).enable_redeemable_points);
}

export function isDiscountApprovalEnabled(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  return Boolean(
    sales.discount_approval_enabled ||
      sales.discount_approval_enabled_mobile ||
      sales.discount_approval_enabled_backoffice,
  );
}

/** Channel-specific discount approval (`mobile` or `backoffice` / `backend` / `pos`). */
export function isDiscountApprovalEnabledForChannel(moduleSettings, channel = "backoffice") {
  const sales = mergeSalesSettings(moduleSettings);
  const normalized = String(channel || "backoffice").toLowerCase();
  if (normalized === "mobile") {
    return Boolean(sales.discount_approval_enabled_mobile);
  }
  return Boolean(sales.discount_approval_enabled_backoffice);
}

/** True when the user may apply discounts directly without approval workflow or reason. */
export function canGiveDiscountDirectly({ hasPermission = () => false } = {}) {
  return hasPermission(P.sales.discounts.give);
}

/** True when the user may approve or reject discount approval requests. */
export function canApproveDiscountRequests({ hasPermission = () => false, capabilities } = {}) {
  const explicit = capabilities?.approval_permissions?.discount_requests;
  if (typeof explicit === "boolean") return explicit;
  return (
    hasPermission(P.admin.discount_approvals.approve) ||
    hasPermission(P.sales.orders.approve)
  );
}

/** List/detail line tables show Discount only when discounts can actually be applied. */
export function shouldShowSalesDiscountColumn(moduleSettings) {
  const sales = mergeSalesSettings(moduleSettings);
  // Do not treat allow_edit_line_discount defaults as "on" when product discounts are off —
  // otherwise View orders → load items keeps a useless Discount column of "—".
  return Boolean(
    sales.allow_discounts ||
      sales.discount_approval_enabled ||
      sales.discount_approval_enabled_mobile ||
      sales.discount_approval_enabled_backoffice ||
      sales.enable_order_discount,
  );
}

/** POS / create-order line discount field — only when discounts are allowed. */
export function showPosLineDiscountField(moduleSettings, { standalone = false } = {}) {
  if (!areSalesDiscountFeaturesEnabled(moduleSettings)) return false;
  const sales = mergeSalesSettings(moduleSettings);
  // Hide the Discount column completely when org discounts are off.
  if (!sales.allow_discounts) return false;
  void standalone;
  return true;
}

/** POS full order discount input. */
export function showPosOrderDiscountInput(moduleSettings, options = {}) {
  if (!areSalesDiscountFeaturesEnabled(moduleSettings)) return false;
  return Boolean(getPosSalesConfig(moduleSettings, options).enableOrderDiscount);
}

/**
 * Backoffice order edit popup: allow discount edits for approval-workflow revisions
 * (including mobile-only approval → Editable orders), and for normal backoffice discount settings.
 * Hide Disc/unit when neither product line discounts nor discount-for-approval is enabled
 * (ignore allow_edit_line_discount defaults alone — same idea as shouldShowSalesDiscountColumn).
 */
export function showBackofficeLineDiscountEdit(moduleSettings, { hasPermission = () => false, sale = null } = {}) {
  const sales = mergeSalesSettings(moduleSettings);
  const mobileApproval = isDiscountApprovalEnabledForChannel(moduleSettings, "mobile");
  const backofficeApproval = isDiscountApprovalEnabledForChannel(moduleSettings, "backoffice");
  const canDirect = canGiveDiscountDirectly({ hasPermission });

  const lineDiscountOrApproval = Boolean(
    sales.allow_discounts ||
      sales.discount_approval_enabled ||
      mobileApproval ||
      backofficeApproval,
  );
  if (!lineDiscountOrApproval) return false;

  const status = String(sale?.status ?? "").toLowerCase();
  const isWorkflowRevision =
    (status === "editable" || status === "pending_approval") && Boolean(sale?.can_edit_lines);

  // Managers / submitters revising approval-queue orders (mobile or backoffice workflow).
  if (isWorkflowRevision && (mobileApproval || backofficeApproval)) {
    return true;
  }

  // Staff under backoffice approval mode cannot freely edit discounts on other orders.
  if (backofficeApproval && !canDirect) {
    return false;
  }

  return Boolean(sales.allow_discounts || backofficeApproval);
}

/** POS / cart line discount field label when approval workflow is active for staff. */
export function lineDiscountInputLabel(moduleSettings, { canAutoApprove = false } = {}) {
  if (isDiscountApprovalEnabledForChannel(moduleSettings, "backoffice") && !canAutoApprove) {
    return "Discount for approval";
  }
  return "Discount";
}

export function discountApprovalThresholdPercent(moduleSettings) {
  const value = Number(mergeSalesSettings(moduleSettings).discount_approval_threshold_percent ?? 10);
  if (!Number.isFinite(value)) return 10;
  return Math.min(100, Math.max(0, value));
}

/** Reuse reason already stored on the cart approval request, if any. */
export function existingOrderDiscountApprovalReason(cart) {
  const existing = String(cart?.discount_approval_request?.reason ?? "").trim();
  return existing.length >= 3 ? existing : null;
}

/** True when checkout must collect a discount reason and create the approval request on save. */
export function cartNeedsDiscountApprovalAtCheckout(
  cart,
  { discountApprovalActive = false, canAutoApproveDiscount = false, moduleSettings = null } = {},
) {
  if (moduleSettings && !areSalesDiscountFeaturesEnabled(moduleSettings)) return false;
  if (!discountApprovalActive || canAutoApproveDiscount) return false;
  if (cart?.discount_approval_pending) return false;
  if (cart?.advised_discount_ready) return false;
  if (cart?.discount_resubmit) return true;

  if (typeof cart?.cart_has_manual_discount === "boolean") {
    return cart.cart_has_manual_discount;
  }

  const orderDiscount = Number(cart?.order_discount ?? 0);
  if (orderDiscount > 0.01) return true;

  return (cart?.lines ?? []).some((line) => Number(line.discount_given ?? 0) > 0.01);
}

export function isOrderCancellationApprovalEnabled(moduleSettings) {
  return Boolean(mergeSalesSettings(moduleSettings).order_cancellation_approval_enabled);
}

export function isJournalEntryApprovalEnabled(moduleSettings) {
  return Boolean(moduleSettings?.accounting?.journal_entry_approval_enabled);
}

export function isStockAdjustmentApprovalEnabled(moduleSettings) {
  return Boolean(moduleSettings?.inventory?.stock_adjustment_approval_enabled);
}

export function isStockTransferApprovalEnabled(moduleSettings) {
  return Boolean(moduleSettings?.inventory?.stock_transfer_approval_enabled);
}

export function isDamageWriteOffApprovalEnabled(moduleSettings) {
  return Boolean(moduleSettings?.inventory?.damage_write_off_approval_enabled);
}

export const ORDER_DOCUMENT_TYPES = ["receipt", "invoice", "both"];

export const ORDER_DOCUMENT_TYPE_OPTIONS = [
  { value: "receipt", label: "Thermal receipt only" },
  { value: "invoice", label: "A4 sales invoice only" },
  { value: "both", label: "Both — choose at print time" },
];

/** Configured order print format from sales settings. */
export function getOrderDocumentType(moduleSettings) {
  const type = mergeSalesSettings(moduleSettings).order_document_type;
  return ORDER_DOCUMENT_TYPES.includes(type) ? type : "receipt";
}

/** True when staff must pick thermal vs A4 before printing. */
export function orderDocumentPrintNeedsChoice(moduleSettings) {
  return getOrderDocumentType(moduleSettings) === "both";
}

/** Whether A4 invoice settings (valid days, etc.) apply for this org. */
export function orderDocumentIncludesInvoice(moduleSettings) {
  const type = getOrderDocumentType(moduleSettings);
  return type === "invoice" || type === "both";
}

/**
 * Resolve the document type to print. Returns null when user choice is required.
 * @param {object} moduleSettings
 * @param {"receipt"|"invoice"|"proforma"|null|undefined} explicitType
 */
export function resolveOrderPrintDocumentType(moduleSettings, explicitType) {
  if (explicitType === "receipt" || explicitType === "invoice" || explicitType === "proforma") {
    return explicitType;
  }
  const configured = getOrderDocumentType(moduleSettings);
  if (configured === "both") return null;
  return configured;
}

export function orderDocumentPrintLabel(moduleSettings) {
  const type = getOrderDocumentType(moduleSettings);
  if (type === "both") return "Print";
  if (type === "invoice") return "Print A4 Invoice";
  return "Print receipt";
}

/** Orders list / row print follows the configured order document format. */
export function defaultOrderListPrintDocumentType(moduleSettings) {
  return getOrderDocumentType(moduleSettings);
}

export function orderListPrintAriaLabel(moduleSettings) {
  const type = getOrderDocumentType(moduleSettings);
  if (type === "both") return "Choose print format";
  return type === "receipt" ? "Print receipt" : "Print A4 Invoice";
}

export function orderDocumentTitle(moduleSettings, documentType = null) {
  const type = documentType ?? getOrderDocumentType(moduleSettings);
  if (type === "proforma") return "PROFORMA";
  if (type === "invoice") return "INVOICE RECEIPT";
  if (type === "receipt") return "RECEIPT";
  return "ORDER DOCUMENT";
}

export const POS_ORDER_TYPE_MODES = ["normal", "route", "toggle"];

/** @returns {'normal'|'route'|'toggle'} */
export function resolvePosOrderTypeMode(sales) {
  const mode = sales?.pos_order_type_mode;
  if (POS_ORDER_TYPE_MODES.includes(mode)) {
    return mode;
  }
  if (sales?.lock_order_to_normal === false) {
    return "toggle";
  }
  return "normal";
}

/** Backoffice create order (/sales/pos) — route markup applies here when enabled. */
export function resolveBackofficeOrderTypeMode(sales) {
  if (!sales?.add_route_markup_prices) {
    return "normal";
  }
  const mode = sales?.backoffice_order_type_mode;
  if (POS_ORDER_TYPE_MODES.includes(mode)) {
    return mode;
  }
  return "toggle";
}

/**
 * Whether this sale should include route markup in line pricing (edit/add lines).
 * Matches create-order / checkout rules:
 * - Route markup sales setting must be on
 * - Order must have a route (route orders when mode is "route" or user chose route in "toggle")
 * - "normal" mode does not apply markup unless the sale was already booked with markup
 */
export function saleAppliesRouteMarkupPricing(sale, moduleSettings, { standalone = false } = {}) {
  const sales = mergeSalesSettings(moduleSettings);
  if (!sales.add_route_markup_prices) return false;

  const routeId = sale?.route_id ?? sale?.route?.id ?? null;
  if (routeId == null || routeId === "") return false;

  // Mobile checkout always reprices with route markup when the route has markup configured.
  const channel = String(sale?.channel ?? sale?.order_source ?? "").toLowerCase();
  if (channel === "mobile") {
    return true;
  }

  const alreadyApplied = Boolean(sale?.fulfillment_meta?.route_markup?.applied);
  const mode = resolveRouteOrderTypeMode(sales, { standalone });

  if (mode === "normal") {
    return alreadyApplied;
  }

  // mode "route" (locked) or "toggle" (chosen as route): route_id means markup applies
  return true;
}

export function resolveAllowEditUnitPrice(sales, { standalone = false } = {}) {
  if (standalone) {
    return Boolean(sales?.allow_pos_edit_unit_price);
  }
  return Boolean(sales?.allow_edit_unit_price);
}

export function resolveAllowEditLineDiscount(sales, { standalone = false } = {}) {
  if (standalone) {
    return Boolean(sales?.allow_pos_edit_line_discount);
  }
  return Boolean(sales?.allow_edit_line_discount);
}

export function resolveRouteOrderTypeMode(sales, { standalone = false } = {}) {
  if (!sales?.add_route_markup_prices) {
    return "normal";
  }
  return standalone ? resolvePosOrderTypeMode(sales) : resolveBackofficeOrderTypeMode(sales);
}

export function isPosOrderEditEnabled(moduleSettings, capabilities = null) {
  const fromModule = Boolean(mergeSalesSettings(moduleSettings).enable_pos_order_edit);
  if (capabilities?.pos_order_edit_enabled === true || fromModule) {
    return true;
  }
  if (capabilities?.pos_order_edit_enabled === false) {
    return false;
  }
  return fromModule;
}

export function isServiceSalesEnabled(capabilities) {
  const enabled = capabilities?.service_sales_enabled;
  return enabled === true || enabled === 1 || enabled === "1";
}

export function isCasualEarningsEnabled(capabilities) {
  if (!isServiceSalesEnabled(capabilities)) return false;
  const enabled = capabilities?.casual_earnings_enabled;
  if (enabled == null) return true;
  return enabled === true ||
    enabled === 1 ||
    enabled === "1" ||
    String(enabled).toLowerCase() === "true";
}

export function mergeSalesSettings(moduleSettings) {
  const sales = { ...SALES_DEFAULTS, ...(moduleSettings?.sales ?? {}) };
  sales.enable_vat = sales.enable_vat !== false;
  if (!sales.enable_vat) {
    sales.show_invoice_vat_details = false;
    sales.show_proforma_vat_note = false;
  }
  sales.pos_order_type_mode = resolvePosOrderTypeMode(sales);
  sales.external_pos_layout =
    String(sales.external_pos_layout ?? "modern").toLowerCase() === "classic"
      ? "classic"
      : "modern";
  sales.backoffice_product_search_mode =
    String(sales.backoffice_product_search_mode ?? "indexeddb").toLowerCase() === "live"
      ? "live"
      : "indexeddb";
  sales.backoffice_order_edit_layout =
    String(sales.backoffice_order_edit_layout ?? "modern").toLowerCase() === "classic"
      ? "classic"
      : "modern";
  if (sales.enable_retail_pricing == null && sales.allow_wholesale != null) {
    sales.enable_retail_pricing = Boolean(sales.allow_wholesale);
  }
  if (sales.allow_credit_pay_now == null && sales.allow_partial_payment != null) {
    sales.allow_credit_pay_now = Boolean(sales.allow_partial_payment);
  }
  // Credit checkout and collect-small-payments work together (debtors pay in installments).
  if (
    !sales.enable_retail_pricing &&
    !sales.retail_shop_wholesale_store_stock &&
    !sales.allow_sell_from_shop &&
    !sales.allow_sell_from_store
  ) {
    sales.allow_sell_from_shop = true;
    sales.allow_sell_from_store = false;
  }

  const custom = moduleSettings?.sales ?? {};
  const hasChannelKeys =
    Object.prototype.hasOwnProperty.call(custom, "discount_approval_enabled_mobile") ||
    Object.prototype.hasOwnProperty.call(custom, "discount_approval_enabled_backoffice");
  const legacy = Object.prototype.hasOwnProperty.call(custom, "discount_approval_enabled")
    ? Boolean(custom.discount_approval_enabled)
    : Boolean(sales.discount_approval_enabled);

  if (!hasChannelKeys) {
    sales.discount_approval_enabled_mobile = legacy;
    sales.discount_approval_enabled_backoffice = legacy;
  } else {
    sales.discount_approval_enabled_mobile = Object.prototype.hasOwnProperty.call(
      custom,
      "discount_approval_enabled_mobile",
    )
      ? Boolean(custom.discount_approval_enabled_mobile)
      : legacy;
    sales.discount_approval_enabled_backoffice = Object.prototype.hasOwnProperty.call(
      custom,
      "discount_approval_enabled_backoffice",
    )
      ? Boolean(custom.discount_approval_enabled_backoffice)
      : legacy;
  }
  sales.discount_approval_enabled =
    Boolean(sales.discount_approval_enabled_mobile) ||
    Boolean(sales.discount_approval_enabled_backoffice);

  const editStatuses = normalizeOrderActionStatuses(sales.edit_order_statuses);
  sales.edit_order_statuses =
    editStatuses.length > 0 ? editStatuses : [...SALES_DEFAULTS.edit_order_statuses];

  if (sales.print_invoice_statuses == null) {
    sales.print_invoice_statuses = null;
  } else {
    const printStatuses = normalizeOrderActionStatuses(sales.print_invoice_statuses);
    sales.print_invoice_statuses = printStatuses.length > 0 ? printStatuses : null;
  }

  const collectStatuses = normalizeOrderActionStatuses(sales.collect_payment_statuses);
  sales.collect_payment_statuses =
    collectStatuses.length > 0 ? collectStatuses : [...SALES_DEFAULTS.collect_payment_statuses];

  const cancelStatuses = normalizeOrderActionStatuses(sales.cancel_order_statuses);
  sales.cancel_order_statuses =
    cancelStatuses.length > 0
      ? cancelStatuses
      : defaultCancelOrderStatusesFromWorkflow(sales.order_workflow);

  // Empty allowed — Convert to paid/unpaid is off until platform checks stages.
  sales.convert_to_paid_statuses = normalizeOrderActionStatuses(sales.convert_to_paid_statuses);
  sales.convert_to_unpaid_statuses = normalizeOrderActionStatuses(sales.convert_to_unpaid_statuses);

  const returnStatuses = normalizeOrderActionStatuses(sales.customer_return_statuses);
  sales.customer_return_statuses =
    returnStatuses.length > 0 ? returnStatuses : [...SALES_DEFAULTS.customer_return_statuses];

  return sales;
}

const KNOWN_ORDER_ACTION_STATUSES = new Set([
  "draft",
  "held",
  "booked",
  "pending",
  "unpaid",
  "pending_payment",
  "paid",
  "processed",
  "delivered",
  "completed",
  "cancelled",
  "expired",
  "pending_approval",
  "editable",
  /** Pseudo-stage: Mobile Orders page / mobile-channel sales (not a workflow status). */
  "mobile",
  /** Pseudo-stage: WhatsApp-channel sales. */
  "whatsapp",
]);

/** Checkbox for Order actions by stage — enables actions on Mobile Orders. */
export const ORDER_ACTION_MOBILE_OPTION = { value: "mobile", label: "Mobile" };

/** Checkbox for Order actions by stage — enables actions on WhatsApp orders. */
export const ORDER_ACTION_WHATSAPP_OPTION = { value: "whatsapp", label: "WhatsApp" };

/** @returns {string[]} */
export function normalizeOrderActionStatuses(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    const key = String(item ?? "")
      .trim()
      .toLowerCase();
    if (!key || seen.has(key) || !KNOWN_ORDER_ACTION_STATUSES.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/** @returns {string[]} */
export function resolveEditOrderStatuses(salesSettings = null) {
  const list = normalizeOrderActionStatuses(salesSettings?.edit_order_statuses);
  return list.length > 0 ? list : [...SALES_DEFAULTS.edit_order_statuses];
}

/**
 * Null means print allowed on all stages.
 * @returns {string[]|null}
 */
export function resolvePrintInvoiceStatuses(salesSettings = null) {
  if (salesSettings?.print_invoice_statuses == null) return null;
  const list = normalizeOrderActionStatuses(salesSettings.print_invoice_statuses);
  return list.length > 0 ? list : null;
}

/** @returns {string[]} */
export function resolveCollectPaymentStatuses(salesSettings = null) {
  const list = normalizeOrderActionStatuses(salesSettings?.collect_payment_statuses);
  return list.length > 0 ? list : [...SALES_DEFAULTS.collect_payment_statuses];
}

/** @returns {string[]} */
export function resolveCancelOrderStatuses(salesSettings = null) {
  const list = normalizeOrderActionStatuses(salesSettings?.cancel_order_statuses);
  return list.length > 0
    ? list
    : defaultCancelOrderStatusesFromWorkflow(salesSettings?.order_workflow);
}

/** Empty = Convert to paid disabled. @returns {string[]} */
export function resolveConvertToPaidStatuses(salesSettings = null) {
  return normalizeOrderActionStatuses(salesSettings?.convert_to_paid_statuses);
}

/** Empty = Convert to unpaid disabled. @returns {string[]} */
export function resolveConvertToUnpaidStatuses(salesSettings = null) {
  return normalizeOrderActionStatuses(salesSettings?.convert_to_unpaid_statuses);
}

/** @returns {string[]} */
export function resolveCustomerReturnStatuses(salesSettings = null) {
  const list = normalizeOrderActionStatuses(salesSettings?.customer_return_statuses);
  return list.length > 0 ? list : [...SALES_DEFAULTS.customer_return_statuses];
}

export function salesSettingsFromCapabilities(capabilities = null) {
  return mergeSalesSettings(capabilities?.module_settings ?? null);
}

/** Org-wide VAT switch. Missing key defaults to enabled. */
export function isVatEnabled(moduleSettingsOrCapabilities = null) {
  const sales = moduleSettingsOrCapabilities?.module_settings
    ? mergeSalesSettings(moduleSettingsOrCapabilities.module_settings)
    : mergeSalesSettings(moduleSettingsOrCapabilities);
  return sales.enable_vat !== false;
}
export function normalizeStockDeductOn(value, { hasPosSales = false, showCheckoutOnCreate = true } = {}) {
  const allowed = new Set(STOCK_DEDUCT_TIMING_OPTIONS.map((o) => o.value));
  const defaults = { ...SALES_DEFAULTS.stock_deduct_on };

  let map;
  if (typeof value === "string" && allowed.has(value)) {
    map = { pos: value, mobile: value, backend: value };
  } else if (value && typeof value === "object") {
    map = { ...defaults, ...value };
  } else {
    map = { ...defaults };
  }

  for (const ch of ["pos", "mobile", "backend"]) {
    if (!allowed.has(map[ch])) {
      map[ch] = defaults[ch];
    }
  }

  if (hasPosSales && showCheckoutOnCreate) {
    map.pos = "order_created";
  }

  return map;
}

export function resolveStockDeductTiming(moduleSettings, channel = "backend") {
  const sales = mergeSalesSettings(moduleSettings);
  const normalized = normalizeStockDeductOn(sales.stock_deduct_on);
  const key = channel === "backoffice" || channel === "whatsapp" ? "backend" : channel;
  if (normalized[key]) {
    return normalized[key];
  }
  const legacy = moduleSettings?.distribution?.deduct_stock_on;
  return legacy || "order_created";
}

/**
 * Backoffice Create order checkout-on-create. Distribution profiles default to Save order.
 */
export function defaultBackofficeCheckoutOnCreate(deploymentProfile = "wholesale_retail") {
  return String(deploymentProfile ?? "").toLowerCase() !== "distribution";
}

/**
 * External POS (/pos) checkout-on-create.
 * Explicit flag wins; if unset, falls back to the legacy shared `show_checkout_on_create_order`.
 */
export function resolveShowPosCheckoutOnCreate(moduleSettings) {
  const raw = moduleSettings?.sales ?? {};
  if (Object.prototype.hasOwnProperty.call(raw, "show_pos_checkout_on_create")) {
    return Boolean(raw.show_pos_checkout_on_create);
  }
  return raw.show_checkout_on_create_order !== false;
}

export function resolveShowBackofficeCheckoutOnCreate(moduleSettings) {
  const raw = moduleSettings?.sales ?? {};
  if (Object.prototype.hasOwnProperty.call(raw, "show_checkout_on_create_order")) {
    return Boolean(raw.show_checkout_on_create_order);
  }
  return true;
}

/**
 * External POS + Create order cash rounding (Light Stores last-digit rule).
 * Explicit platform flag wins; if unset, classic layout keeps the former always-on behaviour.
 *
 * `/erp/capabilities` resolves the effective flag server-side for orgs on classic POS.
 */
export function resolveEnablePosCashRounding(moduleSettings) {
  const raw = moduleSettings?.sales ?? {};
  if (Object.prototype.hasOwnProperty.call(raw, "enable_pos_cash_rounding")) {
    return Boolean(raw.enable_pos_cash_rounding);
  }
  return String(raw.external_pos_layout ?? "modern").toLowerCase() === "classic";
}

/**
 * Backoffice Create order product search source.
 * - indexeddb: device catalog first (fast); soft stock refresh in background
 * - live: query /products directly for current stock; cart adds still use TemporaryCart
 */
export function resolveBackofficeProductSearchMode(moduleSettings) {
  const raw = String(
    moduleSettings?.sales?.backoffice_product_search_mode ?? "indexeddb",
  ).toLowerCase();
  return raw === "live" ? "live" : "indexeddb";
}

export function getPosSalesConfig(moduleSettings, options = {}) {
  const sales = mergeSalesSettings(moduleSettings);
  const allowShop = Boolean(sales.allow_sell_from_shop);
  const allowStore = Boolean(sales.allow_sell_from_store);
  const retailShopWholesaleStoreStock =
    Boolean(sales.enable_retail_pricing || sales.enable_retail_package_selling) &&
    Boolean(sales.retail_shop_wholesale_store_stock);
  const enableRetailPricing = Boolean(
    sales.enable_retail_pricing || sales.enable_retail_package_selling,
  );
  const standalone = Boolean(options.standalone);
  const showCheckoutOnCreate = standalone
    ? resolveShowPosCheckoutOnCreate(moduleSettings)
    : resolveShowBackofficeCheckoutOnCreate(moduleSettings);
  const modules = options.capabilities?.modules;
  const allowCreditCheckout =
    modules && typeof modules === "object"
      ? Boolean(modules.sales) &&
        showCheckoutOnCreate &&
        (!standalone || Boolean(modules["sales.pos"]))
      : undefined;

  return {
    sales,
    allowShop,
    allowStore,
    allowNegativeStock: Boolean(options.allowNegativeStock),
    canChooseStockSource:
      allowShop && allowStore && !retailShopWholesaleStoreStock,
    defaultSellFromShop: retailShopWholesaleStoreStock
      ? false
      : allowShop || !allowStore,
    stockSourceLabel: retailShopWholesaleStoreStock
      ? "Retail → shop · Wholesale → store"
      : allowShop && !allowStore
        ? "Shop stock"
        : !allowShop && allowStore
          ? "Store stock"
          : null,
    perLineStockRouting: retailShopWholesaleStoreStock,
    showCheckoutOnCreate,
    enableCheckoutCustomerName: Boolean(sales.enable_checkout_customer_name),
    enableCheckoutCustomerPhone:
      Boolean(sales.enable_checkout_customer_name) &&
      Boolean(sales.enable_checkout_customer_phone),
    enablePosAutoContinueAfterPrint: Boolean(sales.enable_pos_auto_continue_after_print),
    retailShopWholesaleStoreStock,
    enableRetailPricing,
    enableRetailPackageSelling: Boolean(sales.enable_retail_package_selling),
    allowDiscounts: Boolean(sales.allow_discounts),
    allowEditLineDiscount:
      resolveAllowEditLineDiscount(sales, { standalone }) ||
      isDiscountApprovalEnabledForChannel(moduleSettings, "backoffice"),
    enableOrderDiscount:
      Boolean(sales.effective_enable_order_discount) ||
      (Boolean(sales.enable_order_discount) &&
        !(
          isDiscountApprovalEnabledForChannel(moduleSettings, "backoffice") &&
          options.canAutoApprove === false
        )),
    enableVouchers: Boolean(sales.enable_vouchers),
    enableRedeemablePoints: Boolean(sales.enable_redeemable_points),
    pointCashValue: Number(sales.point_cash_value ?? 1),
    pointsEarnPerKes: Number(sales.points_earn_per_kes ?? 1000),
    allowEditUnitPrice: resolveAllowEditUnitPrice(sales, {
      standalone,
    }),
    enableBarcodeScanner: Boolean(sales.enable_barcode_scanner),
    addRouteMarkupPrices: Boolean(sales.add_route_markup_prices),
    pricingFormulas: normalizePricingFormulas(sales.pricing_formulas),
    posOrderTypeMode: resolveRouteOrderTypeMode(sales, {
      standalone,
    }),
    requirePosTillFloat: Boolean(sales.require_pos_till_float),
    requireAsMobileTillFloat: Boolean(sales.require_as_mobile_till_float),
    requireBackofficeTillFloat: Boolean(sales.require_backoffice_till_float),
    /** @deprecated Use requirePosTillFloat or requireBackofficeTillFloat for the active workspace. */
    requireTillFloat: Boolean(sales.require_pos_till_float),
    enablePosOrderEdit: isPosOrderEditEnabled(moduleSettings, options.capabilities ?? null),
    /** Hold dialog Amount Paid + restore into matching payment method (platform-controlled). */
    enableHeldOrderAmountPaid: Boolean(sales.enable_held_order_amount_paid),
    /** When false, POS keeps identical SKUs as separate cart lines (receipt still combines). */
    combineIdenticalLines: sales.pos_combine_identical_lines !== false,
    /** When on, new mobile sales for a registered customer append to their open mobile order from today. */
    appendSameDayCustomerOrders: Boolean(sales.append_same_day_customer_orders),
    /** External POS (/pos) only — use with `standalone`. Classic + modern share this flag. */
    enablePosCashRounding: resolveEnablePosCashRounding(moduleSettings),
    /** Backoffice Create order product search: live | indexeddb */
    backofficeProductSearchMode: resolveBackofficeProductSearchMode(moduleSettings),
    blindTillClose: Boolean(sales.blind_till_close),
    receiptCopies: Number(sales.receipt_copies ?? 1),
    showBranchOnReceipt: Boolean(sales.show_branch_on_receipt),
    payment: getCheckoutPaymentConfig(moduleSettings, {
      checkoutContext: "pos",
      capabilities: options.capabilities ?? null,
      allowCreditCheckout,
    }),
  };
}

export function getCheckoutPaymentConfig(moduleSettings, options = {}) {
  const sales = mergeSalesSettings(moduleSettings);
  const modules = options.modules ?? options.capabilities?.modules ?? {};
  const capabilities = options.capabilities ?? null;
  const equityPlatformOn = capabilities?.platform_equity_bank_enabled !== false;
  const hasPosSales = Boolean(modules["sales.pos"]);
  const hasCustomers = Boolean(modules.customers_suppliers);
  const checkoutContext = options.checkoutContext ?? "pos";
  const allowCreditCheckout = options.allowCreditCheckout ?? hasPosSales;
  const useBankSelect = Boolean(sales.enable_bank_select);
  const equityEnabled = equityPlatformOn && Boolean(sales.enable_equity_bank);
  const individualBanks = !useBankSelect && (
    equityEnabled || sales.enable_kcb_bank || sales.enable_other_bank
  );

  const otherBankLabel =
    (sales.other_bank_name && String(sales.other_bank_name).trim()) || "Other bank";

  const bankOptions = [];
  if (useBankSelect) {
    bankOptions.push({ value: "", label: "— Select bank —" });
    if (equityEnabled) bankOptions.push({ value: "EQUITY", label: "Equity Bank" });
    if (sales.enable_kcb_bank) bankOptions.push({ value: "KCB", label: "KCB" });
    if (sales.enable_other_bank) bankOptions.push({ value: "OTHER", label: otherBankLabel });
  }

  return {
    enableCashAmount: sales.enable_cash_amount !== false,
    enableMpesaAmount: Boolean(sales.enable_mpesa_amount),
    enableMpesaCode: Boolean(sales.enable_mpesa_code),
    useBankSelect,
    showBankAmount: useBankSelect && Boolean(sales.enable_bank_amount),
    requireBankRef: useBankSelect && Boolean(sales.enable_bank_amount),
    showEquityBank: !useBankSelect && equityEnabled,
    showKcbBank: !useBankSelect && Boolean(sales.enable_kcb_bank),
    showOtherBank: !useBankSelect && Boolean(sales.enable_other_bank),
    showCheque: Boolean(sales.enable_cheque),
    showChequeNumber: Boolean(sales.enable_cheque_number),
    // Backoffice Collect payment / shop debtors only — direct checkout always uses today.
    enablePaymentDate:
      checkoutContext === "order_payment" && Boolean(sales.enable_payment_date),
    enableCreditPayment:
      checkoutContext === "pos" &&
      allowCreditCheckout &&
      hasCustomers &&
      Boolean(sales.enable_credit_payment),
    // External POS / Create order (checkoutContext "pos"): never allow partial tenders.
    // Credit is only via the credit customer field and is always fully unpaid.
    // Backoffice Collect payment (order_payment): gated by allow_credit_pay_now only.
    allowPartialPayment:
      checkoutContext === "order_payment" &&
      Boolean(modules.sales) &&
      Boolean(sales.allow_credit_pay_now),
    /** Collecting against an existing sale — never accept more than balance due. */
    rejectOverpayment: checkoutContext === "order_payment",
    checkoutContext,
    enableCheckoutCustomerName:
      checkoutContext === "pos" && Boolean(sales.enable_checkout_customer_name),
    enableCheckoutCustomerPhone:
      checkoutContext === "pos" &&
      Boolean(sales.enable_checkout_customer_name) &&
      Boolean(sales.enable_checkout_customer_phone),
    otherBankLabel,
    bankOptions,
    hasBankPayments: useBankSelect
      ? sales.enable_bank_amount && bankOptions.length > 1
      : individualBanks,
  };
}

export function posChannelFromStockSource(sellFromShop, config) {
  if (config.perLineStockRouting || config.retailShopWholesaleStoreStock) {
    return "pos";
  }
  if (config.allowShop && !config.allowStore) return "pos";
  if (!config.allowShop && config.allowStore) return "backend";
  return sellFromShop ? "pos" : "backend";
}

/**
 * TemporaryCart channel for the active workspace.
 * External POS always uses `pos` so sticky carts never share with backoffice Create order
 * (keyed by user+channel). Stock source stays on sellFromShop / line routing — not channel.
 * Backoffice create order always uses `backend`.
 */
export function salesCartChannelForWorkspace({ standalone, sellFromShop: _sellFromShop, config: _config }) {
  if (!standalone) return "backend";
  return "pos";
}
