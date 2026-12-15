"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiRequest, ApiError } from "@/lib/api";
import { AdminBreadcrumb } from "@/components/admin/admin-breadcrumb";
import {
  OrganizationConfigTabs,
  modulesForProfile,
  salesPlatformFromApi,
  defaultSalesPlatformState,
  defaultPayrollPlatformState,
  payrollPlatformFromApi,
  payrollPlatformToApi,
} from "@/components/admin/organization-register-form";
import { CatalogPageShell, PrimaryButton } from "@/components/catalog/catalog-shared";
import { buildDomainChildrenMap, normalizeDomainModules, patchEnabledModules } from "@/lib/module-registry";
import { applicationsFromEnabledModules } from "@/lib/workspace-modules";
import {
  DEFAULT_INDUSTRY,
  defaultProfileForIndustry,
  industryForProfile,
  normalizeIndustries,
  profilesForIndustry,
} from "@/lib/erp-industries";
import { menuGroupStateFromProfile } from "@/lib/menu-groups";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useAuth } from "@/contexts/auth-context";
import { useConfirm } from "@/contexts/confirm-context";
import { periodEndForPlanInterval, isAnnualBillingInterval } from "@/lib/provision-subscription";

export default function ManageOrganizationPage() {
  const params = useParams();
  const orgId = params?.id;
  const { refreshCapabilities, organization: sessionOrganization } = useAuth();
  const confirm = useConfirm();
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoGeneratedAt, setDemoGeneratedAt] = useState(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetConfirmation, setResetConfirmation] = useState("");
  const [confirmLiveReset, setConfirmLiveReset] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [organization, setOrganization] = useState(null);
  const [moduleOptions, setModuleOptions] = useState([]);
  const [profilePresets, setProfilePresets] = useState([]);
  const [industries, setIndustries] = useState([]);
  const [industry, setIndustry] = useState(DEFAULT_INDUSTRY);
  const [businessCategory, setBusinessCategory] = useState("other");
  const [productCatalogueMode, setProductCatalogueMode] = useState("standard");
  const [deploymentProfile, setDeploymentProfile] = useState("wholesale_retail");
  const [enabledModules, setEnabledModules] = useState({});
  const [salesPlatform, setSalesPlatform] = useState(null);
  const [payrollPlatform, setPayrollPlatform] = useState(null);
  const [orgActive, setOrgActive] = useState(true);
  const [orgLive, setOrgLive] = useState(false);
  const [billingCyclePreference, setBillingCyclePreference] = useState("both");

  const [orgName, setOrgName] = useState("");
  const [orgEmail, setOrgEmail] = useState("");
  const [primaryTel, setPrimaryTel] = useState("");
  const [secondaryTel, setSecondaryTel] = useState("");
  const [addnTel1, setAddnTel1] = useState("");
  const [addnTel2, setAddnTel2] = useState("");
  const [orgAddress, setOrgAddress] = useState("");
  const [orgPin, setOrgPin] = useState("");
  const [vatRegno, setVatRegno] = useState("");
  const [administrationEnabled, setAdministrationEnabled] = useState(true);
  const [enableTabWorkspace, setEnableTabWorkspace] = useState(true);

  const domainChildrenMap = useMemo(() => buildDomainChildrenMap(moduleOptions), [moduleOptions]);

  const tenantValues = {
    company_code: organization?.company_code ?? "",
    org_name: orgName,
    org_email: orgEmail,
    primary_tel: primaryTel,
    secondary_tel: secondaryTel,
    addn_tel1: addnTel1,
    addn_tel2: addnTel2,
    org_address: orgAddress,
    org_pin: orgPin,
    vat_regno: vatRegno,
    business_category: businessCategory,
    product_catalogue_mode: productCatalogueMode,
  };

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const [optionsRes, orgRes] = await Promise.all([
        apiRequest("/admin/organizations/provision-options"),
        apiRequest(`/admin/organizations/${orgId}`),
      ]);
      setProfilePresets(optionsRes.profiles ?? []);
      setModuleOptions(optionsRes.modules ?? []);
      const industryList = normalizeIndustries(optionsRes.industries);
      setIndustries(industryList);
      const org = orgRes.organization ?? {};
      setOrganization(org);
      const childrenMap = buildDomainChildrenMap(optionsRes.modules ?? []);
      const nextProfile = org.deployment_profile ?? "wholesale_retail";
      setDeploymentProfile(nextProfile);
      setIndustry(
        org.industry ??
          orgRes.capabilities?.industry ??
          industryForProfile(nextProfile, industryList, optionsRes.profiles ?? []),
      );
      setBusinessCategory(org.business_category === "shop" ? "shop" : "other");
      setProductCatalogueMode(org.product_catalogue_mode === "style_size" ? "style_size" : "standard");
      setEnabledModules(normalizeDomainModules(orgRes.effective_modules ?? {}, childrenMap));
      setAdministrationEnabled(Boolean(orgRes.effective_modules?.admin));
      setEnableTabWorkspace(orgRes.capabilities?.platform_tab_workspace_enabled !== false);
      setSalesPlatform(salesPlatformFromApi(orgRes.sales_platform));
      setPayrollPlatform(payrollPlatformFromApi(orgRes.payroll_platform));
      setOrgActive(org.is_active !== false);
      setOrgLive(org.is_live === true);
      setBillingCyclePreference(
        ["monthly", "yearly"].includes(org.billing_cycle_preference)
          ? org.billing_cycle_preference
          : "both",
      );
      setOrgName(org.org_name ?? "");
      setOrgEmail(org.org_email ?? "");
      setPrimaryTel(org.primary_tel ?? "");
      setSecondaryTel(org.secondary_tel ?? "");
      setAddnTel1(org.addn_tel1 ?? "");
      setAddnTel2(org.addn_tel2 ?? "");
      setOrgAddress(org.org_address ?? "");
      setOrgPin(org.org_pin ?? "");
      setVatRegno(org.vat_regno ?? "");
      setDemoGeneratedAt(orgRes.organization?.module_settings?.platform_demo?.generated_at ?? null);
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Failed to load organization.");
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  function onTenantChange(field, value) {
    const map = {
      org_name: setOrgName,
      org_email: setOrgEmail,
      primary_tel: setPrimaryTel,
      secondary_tel: setSecondaryTel,
      addn_tel1: setAddnTel1,
      addn_tel2: setAddnTel2,
      org_address: setOrgAddress,
      org_pin: setOrgPin,
      vat_regno: setVatRegno,
      business_category: setBusinessCategory,
      product_catalogue_mode: setProductCatalogueMode,
    };
    map[field]?.(value);
  }

  function onIndustryChange(nextIndustry) {
    setIndustry(nextIndustry);
    if (nextIndustry !== "commerce") {
      setProductCatalogueMode("standard");
      setSalesPlatform((prev) => ({
        ...prev,
        serialized_inventory_enabled: false,
      }));
    }
    const industryProfiles = profilesForIndustry(profilePresets, nextIndustry, industries);
    const nextProfile =
      industryProfiles.find((p) => p.key === defaultProfileForIndustry(nextIndustry, industries))?.key ??
      industryProfiles[0]?.key ??
      deploymentProfile;
    setDeploymentProfile(nextProfile);
    // Keep current application customizations; use "Apply setup type defaults" to re-baseline.
  }

  function onProfileChange(nextProfile) {
    setIndustry(industryForProfile(nextProfile, industries, profilePresets));
    setDeploymentProfile(nextProfile);
    // Keep current application customizations; use "Apply setup type defaults" to re-baseline.
  }

  async function applySetupTypeDefaults() {
    const preset = profilePresets.find((profile) => profile.key === deploymentProfile);
    const ok = await confirm({
      title: "Apply setup type defaults?",
      message:
        "This replaces this organisation’s applications, sales platform, and payroll defaults with the selected setup type baseline. Per-org custom toggles will be overwritten.",
      confirmLabel: "Apply defaults",
    });
    if (!ok) return;
    setEnabledModules(
      modulesForProfile(
        profilePresets,
        deploymentProfile,
        moduleOptions,
        salesPlatform?.enable_mobile_orders !== false,
      ),
    );
    setSalesPlatform({
      ...defaultSalesPlatformState(deploymentProfile, preset?.default_sales_platform),
      ...menuGroupStateFromProfile(preset),
    });
    setPayrollPlatform(
      payrollPlatformFromApi(preset?.default_payroll_platform ?? defaultPayrollPlatformState()),
    );
    notifySuccess("Setup type defaults applied locally — save to persist.");
  }

  function toggleModule(key) {
    setEnabledModules((prev) => patchEnabledModules(prev, { [key]: !prev[key] }, domainChildrenMap));
  }

  async function onSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest(`/admin/organizations/${orgId}`, {
        method: "PATCH",
        body: {
          org_name: orgName,
          org_email: orgEmail,
          primary_tel: primaryTel,
          secondary_tel: secondaryTel || null,
          addn_tel1: addnTel1 || null,
          addn_tel2: addnTel2 || null,
          org_address: orgAddress,
          org_pin: orgPin || null,
          vat_regno: vatRegno || null,
          business_category: businessCategory,
          product_catalogue_mode: industry === "commerce" ? productCatalogueMode : "standard",
          deployment_profile: deploymentProfile,
          applications: applicationsFromEnabledModules(enabledModules),
          sales_platform: salesPlatform,
          payroll_platform: payrollPlatformToApi(payrollPlatform ?? defaultPayrollPlatformState()),
          is_active: orgActive,
          billing_cycle_preference: billingCyclePreference,
          // Applications payload is the org customization; never wipe from setup type on save.
          apply_setup_defaults: false,
        },
      });
      const org = res.organization ?? null;
      setOrganization(org);
      const childrenMap = buildDomainChildrenMap(moduleOptions);
      setEnabledModules(normalizeDomainModules(res.effective_modules ?? enabledModules, childrenMap));
      setAdministrationEnabled(Boolean(res.effective_modules?.admin));
      setEnableTabWorkspace(enableTabWorkspace);
      setSalesPlatform(salesPlatformFromApi(res.sales_platform));
      setPayrollPlatform(payrollPlatformFromApi(res.payroll_platform));
      setOrgActive(org?.is_active !== false);
      setBillingCyclePreference(
        ["monthly", "yearly"].includes(org?.billing_cycle_preference)
          ? org.billing_cycle_preference
          : billingCyclePreference,
      );
      setOrgName(org?.org_name ?? orgName);
      setOrgEmail(org?.org_email ?? orgEmail);
      setPrimaryTel(org?.primary_tel ?? primaryTel);
      setSecondaryTel(org?.secondary_tel ?? "");
      setAddnTel1(org?.addn_tel1 ?? "");
      setAddnTel2(org?.addn_tel2 ?? "");
      setOrgAddress(org?.org_address ?? orgAddress);
      setOrgPin(org?.org_pin ?? "");
      setVatRegno(org?.vat_regno ?? "");
      setBusinessCategory(org?.business_category === "shop" ? "shop" : "other");
      setProductCatalogueMode(org?.product_catalogue_mode === "style_size" ? "style_size" : "standard");

      try {
        await apiRequest(`/admin/organizations/${orgId}/settings/general`, {
          method: "PATCH",
          body: { enable_tab_workspace: Boolean(enableTabWorkspace) },
        });
      } catch (settingsError) {
        const detail = settingsError instanceof ApiError ? ` ${settingsError.message}` : "";
        notifyError(
          `Organization configuration was saved, but the workspace setting could not be saved.${detail}`,
        );
        return;
      }

      notifySuccess("Organization configuration saved.");
      // If this is the signed-in org, refresh session capabilities so nav updates immediately.
      if (String(sessionOrganization?.id ?? "") === String(orgId)) {
        try {
          await refreshCapabilities({ force: true });
        } catch (refreshError) {
          const detail = refreshError instanceof ApiError ? ` ${refreshError.message}` : "";
          notifyError(
            `Organization configuration was saved, but session capabilities could not be refreshed.${detail}`,
          );
        }
      }
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Could not save organization.");
    } finally {
      setSaving(false);
    }
  }

  async function generateDemoData() {
    if (!orgId || demoBusy) return;
    const ok = await confirm({
      title: "Generate demo data?",
      message: "Sample records are added to this organisation only. The organisation, its users, and its settings stay as they are. Generating again replaces the previous sample.",
      confirmLabel: "Generate demo data",
    });
    if (!ok) return;
    setDemoBusy(true);
    try {
      const res = await apiRequest(`/admin/organizations/${orgId}/demo-data`, { method: "POST" });
      setDemoGeneratedAt(res?.generated_at ?? null);
      notifySuccess(res?.message ?? "Demo data is ready for this organisation.");
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Could not generate demo data.");
    } finally {
      setDemoBusy(false);
    }
  }

  async function removeDemoData() {
    if (!orgId || demoBusy) return;
    const ok = await confirm({
      title: "Remove demo data?",
      message: "This removes the sample records added for this organisation. The organisation and its real records stay.",
      confirmLabel: "Remove demo data",
      destructive: true,
    });
    if (!ok) return;
    setDemoBusy(true);
    try {
      const res = await apiRequest(`/admin/organizations/${orgId}/demo-data`, { method: "DELETE" });
      setDemoGeneratedAt(null);
      notifySuccess(res?.message ?? "Demo data was removed.");
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Could not remove demo data.");
    } finally {
      setDemoBusy(false);
    }
  }

  async function toggleLiveOrganization() {
    if (!orgId || saving) return;
    const nextIsLive = !orgLive;
    const ok = await confirm({
      title: nextIsLive ? "Mark as a live organization?" : "Mark as a non-live organization?",
      message: nextIsLive
        ? "Demo-data generation will be disabled for this organization. Its existing data will not change."
        : "Demo-data generation will be enabled again for this organization.",
      confirmLabel: nextIsLive ? "Mark as live" : "Mark as non-live",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await apiRequest(`/admin/organizations/${orgId}`, {
        method: "PATCH",
        body: { is_live: nextIsLive },
      });
      if (nextIsLive) {
        const subRes = await apiRequest(`/admin/organizations/${orgId}/platform-subscription`, {
          loading: false,
        }).catch(() =>
          apiRequest(`/admin/organizations/${orgId}/subscription`, {
            loading: false,
          }).catch(() => null),
        );
        const sub = subRes?.data ?? subRes?.subscription ?? (subRes?.id ? subRes : null);
        if (sub?.id && (sub.status === "trialing" || sub.is_trial === true)) {
          const start = new Date().toISOString().slice(0, 10);
          const interval = sub.plan?.interval;
          await apiRequest(`/admin/platform-subscriptions/${sub.id}`, {
            method: "PATCH",
            body: {
              status: "active",
              is_trial: false,
              trial_ends_at: null,
              trial_days: null,
              current_period_start: start,
              current_period_end: periodEndForPlanInterval(start, interval),
              billing_cycle: isAnnualBillingInterval(interval) ? "yearly" : "monthly",
            },
          });
        }
      }
      setOrgLive(res.organization?.is_live === true);
      setOrganization(res.organization ?? organization);
      if (String(sessionOrganization?.id ?? "") === String(orgId)) {
        await refreshCapabilities({ force: true });
      }
      notifySuccess(nextIsLive ? "Organization marked as live." : "Organization marked as non-live.");
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Could not update live organization status.");
    } finally {
      setSaving(false);
    }
  }

  async function resetOrganization() {
    if (!orgId || resetBusy) return;
    if (resetConfirmation !== organization?.org_name) {
      notifyError("Type the organization name exactly to confirm the reset.");
      return;
    }
    if (orgLive && !confirmLiveReset) {
      notifyError("Confirm that you understand this live organization will be reset.");
      return;
    }
    setResetBusy(true);
    try {
      const res = await apiRequest(`/admin/organizations/${orgId}/reset`, {
        method: "POST",
        body: {
          confirmation: resetConfirmation,
          confirm_live: orgLive ? confirmLiveReset : false,
        },
      });
      setResetConfirmation("");
      setConfirmLiveReset(false);
      setDemoGeneratedAt(null);
      notifySuccess(res?.message ?? "Organization data was reset.");
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Could not reset organization data.");
    } finally {
      setResetBusy(false);
    }
  }

  return (
    <CatalogPageShell
      title={organization ? organization.org_name : "Organization"}
      subtitle="Configure industry, setup type, applications, and access for this tenant."
    >
      <AdminBreadcrumb
        items={[
          { label: "Platform", href: "/platform" },
          { label: organization?.org_name ?? "Organization" },
        ]}
      />

      {loading ? (
        <p className="mt-6 text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="mt-6 w-full min-w-0 space-y-6">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-800">
            <p className="font-medium">Demo data</p>
            <p className="mt-1 text-xs text-slate-600">
              Platform admin only. This fills the organisation you are managing with sample records that match its
              current industry / setup type. It does not create another company. Day-to-day settings stay in that
              organisation&apos;s Administration module.
            </p>
            <p className="mt-2 text-xs text-slate-600">
              {deploymentProfile === "hotel_bar"
                ? "Hotel & Bar: menu items with photos, floor tables, and outlets for Hotel POS."
                : deploymentProfile === "driving_school"
                  ? "Driving school: sample students, courses, vehicles, lessons, and payments."
                  : deploymentProfile === "spa_kinyozi"
                    ? "SPA & Kinyozi: sample appointments load in the SPA browser workspace (no product photos)."
                    : industryForProfile(deploymentProfile) === "commerce" ||
                        ["small_shop", "wholesale_retail", "supermarket", "distribution", "custom"].includes(
                          deploymentProfile,
                        )
                      ? "Commerce: industry-matched sample products with photos and opening stock for POS / inventory testing."
                      : "Uses the sample set configured for this organisation profile."}
            </p>
            {demoGeneratedAt ? (
              <p className="mt-2 text-xs text-slate-500">Last generated {demoGeneratedAt}</p>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                  orgLive ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"
                }`}
              >
                {orgLive ? "Live organization" : "Non-live organization"}
              </span>
              <button
                type="button"
                onClick={() => void toggleLiveOrganization()}
                disabled={saving}
                className="text-xs font-medium text-[#185FA5] underline underline-offset-2 disabled:opacity-50"
              >
                {orgLive ? "Mark as non-live" : "Mark as live"}
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {!orgLive ? (
                <button
                  type="button"
                  onClick={() => void generateDemoData()}
                  disabled={demoBusy}
                  className="inline-flex items-center rounded-lg bg-[#185FA5] px-3 py-2 text-xs font-medium text-white hover:bg-[#134d88] disabled:opacity-50"
                >
                  {demoBusy ? "Working…" : "Generate demo data"}
                </button>
              ) : (
                <p className="self-center text-xs text-emerald-800">
                  Demo-data generation is disabled while this organization is live.
                </p>
              )}
              <button
                type="button"
                onClick={() => void removeDemoData()}
                disabled={demoBusy}
                className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
              >
                Remove demo data
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-950">
            <p className="font-medium">Reset organization data</p>
            <p className="mt-1 text-xs text-red-800">
              Permanently removes this organization&apos;s master and operational records. The organization profile,
              settings, users, roles, permissions, branches, locations, and subscription access are preserved.
            </p>
            <label className="mt-3 block text-xs font-medium text-red-900" htmlFor="reset-organization-confirmation">
              Type <span className="font-bold">{organization?.org_name}</span> to confirm
            </label>
            <input
              id="reset-organization-confirmation"
              value={resetConfirmation}
              onChange={(event) => setResetConfirmation(event.target.value)}
              disabled={resetBusy}
              autoComplete="off"
              className="mt-1 w-full max-w-md rounded-lg border border-red-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-200 disabled:opacity-50"
            />
            {orgLive ? (
              <label className="mt-3 flex items-start gap-2 text-xs text-red-900">
                <input
                  type="checkbox"
                  checked={confirmLiveReset}
                  onChange={(event) => setConfirmLiveReset(event.target.checked)}
                  disabled={resetBusy}
                  className="mt-0.5"
                />
                <span>
                  I understand this is a live organization and its production data will be permanently deleted.
                </span>
              </label>
            ) : null}
            <button
              type="button"
              onClick={() => void resetOrganization()}
              disabled={resetBusy || !resetConfirmation}
              className="mt-3 inline-flex items-center rounded-lg bg-red-700 px-3 py-2 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
            >
              {resetBusy ? "Resetting…" : "Reset organization"}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-800">
            <p className="font-medium">Organization settings</p>
            <p className="mt-1 text-xs text-slate-600">
              Checkout, finance, notifications, security, and the rest of the operational settings live in the
              tenant Administration module. This link is the platform copy of those same settings for this organisation.
            </p>
            <Link
              href={`/platform/organizations/${orgId}/settings`}
              className="mt-3 inline-flex items-center rounded-lg bg-[#185FA5] px-3 py-2 text-xs font-medium text-white hover:bg-[#134d88]"
            >
              Open organization settings
            </Link>
            {!administrationEnabled ? (
              <Link
                href={`/platform/organizations/${orgId}/admin`}
                className="mt-3 ml-2 inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100"
              >
                Platform admin
              </Link>
            ) : null}
          </div>

          {!administrationEnabled ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-950">
              <p className="font-medium">Administration is disabled</p>
              <p className="mt-1 text-xs text-amber-800">
                Tenant managers cannot open the Administration workspace. Manage users, branches, and roles from
                Platform admin instead.
              </p>
              <Link
                href={`/platform/organizations/${orgId}/admin`}
                className="mt-3 inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-medium text-amber-950 hover:bg-amber-100"
              >
                Platform admin
              </Link>
            </div>
          ) : null}

          <form onSubmit={onSave} className="space-y-6">
            <OrganizationConfigTabs
              mode="manage"
              tenantValues={tenantValues}
              onTenantChange={onTenantChange}
              profilePresets={profilePresets}
              industries={industries}
              industry={industry}
              onIndustryChange={onIndustryChange}
              deploymentProfile={deploymentProfile}
              onProfileChange={onProfileChange}
              enableTabWorkspace={enableTabWorkspace}
              onEnableTabWorkspaceChange={setEnableTabWorkspace}
              salesPlatform={
                salesPlatform ??
                defaultSalesPlatformState(
                  deploymentProfile,
                  profilePresets.find((profile) => profile.key === deploymentProfile)?.default_sales_platform,
                )
              }
              onSalesChange={setSalesPlatform}
              payrollPlatform={payrollPlatform ?? defaultPayrollPlatformState()}
              onPayrollChange={setPayrollPlatform}
              enabledModules={enabledModules}
              moduleOptions={moduleOptions}
              onToggleModule={toggleModule}
              onSetModules={setEnabledModules}
              mobileOrdersEnabled={salesPlatform?.enable_mobile_orders !== false}
              organization={organization}
              organizationId={orgId}
              isActive={orgActive}
              billingCyclePreference={billingCyclePreference}
              onStatusChange={({ is_active, billing_cycle_preference: nextBillingCyclePreference }) => {
                if (typeof is_active === "boolean") setOrgActive(is_active);
                if (["both", "monthly", "yearly"].includes(nextBillingCyclePreference)) {
                  setBillingCyclePreference(nextBillingCyclePreference);
                }
              }}
            />

            <div className="flex flex-wrap gap-3">
              <PrimaryButton type="submit" disabled={saving}>
                {saving ? "Saving…" : "Save configuration"}
              </PrimaryButton>
              <button
                type="button"
                onClick={() => void applySetupTypeDefaults()}
                disabled={saving}
                className="inline-flex items-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Apply setup type defaults
              </button>
              <Link
                href="/platform"
                className="inline-flex items-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Back to platform
              </Link>
            </div>
          </form>
        </div>
      )}
    </CatalogPageShell>
  );
}
