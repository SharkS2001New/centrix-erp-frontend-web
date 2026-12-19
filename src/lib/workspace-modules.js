import { WORKSPACE_DISPLAY_ORDER, WORKSPACE_ICONS } from "@/lib/workspace-constants";
import { buildDomainChildrenMap, patchEnabledModules } from "@/lib/module-registry";

const SALES_CHILDREN = ["sales.pos", "sales.mobile", "sales.backend", "sales.dashboard", "sales.reports"];

const BACKOFFICE_SALES_CHILDREN = ["sales.backend", "sales.dashboard", "sales.reports"];

/**
 * Tenant applications shown on the login workspace picker and super-admin Applications tab.
 * Mirrors config/erp_workspaces.php.
 */
export const PROVISIONABLE_WORKSPACES = [
  {
    id: "pos",
    label: "External POS",
    description: "External sales terminal and checkout. Sales session management and end-of-day reporting are granted under Backoffice.",
    icon: "pos",
  },
  {
    id: "backoffice",
    label: "Backoffice",
    description: "Sales, inventory, purchasing, sales operations, and day-to-day operations.",
    icon: "building",
  },
  {
    id: "hotel_bar_pos",
    label: "Hotel POS",
    description:
      "Hotel front POS (bar, restaurant, room charge). Uses hospitality checks — not retail sales. Also enables Hotel Backoffice.",
    icon: "hospitality",
  },
  {
    id: "hospitality_backoffice",
    label: "Hotel Backoffice",
    description:
      "Rooms, front desk, folios, housekeeping, menu products, LPO, and stock receiving for hotel operations.",
    icon: "building",
  },
  {
    id: "distribution",
    label: "Distribution",
    description: "Dispatch, trips, fleet, proof of delivery, and logistics reports.",
    icon: "truck",
  },
  {
    id: "accounting",
    label: "Accounting",
    description: "General ledger, payments, receivables, expenses, and financial reports.",
    icon: "chart",
  },
  {
    id: "hr",
    label: "Human Resources",
    description: "Employees, attendance, payroll, and HR reports.",
    icon: "people",
  },
  {
    id: "spa",
    label: "SPA & Kinyozi",
    description: "Salon and barbershop appointments, treatments, chairs, walk-in sales, clients, and stock.",
    icon: "spa",
  },
  {
    id: "services_labour",
    label: "Services & Labour",
    description: "Service products, internal material use, labourer attribution, and labour-based sales on Web and mobile.",
    icon: "spa",
  },
  {
    id: "driving",
    label: "Driving School",
    description: "Students, courses, lesson scheduling, instructors, training vehicles, and fees.",
    icon: "truck",
  },
  {
    id: "admin",
    label: "Administration",
    description:
      "Users, roles, branches, company setup, and audit. Organization settings (sales, finance, security, etc.) are configured from the platform.",
    icon: "settings",
  },
];

const WORKSPACE_RANK = new Map(WORKSPACE_DISPLAY_ORDER.map((id, index) => [id, index]));

const HOSPITALITY_CHILDREN = [
  "hospitality.bar_pos",
  "hospitality.backend",
  "hospitality.dashboard",
  "hospitality.reports",
];

export function sortProvisionableWorkspaces(workspaces = PROVISIONABLE_WORKSPACES) {
  return [...workspaces].sort(
    (a, b) => (WORKSPACE_RANK.get(a.id) ?? 999) - (WORKSPACE_RANK.get(b.id) ?? 999),
  );
}

function syncSalesDomain(modules) {
  const next = { ...modules };
  next.sales = SALES_CHILDREN.some((key) => Boolean(next[key]));
  return next;
}

function syncHospitalityDomain(modules) {
  const next = { ...modules };
  next.hospitality = HOSPITALITY_CHILDREN.some((key) => Boolean(next[key]));
  return next;
}

/** @param {Record<string, boolean>} enabledModules */
export function isProvisionableWorkspaceEnabled(workspace, enabledModules = {}) {
  switch (workspace.id) {
    case "pos":
      return Boolean(enabledModules["sales.pos"]);
    case "backoffice":
      // Retail backoffice. Do not treat hotel inventory/purchasing as retail Backoffice.
      if (Boolean(enabledModules["hospitality.backend"]) || Boolean(enabledModules["hospitality.bar_pos"])) {
        return Boolean(enabledModules["sales.backend"]);
      }
      return (
        Boolean(enabledModules["sales.backend"]) ||
        Boolean(enabledModules.inventory) ||
        Boolean(enabledModules.customers_suppliers)
      );
    case "hotel_bar_pos":
      return Boolean(enabledModules["hospitality.bar_pos"]);
    case "hospitality_backoffice":
      return (
        Boolean(enabledModules["hospitality.backend"]) ||
        Boolean(enabledModules["hospitality.dashboard"])
      );
    case "distribution":
      return Boolean(enabledModules.distribution);
    case "accounting":
      return Boolean(enabledModules.accounting);
    case "hr":
      return Boolean(enabledModules.hr_payroll);
    case "admin":
      return Boolean(enabledModules.admin);
    case "spa":
      return Boolean(enabledModules.spa);
    case "services_labour":
      return Boolean(enabledModules.service_sales);
    case "driving":
      return Boolean(enabledModules.driving);
    default:
      return false;
  }
}

function enableWorkspacePatch(workspaceId) {
  switch (workspaceId) {
    case "pos":
      return {
        sales: true,
        "sales.pos": true,
        ...enableWorkspacePatch("backoffice"),
      };
    case "backoffice":
      return {
        sales: true,
        "sales.backend": true,
        "sales.dashboard": true,
        "sales.reports": true,
        inventory: true,
        "inventory.dashboard": true,
        "inventory.reports": true,
        customers_suppliers: true,
        "customers_suppliers.reports": true,
      };
    case "hotel_bar_pos":
      return {
        hospitality: true,
        "hospitality.bar_pos": true,
        ...enableWorkspacePatch("hospitality_backoffice"),
      };
    case "hospitality_backoffice":
      return {
        hospitality: true,
        "hospitality.backend": true,
        "hospitality.dashboard": true,
        "hospitality.reports": true,
        // Hotel ops need shared catalogue, stock, LPO & goods receive (not retail sales).
        inventory: true,
        "inventory.dashboard": true,
        "inventory.reports": true,
        customers_suppliers: true,
        "customers_suppliers.reports": true,
      };
    case "distribution":
      return {
        distribution: true,
        "distribution.dashboard": true,
        "distribution.reports": true,
      };
    case "accounting":
      return {
        accounting: true,
        "accounting.dashboard": true,
        "accounting.reports": true,
      };
    case "hr":
      return {
        hr_payroll: true,
        "hr_payroll.dashboard": true,
        "hr_payroll.reports": true,
      };
    case "admin":
      return { admin: true };
    case "spa":
      return { spa: true };
    case "services_labour":
      return { service_sales: true };
    case "driving":
      return { driving: true };
    default:
      return {};
  }
}

function disableWorkspacePatch(workspaceId) {
  switch (workspaceId) {
    case "pos":
      return { "sales.pos": false };
    case "backoffice":
      return {
        "sales.backend": false,
        "sales.dashboard": false,
        "sales.reports": false,
        inventory: false,
        customers_suppliers: false,
      };
    case "hotel_bar_pos":
      return { "hospitality.bar_pos": false };
    case "hospitality_backoffice":
      return {
        hospitality: false,
        "hospitality.backend": false,
        "hospitality.dashboard": false,
        "hospitality.reports": false,
      };
    case "distribution":
      return { distribution: false };
    case "accounting":
      return { accounting: false };
    case "hr":
      return { hr_payroll: false };
    case "admin":
      return { admin: false };
    case "spa":
      return { spa: false };
    case "services_labour":
      return { service_sales: false };
    case "driving":
      return { driving: false };
    default:
      return {};
  }
}

/**
 * Toggle a login workspace and reconcile overlapping module keys.
 *
 * @param {Record<string, boolean>} enabledModules
 * @param {string} workspaceId
 * @param {boolean} enable
 * @param {Map<string, string[]>} domainChildrenMap
 * @param {boolean} mobileOrdersEnabled
 */
export function patchEnabledModulesForWorkspace(
  enabledModules,
  workspaceId,
  enable,
  domainChildrenMap,
  mobileOrdersEnabled = true,
) {
  const workspace = PROVISIONABLE_WORKSPACES.find((item) => item.id === workspaceId);
  if (!workspace) {
    return enabledModules;
  }

  const patch =
    enable || workspaceId !== "backoffice"
      ? enable
        ? enableWorkspacePatch(workspaceId)
        : disableWorkspacePatch(workspaceId)
      : isProvisionableWorkspaceEnabled(
            PROVISIONABLE_WORKSPACES.find((item) => item.id === "pos"),
            enabledModules,
          )
        ? { ...disableWorkspacePatch("backoffice"), ...disableWorkspacePatch("pos") }
        : disableWorkspacePatch("backoffice");

  let next = patchEnabledModules(enabledModules, patch, domainChildrenMap, mobileOrdersEnabled);

  if (workspaceId === "pos" || workspaceId === "backoffice") {
    next = syncSalesDomain(next);
  }

  if (workspaceId === "hotel_bar_pos" || workspaceId === "hospitality_backoffice") {
    next = syncHospitalityDomain(next);
  }

  return next;
}

export function applicationsFromEnabledModules(enabledModules = {}) {
  const out = {};
  for (const ws of PROVISIONABLE_WORKSPACES) {
    out[ws.id] = isProvisionableWorkspaceEnabled(ws, enabledModules);
  }
  return out;
}

export function modulesFromApplications(applications = {}, moduleOptions = [], mobileOrdersEnabled = true) {
  const domainChildrenMap = buildDomainChildrenMap(moduleOptions);
  let modules = {};
  for (const ws of sortProvisionableWorkspaces()) {
    modules = patchEnabledModulesForWorkspace(
      modules,
      ws.id,
      Boolean(applications[ws.id]),
      domainChildrenMap,
      mobileOrdersEnabled,
    );
  }
  return modules;
}

export function workspaceToggleIcon(iconKey) {
  return WORKSPACE_ICONS[iconKey] ?? WORKSPACE_ICONS.app;
}

/**
 * Applications shown on the platform Applications tab for a deployment profile.
 * Commerce and hospitality never share POS / backoffice apps in this picker.
 *
 * @param {string | null | undefined} profileKey
 * @param {Array<{ key: string, application_ids?: string[] | null, industry?: string }>} profilePresets
 */
/** Application IDs allowed for Retail & Distribution tenants. */
export const COMMERCE_APP_IDS = [
  "pos",
  "centrix_as_mobile",
  "mobile",
  "manager",
  "backoffice",
  "distribution",
  "accounting",
  "hr",
  "admin",
  "services_labour",
];

/** Application IDs allowed for Hotel & Hospitality tenants. */
export const HOSPITALITY_APP_IDS = [
  "hotel_bar_pos",
  "hospitality_backoffice",
  "centrix_as_mobile",
  "manager",
  "accounting",
  "hr",
  "admin",
];

/** Application IDs allowed for SPA & Kinyozi tenants. */
export const SPA_APP_IDS = ["spa", "services_labour", "centrix_as_mobile"];

/** Application IDs allowed for Driving School tenants. */
export const DRIVING_APP_IDS = ["driving", "admin"];

/** @param {"commerce" | "hospitality" | "spa" | "driving" | string | null | undefined} industryId */
export function appIdsForIndustry(industryId) {
  if (industryId === "hospitality") return HOSPITALITY_APP_IDS;
  if (industryId === "spa") return SPA_APP_IDS;
  if (industryId === "driving") return DRIVING_APP_IDS;
  return COMMERCE_APP_IDS;
}

/**
 * Drop opposite-industry shells from a workspace/app list.
 * @param {Array<{ id: string }>} workspaces
 * @param {"commerce" | "hospitality" | string | null | undefined} industryId
 */
export function filterWorkspacesByIndustry(workspaces, industryId) {
  if (!Array.isArray(workspaces) || workspaces.length === 0) return [];
  const allowed = new Set(appIdsForIndustry(industryId));
  return workspaces.filter((ws) => allowed.has(ws.id));
}

export function provisionableWorkspacesForProfile(profileKey, profilePresets = []) {
  const profile = profilePresets.find((p) => p.key === profileKey);
  let ids = profile?.application_ids;

  const isHospitality =
    profile?.industry === "hospitality" || profileKey === "hotel_bar";
  const isSpa = profile?.industry === "spa" || profileKey === "spa_kinyozi";
  const isDriving = profile?.industry === "driving" || profileKey === "driving_school";

  // Client fallbacks when API has not yet returned application_ids.
  if (ids === undefined || ids === null) {
    ids = isHospitality ? HOSPITALITY_APP_IDS : isSpa ? SPA_APP_IDS : isDriving ? DRIVING_APP_IDS : COMMERCE_APP_IDS;
  }

  if (!Array.isArray(ids) || ids.length === 0) {
    return [];
  }

  const blocked = isHospitality
    ? ["pos", "backoffice", "distribution", "spa", "driving"]
    : isSpa
      ? ["pos", "backoffice", "distribution", "hotel_bar_pos", "hospitality_backoffice", "driving"]
      : isDriving
        ? ["pos", "backoffice", "distribution", "hotel_bar_pos", "hospitality_backoffice", "spa"]
        : ["hotel_bar_pos", "hospitality_backoffice", "spa", "driving"];

  // Belt-and-suspenders: never mix industries even if a preset is misconfigured.
  const allowed = new Set(ids.filter((id) => !blocked.includes(id)));

  return sortProvisionableWorkspaces(PROVISIONABLE_WORKSPACES.filter((ws) => allowed.has(ws.id)));
}

export { buildDomainChildrenMap, BACKOFFICE_SALES_CHILDREN, SALES_CHILDREN };
