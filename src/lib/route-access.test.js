import { beforeEach, describe, expect, it, vi } from "vitest";
import { canAccessRoute, isBackofficePathDisabled } from "@/lib/route-access";
import { pathBelongsToWorkspace } from "@/lib/workspaces";
import { buildAccessContext, resolveHasNavPermission, resolveHasPermission } from "@/lib/access-control";
import { isNavItemVisible, navSections } from "@/lib/nav-config";

vi.mock("@/lib/auth-storage", () => ({
  getStoredWorkspace: vi.fn(() => null),
  getStoredToken: vi.fn(() => null),
}));

import { getStoredWorkspace } from "@/lib/auth-storage";

const baseCtx = {
  hasPermission: () => true,
  isModuleEnabled: () => true,
  user: { is_admin: false },
  organization: {},
  capabilities: { modules: { sales: true, hr: true, inventory: true } },
  isSuperAdmin: () => false,
};

describe("route-access", () => {
  beforeEach(() => {
    getStoredWorkspace.mockReturnValue(null);
  });

  it("allows notifications for any authenticated user", () => {
    expect(canAccessRoute("/notifications", baseCtx)).toBe(true);
  });

  it("denies unknown sales routes without matching permission rules", () => {
    expect(
      canAccessRoute("/sales/unknown-module", {
        ...baseCtx,
        hasPermission: () => false,
      }),
    ).toBe(false);
  });

  it("limits labourer management to service-enabled commerce and distribution users", () => {
    const enabledCapabilities = {
      ...baseCtx.capabilities,
      service_sales_enabled: true,
    };
    const context = (hasPermission) => ({
      ...baseCtx,
      capabilities: enabledCapabilities,
      hasPermission,
    });

    expect(
      canAccessRoute(
        "/sales/labourers",
        context((code) => code === "sales.create"),
        { workspaceId: "backoffice" },
      ),
    ).toBe(true);
    expect(
      canAccessRoute(
        "/sales/labourers",
        context((code) => code === "sales.create"),
        { workspaceId: "distribution" },
      ),
    ).toBe(true);
    expect(
      canAccessRoute(
        "/sales/labourers",
        context((code) => code === "centrix_as_mobile.orders_card.create"),
        { workspaceId: "backoffice" },
      ),
    ).toBe(true);
    expect(
      canAccessRoute(
        "/sales/labourers",
        {
          ...context((code) => code === "sales.create"),
          capabilities: { ...enabledCapabilities, service_sales_enabled: false },
        },
        { workspaceId: "backoffice" },
      ),
    ).toBe(false);
    expect(
      canAccessRoute(
        "/sales/labourers",
        context((code) => code === "sales.create"),
        { workspaceId: "spa" },
      ),
    ).toBe(false);
  });

  it("limits intermediary management to enabled organizations and authorized users", () => {
    const capabilities = {
      ...baseCtx.capabilities,
      module_settings: { sales: { sales_rep_stock_enabled: true } },
    };
    const context = (permissions) => ({
      ...baseCtx,
      capabilities,
      hasPermission: (code) => permissions.includes(code),
    });

    expect(canAccessRoute("/sales/intermediaries", context(["inventory.manage"]))).toBe(true);
    expect(
      canAccessRoute("/sales/intermediaries", {
        ...context([]),
        user: { is_admin: true },
      }),
    ).toBe(true);
    expect(
      canAccessRoute("/sales/intermediaries", context([
        "intermediary_stock.intermediaries_card.view",
        "intermediary_stock.intermediaries_card.create",
        "intermediary_stock.intermediaries_card.edit",
      ])),
    ).toBe(true);
    expect(
      canAccessRoute("/sales/intermediaries", context([
        "intermediary_stock.intermediaries_card.view",
      ])),
    ).toBe(false);
    expect(
      canAccessRoute("/sales/intermediaries", {
        ...context(["inventory.manage"]),
        capabilities: {
          ...capabilities,
          module_settings: { sales: { sales_rep_stock_enabled: false } },
        },
      }),
    ).toBe(false);
  });

  it("allows profile", () => {
    expect(canAccessRoute("/profile", baseCtx)).toBe(true);
  });

  it("allows intermediary statements with inventory access and denies unrelated users", () => {
    const capabilities = {
      ...baseCtx.capabilities,
      industry: "commerce",
      modules: { ...baseCtx.capabilities.modules, "inventory.reports": true },
      module_settings: { sales: { sales_rep_stock_enabled: true } },
    };
    expect(pathBelongsToWorkspace("/reports/intermediary-statement", "backoffice")).toBe(true);
    expect(isBackofficePathDisabled("/reports/intermediary-statement", capabilities)).toBe(false);
    expect(
      canAccessRoute("/reports/intermediary-statement", {
        ...baseCtx,
        capabilities,
        hasPermission: (code) => code === "dashboard.inventory.view",
      }, { workspaceId: "backoffice" }),
    ).toBe(true);
    expect(
      canAccessRoute("/reports/intermediary-statement", {
        ...baseCtx,
        capabilities,
        hasPermission: () => false,
      }, { workspaceId: "backoffice" }),
    ).toBe(false);
    expect(
      canAccessRoute("/reports/intermediary-statement", {
        ...baseCtx,
        capabilities: { ...capabilities, industry: "spa" },
      }, { workspaceId: "backoffice" }),
    ).toBe(false);
  });

  it.each([
    "/reports/intermediary-sales",
    "/reports/intermediary-statement",
    "/reports/sales-rep-stock-movements",
  ])("denies %s when intermediary stock distribution is disabled", (path) => {
    expect(
      canAccessRoute(
        path,
        {
          ...baseCtx,
          capabilities: {
            ...baseCtx.capabilities,
            industry: "commerce",
            module_settings: { sales: { sales_rep_stock_enabled: false } },
          },
        },
        { workspaceId: "backoffice" },
      ),
    ).toBe(false);
  });

  it.each(["/inventory/stock-take", "/inventory/stock-take/123"])(
    "blocks %s when serialized inventory is enabled",
    (path) => {
      expect(canAccessRoute(path, {
        ...baseCtx,
        capabilities: {
          ...baseCtx.capabilities,
          module_settings: { sales: { serialized_inventory_enabled: true } },
        },
      })).toBe(false);
    },
  );

  it("keeps stock take available when serialized inventory is disabled", () => {
    expect(canAccessRoute("/inventory/stock-take", baseCtx)).toBe(true);
  });

  it.each(["/sales/end-of-day", "/sales/payments-breakdown"])(
    "allows %s with Backoffice create-order checkout and no External POS",
    (path) => {
      const capabilities = {
        modules: { sales: true, "sales.backend": true, "sales.pos": false },
        module_settings: { sales: { show_checkout_on_create_order: true } },
      };
      expect(
        canAccessRoute(path, {
          ...baseCtx,
          capabilities,
        }),
      ).toBe(true);
    },
  );

  it.each(["/sales/end-of-day", "/sales/payments-breakdown"])(
    "allows %s to users with Create Order permission",
    (path) => {
      const capabilities = {
        modules: { sales: true, "sales.backend": true, "sales.pos": false },
        module_settings: { sales: { show_checkout_on_create_order: true } },
      };
      expect(
        canAccessRoute(path, {
          ...baseCtx,
          hasPermission: (code) => code === "sales.orders.create",
          capabilities,
        }),
      ).toBe(true);
    },
  );

  it("denies Backoffice till reports when create-order checkout is disabled", () => {
    const capabilities = {
      modules: { sales: true, "sales.backend": true, "sales.pos": false },
      module_settings: { sales: { show_checkout_on_create_order: false } },
    };
    expect(
      canAccessRoute("/sales/end-of-day", {
        ...baseCtx,
        capabilities,
      }),
    ).toBe(false);
  });

  it("allows granted permissions to override limited sidebar features without bypassing route permissions", () => {
    const limitedCapabilities = {
      ...baseCtx.capabilities,
      module_settings: {
        sales: {
          limit_sidebar_features: true,
          sidebar_features: { "/products": false },
          sidebar_feature_overrides: {},
        },
      },
    };
    const context = { ...baseCtx, capabilities: limitedCapabilities };

    expect(canAccessRoute("/products", context)).toBe(true);
    expect(
      canAccessRoute("/products", {
        ...context,
        hasPermission: () => false,
      }),
    ).toBe(false);

    expect(
      canAccessRoute("/products", {
        ...context,
        hasPermission: () => false,
        capabilities: {
          ...limitedCapabilities,
          module_settings: {
            sales: {
              ...limitedCapabilities.module_settings.sales,
              sidebar_feature_overrides: { "/products": true },
            },
          },
        },
      }),
    ).toBe(false);
  });

  it("allows Company Profile when its permission is granted despite a limited sidebar feature", () => {
    const context = {
      ...baseCtx,
      capabilities: {
        ...baseCtx.capabilities,
        modules: { ...baseCtx.capabilities.modules, admin: true },
        module_settings: {
          sales: {
            limit_sidebar_features: true,
            sidebar_features: { "/admin/company": false },
          },
        },
      },
      hasPermission: (code) => code === "admin.company.view",
      isModuleEnabled: (key) => key === "admin",
    };

    expect(canAccessRoute("/admin/company", context, { workspaceId: "admin" })).toBe(true);
  });

  it("allows admin settings for an org administrator whose role grants access", () => {
    expect(
      canAccessRoute("/admin/settings", {
        ...baseCtx,
        user: { is_admin: true },
        capabilities: { ...baseCtx.capabilities, is_admin: true, modules: { admin: true, sales: true } },
        hasPermission: (code) => code === "admin.settings.view",
      }),
    ).toBe(true);
  });

  it("denies admin settings to an org administrator without permission", () => {
    expect(
      canAccessRoute("/admin/settings", {
        ...baseCtx,
        user: { is_admin: true },
        capabilities: { ...baseCtx.capabilities, is_admin: true, modules: { admin: true, sales: true } },
        hasPermission: () => false,
      }),
    ).toBe(false);
  });

  it("allows HR payroll when module and permission match", () => {
    expect(
      canAccessRoute("/hr/payroll", {
        ...baseCtx,
        hasPermission: (code) => code === "hr.payroll.view",
      }),
    ).toBe(true);
  });

  it.each([
    "/spa/admin/branches",
    "/spa/admin/users",
    "/spa/staff/payroll",
    "/spa/staff/payroll/runs/42",
  ])("allows the SPA workspace to host its embedded screen at %s", (path) => {
    expect(
      canAccessRoute(
        path,
        {
          ...baseCtx,
          capabilities: { ...baseCtx.capabilities, industry: "spa", modules: { spa: true } },
        },
        { workspaceId: "spa" },
      ),
    ).toBe(true);
  });

  it("allows new supplier when create permission is granted", () => {
    expect(
      canAccessRoute("/suppliers/new", {
        ...baseCtx,
        isModuleEnabled: (key) => key === "customers_suppliers",
        hasPermission: (code) => code === "purchasing.suppliers.create",
      }),
    ).toBe(true);
  });

  it("denies new supplier without create permission", () => {
    expect(
      canAccessRoute("/suppliers/new", {
        ...baseCtx,
        isModuleEnabled: (key) => key === "customers_suppliers",
        hasPermission: (code) => code === "purchasing.suppliers.view",
      }),
    ).toBe(false);
  });

  it("allows missed punches with its own permission", () => {
    expect(
      canAccessRoute("/hr/missed-punches", {
        ...baseCtx,
        hasPermission: (code) => code === "hr.missed_punches.view",
      }),
    ).toBe(true);
  });

  it("denies missed punches when only today's attendance is granted", () => {
    expect(
      canAccessRoute("/hr/missed-punches", {
        ...baseCtx,
        hasPermission: (code) => code === "hr.attendance.view",
      }),
    ).toBe(false);
  });

  it("allows Distribution drivers/vehicles when Field-sales fleet nav is hidden", () => {
    getStoredWorkspace.mockReturnValue("distribution");
    const ctx = {
      ...baseCtx,
      isModuleEnabled: (key) => key === "distribution",
      hasPermission: (code) =>
        code === "fulfillment.drivers.view" || code === "fulfillment.vehicles.view",
      capabilities: {
        modules: { distribution: true },
        distribution_ops_enabled: true,
        module_settings: {},
      },
    };

    expect(canAccessRoute("/fulfillment/drivers", ctx)).toBe(true);
    expect(canAccessRoute("/fulfillment/vehicles", ctx)).toBe(true);
  });

  it("denies paths that belong to another workspace (module-switch race)", () => {
    getStoredWorkspace.mockReturnValue("hr");
    expect(canAccessRoute("/inventory/products", baseCtx)).toBe(false);
    expect(canAccessRoute("/hr/payroll", {
      ...baseCtx,
      hasPermission: (code) => code === "hr.payroll.view",
    })).toBe(true);
  });

  it("allows checking a target workspace before stored workspace updates", () => {
    getStoredWorkspace.mockReturnValue("backoffice");
    expect(
      canAccessRoute("/hr/payroll", {
        ...baseCtx,
        hasPermission: (code) => code === "hr.payroll.view",
      }, { workspaceId: "hr" }),
    ).toBe(true);
  });
});

describe("organization administrator permission scope", () => {
  it("allows organization administrators when their role grants the permission", () => {
    const args = {
      user: { is_admin: true },
      organization: { id: 10, company_code: "DEMO" },
      capabilities: {
        is_admin: true,
        modules: { admin: true },
        assigned_permissions: { "admin.branches.view": true },
        permissions: { "admin.branches.view": true },
      },
      isSuperAdmin: () => false,
    };

    expect(resolveHasPermission({ ...args, code: "admin.branches.view" })).toBe(true);
    expect(resolveHasNavPermission({ ...args, code: "admin.branches.view" })).toBe(true);

    const context = buildAccessContext({
      ...args,
      requireTillFloat: false,
    });
    const branchItem = navSections.flatMap((section) => section.items)
      .find((item) => item.href === "/admin/branches");
    expect(isNavItemVisible(branchItem, context)).toBe(true);
    expect(canAccessRoute("/admin/branches", context, { workspaceId: "admin" })).toBe(true);
  });

  it("does not bypass missing role permissions for organization administrators", () => {
    const args = {
      user: { is_admin: true },
      organization: { id: 10, company_code: "DEMO" },
      capabilities: {
        is_admin: true,
        assigned_permissions: { "admin.branches.view": false },
        permissions: { "admin.branches.view": false },
      },
      isSuperAdmin: () => false,
    };

    expect(resolveHasPermission({ ...args, code: "admin.branches.view" })).toBe(false);
    expect(resolveHasNavPermission({ ...args, code: "admin.branches.view" })).toBe(false);
  });

  it("keeps other ERP permissions controlled by role permissions", () => {
    const args = {
      user: { is_admin: true },
      organization: { id: 10, company_code: "DEMO" },
      capabilities: {
        is_admin: true,
        assigned_permissions: { "sales.orders.create": false },
        permissions: { "sales.orders.create": false },
      },
      isSuperAdmin: () => false,
    };

    expect(resolveHasPermission({ ...args, code: "sales.orders.create" })).toBe(false);
    expect(resolveHasNavPermission({ ...args, code: "sales.orders.create" })).toBe(false);
  });

  it("does not grant ERP permissions to platform-shell users", () => {
    const args = {
      user: { is_super_admin: true },
      organization: { company_code: "PLATFORM", module_settings: { platform: true } },
      capabilities: { is_super_admin: true, is_admin: true },
      isSuperAdmin: () => true,
    };

    expect(resolveHasPermission({ ...args, code: "admin.branches.view" })).toBe(false);
    expect(resolveHasNavPermission({ ...args, code: "admin.branches.view" })).toBe(false);
  });
});
