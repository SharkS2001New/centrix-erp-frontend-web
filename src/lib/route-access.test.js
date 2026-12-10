import { beforeEach, describe, expect, it, vi } from "vitest";
import { canAccessRoute, isBackofficePathDisabled } from "@/lib/route-access";
import { pathBelongsToWorkspace } from "@/lib/workspaces";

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

  it("blocks setup-type sidebar features unless the organization receives an override", () => {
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

    expect(canAccessRoute("/products", context)).toBe(false);
    expect(
      canAccessRoute("/products", {
        ...context,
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
    ).toBe(true);
  });

  it("allows admin settings for org administrator", () => {
    expect(
      canAccessRoute("/admin/settings", {
        ...baseCtx,
        user: { is_admin: true },
        capabilities: { ...baseCtx.capabilities, is_admin: true, modules: { admin: true, sales: true } },
        hasPermission: () => false,
      }),
    ).toBe(true);
  });

  it("denies admin settings without permission", () => {
    expect(
      canAccessRoute("/admin/settings", {
        ...baseCtx,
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
