import { formatNavLabel } from "@/lib/nav-label-format";

/** @typedef {string} NavIconKey */

/** Exact href → icon (most specific wins). */
/** @type {Record<string, NavIconKey>} */
export const NAV_HREF_ICONS = {
  // Platform
  "/platform": "platform",
  "/platform/ai-training": "star",
  "/platform/ai-usage": "chart",
  "/platform/whatsapp": "chat",
  "/platform/invoices": "receipt",
  "/platform/invoice-templates": "package",
  "/platform/plans": "package",
  "/platform/billing": "wallet",
  "/billing": "wallet",
  "/platform/self-serve-plans": "package",
  "/platform/subscriptions": "clock",
  "/platform/licence-payments": "receipt",
  "/platform/contracts": "file",
  "/platform/email": "chat",
  "/platform/mailbox": "chat",
  "/platform/settings": "chat",
  "/platform/active-users": "users",
  "/platform/speed": "chart",
  "/platform/system-issues": "alert",
  "/platform/database-backups": "database",
  "/platform/data-retention": "database",
  "/platform/health": "alert",
  "/platform/whats-new": "star",
  "/platform/organizations": "building",
  "/platform/organizations/new": "plus",
  "/platform/setup-types": "package",
  "/platform/admins": "users",

  // Dashboards
  "/dashboard": "dashboard",
  "/sales": "chart",
  "/inventory": "inventory",
  "/accounting": "accounting",
  "/hr": "dashboard",
  "/fulfillment": "logistics",

  // Products
  "/products": "box",
  "/products/deleted": "archive",
  "/categories": "folder",
  "/uoms": "measure",
  "/product-sizes": "measure",
  "/retail-package-settings": "package",

  // POS
  "/sales/pos": "sales",
  "/sales/end-of-day": "clock",
  "/sales/till-management": "wallet",
  "/sales/payments-breakdown": "wallet",
  "/hospitality/payments-breakdown": "wallet",
  "/hospitality/end-of-day": "clock",
  "/admin/till-printing": "receipt",
  "/admin/kra-settings": "receipt",
  "/admin/mpesa-settings": "wallet",
  "/admin/mpesa-paybills": "wallet",
  "/admin/equity-accounts": "wallet",
  "/centrix-payments/settings": "settings",
  "/centrix-payments/settings/mpesa": "wallet",
  "/centrix-payments/settings/paybills": "wallet",
  "/centrix-payments/settings/equity": "wallet",
  "/accounting/equity-reconciliation": "link",

  // Pricing & tax
  "/vats": "percent",
  "/price-history": "trend",

  // Sales & orders
  "/sales/orders": "list",
  "/sales/orders/queues/whatsapp": "chat",
  "/sales/whatsapp": "chat",
  "/hospitality/orders": "list",
  "/hospitality/orders/hotel": "building",
  "/hospitality/orders/bar": "sales",
  "/hotel-bar-pos": "sales",

  // Field sales
  "/sales/orders/queues/mobile": "mobile",
  "/sales/loading-sheets": "clipboard",
  "/sales/picking-lists": "clipboard",
  "/sales/trip-charts": "logistics",
  "/notifications": "bell",
  "/sales/field-attendance": "map",

  // After sales
  "/sales/returns": "return",
  "/sales/reservations": "calendar",

  // Promotions
  "/sales/vouchers": "tag",
  "/sales/loyalty-cards": "star",

  // Customers
  "/customers": "hr",
  "/customers/shop-debtors": "wallet",
  "/sales/shop-debtors/unpaid": "wallet",
  "/sales/shop-debtors/partial": "wallet",
  "/sales/shop-debtors/paid": "wallet",
  "/reports/customer-statement": "users",

  // Inventory
  "/inventory/stock-take": "check",
  "/inventory/transactions": "list",
  "/inventory/stock": "inventory",
  "/reports/items-currently-in-stock": "inventory",

  // Stock movements
  "/inventory/transfers": "swap",
  "/inventory/transfers/new": "plus",
  "/inventory/receipts": "package",
  "/inventory/expiring": "alert",
  "/inventory/adjustments": "edit",
  "/inventory/damages": "alert",

  // Suppliers
  "/suppliers": "purchases",
  "/lpo": "file",
  "/suppliers/invoices": "receipt",
  "/suppliers/payments": "wallet",
  "/suppliers/returns": "return",
  "/reports/supplier-statement": "receipt",

  // Accounting
  "/accounting/customer-invoices": "receipt",
  "/accounting/accounts-receivable": "trend",
  "/accounting/accounts-payable": "wallet",
  "/accounting/chart-of-accounts": "layers",
  "/accounting/journal-entries": "book",
  "/accounting/general-ledger": "accounting",
  "/accounting/bank-register": "wallet",
  "/accounting/bank-reconciliation": "link",
  "/expenses": "tag",

  // Investors
  "/investors": "users",
  "/investors/reports": "chart",
  "/accounting/trial-balance": "measure",
  "/accounting/balance-sheet": "box",
  "/accounting/profit-loss": "chart",
  "/accounting/cash-flow": "swap",
  "/accounting/fiscal-periods": "calendar",
  "/accounting/account-mappings": "link",
  "/accounting/export-queue": "package",
  "/accounting/settings": "settings",

  // HR
  "/hr/employees": "users",
  "/hr/departments": "folder",
  "/hr/positions": "list",
  "/hr/attendance": "clock",
  "/hr/attendance/history": "clipboard",
  "/hr/missed-punches": "alert",
  "/hr/duplicate-punches": "layers",
  "/hr/absents": "alert",
  "/hr/lateness": "clock",
  "/hr/field-attendance": "map",
  "/hr/leave": "calendar",
  "/hr/shifts": "clipboard",
  "/hr/pending-overtime": "trend",
  "/hr/overtime": "trend",
  "/hr/payroll": "receipt",
  "/hr/allowances": "plus",
  "/hr/deductions": "percent",
  "/hr/cash-advances": "wallet",
  "/hr/kpis": "star",

  // Fulfillment
  "/fulfillment/dispatch": "truck",
  "/fulfillment/trips": "logistics",
  "/fulfillment/loading-lists": "logistics",
  "/fulfillment/pod-records": "check",
  "/fulfillment/drivers": "users",
  "/fulfillment/vehicles": "inventory",
  "/fulfillment/routes": "map",
  "/fulfillment/schedules": "calendar",

  // Reports hub
  "/reports": "reports",
  "/reports/builder": "plus",
  "/reports/subledger-reconciliation": "link",
  "/reports/daily-sales": "chart",
  "/reports/sales-by-product": "box",
  "/reports/sales-by-supplier": "truck",
  "/reports/sales-by-customer": "hr",
  "/reports/till-sessions": "wallet",
  "/reports/stock-on-hand": "inventory",
  "/reports/stock-movement": "swap",
  "/reports/purchases-by-supplier": "file",
  "/reports/profit-loss": "trend",
  "/reports/profit-loss-by-product": "trend",
  "/reports/top-debtors": "alert",
  "/reports/expenses": "receipt",
  "/reports/vat-collected": "percent",
  "/reports/invoice-payments": "tag",
  "/reports/ar-aging": "calendar",
  "/reports/kra-receipts": "book",
  "/reports/kra-invoices": "receipt",
  "/reports/kra-compliance-summary": "shield",
  "/reports/kra-unfiscalized-sales": "alert",
  "/reports/leave-balance": "clipboard",
  "/reports/attendance-register": "clipboard",
  "/reports/lateness-list": "alert",
  "/reports/payroll-summary": "receipt",
  "/reports/statutory-deductions": "percent",
  "/reports/bank-transfer": "wallet",
  "/reports/nssf-remittance": "percent",
  "/reports/other-deductions": "receipt",
  "/reports/cash-advances": "wallet",
  "/reports/staff-turnover": "swap",
  "/reports/headcount": "hr",
  "/reports/contract-expiry": "alert",
  "/reports/hr-dashboard-kpi": "dashboard",

  // Administration
  "/spa": "dashboard",
  "/spa/appointments": "calendar",
  "/spa/pos": "sales",
  "/spa/clients": "users",
  "/spa/services": "tag",
  "/spa/staff": "hr",
  "/spa/inventory": "inventory",
  "/spa/expenses": "wallet",
  "/spa/suppliers": "truck",
  "/spa/reports": "reports",
  "/admin/spa-settings": "settings",
  "/admin/driving-settings": "settings",

  // Driving school
  "/driving-school": "dashboard",
  "/driving-school/schedule": "calendar",
  "/driving-school/schedule/new": "plus",
  "/driving-school/students": "graduation",
  "/driving-school/courses": "book",
  "/driving-school/attendance": "check",
  "/driving-school/attendance/history": "clipboard",
  "/driving-school/assessments": "clipboard",
  "/driving-school/instructors": "hr",
  "/driving-school/vehicles": "car",
  "/driving-school/staff": "idcard",
  "/driving-school/payments": "wallet",
  "/driving-school/expenses": "tag",
  "/driving-school/reports": "reports",
  "/driving-school/notifications": "chat",
  "/driving-school/branches": "map",
  "/driving-school/users": "users",
  "/driving-school/roles": "shield",
  "/driving-school/settings": "settings",
  "/admin": "dashboard",
  "/admin/company": "building",
  "/admin/license": "shield",
  "/admin/branches": "map",
  "/admin/attendance-clock": "clock",
  "/admin/users": "users",
  "/admin/roles": "shield",
  "/admin/audit": "book",
  "/admin/payment-methods": "wallet",
  "/admin/kra-responses": "file",
  "/admin/settings": "settings",
  "/admin/themes": "palette",
};

/** Order workflow queue slugs → icon. */
/** @type {Record<string, NavIconKey>} */
export const ORDER_QUEUE_ICONS = {
  all: "list",
  booked: "calendar",
  pending: "clock",
  unpaid: "alert",
  pending_payment: "percent",
  paid: "wallet",
  processed: "package",
  delivered: "logistics",
  completed: "check",
  draft: "file",
  held: "clipboard",
  cancelled: "return",
  mobile: "mobile",
};

/**
 * @param {string} href
 * @returns {NavIconKey | undefined}
 */
export function resolveNavHrefIcon(href) {
  if (!href) return undefined;

  if (NAV_HREF_ICONS[href]) {
    return NAV_HREF_ICONS[href];
  }

  const queueMatch = href.match(/^\/sales\/orders\/queues\/([^/]+)$/);
  if (queueMatch) {
    return ORDER_QUEUE_ICONS[queueMatch[1]] ?? "receipt";
  }

  const reportMatch = href.match(/^\/reports\/([^/]+)$/);
  if (reportMatch) {
    return "reports";
  }

  if (href.startsWith("/reports/custom/")) {
    return "file";
  }

  return undefined;
}

/**
 * @param {{ href?: string, icon?: string }} item
 * @returns {typeof item & { icon?: string }}
 */
export function withNavItemIcon(item) {
  if (!item?.href) return item;
  const next = {
    ...item,
    label: item.label ? formatNavLabel(item.label) : item.label,
    group: item.group ? formatNavLabel(item.group) : item.group,
  };
  if (next.icon) return next;
  const icon = resolveNavHrefIcon(next.href);
  return icon ? { ...next, icon } : next;
}

/**
 * @param {import("@/lib/nav-config").NavSection[]} sections
 */
export function withNavItemIcons(sections) {
  return sections.map((section) => ({
    ...section,
    label: section.label ? formatNavLabel(section.label) : section.label,
    items: section.items.map((item) => withNavItemIcon(item)),
  }));
}
