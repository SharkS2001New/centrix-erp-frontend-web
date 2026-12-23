import { buildCatalogReportNavItems } from "@/lib/reports/report-nav";
import { ITEMS_CURRENTLY_IN_STOCK_LABEL } from "@/lib/inventory-routes";
import { canViewReport, ORDER_QUEUE_VIEW_PERMISSIONS, P } from "@/lib/permission-codes";
import { hasOperationalModule, shouldHideOrgAdminFromPlatformSuperAdmin } from "@/lib/admin-scope";
import { anyReportsModuleEnabled, isModuleEnabledForNav } from "@/lib/module-registry";
import {
  mergeSalesSettings,
  shouldShowMobileLoadingSheets,
  shouldShowMobileFieldAttendance,
  shouldShowMobilePickingLists,
  shouldShowMobileTripCharts,
  shouldShowMobileFleetNav,
  isOrgMobileSalesEnabled,
  isServiceSalesEnabled,
  isCasualEarningsEnabled,
  isVouchersEnabled,
  isRedeemablePointsEnabled,
  isVatEnabled,
  shouldShowLoadingListNav,
} from "@/lib/sales-settings";
import { isMultiBranchCatalog } from "@/lib/catalog-scope";
import { isStyleSizeCatalogue } from "@/lib/catalog-mode";
import { isSerializedInventoryEnabled } from "@/lib/inventory-settings";
import { userHasMobileChannel } from "@/lib/mobile-order-scope";
import {
  isEquityPaybillReconciliationEnabled,
  isKraDeviceConfigured,
  isMpesaC2bReconciliationEnabled,
} from "@/lib/finance-settings";
import { isCashAdvanceDeductionsEnabled } from "@/lib/hr-settings";
import {
  isTillOperationsEnabled,
  isReportNavEnabled,
  isSidebarFeatureEnabled,
} from "@/lib/nav-feature-gates";
import {
  isPlatformWhatsappEnabled,
  isPlatformKraIntegrationEnabled,
  isPlatformMpesaStkEnabled,
  isPlatformEquityBankEnabled,
  isPlatformInvestorsEnabled,
  isCentrixPaymentsEnabled,
} from "@/lib/platform-org-features";
import { withNavItemIcons } from "@/lib/nav-item-icons";
import { formatNavLabel } from "@/lib/nav-label-format";
import { hasPlatformAreaPermission, platformNavItems } from "@/lib/platform-nav";
import { isHospitalityServiceEnabled } from "@/lib/hospitality-services";
import { isDrivingFeatureEnabled, isDrivingIndustry, isHospitalityIndustry, isSpaFeatureEnabled, isSpaIndustry } from "@/lib/org-settings-tabs";
import { isRouteOnlyCustomers } from "@/lib/distribution-settings";
import { shouldShowShopDebtors } from "@/lib/nav-feature-gates";

function isReceiveBatchTrackingEnabled(capabilities) {
  return Boolean(capabilities?.module_settings?.inventory?.enable_receive_batch_tracking);
}

function buildReportNavItems() {
  return [
    {
      href: "/reports",
      label: "Report overview",
      icon: "reports",
      module: null,
      permission: P.reports.hub.view,
      exact: true,
      requireAnyReportsModule: true,
    },
    {
      href: "/reports/builder",
      label: "Report builder",
      icon: "plus",
      module: null,
      permission: P.reports.builder.view,
      requireAnyReportsModule: true,
    },
    ...buildCatalogReportNavItems(),
  ];
}

/** @typedef {{ href: string, label: string, icon?: string, module?: string | null, moduleAny?: string[], permission?: string, permissionAny?: string[], exact?: boolean, excludePaths?: string[], ordersNav?: boolean, mobileOrdersNav?: boolean, requireTillFloat?: boolean, requireTillOperations?: boolean, requireIntermediaryStock?: boolean, requireIntermediaryManagement?: boolean, requireRetailPricing?: boolean, requireRetailPackageSelling?: boolean, requireAdmin?: boolean, requireOperationalModule?: boolean, superAdminOnly?: boolean, orgAdminOnly?: boolean, requireNativeAccounting?: boolean, requireExternalAccounting?: boolean, requireHrCashAdvances?: boolean, requireHrPayroll?: boolean, requireSalesVouchers?: boolean, requireRedeemablePoints?: boolean, requireKraDevice?: boolean, requirePlatformKra?: boolean, requirePlatformMpesa?: boolean, requirePlatformInvestors?: boolean, requireShopDebtors?: boolean, hideWhenRouteOnlyCustomers?: boolean, hideWhenCentrixPayments?: boolean, group?: string, reportKey?: string, requireLoadingListNav?: boolean, requireMobilePickingListNav?: boolean, requireMobileTripChartNav?: boolean, requireMobileFleetNav?: boolean, requireServiceSales?: boolean, requireCasualEarnings?: boolean, requireHospitalityService?: string }} NavItem */

/** @typedef {{ id: string, label?: string, icon?: string, module?: string | null, collapsible?: boolean, superAdminOnly?: boolean, variant?: "link", requireUserMobileChannel?: boolean, requireOrgMobileSales?: boolean, requireHospitalityIndustry?: boolean, items: NavItem[] }} NavSection */

/** @type {NavSection[]} */
const NAV_SECTION_DEFINITIONS = [
  {
    id: "platform",
    label: "Platform",
    icon: "🌐",
    superAdminOnly: true,
    collapsible: true,
    items: platformNavItems(),
  },
  {
    id: "dashboard",
    label: "Dashboard",
    icon: "📊",
    collapsible: true,
    items: [
      {
        href: "/dashboard",
        label: "Business summary",
        module: null,
        permission: P.dashboard.overview.view,
        exact: true,
      },
      {
        href: "/sales",
        label: "Sales analytics",
        module: "sales.dashboard",
        permission: P.dashboard.sales.view,
        exact: true,
      },
      {
        href: "/inventory",
        label: "Inventory analytics",
        module: "inventory.dashboard",
        permission: P.dashboard.inventory.view,
        exact: true,
      },
      {
        href: "/fulfillment",
        label: "Distribution overview",
        module: "distribution.dashboard",
        permission: P.fulfillment.overview.view,
        group: "Analytics",
        exact: true,
      },
    ],
  },
  {
    id: "products",
    label: "Products",
    icon: "📋",
    collapsible: true,
    items: [
      {
        href: "/products",
        label: "Products catalogue",
        module: null,
        permission: P.catalogue.products.view,
        excludePaths: ["/products/deleted"],
      },
      {
        href: "/products/deleted",
        label: "Deleted products",
        module: null,
        permission: P.catalogue.products.view,
      },
      {
        href: "/categories",
        label: "Categories",
        module: null,
        permission: P.catalogue.categories.view,
      },
      {
        href: "/uoms",
        label: "Units of measure",
        module: null,
        permission: P.catalogue.uoms.view,
      },
      {
        href: "/product-sizes",
        label: "Add Product Sizes",
        module: null,
        permission: P.catalogue.products.view,
        requireStyleSizeCatalogue: true,
      },
      {
        href: "/retail-package-settings",
        label: "Retail packages",
        module: null,
        permission: P.catalogue.retail_packages.view,
        requireRetailPackageSelling: true,
      },
    ],
  },
  {
    id: "pos",
    label: "Sales operations",
    icon: "💳",
    collapsible: true,
    items: [
      {
        href: "/sales/end-of-day",
        label: "End of day report",
        moduleAny: ["sales.pos", "sales.backend"],
        requireTillOperations: true,
        permissionAny: [
          P.pos.end_of_day.view,
          P.reports.hub.view,
          P.sales.orders.create,
        ],
      },
      {
        href: "/sales/till-management",
        label: "Sales session management",
        moduleAny: [
          "sales.pos",
          "sales.backend",
          "sales.mobile",
          "hospitality.bar_pos",
          "hospitality.backend",
        ],
        permission: P.pos.till_management.view,
        requireTillFloat: true,
      },
      {
        href: "/sales/payments-breakdown",
        label: "Payments breakdown",
        moduleAny: ["sales.pos", "sales.backend"],
        requireTillOperations: true,
        permissionAny: [
          P.pos.payments_breakdown.view,
          P.pos.end_of_day.view,
          P.pos.till_management.view,
          P.sales.orders.create,
        ],
      },
    ],
  },
  {
    id: "pricing_tax",
    label: "Pricing & tax",
    icon: "💰",
    collapsible: true,
    items: [
      {
        href: "/vats",
        label: "VAT / tax rates",
        module: null,
        permission: P.pricing_tax.vat_rates.view,
        requireVatEnabled: true,
      },
      {
        href: "/price-history",
        label: "Price history",
        module: null,
        permission: P.pricing_tax.price_history.view,
      },
      {
        href: "/reports/kra-invoices",
        label: "KRA invoices",
        module: null,
        permission: P.pricing_tax.kra_invoices.view,
        requireKraDevice: true,
        reportKey: "kra-invoices",
      },
    ],
  },
  {
    id: "sales_orders",
    label: "Sales & orders",
    icon: "🛒",
    collapsible: true,
    items: [
      {
        href: "/sales/pos",
        label: "Create new order",
        module: "sales.backend",
        permission: P.sales.orders.create,
      },
      {
        href: "/sales/orders",
        label: "All Orders",
        module: "sales.backend",
        permission: P.sales.order_queues.all.view,
        ordersNav: true,
      },
      {
        href: "/sales/intermediaries",
        label: "Intermediaries",
        moduleAny: ["sales.backend", "sales.pos", "sales.mobile"],
        requireIntermediaryStock: true,
        requireIntermediaryManagement: true,
      },
      {
        href: "/sales/orders/queues/whatsapp",
        label: "WhatsApp Orders",
        module: "sales.backend",
        permission: P.sales.orders.view,
        requireWhatsappOrders: true,
      },
    ],
  },
  {
    id: "service_laborers",
    label: "Casuals",
    icon: "👥",
    items: [
      {
        href: "/sales/labourers",
        label: "Casuals",
        permissionAny: ["sales.create", "centrix_as_mobile.orders_card.create"],
        requireServiceSales: true,
      },
    ],
  },
  {
    id: "casual_payments",
    label: "Casual payments",
    icon: "💵",
    items: [
      {
        href: "/sales/casual-payments",
        label: "Casual payments",
        permissionAny: ["sales.create", "centrix_as_mobile.orders_card.create"],
        requireServiceSales: true,
        requireCasualEarnings: true,
      },
      {
        href: "/sales/service-payments",
        label: "Service payments",
        permissionAny: ["sales.create", "centrix_as_mobile.orders_card.create"],
        requireServiceSales: true,
      },
    ],
  },
  {
    id: "shop_debtors",
    label: "Customer balances",
    icon: "💳",
    collapsible: true,
    items: [
      {
        href: "/sales/shop-debtors/unpaid",
        label: "Unpaid Debtors",
        module: "sales.backend",
        permission: P.shop_debtors.unpaid.view,
        requireShopDebtors: true,
      },
      {
        href: "/sales/shop-debtors/partial",
        label: "Partially Paid Debtors",
        module: "sales.backend",
        permission: P.shop_debtors.partial.view,
        requireShopDebtors: true,
      },
      {
        href: "/sales/shop-debtors/paid",
        label: "Paid Debtors",
        module: "sales.backend",
        permission: P.shop_debtors.paid.view,
        requireShopDebtors: true,
      },
    ],
  },
  {
    id: "field_sales",
    label: "Field sales",
    icon: "📱",
    collapsible: true,
    requireOrgMobileSales: true,
    items: [
      {
        href: "/sales/orders/queues/mobile",
        label: "Mobile Orders",
        module: "sales.backend",
        permission: P.sales.order_queues.mobile.view,
        mobileOrdersNav: true,
      },
      {
        href: "/sales/loading-sheets",
        label: "Loading lists",
        module: "sales.backend",
        permission: P.sales.loading_sheets.view,
        requireLoadingListNav: true,
      },
      {
        href: "/sales/picking-lists",
        label: "Picking list",
        module: "sales.backend",
        permissionAny: [
          P.sales.loading_sheets.view,
          P.fulfillment.picking.view,
          P.sales.order_queues.mobile.view,
        ],
        requireMobilePickingListNav: true,
      },
      {
        href: "/sales/trip-charts",
        label: "Trip Chart",
        module: "sales.backend",
        permissionAny: [
          P.sales.loading_sheets.view,
          P.fulfillment.trips.view,
          P.sales.order_queues.mobile.view,
        ],
        requireMobileTripChartNav: true,
      },
      {
        href: "/sales/field-attendance",
        label: "Field attendance",
        module: "sales.backend",
        permission: P.sales.field_attendance.view,
      },
      {
        href: "/fulfillment/routes",
        label: "Routes",
        moduleAny: ["sales.mobile", "sales.backend"],
        permissionAny: [
          P.fulfillment.routes.view,
          P.mobile_sales.routes.view,
          P.sales.order_queues.mobile.view,
        ],
      },
      {
        href: "/fulfillment/drivers",
        label: "Drivers",
        moduleAny: ["sales.mobile", "sales.backend"],
        permissionAny: [
          P.fulfillment.drivers.view,
          P.sales.order_queues.mobile.view,
        ],
        requireMobileFleetNav: true,
      },
      {
        href: "/fulfillment/vehicles",
        label: "Vehicles",
        moduleAny: ["sales.mobile", "sales.backend"],
        permissionAny: [
          P.fulfillment.vehicles.view,
          P.sales.order_queues.mobile.view,
        ],
        requireMobileFleetNav: true,
      },
    ],
  },
  {
    id: "after_sales",
    label: "After sales",
    icon: "↩️",
    collapsible: true,
    items: [
      {
        href: "/sales/returns",
        label: "Returns",
        module: "sales.backend",
        permission: P.sales.returns.view,
      },
      {
        href: "/sales/credit-notes",
        label: "Credit notes",
        module: "sales.backend",
        permission: P.sales.returns.view,
      },
      {
        href: "/sales/reservations",
        label: "Reservations",
        module: "sales.backend",
        permission: P.sales.reservations.view,
      },
    ],
  },
  {
    id: "promotions",
    label: "Promotions & loyalty",
    icon: "🎁",
    collapsible: true,
    items: [
      {
        href: "/sales/vouchers",
        label: "Vouchers",
        module: "sales.backend",
        permission: P.sales.vouchers.view,
        requireSalesVouchers: true,
      },
      {
        href: "/sales/loyalty-cards",
        label: "Loyalty cards",
        module: "sales.backend",
        permission: P.sales.loyalty_cards.view,
        requireRedeemablePoints: true,
      },
    ],
  },
  {
    id: "customers",
    label: "Customers",
    icon: "👥",
    collapsible: true,
    items: [
      {
        href: "/customers",
        label: "Customers",
        module: "customers_suppliers",
        permission: P.customers.customers.view,
      },
    ],
  },
  {
    id: "expenses",
    label: "Expenses",
    icon: "🏷️",
    collapsible: true,
    items: [
      {
        href: "/expenses",
        label: "Expenses",
        module: "accounting",
        permission: P.accounting.expenses.view,
      },
    ],
  },
  {
    id: "investors",
    label: "Investors",
    icon: "💼",
    collapsible: true,
    items: [
      {
        href: "/investors",
        label: "Investors",
        module: "investors",
        permission: P.investors.investors.view,
        requirePlatformInvestors: true,
      },
      {
        href: "/investors/reports",
        label: "Reports-Investors",
        module: "investors",
        permissionAny: [P.investors.reports.view, P.investors.investors.view],
        requirePlatformInvestors: true,
      },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    icon: "📦",
    collapsible: true,
    items: [
      {
        href: "/inventory/stock-take",
        label: "Stock take",
        module: "inventory",
        permission: P.inventory.stock_take.view,
      },
      {
        href: "/inventory/transactions",
        label: "Inventory movements",
        module: "inventory",
        permission: P.inventory.movements.view,
      },
      {
        href: "/inventory/stock",
        label: ITEMS_CURRENTLY_IN_STOCK_LABEL,
        module: "inventory",
        permission: P.inventory.stock.view,
      },
    ],
  },
  {
    id: "stock_movements",
    label: "Stock movements",
    icon: "🔄",
    collapsible: true,
    items: [
      {
        href: "/inventory/transfers",
        label: "Transfers",
        module: "inventory",
        permission: P.inventory.transfers.view,
      },
      {
        href: "/inventory/transfers/new",
        label: "New transfer",
        module: "inventory",
        permission: P.inventory.transfers.create,
      },
      {
        href: "/inventory/branch-transfers/new",
        label: "Inter-branch transfer",
        module: "inventory",
        permission: P.inventory.transfers.create,
        requireMultiBranchCatalog: true,
      },
      {
        href: "/inventory/receipts",
        label: "Goods received",
        module: "inventory",
        permission: P.inventory.receipts.view,
      },
      {
        href: "/inventory/expiring",
        label: "Expiring products",
        module: "inventory",
        permission: P.inventory.receipts.view,
        requireReceiveBatchTracking: true,
      },
      {
        href: "/inventory/adjustments",
        label: "Stock adjustments",
        module: "inventory",
        permission: P.inventory.adjustments.view,
      },
      {
        href: "/inventory/damages",
        label: "Write-offs & damages",
        module: "inventory",
        permission: P.inventory.damages.view,
      },
    ],
  },
  {
    id: "suppliers",
    label: "Suppliers",
    icon: "🚚",
    collapsible: true,
    items: [
      {
        href: "/suppliers",
        label: "Suppliers list",
        module: "customers_suppliers",
        permission: P.purchasing.suppliers.view,
        exact: true,
      },
      {
        href: "/lpo",
        label: "Purchase orders (LPO)",
        module: "customers_suppliers",
        permission: P.purchasing.lpo.view,
      },
      {
        href: "/suppliers/invoices",
        label: "Supplier invoices",
        module: "customers_suppliers",
        permission: P.purchasing.lpo.view,
      },
      {
        href: "/suppliers/payments",
        label: "Supplier payments",
        module: "customers_suppliers",
        permission: P.purchasing.supplier_payments.view,
      },
      {
        href: "/suppliers/service-debts",
        label: "Unpaid supplier debt",
        module: "customers_suppliers",
        permission: P.purchasing.suppliers.view,
      },
      {
        href: "/suppliers/returns",
        label: "Supplier returns",
        module: "customers_suppliers",
        permission: P.purchasing.supplier_returns.view,
      },
    ],
  },
  {
    id: "accounting",
    label: "Accounting & finance",
    icon: "💰",
    collapsible: true,
    items: [
      {
        href: "/accounting",
        label: "Finance overview",
        module: "accounting",
        permission: P.accounting.dashboard.view,
        exact: true,
      },
      {
        href: "/accounting/customer-invoices",
        label: "Customer invoices",
        moduleAny: ["payments", "accounting"],
        permissionAny: [P.payments.customer_invoices.view, P.accounting.accounts_receivable.view],
        group: "Accounts receivable",
      },
      {
        href: "/accounting/accounts-receivable",
        label: "Receivables ledger",
        module: "accounting",
        permission: P.accounting.accounts_receivable.view,
        requireShopDebtors: true,
        group: "Accounts receivable",
      },
      {
        href: "/accounting/accounts-payable",
        label: "Payables ledger",
        module: "accounting",
        permission: P.accounting.accounts_payable.view,
        group: "Accounts payable",
      },
      {
        href: "/accounting/chart-of-accounts",
        label: "Chart of accounts",
        module: "accounting",
        permission: P.accounting.chart_of_accounts.view,
        group: "General ledger",
      },
      {
        href: "/accounting/journal-entries",
        label: "Journal entries",
        module: "accounting",
        permission: P.accounting.journal_entries.view,
        group: "General ledger",
      },
      {
        href: "/accounting/general-ledger",
        label: "General ledger",
        module: "accounting",
        permission: P.accounting.general_ledger.view,
        group: "General ledger",
      },
      {
        href: "/accounting/bank-register",
        label: "Bank register",
        module: "accounting",
        permissionAny: [
          P.accounting.bank_reconciliation.view,
          P.accounting.general_ledger.view,
        ],
        group: "General ledger",
      },
      {
        href: "/accounting/bank-reconciliation",
        label: "Bank reconciliation",
        module: "accounting",
        permissionAny: [
          P.accounting.bank_reconciliation.view,
          P.accounting.general_ledger.view,
          P.accounting.journal_entries.view,
        ],
        group: "General ledger",
      },
      {
        href: "/accounting/mpesa-reconciliation",
        label: "M-Pesa reconciliation",
        module: "accounting",
        requireMpesaC2bReconciliation: true,
        permissionAny: [
          P.accounting.bank_reconciliation.view,
          P.payments.sale_payments.view,
        ],
        group: "General ledger",
      },
      {
        href: "/accounting/equity-reconciliation",
        label: "Equity reconciliation",
        module: "accounting",
        requireEquityPaybillReconciliation: true,
        permissionAny: [
          P.accounting.bank_reconciliation.view,
          P.payments.sale_payments.view,
        ],
        group: "General ledger",
      },
      {
        href: "/accounting/trial-balance",
        label: "Trial balance",
        module: "accounting",
        permission: P.accounting.trial_balance.view,
        group: "Financial statements",
      },
      {
        href: "/accounting/balance-sheet",
        label: "Balance sheet",
        module: "accounting",
        permission: P.accounting.balance_sheet.view,
        group: "Financial statements",
      },
      {
        href: "/accounting/profit-loss",
        label: "Profit & loss",
        module: "accounting",
        permission: P.accounting.profit_loss.view,
        group: "Financial statements",
      },
      {
        href: "/accounting/cash-flow",
        label: "Cash flow statement",
        module: "accounting",
        permission: P.accounting.cash_flow.view,
        group: "Financial statements",
      },
      {
        href: "/accounting/fiscal-periods",
        label: "Fiscal periods",
        module: "accounting",
        permission: P.accounting.fiscal_periods.view,
        group: "Setup",
      },
      {
        href: "/accounting/account-mappings",
        label: "Account mappings",
        module: "accounting",
        permission: P.accounting.account_mappings.view,
        group: "Setup",
      },
      {
        href: "/accounting/export-queue",
        label: "Export queue",
        module: "accounting",
        permission: P.accounting.export_queue.view,
        group: "Setup",
      },
    ],
  },
  {
    id: "hr_people",
    label: "People",
    icon: "👥",
    collapsible: true,
    items: [
      {
        href: "/hr",
        label: "HR Overview",
        module: "hr_payroll",
        permission: P.hr.employees.view,
        exact: true,
      },
      {
        href: "/hr/employees",
        label: "Employees",
        module: "hr_payroll",
        permission: P.hr.employees.view,
      },
      {
        href: "/hr/departments",
        label: "Departments",
        module: "hr_payroll",
        permission: P.hr.departments.view,
      },
      {
        href: "/hr/positions",
        label: "Positions",
        module: "hr_payroll",
        permission: P.hr.positions.view,
      },
    ],
  },
  {
    id: "hr_time_attendance",
    label: "Time & attendance",
    icon: "🕐",
    collapsible: true,
    items: [
      {
        href: "/hr/attendance",
        label: "Today's attendance",
        module: "hr_payroll",
        permission: P.hr.attendance.view,
      },
      {
        href: "/hr/attendance/history",
        label: "Previous attendance",
        module: "hr_payroll",
        permission: P.hr.attendance_history.view,
      },
      {
        href: "/hr/missed-punches",
        label: "Missed punches",
        module: "hr_payroll",
        permission: P.hr.missed_punches.view,
      },
      {
        href: "/hr/duplicate-punches",
        label: "Duplicate punches",
        module: "hr_payroll",
        permission: P.hr.duplicate_punches.view,
      },
      {
        href: "/hr/absents",
        label: "Absents",
        module: "hr_payroll",
        permission: P.hr.absents.view,
      },
      {
        href: "/hr/lateness",
        label: "Lateness",
        module: "hr_payroll",
        permission: P.hr.lateness.view,
      },
      {
        href: "/hr/leave",
        label: "Leave",
        module: "hr_payroll",
        permission: P.hr.leave.view,
      },
      {
        href: "/hr/shifts",
        label: "Shifts",
        module: "hr_payroll",
        permission: P.hr.shifts.view,
      },
      {
        href: "/hr/pending-overtime",
        label: "Pending overtimes",
        module: "hr_payroll",
        permission: P.hr.pending_overtime.view,
      },
      {
        href: "/hr/overtime",
        label: "Overtime",
        module: "hr_payroll",
        permission: P.hr.overtime.view,
      },
    ],
  },
  {
    id: "hr_payroll",
    label: "Payroll",
    icon: "💰",
    collapsible: true,
    items: [
      {
        href: "/hr/payroll",
        label: "Payroll runs",
        module: "hr_payroll",
        permission: P.hr.payroll.view,
      },
      {
        href: "/hr/allowances",
        label: "Allowances",
        module: "hr_payroll",
        permission: P.hr.allowances.view,
      },
      {
        href: "/hr/deductions",
        label: "Deductions",
        module: "hr_payroll",
        permission: P.hr.deductions.view,
      },
      {
        href: "/hr/cash-advances",
        label: "Cash advances",
        module: "hr_payroll",
        permission: P.hr.cash_advances.view,
        requireHrCashAdvances: true,
      },
    ],
  },
  {
    id: "hr_performance",
    label: "Performance",
    icon: "📈",
    collapsible: true,
    items: [
      {
        href: "/hr/kpis",
        label: "KPIs",
        module: "hr_payroll",
        permission: P.hr.kpis.view,
      },
    ],
  },
  {
    id: "distribution_fleet",
    label: "Fleet & routes",
    icon: "🚛",
    collapsible: true,
    items: [
      {
        href: "/fulfillment/routes",
        label: "Routes",
        module: "distribution",
        permission: P.fulfillment.routes.view,
      },
      {
        href: "/fulfillment/drivers",
        label: "Drivers",
        module: "distribution",
        permission: P.fulfillment.drivers.view,
      },
      {
        href: "/fulfillment/vehicles",
        label: "Vehicles",
        module: "distribution",
        permission: P.fulfillment.vehicles.view,
      },
      {
        href: "/fulfillment/schedules",
        label: "Schedules",
        module: "distribution",
        permission: P.fulfillment.schedules.view,
      },
    ],
  },
  {
    id: "distribution_orders",
    label: "Today's Orders",
    icon: "📦",
    collapsible: true,
    items: [
      {
        href: "/fulfillment/orders",
        label: "Route orders",
        module: "distribution",
        permissionAny: ORDER_QUEUE_VIEW_PERMISSIONS,
      },
    ],
  },
  {
    id: "distribution_ops",
    label: "Operations",
    icon: "🚚",
    collapsible: true,
    items: [
      {
        href: "/fulfillment/dispatch",
        label: "Dispatch board",
        module: "distribution",
        permission: P.fulfillment.dispatch.view,
      },
      {
        href: "/fulfillment/trips",
        label: "Trips",
        module: "distribution",
        permission: P.fulfillment.trips.view,
      },
      {
        href: "/fulfillment/picking",
        label: "Warehouse picking",
        module: "distribution",
        permission: P.fulfillment.picking.view,
      },
      {
        href: "/fulfillment/loading-lists",
        label: "Loading lists",
        module: "distribution",
        permission: P.fulfillment.loading_lists.view,
      },
      {
        href: "/fulfillment/pod-records",
        label: "Proof of delivery",
        module: "distribution",
        permission: P.fulfillment.pod.view,
      },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    icon: "📈",
    collapsible: true,
    items: buildReportNavItems(),
  },
  {
    id: "hospitality_dashboard",
    label: "Dashboard",
    icon: "🏨",
    collapsible: true,
    items: [
      {
        href: "/hospitality",
        label: "Hospitality overview",
        module: "hospitality.dashboard",
        permission: P.hospitality.dashboard.view,
        exact: true,
      },
    ],
  },
  {
    id: "hospitality_rooms",
    label: "Rooms & guests",
    icon: "🛏️",
    collapsible: true,
    items: [
      {
        href: "/hospitality/rooms",
        label: "Rooms",
        module: "hospitality.backend",
        permission: P.hospitality.rooms.view,
        requireHospitalityService: "rooms",
      },
      {
        href: "/hospitality/reservations",
        label: "Reservations",
        module: "hospitality.backend",
        permission: P.hospitality.reservations.view,
        requireHospitalityService: "reservations",
      },
      {
        href: "/hospitality/front-desk",
        label: "Front desk",
        module: "hospitality.backend",
        permission: P.hospitality.frontdesk.view,
        requireHospitalityService: "front_desk",
      },
      {
        href: "/hospitality/folios",
        label: "Guest folios",
        module: "hospitality.backend",
        permission: P.hospitality.folios.view,
        requireHospitalityService: "folios",
      },
    ],
  },
  {
    id: "hospitality_sales",
    label: "Sales & orders",
    icon: "🧾",
    collapsible: true,
    items: [
      {
        href: "/hospitality/orders",
        label: "All orders",
        module: "hospitality.backend",
        permissionAny: [
          P.hospitality.orders.view,
          P.hospitality.dashboard.view,
          P.hospitality.reports.view,
          P.hotel_bar_pos.checks.view,
          P.hospitality.settings.view,
        ],
      },
      {
        href: "/hospitality/orders/hotel",
        label: "Hotel orders",
        module: "hospitality.backend",
        permissionAny: [
          P.hospitality.orders.view,
          P.hospitality.dashboard.view,
          P.hospitality.reports.view,
          P.hotel_bar_pos.checks.view,
          P.hospitality.settings.view,
        ],
      },
      {
        href: "/hospitality/orders/bar",
        label: "Bar orders",
        module: "hospitality.backend",
        permissionAny: [
          P.hospitality.orders.view,
          P.hospitality.dashboard.view,
          P.hospitality.reports.view,
          P.hotel_bar_pos.checks.view,
          P.hospitality.settings.view,
        ],
      },
      {
        href: "/hospitality/payments-breakdown",
        label: "Payments breakdown",
        module: "hospitality.backend",
        permissionAny: [
          P.hospitality.payments_breakdown.view,
          P.hospitality.reports.view,
        ],
      },
      {
        href: "/hospitality/end-of-day",
        label: "End of day",
        module: "hospitality.backend",
        permission: P.hospitality.reports.view,
      },
    ],
  },
  {
    id: "hospitality_ops",
    label: "Operations",
    icon: "🧹",
    collapsible: true,
    requireHospitalityIndustry: true,
    items: [
      {
        href: "/hospitality/housekeeping",
        label: "Housekeeping",
        module: "hospitality.backend",
        permission: P.hospitality.housekeeping.view,
        requireHospitalityService: "housekeeping",
      },
      {
        href: "/hospitality/outlets",
        label: "Outlets",
        module: "hospitality.backend",
        permission: P.hospitality.outlets.view,
      },
      {
        href: "/hospitality/night-audit",
        label: "Night audit",
        module: "hospitality.backend",
        permission: P.hospitality.night_audit.view,
        requireHospitalityService: "night_audit",
      },
    ],
  },
  {
    id: "hospitality_catalogue",
    label: "Menu & products",
    icon: "📋",
    collapsible: true,
    items: [
      {
        href: "/products",
        label: "Menu catalogue",
        module: null,
        permission: P.catalogue.products.view,
        excludePaths: ["/products/deleted"],
      },
      {
        href: "/products/deleted",
        label: "Deleted menu products",
        module: null,
        permission: P.catalogue.products.view,
      },
      {
        href: "/categories",
        label: "Menu categories",
        module: null,
        permission: P.catalogue.categories.view,
      },
      {
        href: "/uoms",
        label: "Serving units",
        module: null,
        permission: P.catalogue.uoms.view,
      },
    ],
  },
  {
    id: "hospitality_stock",
    label: "Stock & receiving",
    icon: "📦",
    collapsible: true,
    items: [
      {
        href: "/inventory/stock",
        label: ITEMS_CURRENTLY_IN_STOCK_LABEL,
        module: "inventory",
        permission: P.inventory.stock.view,
      },
      {
        href: "/inventory/receipts",
        label: "Goods received",
        module: "inventory",
        permission: P.inventory.receipts.view,
      },
      {
        href: "/inventory/receipts/receive",
        label: "Receive stock",
        module: "inventory",
        permission: P.inventory.receipts.create,
      },
      {
        href: "/inventory/expiring",
        label: "Expiring products",
        module: "inventory",
        permission: P.inventory.receipts.view,
        requireReceiveBatchTracking: true,
      },
      {
        href: "/inventory/transactions",
        label: "Stock movements",
        module: "inventory",
        permission: P.inventory.movements.view,
      },
      {
        href: "/inventory/adjustments",
        label: "Stock adjustments",
        module: "inventory",
        permission: P.inventory.adjustments.view,
      },
    ],
  },
  {
    id: "hospitality_purchasing",
    label: "Purchasing",
    icon: "🚚",
    collapsible: true,
    items: [
      {
        href: "/suppliers",
        label: "Suppliers",
        module: "customers_suppliers",
        permission: P.purchasing.suppliers.view,
        exact: true,
      },
      {
        href: "/lpo",
        label: "Purchase orders (LPO)",
        module: "customers_suppliers",
        permission: P.purchasing.lpo.view,
      },
      {
        href: "/lpo/new",
        label: "New LPO",
        module: "customers_suppliers",
        permission: P.purchasing.lpo.create,
      },
      {
        href: "/suppliers/invoices",
        label: "Supplier invoices",
        module: "customers_suppliers",
        permission: P.purchasing.lpo.view,
      },
      {
        href: "/suppliers/payments",
        label: "Supplier payments",
        module: "customers_suppliers",
        permission: P.purchasing.supplier_payments.view,
      },
      {
        href: "/suppliers/service-debts",
        label: "Unpaid supplier debt",
        module: "customers_suppliers",
        permission: P.purchasing.suppliers.view,
      },
    ],
  },
  {
    id: "driving_front",
    label: "School",
    icon: "🚗",
    collapsible: false,
    items: [
      { href: "/driving-school", label: "Dashboard", module: "driving", permission: P.driving.dashboard.view, exact: true },
      {
        href: "/driving-school/schedule",
        label: "Lesson scheduling",
        module: "driving",
        permission: P.driving.schedule.view,
        children: [
          { href: "/driving-school/schedule", label: "Schedule board", module: "driving", permission: P.driving.schedule.view },
          { href: "/driving-school/attendance", label: "Today's attendance", exact: true, module: "driving", permission: P.driving.attendance.view },
          { href: "/driving-school/attendance/history", label: "Previous attendance", module: "driving", permission: P.driving.attendance.view },
        ],
      },
      {
        href: "/driving-school/students",
        label: "Students",
        module: "driving",
        permission: P.driving.students.view,
      },
      { href: "/driving-school/courses", label: "Courses & theory", module: "driving", permission: P.driving.courses.view },
      {
        href: "/driving-school/assessments",
        label: "Examinations",
        module: "driving",
        permission: P.driving.assessments.view,
        requireDrivingFeature: "assessments",
        children: [
          { href: "/driving-school/assessments", label: "Calendar, bookings & readiness", module: "driving", permission: P.driving.assessments.view, requireDrivingFeature: "assessments" },
          { href: "/driving-school/reports/exams", label: "Examination results report", module: "driving", permission: P.driving.reports.view },
        ],
      },
    ],
  },
  {
    id: "driving_fleet",
    label: "People & vehicles",
    icon: "🎓",
    collapsible: false,
    items: [
      {
        href: "/driving-school/instructors",
        label: "Instructors",
        module: "driving",
        permission: P.driving.instructors.view,
        children: [
          { href: "/driving-school/instructors", label: "Instructor directory", module: "driving", permission: P.driving.instructors.view },
          { href: "/driving-school/reports/instructor_performance", label: "Performance & lesson pay", module: "driving", permission: P.driving.reports.view },
        ],
      },
      {
        href: "/driving-school/vehicles",
        label: "Vehicles",
        module: "driving",
        permission: P.driving.vehicles.view,
        requireDrivingFeature: "vehicles",
        children: [
          { href: "/driving-school/vehicles", label: "Fleet register", module: "driving", permission: P.driving.vehicles.view, requireDrivingFeature: "vehicles" },
          { href: "/driving-school/reports/vehicle_utilisation", label: "Utilisation report", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/fuel", label: "Fuel log report", module: "driving", permission: P.driving.reports.view },
        ],
      },
      {
        href: "/driving-school/staff",
        label: "Employees & Salaries",
        module: "driving",
        permission: P.driving.staff.view,
        children: [
          { href: "/driving-school/staff", label: "Employees", module: "driving", permission: P.driving.staff.view },
          { href: "/driving-school/staff/attendance", label: "Attendance", module: "driving", permission: P.driving.staff.view },
          { href: "/driving-school/staff/salaries", label: "Payroll run", module: "driving", permission: P.driving.payroll.view },
        ],
      },
    ],
  },
  {
    id: "driving_money",
    label: "Fees & reports",
    icon: "💳",
    collapsible: false,
    items: [
      {
        href: "/driving-school/payments",
        label: "Fees & payments",
        module: "driving",
        permission: P.driving.fees.view,
        requireDrivingFeature: "fees",
        children: [
          { href: "/driving-school/payments", label: "Invoices & receipts", module: "driving", permission: P.driving.fees.view, requireDrivingFeature: "fees" },
          { href: "/driving-school/payments/new", label: "Record payment", module: "driving", permission: P.driving.fees.create, requireDrivingFeature: "fees" },
          { href: "/driving-school/expenses", label: "Expenses", module: "driving", permission: P.driving.expenses.view },
          { href: "/driving-school/reports/outstanding", label: "Outstanding fees report", module: "driving", permission: P.driving.reports.view },
        ],
      },
      {
        href: "/driving-school/reports",
        label: "Reports & analytics",
        module: "driving",
        permission: P.driving.reports.view,
        children: [
          { href: "/driving-school/reports", label: "Reports overview", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/outstanding", label: "Outstanding fees", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/expenses", label: "Expenses", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/enrolments", label: "Enrolments", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/completions", label: "Completions", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/course_performance", label: "Course performance", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/lessons", label: "Lessons", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/lesson_attendance", label: "Lesson attendance", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/exams", label: "Examination results", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/instructor_performance", label: "Instructor performance", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/vehicles", label: "Vehicles", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/vehicle_utilisation", label: "Vehicle utilisation", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/fuel", label: "Fuel log", module: "driving", permission: P.driving.reports.view },
          { href: "/driving-school/reports/branch_comparison", label: "Branch comparison", module: "driving", permission: P.driving.reports.view },
        ],
      },
    ],
  },
  {
    id: "driving_admin",
    label: "School administration",
    icon: "⚙️",
    collapsible: false,
    items: [
      {
        href: "/driving-school/settings",
        label: "Settings",
        module: "driving",
        permission: P.driving.settings.view,
        children: [
          { href: "/driving-school/settings", label: "Profile, SMS & payments", module: "driving", permission: P.driving.settings.view },
          { href: "/driving-school/branches", label: "Branches", module: "driving", permission: P.driving.branches.view },
          { href: "/driving-school/users", label: "Users", module: "driving", permission: P.driving.users.view },
          { href: "/driving-school/roles", label: "Roles & permissions", module: "driving", permission: P.driving.roles.view },
          { href: "/driving-school/audit", label: "Audit trail", module: "driving", permission: P.driving.settings.view },
        ],
      },
    ],
  },
  {
    id: "spa",
    label: "SPA & Kinyozi",
    collapsible: false,
    items: [
      {
        href: "/spa",
        label: "Dashboard",
        module: "spa",
        exact: true,
      },
      {
        href: "/spa/appointments",
        label: "Appointments",
        module: "spa",
        requireSpaFeature: "appointments",
      },
      {
        href: "/spa/pos",
        label: "POS / Sales",
        module: "spa",
        requireSpaFeature: "pos",
      },
      {
        href: "/spa/end-of-day",
        label: "End of day",
        module: "spa",
        requireSpaFeature: "reports",
      },
      {
        href: "/spa/clients",
        label: "Clients",
        module: "spa",
        requireSpaFeature: "clients",
      },
      {
        href: "/spa/services",
        label: "Services",
        module: "spa",
        requireSpaFeature: "services",
      },
      {
        href: "/spa/staff",
        label: "Staff & commissions",
        module: "spa",
        requireSpaFeature: "staff",
      },
      {
        href: "/spa/inventory",
        label: "Inventory",
        module: "spa",
        requireSpaFeature: "inventory",
      },
      {
        href: "/spa/expenses",
        label: "Expenses",
        module: "spa",
        requireSpaFeature: "expenses",
      },
      {
        href: "/spa/suppliers",
        label: "Suppliers",
        module: "spa",
        requireSpaFeature: "suppliers",
      },
      {
        href: "/spa/reports",
        label: "Reports",
        module: "spa",
        requireSpaFeature: "reports",
      },
    ],
  },
  {
    id: "admin_dashboard",
    label: "Dashboard",
    icon: "📊",
    collapsible: true,
    items: [
      {
        href: "/admin",
        label: "Admin home",
        module: "admin",
        permission: P.admin.overview.view,
        orgAdminOnly: true,
        exact: true,
      },
      {
        href: "/admin/license",
        label: "License Information",
        module: "admin",
        permission: P.admin.license.view,
        orgAdminOnly: true,
      },
      {
        href: "/billing",
        label: "Billing & subscription",
        module: "admin",
        permission: P.admin.license.view,
        orgAdminOnly: true,
      },
    ],
  },
  {
    id: "admin_organization",
    label: "Organization",
    icon: "🏢",
    collapsible: true,
    items: [
      {
        href: "/admin/company",
        label: "Company profile",
        module: "admin",
        permission: P.admin.company.view,
        orgAdminOnly: true,
      },
      {
        href: "/admin/themes",
        label: "Centrix ERP Themes",
        requireOperationalModule: true,
        permissionAny: [P.admin.settings.view, P.admin.settings.edit, "admin.manage"],
        orgAdminOnly: true,
      },
      {
        href: "/admin/settings",
        label: "Organization settings",
        requireOperationalModule: true,
        permissionAny: [P.admin.settings.view, P.admin.settings.edit, "admin.manage"],
        orgAdminOnly: true,
      },
      {
        href: "/admin/spa-settings",
        label: "SPA & Kinyozi",
        module: "admin",
        permissionAny: [P.admin.settings.view, P.admin.settings.edit, "admin.manage"],
        orgAdminOnly: true,
        requireSpaIndustry: true,
      },
      {
        href: "/admin/driving-settings",
        label: "Driving School",
        module: "admin",
        permissionAny: [P.admin.settings.view, P.admin.settings.edit, "admin.manage"],
        orgAdminOnly: true,
        requireDrivingIndustry: true,
      },
      {
        href: "/admin/hotel-settings",
        label: "Hotel food & drink settings",
        module: "hospitality.backend",
        permission: P.hospitality.settings.view,
        orgAdminOnly: true,
        hideWhenSpaIndustry: true,
        hideWhenDrivingIndustry: true,
      },
      {
        href: "/admin/till-printing",
        label: "Local printing",
        module: "admin",
        permission: P.admin.till_printing.view,
        orgAdminOnly: true,
        hideWhenSpaIndustry: true,
        hideWhenDrivingIndustry: true,
      },
      {
        href: "/admin/branches",
        label: "Branches",
        module: "admin",
        permission: P.admin.branches.view,
        orgAdminOnly: true,
      },
      {
        href: "/admin/attendance-clock",
        label: "Attendance clock-in",
        module: "admin",
        permission: P.admin.attendance_clock.view,
        requireHrPayroll: true,
        orgAdminOnly: true,
      },
    ],
  },
  {
    id: "admin_users",
    label: "User management",
    icon: "🔐",
    collapsible: true,
    items: [
      {
        href: "/admin/users",
        label: "Users",
        module: "admin",
        permission: P.admin.users.view,
        orgAdminOnly: true,
      },
      {
        href: "/admin/roles",
        label: "Roles and permissions",
        module: "admin",
        permission: P.admin.roles.view,
        orgAdminOnly: true,
      },
      {
        href: "/admin/audit",
        label: "Audit logs",
        module: "admin",
        permission: P.admin.audit.view,
        orgAdminOnly: true,
      },
    ],
  },
  {
    id: "admin_finance",
    label: "Finance",
    icon: "💳",
    collapsible: true,
    items: [
      {
        href: "/admin/mpesa-settings",
        label: "M-Pesa settings",
        module: "payments",
        permissionAny: [P.admin.settings.view, P.admin.settings.edit, "admin.manage"],
        requirePlatformMpesa: true,
        orgAdminOnly: true,
      },
      {
        href: "/admin/mpesa-settings?section=paybills",
        label: "Saved M-Pesa accounts",
        module: "payments",
        permissionAny: [P.admin.settings.view, P.admin.settings.edit, "admin.manage"],
        requirePlatformMpesa: true,
        orgAdminOnly: true,
      },
      {
        href: "/admin/equity-accounts",
        label: "Equity Bank accounts",
        module: "payments",
        permissionAny: [P.admin.settings.view, P.admin.settings.edit, "admin.manage"],
        orgAdminOnly: true,
        requirePlatformEquity: true,
      },
    ],
  },
  {
    id: "admin_tax",
    label: "Tax",
    icon: "🧾",
    collapsible: true,
    items: [
      {
        href: "/admin/kra-settings",
        label: "KRA settings",
        module: "payments",
        permissionAny: [P.admin.settings.view, P.admin.settings.edit, "admin.manage"],
        requirePlatformKra: true,
        orgAdminOnly: true,
      },
      {
        href: "/admin/kra-responses",
        label: "KRA device logs",
        module: "admin",
        permission: P.admin.kra_responses.view,
        requireKraDevice: true,
        orgAdminOnly: true,
      },
    ],
  },
];

export const navSections = withNavItemIcons(NAV_SECTION_DEFINITIONS);

export function navSectionsForCapabilities(capabilities) {
  if (capabilities?.business_category !== "shop") return navSections;

  return navSections.map((section) => {
    if (section.id === "pos") {
      return {
        ...section,
        label: formatNavLabel("Till operations"),
        items: section.items.map((item) =>
          item.href === "/sales/till-management"
            ? { ...item, label: formatNavLabel("Till management") }
            : item,
        ),
      };
    }
    if (section.id === "shop_debtors") {
      return { ...section, label: formatNavLabel("Shop Debtors") };
    }
    return section;
  });
}

export function isNavItemActive(item, pathname) {
  if (item.excludePaths?.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return false;
  }
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function isNavSectionActive(section, pathname) {
  return section.items.some((item) => isNavItemActive(item, pathname));
}

export function isNavSectionVisible(section, navContext) {
  if (section.requireUserMobileChannel && !userHasMobileChannel(navContext.user?.login_channels)) {
    return false;
  }
  if (section.requireOrgMobileSales && !isOrgMobileSalesEnabled(navContext.capabilities)) {
    return false;
  }
  if (section.requireHospitalityIndustry && !isHospitalityIndustry(navContext.capabilities)) {
    return false;
  }
  return true;
}

export function isNavItemVisible(item, { isModuleEnabled, hasPermission, hasNavPermission, requireTillFloat, user, capabilities, isSuperAdmin, organization }) {
  // Prefer role-assigned nav map so empty roles / org-admin Administration-only grants
  // do not show every Backoffice link. Fall back to hasPermission when nav map is absent.
  const checkPermission =
    typeof hasNavPermission === "function"
      ? hasNavPermission
      : typeof hasPermission === "function"
        ? hasPermission
        : () => false;
  const moduleEnabled =
    typeof isModuleEnabled === "function" ? isModuleEnabled : () => false;
  const superAdmin =
    typeof isSuperAdmin === "function" ? isSuperAdmin : () => false;
  const sidebarFeatureEnabled = isSidebarFeatureEnabled(
    capabilities,
    item.sidebarFeatureKey ?? item.href,
  );
  const salesSettings = mergeSalesSettings(capabilities?.module_settings);
  if (
    item.href === "/inventory/stock-take" &&
    isSerializedInventoryEnabled(capabilities)
  ) {
    return false;
  }
  if (
    item.requireRetailPricing &&
    !salesSettings.enable_retail_pricing
  ) {
    return false;
  }
  if (
    item.requireRetailPackageSelling &&
    !(
      salesSettings.enable_retail_pricing ||
      salesSettings.enable_retail_package_selling
    )
  ) {
    return false;
  }
  if (item.requireStyleSizeCatalogue && !isStyleSizeCatalogue(capabilities, organization)) {
    return false;
  }
  if (item.superAdminOnly && !superAdmin()) return false;
  if (
    item.platformPermission &&
    !hasPlatformAreaPermission(capabilities, item.platformPermission)
  ) {
    return false;
  }
  if (
    shouldHideOrgAdminFromPlatformSuperAdmin({ organization, isSuperAdmin: superAdmin }) &&
    !item.superAdminOnly
  ) {
    return false;
  }
  if (
    item.orgAdminOnly &&
    shouldHideOrgAdminFromPlatformSuperAdmin({ organization, isSuperAdmin: superAdmin })
  ) {
    return false;
  }
  if (item.requireTillFloat && !requireTillFloat) return false;
  if (
    item.requireIntermediaryStock &&
    !capabilities?.module_settings?.sales?.sales_rep_stock_enabled
  ) return false;
  if (
    item.requireIntermediaryManagement &&
    !Boolean(user?.is_admin || capabilities?.is_admin) &&
    !checkPermission(P.inventory.manage) &&
    !(
      checkPermission(P.intermediary_stock.intermediaries_card.view) &&
      checkPermission(P.intermediary_stock.intermediaries_card.create) &&
      checkPermission(P.intermediary_stock.intermediaries_card.edit)
    )
  ) return false;
  if (item.requireServiceSales && !isServiceSalesEnabled(capabilities)) return false;
  if (item.requireCasualEarnings && !isCasualEarningsEnabled(capabilities)) return false;
  if (item.requireReceiveBatchTracking && !isReceiveBatchTrackingEnabled(capabilities)) return false;
  if (item.requireMobileLoadingSheets && !shouldShowMobileLoadingSheets(capabilities)) return false;
  if (item.requireLoadingListNav && !shouldShowLoadingListNav(capabilities)) return false;
  if (item.requireMobilePickingListNav && !shouldShowMobilePickingLists(capabilities)) return false;
  if (item.requireMobileTripChartNav && !shouldShowMobileTripCharts(capabilities)) return false;
  if (item.requireMobileFleetNav && !shouldShowMobileFleetNav(capabilities)) return false;
  if (item.requireMultiBranchCatalog && !isMultiBranchCatalog(capabilities)) return false;
  if (item.requireMobileFieldAttendance && !shouldShowMobileFieldAttendance(capabilities)) return false;
  if (item.requireUserMobileChannel && !userHasMobileChannel(user?.login_channels)) return false;
  if (item.requireOrgMobileSales && !isOrgMobileSalesEnabled(capabilities)) return false;
  if (
    item.requireHospitalityService &&
    !isHospitalityServiceEnabled(capabilities, item.requireHospitalityService)
  ) {
    return false;
  }
  if (item.requireAdmin && !user?.is_admin && !capabilities?.is_admin) return false;
  if (item.requireHrCashAdvances && !isCashAdvanceDeductionsEnabled(capabilities?.module_settings)) return false;
  if (item.requireHrPayroll && !capabilities?.modules?.hr_payroll) return false;
  if (item.requireTillOperations && !isTillOperationsEnabled(capabilities)) return false;
  if (item.requireSalesVouchers && !isVouchersEnabled(capabilities?.module_settings)) return false;
  if (item.requireRedeemablePoints && !isRedeemablePointsEnabled(capabilities?.module_settings)) return false;
  if (item.requireVatEnabled && !isVatEnabled(capabilities?.module_settings)) return false;
  if (item.requireKraDevice && !isKraDeviceConfigured(capabilities?.module_settings, capabilities)) return false;
  if (item.requirePlatformKra && !isPlatformKraIntegrationEnabled(capabilities)) return false;
  if (item.requirePlatformMpesa && !isPlatformMpesaStkEnabled(capabilities)) return false;
  if (item.requirePlatformEquity && !isPlatformEquityBankEnabled(capabilities)) return false;
  if (item.requireMpesaC2bReconciliation && !isMpesaC2bReconciliationEnabled(capabilities?.module_settings)) return false;
  if (
    item.requireEquityPaybillReconciliation &&
    !isEquityPaybillReconciliationEnabled(capabilities?.module_settings)
  ) {
    return false;
  }
  if (item.requireWhatsappOrders && !isPlatformWhatsappEnabled(capabilities)) return false;
  if (item.requirePlatformInvestors && !isPlatformInvestorsEnabled(capabilities)) return false;
  if (item.requireCentrixPayments && !isCentrixPaymentsEnabled(capabilities)) return false;
  if (item.hideWhenCentrixPayments && isCentrixPaymentsEnabled(capabilities)) return false;
  if (item.requireShopDebtors && !shouldShowShopDebtors(capabilities)) return false;
  if (item.hideWhenRouteOnlyCustomers && isRouteOnlyCustomers(capabilities)) return false;
  if (item.reportKey && !isReportNavEnabled(item.reportKey, capabilities)) return false;
  if (item.requireAnyReportsModule && !anyReportsModuleEnabled(capabilities?.modules)) return false;
  if (item.requireOperationalModule && !hasOperationalModule(capabilities)) return false;
  if (item.hideWhenSpaIndustry && isSpaIndustry(capabilities)) return false;
  if (item.requireSpaIndustry && !isSpaIndustry(capabilities)) return false;
  if (item.hideWhenDrivingIndustry && isDrivingIndustry(capabilities)) return false;
  if (item.requireDrivingIndustry && !isDrivingIndustry(capabilities)) return false;
  if (item.requireDrivingFeature && !isDrivingFeatureEnabled(capabilities, item.requireDrivingFeature)) return false;
  if (item.requireSpaFeature && !isSpaFeatureEnabled(capabilities, item.requireSpaFeature)) return false;
  if (item.moduleAny?.length) {
    if (!item.moduleAny.some((key) => isModuleEnabledForNav(key, moduleEnabled))) return false;
  } else if (item.module && !isModuleEnabledForNav(item.module, moduleEnabled)) return false;
  if (item.reportKey && !canViewReport(item.reportKey, checkPermission)) return false;
  // Platform shell links are gated only by platformPermission / superAdminOnly above.
  // Do not also require ERP RBAC — platform-shell hasNavPermission is always false.
  if (item.platformPermission) {
    return true;
  }
  if (item.permissionAny?.length) {
    if (!item.permissionAny.some((code) => checkPermission(code))) return false;
  } else if (item.permission && !checkPermission(item.permission)) return false;
  if (
    !sidebarFeatureEnabled &&
    !item.permission &&
    !item.permissionAny?.length &&
    !item.reportKey
  ) {
    return false;
  }
  return true;
}
