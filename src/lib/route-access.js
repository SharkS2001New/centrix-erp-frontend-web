import { isNavItemVisible, navSections } from "@/lib/nav-config";
import { canViewReport, P } from "@/lib/permission-codes";
import {
  canViewAnySalesOrderQueue,
  canViewOrderQueue,
} from "@/lib/order-queue-permissions";
import {
  canAccessTenantOrganizationSettings,
  isAdministrationModuleEnabled,
  isOrgAdminSettingsPath,
  shouldHideOrgAdminFromPlatformSuperAdmin,
} from "@/lib/admin-scope";
import { isPlatformShellRoute, isPlatformShellUser } from "@/lib/platform-shell-access";
import {
  canAccessCentrixPaymentsConfiguration,
  isCentrixPaymentsEnabled,
} from "@/lib/platform-org-features";
import { isReportModuleEnabled } from "@/lib/backoffice-finance-reports";
import { anyReportsModuleEnabled } from "@/lib/module-registry";
import { getStoredWorkspace } from "@/lib/auth-storage";
import { isBackofficeSectionEnabled } from "@/lib/backoffice-sections";
import { isAccountingSectionEnabled, isHrSectionEnabled } from "@/lib/menu-groups";
import {
  isSidebarFeatureEnabled,
  isTillOperationsEnabled,
} from "@/lib/nav-feature-gates";
import { WORKSPACE_SECTION_IDS, defaultWorkspaceId, pathBelongsToWorkspace } from "@/lib/workspaces";
import { canAccessAccountingRoute } from "@/lib/finance-settings";
import { isSerializedInventoryEnabled } from "@/lib/inventory-settings";
import { isCashAdvanceDeductionsEnabled } from "@/lib/hr-settings";
import { reportVisibleForCatalog } from "@/lib/reports/catalog-ui";

function flattenNavItems() {
  const items = [];
  for (const section of navSections) {
    for (const item of section.items) {
      items.push({
        ...item,
        module: item.module ?? section.module ?? null,
      });
    }
  }
  return items.sort((a, b) => b.href.length - a.href.length);
}

let navRouteRulesCache = null;

function getNavRouteRules() {
  if (!navRouteRulesCache) {
    navRouteRulesCache = flattenNavItems().filter((item) => item.href);
  }
  return navRouteRulesCache;
}

const REPORT_ROUTE_RULES = [
  { prefix: "/reports/builder", permission: P.reports.builder.view },
  { prefix: "/reports/custom", permission: P.reports.builder.view },
  { prefix: "/reports/customer-statement", permission: P.reports.customer_statement.view },
  { prefix: "/reports/supplier-statement", permission: P.purchasing.suppliers.view },
  { prefix: "/reports/intermediary-statement", permission: P.dashboard.inventory.view },
  { prefix: "/reports", permission: P.reports.hub.view, exact: true },
];

const POS_ROUTE_RULES = [
  { prefix: "/pos", permission: P.pos.terminal.view },
  {
    prefix: "/hotel-bar-pos",
    permission: P.hotel_bar_pos.terminal.view,
  },
  {
    prefix: "/sales/pos",
    // Backoffice create order — cashiers use External POS (/pos), not this route.
    permission: P.sales.orders.create,
  },
  {
    prefix: "/sales/end-of-day",
    permission: P.pos.end_of_day.view,
    altPermissions: [P.reports.hub.view, P.sales.orders.create],
  },
  {
    prefix: "/sales/payments-breakdown",
    permission: P.pos.payments_breakdown.view,
    altPermissions: [
      P.pos.end_of_day.view,
      P.pos.till_management.view,
      P.sales.orders.create,
    ],
  },
];

/** Hospitality backoffice pages that need explicit route rules (not only nav flatten). */
export const HOSPITALITY_ROUTE_RULES = [
  {
    prefix: "/hospitality/payments-breakdown",
    permission: P.hospitality.payments_breakdown.view,
    altPermissions: [P.hospitality.reports.view],
  },
  {
    prefix: "/hospitality/end-of-day",
    permission: P.hospitality.reports.view,
  },
  {
    prefix: "/hospitality/orders",
    permission: P.hospitality.orders.view,
    altPermissions: [
      P.hospitality.dashboard.view,
      P.hospitality.reports.view,
      P.hotel_bar_pos.checks.view,
      P.hospitality.settings.view,
    ],
  },
];

/** Suppliers list nav is exact — child paths need explicit rules. */
function canAccessSupplierSubroute(pathname, ctx) {
  if (!pathname.startsWith("/suppliers/")) return null;
  if (!ctx.isModuleEnabled("customers_suppliers")) return false;

  if (pathname === "/suppliers/new") {
    return ctx.hasPermission(P.purchasing.suppliers.create);
  }

  if (/^\/suppliers\/[^/]+\/edit$/.test(pathname)) {
    return ctx.hasPermission(P.purchasing.suppliers.edit);
  }

  if (/^\/suppliers\/[^/]+$/.test(pathname)) {
    return ctx.hasPermission(P.purchasing.suppliers.view);
  }

  return null;
}

/**
 * @param {string} pathname
 * @param {{ hasPermission: (code: string) => boolean, isModuleEnabled: (key: string) => boolean, user?: object, organization?: object, capabilities?: object, requireTillFloat?: boolean, isSuperAdmin?: () => boolean }} ctx
 * @param {{ workspaceId?: string | null }} [options]
 *        Optional target workspace for access checks during module switch
 *        (before setStoredWorkspace updates). Defaults to the stored workspace.
 */
function workspacesOwningSection(sectionId) {
  return Object.entries(WORKSPACE_SECTION_IDS)
    .filter(([, ids]) => ids.includes(sectionId))
    .map(([workspaceId]) => workspaceId);
}

/** Hide a URL when it belongs only to a Backoffice sidebar section this organization turned off. */
export function isBackofficePathDisabled(pathname, capabilities, hasPermission) {
  const path = String(pathname || "").split(/[?#]/)[0];
  if (!path) return false;

  let blocked = false;
  let allowedElsewhere = false;

  for (const section of navSections) {
    for (const item of section.items ?? []) {
      const href = String(item.href || "").split(/[?#]/)[0];
      if (!href) continue;
      const matches = item.exact ? path === href : path === href || path.startsWith(`${href}/`);
      if (!matches) continue;

      const owners = workspacesOwningSection(section.id).filter(
        (workspaceId) => workspaceId !== "hospitality_backoffice" && workspaceId !== "hotel_bar_pos",
      );
      const onlyOwner = owners.length === 1 ? owners[0] : null;
      const sidebarFeatureOff = !isSidebarFeatureEnabled(
        capabilities,
        item.sidebarFeatureKey ?? item.href,
      );
      const itemPermissions = item.permissionAny?.length
        ? item.permissionAny
        : item.permission
          ? [item.permission]
          : [];
      const permissionOverridesSidebarFeature =
        itemPermissions.length > 0 &&
        typeof hasPermission === "function" &&
        itemPermissions.some((permission) => hasPermission(permission));
      const featureOff = sidebarFeatureOff && !permissionOverridesSidebarFeature;
      const sectionOff = featureOff ||
        (onlyOwner === "backoffice" && !isBackofficeSectionEnabled(capabilities, section.id)) ||
        (onlyOwner === "hr" && !isHrSectionEnabled(capabilities, section.id)) ||
        (onlyOwner === "accounting" && !isAccountingSectionEnabled(capabilities, section.id));
      if (sectionOff) {
        blocked = true;
      } else if (owners.length > 0) {
        allowedElsewhere = true;
      }
    }
  }

  return blocked && !allowedElsewhere;
}

export function canAccessRoute(pathname, ctx, options = {}) {
  if (!pathname || pathname === "/login") return true;

  if (isPlatformShellUser(ctx)) {
    return isPlatformShellRoute(pathname);
  }

  const normalizedPath = String(pathname).split(/[?#]/)[0].replace(/\/+$/, "");
  if (
    isSerializedInventoryEnabled(ctx?.capabilities) &&
    (normalizedPath === "/inventory/stock-take" ||
      normalizedPath.startsWith("/inventory/stock-take/"))
  ) {
    return false;
  }

  if (isBackofficePathDisabled(pathname, ctx?.capabilities, ctx?.hasPermission)) return false;

  if (pathname === "/admin/settings" || pathname.startsWith("/admin/settings/")) {
    return canAccessTenantOrganizationSettings({
      organization: ctx.organization,
      isSuperAdmin: ctx.isSuperAdmin,
      hasPermission: ctx.hasPermission,
      user: ctx.user,
      capabilities: ctx.capabilities,
    });
  }

  if (pathname === "/admin/themes" || pathname.startsWith("/admin/themes/")) {
    return canAccessTenantOrganizationSettings({
      organization: ctx.organization,
      isSuperAdmin: ctx.isSuperAdmin,
      hasPermission: ctx.hasPermission,
      user: ctx.user,
      capabilities: ctx.capabilities,
    });
  }

  if (
    pathname === "/admin/kra-settings" ||
    pathname.startsWith("/admin/kra-settings/") ||
    pathname === "/admin/mpesa-settings" ||
    pathname.startsWith("/admin/mpesa-settings/") ||
    pathname === "/admin/mpesa-paybills" ||
    pathname.startsWith("/admin/mpesa-paybills/") ||
    pathname === "/admin/equity-accounts" ||
    pathname.startsWith("/admin/equity-accounts/")
  ) {
    if (
      canAccessCentrixPaymentsConfiguration({
        user: ctx.user,
        capabilities: ctx.capabilities,
        hasPermission: ctx.hasPermission,
      })
    ) {
      return true;
    }
    return canAccessTenantOrganizationSettings({
      organization: ctx.organization,
      isSuperAdmin: ctx.isSuperAdmin,
      hasPermission: ctx.hasPermission,
      user: ctx.user,
      capabilities: ctx.capabilities,
    });
  }

  if (
    pathname === "/centrix-payments/settings" ||
    pathname.startsWith("/centrix-payments/settings/") ||
    pathname === "/centrix-payments/settings/mpesa" ||
    pathname.startsWith("/centrix-payments/settings/mpesa/") ||
    pathname === "/centrix-payments/settings/paybills" ||
    pathname.startsWith("/centrix-payments/settings/paybills/") ||
    pathname === "/centrix-payments/settings/equity" ||
    pathname.startsWith("/centrix-payments/settings/equity/")
  ) {
    if (!isCentrixPaymentsEnabled(ctx.capabilities)) return false;
    return canAccessCentrixPaymentsConfiguration({
      user: ctx.user,
      capabilities: ctx.capabilities,
      hasPermission: ctx.hasPermission,
    });
  }

  if (
    pathname.startsWith("/centrix-payments") &&
    !isCentrixPaymentsEnabled(ctx.capabilities)
  ) {
    return false;
  }

  if (
    (pathname.startsWith("/admin") || isOrgAdminSettingsPath(pathname)) &&
    !isAdministrationModuleEnabled(ctx.capabilities)
  ) {
    return false;
  }

  const workspaceId =
    options.workspaceId !== undefined
      ? options.workspaceId
      : (getStoredWorkspace() ?? defaultWorkspaceId(ctx.capabilities, ctx));

  const spaPath = pathname === "/spa" || pathname.startsWith("/spa/");
  const spaOrg = ctx.capabilities?.industry === "spa" || workspaceId === "spa";
  if (spaPath && spaOrg) {
    return true;
  }

  const drivingPath = pathname === "/driving-school" || pathname.startsWith("/driving-school/");
  const drivingOrg = ctx.capabilities?.industry === "driving" || workspaceId === "driving";
  if (drivingPath && drivingOrg) {
    return true;
  }

  if (workspaceId && !pathBelongsToWorkspace(pathname, workspaceId)) {
    return false;
  }

  if (!canAccessAccountingRoute(pathname, ctx.capabilities?.module_settings)) {
    return false;
  }

  if (
    (pathname === "/hr/cash-advances" || pathname.startsWith("/hr/cash-advances/")) &&
    !isCashAdvanceDeductionsEnabled(ctx.capabilities?.module_settings)
  ) {
    return false;
  }

  const salesOrderQueueMatch = pathname.match(/^\/sales\/orders\/queues\/([^/]+)$/);
  if (salesOrderQueueMatch) {
    const check =
      typeof ctx.hasNavPermission === "function" ? ctx.hasNavPermission : ctx.hasPermission;
    return canViewOrderQueue(salesOrderQueueMatch[1], check);
  }

  if (pathname === "/sales/orders") {
    const check =
      typeof ctx.hasNavPermission === "function" ? ctx.hasNavPermission : ctx.hasPermission;
    return canViewOrderQueue("all", check);
  }

  if (
    pathname === "/sales/intermediaries" ||
    pathname.startsWith("/sales/intermediaries/")
  ) {
    if (!ctx.capabilities?.module_settings?.sales?.sales_rep_stock_enabled) {
      return false;
    }
    return (
      Boolean(ctx.user?.is_admin || ctx.capabilities?.is_admin) ||
      ctx.hasPermission(P.inventory.manage) ||
      (ctx.hasPermission(P.intermediary_stock.intermediaries_card.view) &&
        ctx.hasPermission(P.intermediary_stock.intermediaries_card.create) &&
        ctx.hasPermission(P.intermediary_stock.intermediaries_card.edit))
    );
  }

  if (/^\/sales\/orders\/[^/]+$/.test(pathname)) {
    const check =
      typeof ctx.hasNavPermission === "function" ? ctx.hasNavPermission : ctx.hasPermission;
    return canViewAnySalesOrderQueue(check);
  }

  if (
    isOrgAdminSettingsPath(pathname) &&
    shouldHideOrgAdminFromPlatformSuperAdmin({
      organization: ctx.organization,
      isSuperAdmin: ctx.isSuperAdmin,
    })
  ) {
    return false;
  }

  for (const rule of POS_ROUTE_RULES) {
    if (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) {
      if (
        (rule.prefix === "/sales/end-of-day" ||
          rule.prefix === "/sales/payments-breakdown") &&
        !isTillOperationsEnabled(ctx.capabilities)
      ) {
        return false;
      }
      if (ctx.hasPermission(rule.permission)) return true;
      if (rule.altPermissions?.some((code) => ctx.hasPermission(code))) return true;
      return false;
    }
  }

  for (const rule of HOSPITALITY_ROUTE_RULES) {
    if (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) {
      if (ctx.hasPermission(rule.permission)) return true;
      if (rule.altPermissions?.some((code) => ctx.hasPermission(code))) return true;
      return false;
    }
  }

  for (const rule of REPORT_ROUTE_RULES) {
    const matches = rule.exact
      ? pathname === rule.prefix
      : pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`);
    if (!matches) continue;

    if (rule.prefix === "/reports" && rule.exact) {
      return ctx.hasPermission(rule.permission) && anyReportsModuleEnabled(ctx.capabilities?.modules);
    }

    if (rule.prefix === "/reports/customer-statement") {
      return (
        ctx.hasPermission(P.reports.customer_statement.view) ||
        ctx.hasPermission(P.customers.customers.view) ||
        ctx.hasPermission(P.reports.hub.view)
      );
    }

    if (rule.prefix === "/reports/supplier-statement") {
      return (
        ctx.hasPermission(P.purchasing.suppliers.view) ||
        ctx.hasPermission(P.reports.hub.view)
      );
    }

    if (rule.prefix === "/reports/intermediary-statement") {
      if (!ctx.capabilities?.module_settings?.sales?.sales_rep_stock_enabled) {
        return false;
      }
      if (ctx.capabilities?.industry && ctx.capabilities.industry !== "commerce") {
        return false;
      }

      return (
        ctx.hasPermission(P.dashboard.inventory.view) ||
        ctx.hasPermission(P.inventory.manage) ||
        ctx.hasPermission(P.reports.stock_transfers.view) ||
        ctx.hasPermission(P.sales.orders.create) ||
        ctx.hasPermission(P.reports.hub.view)
      );
    }

    if (rule.prefix === "/reports/builder" || rule.prefix === "/reports/custom") {
      return ctx.hasPermission(rule.permission);
    }
  }

  const reportMatch = pathname.match(/^\/reports\/([^/]+)$/);
  if (reportMatch) {
    const slug = reportMatch[1];
    if (!reportVisibleForCatalog(slug, ctx.capabilities)) {
      return false;
    }
    if (!isReportModuleEnabled(slug, ctx.isModuleEnabled)) {
      return false;
    }
    return canViewReport(slug, ctx.hasPermission);
  }

  const supplierSubroute = canAccessSupplierSubroute(pathname, ctx);
  if (supplierSubroute !== null) {
    return supplierSubroute;
  }

  const matchingItems = getNavRouteRules().filter((rule) =>
    rule.exact ? pathname === rule.href : pathname === rule.href || pathname.startsWith(`${rule.href}/`),
  );

  if (matchingItems.length === 0) {
    if (pathname === "/profile" || pathname.startsWith("/profile/")) {
      return true;
    }

    if (pathname === "/notifications" || pathname.startsWith("/notifications/")) {
      return true;
    }

    const strictModulePrefixes = [
      "/sales/",
      "/inventory/",
      "/fulfillment/",
      "/hr/",
      "/accounting/",
      "/lpo/",
      "/customers/",
      "/products/",
      "/suppliers/",
      "/purchasing/",
    ];

    if (strictModulePrefixes.some((prefix) => pathname.startsWith(prefix))) {
      return false;
    }

    return true;
  }

  // Same href can appear in multiple workspaces (e.g. Drivers/Vehicles under Field sales
  // and Distribution). Prefer the longest match, then allow if any of those defs is visible.
  const bestLen = matchingItems[0].href.length;
  return matchingItems
    .filter((item) => item.href.length === bestLen)
    .some((item) => isNavItemVisible(item, ctx));
}
