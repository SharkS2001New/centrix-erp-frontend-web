import { isHotelCatalogueContext } from "@/lib/catalog-mode";
import { isDrivingIndustry, isSpaIndustry } from "@/lib/org-settings-tabs";

export const LOGIN_CHANNELS = [
  { value: "backoffice", label: "CentrixERP" },
  { value: "pos", label: "POS (external terminal)" },
  { value: "centrix_as_mobile", label: "CentrixAsMobile" },
  { value: "mobile", label: "CentrixFieldSales" },
  { value: "manager", label: "Manager app" },
];

export const DEFAULT_LOGIN_CHANNELS = LOGIN_CHANNELS.map((c) => c.value);

export function isHotelLoginChannelContext(capabilities) {
  if (isHotelCatalogueContext(capabilities)) return true;
  return Boolean(
    capabilities?.modules?.["hospitality.backend"] || capabilities?.modules?.["hospitality.bar_pos"],
  );
}

export function loginChannelLabel(value, capabilities) {
  if (isHotelLoginChannelContext(capabilities)) {
    if (value === "backoffice") return "CentrixERP";
    if (value === "centrix_as_mobile") return "CentrixAsMobile";
    if (value === "manager") return "Managers App";
  }
  if (isDrivingIndustry(capabilities)) {
    if (value === "backoffice") return "CentrixDriving";
    if (value === "manager") return "CentrixManagersApp";
  }
  if (isSpaIndustry(capabilities) && value === "backoffice") {
    return "CentrixERP";
  }
  return LOGIN_CHANNELS.find((channel) => channel.value === value)?.label ?? value;
}

/** @param {import("@/contexts/auth-context").Capabilities | null | undefined} capabilities */
export function allowedLoginChannelValues(capabilities) {
  if (Array.isArray(capabilities?.allowed_login_channels) && capabilities.allowed_login_channels.length > 0) {
    return new Set(capabilities.allowed_login_channels);
  }

  const allowed = new Set();
  if (
    capabilities?.modules?.["sales.backend"] ||
    capabilities?.modules?.["hospitality.backend"] ||
    capabilities?.modules?.["hospitality.bar_pos"] ||
    capabilities?.modules?.admin ||
    capabilities?.modules?.accounting ||
    capabilities?.modules?.hr_payroll
  ) {
    allowed.add("backoffice");
  }
  if (capabilities?.modules?.["sales.pos"]) {
    allowed.add("pos");
  }
  if (
    capabilities?.modules?.["sales.backend"] ||
    capabilities?.modules?.["sales.pos"] ||
    capabilities?.modules?.["sales.mobile"] ||
    capabilities?.modules?.["hospitality.bar_pos"] ||
    capabilities?.modules?.["hospitality.backend"] ||
    (capabilities?.modules?.spa &&
      capabilities?.module_settings?.sales?.enable_centrix_as_mobile !== false)
  ) {
    allowed.add("centrix_as_mobile");
  }
  if (
    (
      capabilities?.mobile_orders_enabled !== false &&
      (
        capabilities?.modules?.["sales.mobile"] ||
        capabilities?.modules?.["hospitality.bar_pos"] ||
        capabilities?.modules?.["hospitality.backend"]
      ) &&
      capabilities?.module_settings?.sales?.enable_mobile_orders !== false
    ) ||
    capabilities?.driver_mobile_enabled === true
  ) {
    allowed.add("mobile");
  }
  const salesManager =
    Boolean(capabilities?.modules?.["sales.backend"]) &&
    capabilities?.module_settings?.sales?.enable_manager_app !== false;
  const nonSalesManager =
    !capabilities?.modules?.["sales.backend"] &&
    Boolean(
      capabilities?.modules?.hr_payroll ||
        capabilities?.modules?.accounting ||
        capabilities?.modules?.inventory ||
        capabilities?.modules?.admin ||
        capabilities?.modules?.customers_suppliers ||
        capabilities?.modules?.distribution ||
        capabilities?.modules?.["hospitality.backend"] ||
        capabilities?.modules?.["hospitality.bar_pos"],
    );
  const managerSetting = capabilities?.module_settings?.sales?.enable_manager_app;
  if (managerSetting === true || (managerSetting !== false && (salesManager || nonSalesManager))) {
    allowed.add("manager");
  }

  return allowed.size > 0 ? allowed : new Set(["backoffice"]);
}

/** @param {import("@/contexts/auth-context").Capabilities | null | undefined} capabilities */
export function availableLoginChannelsFromCapabilities(capabilities) {
  const allowed = allowedLoginChannelValues(capabilities);
  return LOGIN_CHANNELS.filter((channel) => allowed.has(channel.value)).map((channel) => ({
    ...channel,
    label: loginChannelLabel(channel.value, capabilities),
  }));
}

/** @param {import("@/contexts/auth-context").Capabilities | null | undefined} capabilities */
export function defaultLoginChannelsForCapabilities(capabilities) {
  return [...allowedLoginChannelValues(capabilities)];
}

export function normalizeLoginChannels(channels, allowedValues = null) {
  const allowed = allowedValues ?? new Set(DEFAULT_LOGIN_CHANNELS);
  if (!Array.isArray(channels) || channels.length === 0) {
    const fallback = [...allowed];
    return fallback.length > 0 ? fallback : [...DEFAULT_LOGIN_CHANNELS];
  }
  const normalized = [...new Set(channels.filter((c) => allowed.has(c)))];
  if (normalized.length > 0) {
    return normalized;
  }
  const fallback = [...allowed];
  return fallback.length > 0 ? fallback : [...DEFAULT_LOGIN_CHANNELS];
}

export function formatLoginChannels(channels, capabilities) {
  const normalized = normalizeLoginChannels(channels);
  return normalized.map((c) => loginChannelLabel(c, capabilities)).join(", ");
}

export function isMobileOnlyLogin(channels) {
  const normalized = normalizeLoginChannels(channels);
  return normalized.length === 1 && normalized[0] === "mobile";
}

/** Web ERP sign-in always uses the backoffice API channel (workspace picker routes users after login). */
export const WEB_LOGIN_CHANNEL = "backoffice";

/** @deprecated POS is a workspace, not a separate login. Kept for API/mobile channel labels. */
export const POS_LOGIN_CHANNEL = "pos";

/** Default home for the POS workspace. */
export const POS_HOME_PATH = "/pos";
