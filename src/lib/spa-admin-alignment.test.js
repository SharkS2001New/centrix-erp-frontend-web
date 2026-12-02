import { describe, expect, it } from "vitest";
import { isNavItemVisible, isNavSectionVisible, navSections } from "@/lib/nav-config";
import { isOrgSettingsTabVisible } from "@/lib/org-settings-tabs";
import { buildWorkspaceNavSections } from "@/lib/workspace-nav";
import { industryById, industryForProfile } from "@/lib/erp-industries";

const spaCaps = {
  industry: "spa",
  deployment_profile: "spa_kinyozi",
  modules: { spa: true, admin: true, sales: true, inventory: true, "hospitality.backend": true },
};

function navContext(capabilities = spaCaps) {
  return {
    capabilities,
    hasPermission: () => true,
    hasNavPermission: () => true,
    isModuleEnabled: (key) => Boolean(capabilities.modules?.[key]),
    isSuperAdmin: () => false,
    requireTillFloat: false,
    user: { is_admin: true },
    organization: { company_code: "SPA" },
  };
}

describe("SPA & Kinyozi administration", () => {
  it("uses one Spa industry for Spa, Salon, and Kinyozi provisioning", () => {
    expect(industryById("spa")?.label).toBe("SPA, Salon & Kinyozi");
    expect(industryById("spa")?.description).toContain("nail art shops");
    expect(industryForProfile("spa_kinyozi")).toBe("spa");
  });

  it("hides shop and hotel settings that do not belong on a salon", () => {
    for (const tabId of ["sales", "external-pos", "mobile", "distribution", "whatsapp", "inventory", "procurement", "manager-approvals"]) {
      expect(isOrgSettingsTabVisible(tabId, spaCaps, { tenantSelfService: true })).toBe(false);
    }
    expect(isOrgSettingsTabVisible("general", spaCaps, { tenantSelfService: true })).toBe(true);
    expect(isOrgSettingsTabVisible("security", spaCaps, { tenantSelfService: true })).toBe(true);
    expect(isOrgSettingsTabVisible("hr", spaCaps, { tenantSelfService: true })).toBe(false);
    expect(
      isOrgSettingsTabVisible("hr", { ...spaCaps, modules: { ...spaCaps.modules, hr_payroll: true } }, { tenantSelfService: true }),
    ).toBe(true);
    expect(
      isOrgSettingsTabVisible(
        "manager-approvals",
        { ...spaCaps, modules: { ...spaCaps.modules, accounting: true } },
        { tenantSelfService: true },
      ),
    ).toBe(true);
  });

  it("hides till printing and hotel food settings in the admin menu", () => {
    const ctx = navContext();
    const org = navSections.find((section) => section.id === "admin_organization");
    const till = org.items.find((item) => item.href === "/admin/till-printing");
    const hotel = org.items.find((item) => item.href === "/admin/hotel-settings");
    expect(isNavItemVisible(till, ctx)).toBe(false);
    expect(isNavItemVisible(hotel, ctx)).toBe(false);
    expect(isNavItemVisible(org.items.find((item) => item.href === "/admin/company"), ctx)).toBe(true);
  });

  it("puts salon setup in Administration and salon work in the SPA menu", () => {
    const ctx = navContext();
    const retail = navContext({ industry: "commerce", deployment_profile: "small_shop", modules: { admin: true, sales: true } });
    const spaSettings = navSections
      .flatMap((section) => section.items)
      .find((item) => item.href === "/admin/spa-settings");
    expect(isNavItemVisible(spaSettings, ctx)).toBe(true);
    expect(isNavItemVisible(spaSettings, retail)).toBe(false);

    const spaNav = buildWorkspaceNavSections({
      capabilities: ctx.capabilities,
      navContext: ctx,
      workspaceId: "spa",
      isSuperAdmin: () => false,
    });
    const hrefs = spaNav.flatMap((section) => section.items.map((item) => item.href));
    expect(hrefs).toContain("/spa/appointments");
    expect(hrefs).not.toContain("/spa/settings");
    expect(hrefs).not.toContain("/admin/spa-settings");
  });

  it("maps driving school navigation into parent links with children and hides unused shop tools", () => {
    const drivingCaps = {
      industry: "driving",
      deployment_profile: "driving_school",
      modules: { driving: true, admin: true, sales: true, inventory: true },
      module_settings: { driving: { features: { vehicles: false, assessments: true, fees: true, expenses: true } } },
    };
    const ctx = navContext(drivingCaps);
    for (const tabId of ["sales", "external-pos", "inventory", "procurement"]) {
      expect(isOrgSettingsTabVisible(tabId, drivingCaps, { tenantSelfService: true })).toBe(false);
    }
    const drivingSettings = navSections.flatMap((section) => section.items).find((item) => item.href === "/admin/driving-settings");
    expect(isNavItemVisible(drivingSettings, ctx)).toBe(true);
    expect(isNavItemVisible(drivingSettings, navContext())).toBe(false);
    const schoolNav = buildWorkspaceNavSections({
      capabilities: drivingCaps,
      navContext: ctx,
      workspaceId: "driving",
      isSuperAdmin: () => false,
    });
    const hrefs = schoolNav.flatMap((section) => section.items.map((item) => item.href));
    const childHrefs = schoolNav.flatMap((section) => section.items.flatMap((item) => (item.children ?? []).map((child) => child.href)));
    expect(hrefs).toContain("/driving-school/reports");
    expect(hrefs).toContain("/driving-school/settings");
    expect(hrefs).not.toContain("/driving-school/branches");
    expect(hrefs).not.toContain("/driving-school/vehicles");
    expect(hrefs).toContain("/driving-school/assessments");
    expect(childHrefs).toContain("/driving-school/branches");
    expect(childHrefs).toContain("/driving-school/staff/salaries");
    expect(childHrefs).toContain("/driving-school/reports/outstanding");
  });

  it("does not put hotel operations in a salon admin menu", () => {
    const ctx = navContext();
    const ops = navSections.find((section) => section.id === "hospitality_ops");
    expect(isNavSectionVisible(ops, ctx)).toBe(false);
    const adminNav = buildWorkspaceNavSections({
      capabilities: ctx.capabilities,
      navContext: ctx,
      workspaceId: "admin",
      isSuperAdmin: () => false,
    });
    expect(adminNav.some((section) => section.id === "hospitality_ops")).toBe(false);
    expect(adminNav.some((section) => section.items?.some((item) => item.href === "/admin/till-printing"))).toBe(
      false,
    );
  });
});
