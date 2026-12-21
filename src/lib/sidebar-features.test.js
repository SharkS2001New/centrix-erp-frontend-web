import { describe, expect, it } from "vitest";
import { isNavItemVisible, navSections } from "@/lib/nav-config";
import { isSidebarFeatureEnabled } from "@/lib/nav-feature-gates";
import { buildWorkspaceNavSections } from "@/lib/workspace-nav";
import {
  normalizeSidebarFeatures,
  SIDEBAR_FEATURE_CATALOG,
} from "@/lib/sidebar-features";

describe("sidebar feature limits", () => {
  it("leaves sidebar links unchanged unless a setup type enables limits", () => {
    expect(
      isSidebarFeatureEnabled(
        { module_settings: { sales: { sidebar_features: { "/products": false } } } },
        "/products",
      ),
    ).toBe(true);
  });

  it("hides unselected links and allows organization-specific grants", () => {
    const capabilities = {
      module_settings: {
        sales: {
          limit_sidebar_features: true,
          sidebar_features: { "/products": false, "/categories": true },
          sidebar_feature_overrides: { "/products": true },
        },
      },
    };

    expect(isSidebarFeatureEnabled(capabilities, "/products")).toBe(true);
    expect(isSidebarFeatureEnabled(capabilities, "/categories")).toBe(true);
    expect(isSidebarFeatureEnabled(capabilities, "/unconfigured-feature")).toBe(false);
  });

  it("does not hide a permitted sidebar link because of the feature limit", () => {
    const item = navSections
      .find((section) => section.id === "products")
      .items.find((navItem) => navItem.href === "/products");
    const context = {
      capabilities: {
        module_settings: {
          sales: {
            limit_sidebar_features: true,
            sidebar_features: { "/products": false },
          },
        },
      },
      hasPermission: () => true,
      hasNavPermission: () => true,
      isModuleEnabled: () => true,
      isSuperAdmin: () => false,
      user: {},
      organization: {},
    };

    expect(isNavItemVisible(item, context)).toBe(true);
    expect(
      isNavItemVisible(item, {
        ...context,
        capabilities: {
          module_settings: {
            sales: {
              ...context.capabilities.module_settings.sales,
              sidebar_feature_overrides: { "/products": true },
            },
          },
        },
      }),
    ).toBe(true);
    expect(
      isNavItemVisible(item, {
        ...context,
        hasPermission: () => false,
        hasNavPermission: () => false,
      }),
    ).toBe(false);
  });

  it("keeps permitted Admin links visible when setup-type features are limited", () => {
    const item = navSections
      .find((section) => section.id === "admin_organization")
      .items.find((navItem) => navItem.href === "/admin/branches");
    const capabilities = {
      modules: { admin: true },
      module_settings: {
        sales: {
          limit_sidebar_features: true,
          sidebar_features: { "/admin/branches": false },
        },
      },
    };
    const context = {
      capabilities,
      hasPermission: (code) => code === item.permission,
      hasNavPermission: (code) => code === item.permission,
      isModuleEnabled: (key) => Boolean(capabilities.modules[key]),
      isSuperAdmin: () => false,
      user: {},
      organization: { company_code: "DEMO" },
    };

    expect(isNavItemVisible(item, context)).toBe(true);
    const adminNav = buildWorkspaceNavSections({
      capabilities,
      navContext: context,
      workspaceId: "admin",
      isSuperAdmin: context.isSuperAdmin,
    });
    expect(adminNav.flatMap((section) => section.items.map((navItem) => navItem.href))).toContain(
      "/admin/branches",
    );

    const deniedContext = {
      ...context,
      hasPermission: () => false,
      hasNavPermission: () => false,
    };
    expect(
      isNavItemVisible(item, {
        ...deniedContext,
      }),
    ).toBe(false);
    const deniedAdminNav = buildWorkspaceNavSections({
      capabilities,
      navContext: deniedContext,
      workspaceId: "admin",
      isSuperAdmin: context.isSuperAdmin,
    });
    expect(
      deniedAdminNav.flatMap((section) => section.items.map((navItem) => navItem.href)),
    ).not.toContain("/admin/branches");
  });

  it("includes service labourers and casual payments in the Backoffice sidebar", () => {
    const capabilities = {
      service_sales_enabled: true,
      casual_earnings_enabled: true,
      modules: { sales: true },
    };
    const context = {
      capabilities,
      hasPermission: () => true,
      hasNavPermission: () => true,
      isModuleEnabled: () => true,
      isSuperAdmin: () => false,
      user: {},
      organization: {},
    };
    const backofficeNav = buildWorkspaceNavSections({
      capabilities,
      navContext: context,
      workspaceId: "backoffice",
      isSuperAdmin: context.isSuperAdmin,
    });
    const hrefs = backofficeNav.flatMap((section) => section.items.map((item) => item.href));

    expect(hrefs).toContain("/sales/labourers");
    expect(hrefs).toContain("/sales/casual-payments");
  });

  it("provides a default-on entry for each configured sidebar link", () => {
    const features = normalizeSidebarFeatures(null);

    expect(SIDEBAR_FEATURE_CATALOG.some((feature) => feature.key === "/products")).toBe(true);
    expect(features["/products"]).toBe(true);
    expect(normalizeSidebarFeatures(null, false)["/products"]).toBe(false);
  });
});
