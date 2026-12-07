import { isNavItemVisible, navSections } from "@/lib/nav-config";
import { canAccessRoute } from "@/lib/route-access";
import {
  isTabWorkspaceEnabled,
  normalizeTabHref,
  pathOnlyFromHref,
  recallWorkspaceTabLandingPath,
  seedWorkspaceTabLanding,
} from "@/lib/tab-workspace";
import {
  filterNavSectionsForWorkspace,
  isTerminalWorkspace,
  owningWorkspaceIdForPath,
  pathBelongsToWorkspace,
  resolveAvailableWorkspaces,
  workspaceHomePath,
} from "@/lib/workspaces";

const STORAGE_PREFIX = "pos_erp_workspace_routes";

const SKIP_PATHS = new Set([
  "/choose-workspace",
  "/login",
  "/change-password",
  "/change-pin",
]);

/** Backoffice first-visit landing when overview permission is granted. */
export const BACKOFFICE_DEFAULT_LANDING_PATH = "/dashboard";

function storageKey(userId, organizationId) {
  return `${STORAGE_PREFIX}:${String(organizationId ?? "0")}:${String(userId ?? "0")}`;
}

/** @returns {Record<string, string>} */
function readRouteMap(userId, organizationId) {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(storageKey(userId, organizationId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeRouteMap(userId, organizationId, map) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(storageKey(userId, organizationId), JSON.stringify(map));
  } catch {
    /* ignore quota / private mode */
  }
}

export function shouldRememberWorkspacePath(pathname, workspaceId) {
  if (!pathname || !workspaceId) return false;
  if (SKIP_PATHS.has(pathname)) return false;
  if (pathname.startsWith("/change-password")) return false;
  if (pathname.startsWith("/change-pin")) return false;
  return pathBelongsToWorkspace(pathname, workspaceId);
}

/**
 * Remember the last in-module route for the active workspace (session-scoped).
 */
export function rememberWorkspacePath(userId, organizationId, workspaceId, pathname) {
  if (!shouldRememberWorkspacePath(pathname, workspaceId)) return;
  const map = readRouteMap(userId, organizationId);
  if (map[workspaceId] === pathname) return;
  map[workspaceId] = pathname;
  writeRouteMap(userId, organizationId, map);
}

/**
 * Persist the route the user is leaving before switching applications.
 */
export function persistWorkspaceRouteBeforeSwitch(
  userId,
  organizationId,
  workspaceId,
  pathname,
) {
  if (!workspaceId || !pathname) return;
  rememberWorkspacePath(userId, organizationId, workspaceId, pathname);
}

/** Backoffice create-order / POS product lookups — must not unlock Backoffice alone (mirrors WorkspaceResolver). */
const BACKOFFICE_POS_SHARED_PERMISSION_CODES = new Set([
  "sales.create",
  "catalogue.view",
  "catalogue.products.view",
  "customers.view",
  "customers.customers.view",
]);

function navItemPermissionCodes(item) {
  if (item?.permissionAny?.length) return item.permissionAny.map(String);
  if (item?.permission) return [String(item.permission)];
  return [];
}

/**
 * True when the user reaches this Backoffice nav item with a real Backoffice right,
 * not only shared POS support permissions (product/customer lookups for checkout).
 */
function backofficeNavItemUnlocksWorkspace(item, ctx) {
  const codes = navItemPermissionCodes(item);
  if (!codes.length) return true;
  return codes.some(
    (code) => ctx.hasPermission(code) && !BACKOFFICE_POS_SHARED_PERMISSION_CODES.has(code),
  );
}

/**
 * First route in the workspace sidebar the user can open (e.g. dispatch when overview is off).
 * @param {string} workspaceId
 * @param {object} capabilities
 * @param {object | null} ctx access context from buildAccessContext
 */
export function firstAccessibleRouteInWorkspace(workspaceId, capabilities, ctx) {
  if (!workspaceId || !ctx) return null;

  const navContext = { capabilities, ...ctx };
  const sections = filterNavSectionsForWorkspace(
    navSections,
    workspaceId,
    navContext,
    isNavItemVisible,
  );
  const routeOpts = { workspaceId };

  for (const section of sections) {
    for (const item of section.items) {
      if (!canAccessRoute(item.href, ctx, routeOpts)) continue;
      if (workspaceId === "backoffice" && !backofficeNavItemUnlocksWorkspace(item, ctx)) {
        continue;
      }
      return item.href;
    }
  }

  return null;
}

/**
 * Workspaces the user can open — API list minus shells with no reachable route.
 * Terminal shells (External POS / Hotel POS) have no sidebar nav; check home path instead.
 * @param {object} ctx
 * @param {object} capabilities
 */
export function resolveAccessibleWorkspaces(ctx, capabilities) {
  return resolveAvailableWorkspaces(ctx, capabilities, (workspaceId) => {
    // Tills and SPA & Kinyozi are full-screen shells. They have no ERP sidebar, so the home path is enough.
    if (isTerminalWorkspace(workspaceId) || workspaceId === "spa" || workspaceId === "driving") {
      const home = workspaceHomePath(workspaceId, capabilities);
      return Boolean(ctx && home && canAccessRoute(home, ctx, { workspaceId }));
    }
    return Boolean(firstAccessibleRouteInWorkspace(workspaceId, capabilities, ctx));
  });
}

export function purchasePlanReturnPath(planId, billing) {
  const id = String(planId ?? "");
  if (!/^[1-9]\d*$/.test(id) || !["monthly", "yearly", "prepaid"].includes(billing)) {
    return null;
  }
  return `/subscribe?plan_id=${id}&billing=${billing}`;
}

export function normalizePurchasePlanReturnPath(path) {
  const match = /^\/subscribe\?plan_id=([1-9]\d*)&billing=(monthly|yearly|prepaid)$/.exec(String(path ?? ""));
  return match ? purchasePlanReturnPath(match[1], match[2]) : null;
}

/**
 * @param {object} ctx
 * @param {object} capabilities
 */
export function resolvePostLoginPath(ctx, capabilities) {
  if (ctx?.platformShell) {
    return "/platform";
  }

  const workspaces = resolveAccessibleWorkspaces(ctx, capabilities);
  if (workspaces.length === 0) {
    return "/profile";
  }
  if (workspaces.length === 1) {
    return workspaces[0].home_path;
  }
  return "/choose-workspace";
}

/** True when user must pick a workspace before using the app shell. */
export function needsWorkspaceSelection(capabilities, storedWorkspaceId, ctx) {
  if (ctx?.platformShell) return false;
  const workspaces = resolveAccessibleWorkspaces(ctx, capabilities);
  if (workspaces.length <= 1) return false;
  return !storedWorkspaceId || !workspaces.some((w) => w.id === storedWorkspaceId);
}

export function defaultWorkspaceId(capabilities, ctx) {
  const workspaces = resolveAccessibleWorkspaces(ctx, capabilities);
  return workspaces[0]?.id ?? null;
}

function resolveBackofficeLandingPath(capabilities, ctx) {
  const routeOpts = { workspaceId: "backoffice" };
  if (ctx && canAccessRoute(BACKOFFICE_DEFAULT_LANDING_PATH, ctx, routeOpts)) {
    return BACKOFFICE_DEFAULT_LANDING_PATH;
  }

  const firstAccessible = firstAccessibleRouteInWorkspace("backoffice", capabilities, ctx);
  if (firstAccessible) {
    return firstAccessible;
  }

  return workspaceHomePath("backoffice", capabilities);
}

function resolveWorkspaceFallbackPath(workspaceId, capabilities, ctx) {
  if (workspaceId === "backoffice") {
    return resolveBackofficeLandingPath(capabilities, ctx);
  }

  const routeOpts = { workspaceId };
  const home = workspaceHomePath(workspaceId, capabilities);
  if (ctx && canAccessRoute(home, ctx, routeOpts)) {
    return home;
  }

  const firstAccessible = firstAccessibleRouteInWorkspace(workspaceId, capabilities, ctx);
  if (firstAccessible) {
    return firstAccessible;
  }

  return home;
}

/**
 * Resume path when re-opening a workspace — prefers tab workspace state, then last route, then home.
 * Business summary (`/dashboard`) is only the first-visit fallback for Backoffice (when permitted),
 * not forced on every module switch.
 */
export function recallWorkspaceLandingPath(
  userId,
  organizationId,
  workspaceId,
  capabilities,
  ctx = null,
) {
  if (isTabWorkspaceEnabled(capabilities)) {
    const tabPath = recallWorkspaceTabLandingPath(organizationId, workspaceId);
    if (tabPath && pathBelongsToWorkspace(tabPath, workspaceId)) {
      if (!ctx || canAccessRoute(tabPath, ctx, { workspaceId })) {
        return tabPath;
      }
    }
  }

  return recallWorkspacePath(userId, organizationId, workspaceId, capabilities, ctx);
}

/**
 * Resume path when re-opening a workspace — falls back to module home when unknown or inaccessible.
 */
export function recallWorkspacePath(userId, organizationId, workspaceId, capabilities, ctx = null) {
  const fallback = resolveWorkspaceFallbackPath(workspaceId, capabilities, ctx);
  if (!workspaceId) return fallback;

  const stored = readRouteMap(userId, organizationId)[workspaceId];
  if (!stored || !pathBelongsToWorkspace(stored, workspaceId)) {
    return fallback;
  }
  if (ctx && !canAccessRoute(stored, ctx, { workspaceId })) {
    return fallback;
  }
  return stored;
}

/** Landing route after a workspace switch or when the URL belongs to another module. */
export function workspaceLandingPath(userId, organizationId, workspaceId, capabilities, ctx = null) {
  if (!workspaceId) {
    return workspaceHomePath(workspaceId, capabilities);
  }

  return resolveWorkspaceFallbackPath(workspaceId, capabilities, ctx);
}

export function clearWorkspaceRouteMemory(userId, organizationId) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(storageKey(userId, organizationId));
  } catch {
    /* ignore */
  }
}

/** Clear all remembered workspace routes (e.g. on logout). */
export function clearAllWorkspaceRouteMemory() {
  if (typeof window === "undefined") return;
  try {
    const keys = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => sessionStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}

/**
 * Open an in-app path, switching application when the route belongs to another module.
 * Seeds tab/route memory before switch so WorkspaceGuard lands on the target href.
 *
 * @param {{
 *   href: string,
 *   currentPathname?: string | null,
 *   userId?: string | number | null,
 *   organizationId?: string | number | null,
 *   capabilities?: object | null,
 *   ctx?: object | null,
 *   currentWorkspaceId?: string | null,
 *   switchWorkspace: (workspaceId: string) => Promise<unknown>,
 *   router: { push: (href: string) => void, replace: (href: string) => void, refresh?: () => void },
 *   onSwitchStart?: (workspaceId: string) => void,
 * }} args
 * @returns {Promise<{ switched: boolean, workspaceId: string | null, href: string }>}
 */
export async function openAppPathAcrossWorkspaces({
  href,
  currentPathname = null,
  userId = null,
  organizationId = null,
  capabilities = null,
  ctx = null,
  currentWorkspaceId = null,
  switchWorkspace,
  router,
  onSwitchStart,
}) {
  const normalized = normalizeTabHref(href);
  const pathOnly = pathOnlyFromHref(normalized);
  const workspaces = resolveAccessibleWorkspaces(ctx, capabilities);
  const targetId = owningWorkspaceIdForPath(pathOnly, workspaces, currentWorkspaceId);

  if (!targetId) {
    const err = new Error("This screen is not available in your applications.");
    err.code = "workspace_unavailable";
    throw err;
  }

  if (ctx && !canAccessRoute(pathOnly, ctx, { workspaceId: targetId })) {
    const err = new Error("You do not have permission to open this screen.");
    err.code = "route_forbidden";
    throw err;
  }

  if (targetId === currentWorkspaceId) {
    router.push(normalized);
    return { switched: false, workspaceId: currentWorkspaceId ?? null, href: normalized };
  }

  const target = workspaces.find((w) => w.id === targetId);
  if (!target) {
    const err = new Error("This screen is not available in your applications.");
    err.code = "workspace_unavailable";
    throw err;
  }

  onSwitchStart?.(targetId);

  if (currentWorkspaceId && currentPathname) {
    persistWorkspaceRouteBeforeSwitch(
      userId,
      organizationId,
      currentWorkspaceId,
      currentPathname,
    );
  }

  rememberWorkspacePath(userId, organizationId, targetId, pathOnly);
  if (isTabWorkspaceEnabled(capabilities)) {
    seedWorkspaceTabLanding(organizationId, targetId, normalized);
  }

  await switchWorkspace(targetId);
  router.replace(normalized);
  router.refresh?.();

  return { switched: true, workspaceId: targetId, href: normalized };
}
