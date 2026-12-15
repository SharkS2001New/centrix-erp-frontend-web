/** Reports with no date range UI or params. */
import { INVENTORY_TRANSACTION_TYPE_LABELS } from "@/lib/user-facing-labels";
import { resolveSalesChannelsFromCapabilities } from "@/lib/sales-channels";
import { getReportsDefaultDateRangeDays } from "@/lib/sales-settings";

export const REPORTS_WITHOUT_DATE_FILTER = new Set([
  "price-list",
  "low-stock",
  "sales-rep-stock-balances",
  "headcount",
  "items-currently-in-stock",
  "staff-turnover",
  "leave-balance",
  "hr-dashboard-kpi",
]);

/**
 * Rare per-report overrides as **offset days** for `defaultReportDateRange`
 * (0 = today only, 6 = last 7 inclusive days).
 *
 * Almost every report should follow org/platform
 * `sales.reports_default_date_range_days` (daily vs monthly, etc.).
 * Only list keys here when the product requires a fixed analytical window —
 * not for speed (use Filter/Apply + page-size gates instead).
 */
export const REPORT_DEFAULT_DATE_RANGE_DAYS = {
  // Aging-style views: a short rolling window is part of the report meaning.
  "ar-aging": 6,
};

/** Send from_date/to_date but omit date_column (backend applies custom date logic). */
export const REPORTS_DATE_WITHOUT_COLUMN = new Set([
  "sales-by-customer",
  "stock-chain",
  "top-debtors",
  "accounts-receivable",
  "profit-loss-by-product",
]);

/** AR / payment reports are org-scoped; branch filter applies via invoice branch. */
export const REPORTS_WITHOUT_BRANCH_FILTER = new Set([
  "top-debtors",
  "open-lpo",
  "purchases-by-supplier",
]);

/** Generic report tables without a page totals footer row. */
export const REPORTS_WITHOUT_TABLE_FOOTER = new Set(["mobile-route-sales"]);

export const SALES_CHANNEL_OPTIONS = [
  { value: "", label: "All channels" },
  { value: "pos", label: "POS" },
  { value: "mobile", label: "Mobile / route" },
  { value: "backend", label: "Backoffice" },
];

export function salesChannelOptionsForCapabilities(capabilities) {
  const allowed = new Set(resolveSalesChannelsFromCapabilities(capabilities));

  return SALES_CHANNEL_OPTIONS.filter((option) => option.value === "" || allowed.has(option.value));
}

export const PAYMENT_STATUS_OPTIONS = [
  { value: "", label: "All payment statuses" },
  { value: "paid", label: "Paid" },
  { value: "partial", label: "Partially paid" },
  { value: "unpaid", label: "Unpaid" },
];

export const ORDER_STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "pending", label: "Pending" },
  { value: "confirmed", label: "Confirmed" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

export const ATTENDANCE_STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "half_day", label: "Half day" },
  { value: "absent", label: "Absent" },
  { value: "leave", label: "Leave" },
  { value: "holiday", label: "Holiday / off" },
];

export const CASH_ADVANCE_STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "pending", label: "Pending approval" },
  { value: "open", label: "Open" },
  { value: "repaid", label: "Repaid" },
  { value: "cancelled", label: "Cancelled" },
];

export const KRA_STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "success", label: "Success" },
  { value: "failed", label: "Failed" },
  { value: "pending", label: "Pending" },
];

export const KRA_DOCUMENT_TYPE_OPTIONS = [
  { value: "", label: "All document types" },
  { value: "sale", label: "Invoice sale" },
  { value: "credit_note", label: "Credit note" },
];

/** KRA eTIMS refund reason codes (rfdRsnCd). */
export const KRA_REFUND_REASON_OPTIONS = [
  { value: "06", label: "Refund" },
  { value: "01", label: "Missing Quantity" },
  { value: "02", label: "Missing Data" },
  { value: "03", label: "Damaged / Wasted" },
  { value: "04", label: "Raw Material" },
  { value: "05", label: "Shortage" },
];

export const LATENESS_WAIVER_OPTIONS = [
  { value: "", label: "All (waived & open)" },
  { value: "false", label: "Not waived" },
  { value: "true", label: "Waived" },
];

export const STOCK_LOCATION_FILTER_OPTIONS = [
  { value: "", label: "All locations" },
  { value: "shop", label: "Shop" },
  { value: "store", label: "Store / warehouse" },
];

export const INVENTORY_LOCATION_OPTIONS = [
  { value: "", label: "Any stock location" },
  { value: "shop", label: "Shop only" },
  { value: "store", label: "Store only" },
];

export const INVENTORY_TXN_TYPE_OPTIONS = [
  { value: "", label: "All types" },
  ...Object.entries(INVENTORY_TRANSACTION_TYPE_LABELS).map(([value, label]) => ({ value, label })),
];

export function inventoryTransactionTypeOptionsForCapabilities(capabilities) {
  if (capabilities?.modules?.["sales.pos"]) {
    return INVENTORY_TXN_TYPE_OPTIONS;
  }
  return INVENTORY_TXN_TYPE_OPTIONS.filter(
    (option) => option.value === "" || option.value !== "POS_SALE",
  );
}

export const REPORT_DATE_COLUMNS = {
  "sales-by-product": "sale_date",
  "sales-by-supplier": "sale_date",
  "sales-by-user": "sale_date",
  "sales-by-channel": "sale_date",
  "daily-sales": "sale_day",
  "mobile-route-sales": "loading_date",
  "dispatch-trips": "scheduled_date",
  "vehicle-trip-loads": "scheduled_date",
  "driver-trip-loads": "scheduled_date",
  "trip-cash-settlement": "scheduled_date",
  "pod-compliance": "capture_date",
  "driver-deliveries": "delivery_date",
  "sales-pipeline": "order_date",
  "vat-collected": "sale_date",
  "category-sales": "sale_date",
  "discount-summary": "sale_date",
  "payment-collection": "payment_date",
  "credit-outstanding": "sale_date",
  "stock-movement": "created_at",
  "stock-transfers": "transfer_date",
  "sales-rep-stock-movements": "created_at",
  "branch-stock-transfers": "transfer_date",
  returns: "return_date",
  "purchases-by-supplier": "order_date",
  "open-lpo": "order_date",
  expenses: "expense_date",
  "journal-register": "entry_date",
  "general-ledger": "entry_date",
  "trial-balance": "entry_date",
  "balance-sheet": "entry_date",
  "profit-loss-gl": "entry_date",
  "cash-flow": "entry_date",
  "invoice-payments": "date_paid",
  "ar-aging": "invoice_date",
  "kra-receipts": "receipt_date",
  "kra-invoices": "sale_date",
  "kra-compliance-summary": "receipt_date",
  "kra-unfiscalized-sales": "sale_date",
  "till-sessions": "session_date",
  "audit-trail": "created_at",
  "statutory-deductions": "run_date",
  "bank-transfer": "run_date",
  "nssf-remittance": "run_date",
  "other-deductions": "run_date",
  "cash-advances": "advance_date",
  "payroll-summary": "run_date",
  headcount: "hire_date",
  "contract-expiry": "contract_end_date",
  "attendance-register": "attendance_date",
  "lateness-list": "attendance_date",
  "stock-receipts": "receipt_date",
  damages: "damage_date",
};

/**
 * Extra query-string filters per report (API param name = id unless param set).
 * @type {Record<string, Array<{ id: string, param?: string, label: string, type: string, optionsKey?: string, placeholder?: string }>>}
 */
export const REPORT_EXTRA_FILTERS = {
  "sales-by-product": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "sub_category_id", label: "Subcategory", type: "select", optionsKey: "subcategories" },
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
  "profit-loss-by-product": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
  "sales-by-supplier": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "q", label: "Search", type: "text", placeholder: "Supplier or product name…" },
  ],
  "sales-by-user": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "cashier_id", label: "User", type: "select", optionsKey: "cashiers" },
  ],
  "sales-by-channel": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "payment_status", label: "Payment", type: "select", optionsKey: "paymentStatuses" },
  ],
  "sales-by-customer": [
    { id: "route_name", label: "Route", type: "select", optionsKey: "routes" },
    { id: "q", label: "Search", type: "text", placeholder: "Customer name or phone…" },
  ],
  "daily-sales": [{ id: "channel", label: "Channel", type: "select", optionsKey: "channels" }],
  "hospitality-fnb-checks": [
    { id: "cashier_id", label: "User", type: "select", optionsKey: "cashiers" },
  ],
  "hospitality-fnb-by-outlet": [
    { id: "cashier_id", label: "User", type: "select", optionsKey: "cashiers" },
  ],
  "hospitality-fnb-by-hour": [
    { id: "cashier_id", label: "User", type: "select", optionsKey: "cashiers" },
  ],
  "hospitality-fnb-by-category": [
    { id: "cashier_id", label: "User", type: "select", optionsKey: "cashiers" },
  ],
  "hospitality-open-checks": [
    { id: "cashier_id", label: "User", type: "select", optionsKey: "cashiers" },
  ],
  "hospitality-voids": [
    { id: "cashier_id", label: "User", type: "select", optionsKey: "cashiers" },
  ],
  "attendance-register": [
    { id: "status", label: "Status", type: "select", optionsKey: "attendanceStatuses" },
  ],
  "cash-advances": [
    { id: "status", label: "Status", type: "select", optionsKey: "cashAdvanceStatuses" },
  ],
  "lateness-list": [
    {
      id: "lateness_waived",
      label: "Waiver",
      type: "select",
      optionsKey: "latenessWaiverStatuses",
    },
  ],
  "category-sales": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "sub_category_id", label: "Subcategory", type: "select", optionsKey: "subcategories" },
  ],
  "vat-collected": [{ id: "channel", label: "Channel", type: "select", optionsKey: "channels" }],
  "kra-receipts": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "status", label: "Status", type: "select", optionsKey: "kraStatuses" },
    { id: "document_type", label: "Type", type: "select", optionsKey: "kraDocumentTypes" },
    {
      id: "q",
      label: "Search",
      type: "text",
      placeholder: "Order #, CU #, customer, or amount…",
    },
  ],
  "kra-invoices": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "status", label: "Status", type: "select", optionsKey: "kraStatuses" },
    { id: "document_type", label: "Type", type: "select", optionsKey: "kraDocumentTypes" },
    {
      id: "q",
      label: "Search",
      type: "text",
      placeholder: "Order #, CU #, customer, or amount…",
    },
  ],
  "kra-compliance-summary": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
  ],
  "kra-unfiscalized-sales": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "q", label: "Search", type: "text", placeholder: "Order #…" },
  ],
  "discount-summary": [{ id: "channel", label: "Channel", type: "select", optionsKey: "channels" }],
  "payment-collection": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "method_code", label: "Payment method", type: "select", optionsKey: "paymentMethods" },
  ],
  "credit-outstanding": [
    { id: "payment_status", label: "Payment", type: "select", optionsKey: "paymentStatuses" },
  ],
  "top-debtors": [
    { id: "q", label: "Search", type: "text", placeholder: "Customer name, number, or phone…" },
  ],
  "invoice-payments": [
    { id: "q", label: "Search", type: "text", placeholder: "Customer, invoice #, or reference…" },
  ],
  "sales-pipeline": [
    { id: "channel", label: "Channel", type: "select", optionsKey: "channels" },
    { id: "status", label: "Order status", type: "select", optionsKey: "orderStatuses" },
    { id: "payment_status", label: "Payment", type: "select", optionsKey: "paymentStatuses" },
  ],
  "low-stock": [
    { id: "sub_category_id", label: "Subcategory", type: "select", optionsKey: "subcategories" },
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
  "stock-movement": [
    { id: "transaction_type", label: "Type", type: "select", optionsKey: "transactionTypes" },
    { id: "stock_location", label: "Location", type: "select", optionsKey: "stockLocations" },
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
  "stock-transfers": [
    { id: "from_location", label: "From", type: "select", optionsKey: "stockLocations" },
    { id: "to_location", label: "To", type: "select", optionsKey: "stockLocations" },
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
  "sales-rep-stock-movements": [
    { id: "q", label: "Search", type: "text", placeholder: "IMEI, product, or sales rep…" },
  ],
  "sales-rep-stock-balances": [
    { id: "stock_location", label: "Location", type: "select", optionsKey: "stockLocations" },
    { id: "q", label: "Search", type: "text", placeholder: "Sales rep, product, or allocated IMEI…" },
  ],
  "stock-receipts": [
    { id: "product_code", label: "Product", type: "select", optionsKey: "products" },
    { id: "stock_location", label: "Location", type: "select", optionsKey: "stockLocations" },
    { id: "q", label: "Search batch / invoice", type: "text", placeholder: "Batch, invoice, or SKU…" },
  ],
  "stock-valuation": [
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
  "stock-reservations": [
    { id: "stock_location", label: "Location", type: "select", optionsKey: "stockLocations" },
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
  returns: [
    { id: "return_type", label: "Return type", type: "text", placeholder: "e.g. customer" },
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
  damages: [
    { id: "product_code", label: "Product", type: "select", optionsKey: "products" },
  ],
  "branch-stock-transfers": [
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
  "stock-chain": [
    { id: "q", label: "Search", type: "text", placeholder: "Product name or code…" },
  ],
};

export function reportShowsDateRange(reportKey) {
  return !REPORTS_WITHOUT_DATE_FILTER.has(reportKey);
}

export function reportDefaultDateRangeDays(reportKey, moduleSettings = null) {
  if (Object.prototype.hasOwnProperty.call(REPORT_DEFAULT_DATE_RANGE_DAYS, reportKey)) {
    return REPORT_DEFAULT_DATE_RANGE_DAYS[reportKey];
  }
  // Org setting is inclusive calendar days; report helper uses offset from today.
  const inclusive = getReportsDefaultDateRangeDays(moduleSettings);
  return Math.max(0, inclusive - 1);
}

export function reportDateColumn(reportKey) {
  return REPORT_DATE_COLUMNS[reportKey] ?? "sale_date";
}

export function reportSendsDateColumn(reportKey) {
  return reportShowsDateRange(reportKey) && !REPORTS_DATE_WITHOUT_COLUMN.has(reportKey);
}

export function reportHidesBranchFilter(reportKey) {
  return REPORTS_WITHOUT_BRANCH_FILTER.has(reportKey);
}

export function reportShowsTableFooter(reportKey) {
  return !REPORTS_WITHOUT_TABLE_FOOTER.has(reportKey);
}

/**
 * Default checkbox values from report definition.
 * @param {string} _reportKey
 * @param {Array<{ id: string, type?: string, default?: boolean }>} [extraFilterDefs]
 */
export function defaultReportExtraFilterValues(_reportKey, extraFilterDefs = []) {
  /** @type {Record<string, boolean>} */
  const values = {};
  for (const filter of extraFilterDefs) {
    if (filter.type === "checkbox") {
      values[filter.id] = filter.default !== false;
    }
  }
  return values;
}

/** @param {string} reportKey @param {Record<string, string>} values */
export function buildReportQueryParams(
  reportKey,
  { fromDate, toDate, branchId, extraValues = {} },
) {
  /** @type {Record<string, string | number>} */
  const searchParams = {};

  if (reportShowsDateRange(reportKey)) {
    if (reportSendsDateColumn(reportKey)) {
      searchParams.date_column = reportDateColumn(reportKey);
    }
    const clamped = clampReportDateRange(fromDate, toDate, 90);
    if (clamped.fromDate) searchParams.from_date = clamped.fromDate;
    if (clamped.toDate) searchParams.to_date = clamped.toDate;
  }

  if (branchId && !reportHidesBranchFilter(reportKey)) {
    searchParams.branch_id = branchId;
  }

  for (const filter of REPORT_EXTRA_FILTERS[reportKey] ?? []) {
    const param = filter.param ?? filter.id;
    const value = extraValues[filter.id];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      searchParams[param] = value;
    }
  }

  return searchParams;
}

/** Keep report From/To inside a hot window (default max 90 inclusive days). */
export function clampReportDateRange(fromDate, toDate, maxDays = 90) {
  if (!fromDate && !toDate) {
    return { fromDate: fromDate || null, toDate: toDate || null };
  }

  const parseCalendarDate = (value) => {
    if (!value) return null;
    const raw = String(value).trim();
    const datePart = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(raw);
    if (datePart) {
      const year = Number(datePart[1]);
      const month = Number(datePart[2]);
      const day = Number(datePart[3]);
      const date = new Date(Date.UTC(year, month - 1, day));
      if (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
      ) {
        return date;
      }
      return null;
    }

    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return null;
    return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  };

  const now = new Date();
  const to = toDate
    ? parseCalendarDate(toDate)
    : new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  let from = fromDate ? parseCalendarDate(fromDate) : to && new Date(to);
  if (!to || !from) {
    return { fromDate: fromDate || null, toDate: toDate || null };
  }
  if (from > to) {
    const tmp = from;
    from = to;
    // swap
    const swappedTo = tmp;
    const spanMs = swappedTo - from;
    const spanDays = Math.floor(spanMs / 86400000) + 1;
    if (spanDays > maxDays) {
      from = new Date(swappedTo);
      from.setUTCDate(from.getUTCDate() - (maxDays - 1));
    }
    return {
      fromDate: from.toISOString().slice(0, 10),
      toDate: swappedTo.toISOString().slice(0, 10),
    };
  }
  const spanDays = Math.floor((to - from) / 86400000) + 1;
  if (spanDays > maxDays) {
    from = new Date(to);
    from.setUTCDate(from.getUTCDate() - (maxDays - 1));
  }
  return {
    fromDate: from.toISOString().slice(0, 10),
    toDate: to.toISOString().slice(0, 10),
  };
}
