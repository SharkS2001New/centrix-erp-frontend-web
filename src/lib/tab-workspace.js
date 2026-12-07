/** Desktop-style in-app tab workspace (platform-controlled per organization). */

import { pathBelongsToWorkspace } from "@/lib/workspaces";
import { lookupReportLabel } from "@/lib/reports/report-nav";

export const TAB_WORKSPACE_MAX_TABS = 10;

/**
 * Soft keep-alive cap when many tabs are open. Active tab is always mounted;
 * this many most-recently-used inactive panes stay mounted too. Remaining idle
 * panes soft-evict and remount only when reopened (memory pressure valve).
 */
export const TAB_KEEP_ALIVE_SOFT_MAX = TAB_WORKSPACE_MAX_TABS;

/**
 * Always unmount when inactive — only screens that are unsafe or extremely heavy
 * to leave mounted (live POS cart / stock-take session). Everyday lists & reports
 * stay keep-alive so revisiting a tab does not reload.
 */
export const TAB_SOFT_EVICT_ALWAYS = new Set([
  "sales-pos",
  "inventory-stock-take-id",
]);

/**
 * @param {{
 *   entryId: string,
 *   isActive: boolean,
 *   inactiveKeepRank: number,
 * }} args
 */
export function shouldKeepTabPaneMounted({ entryId, isActive, inactiveKeepRank }) {
  if (isActive) return true;
  if (TAB_SOFT_EVICT_ALWAYS.has(entryId)) return false;
  // Keep every open inactive pane while under the soft max (default = max tabs).
  return inactiveKeepRank >= 0 && inactiveKeepRank < Math.max(0, TAB_KEEP_ALIVE_SOFT_MAX);
}

/** Routes that always use full-page navigation without the tab bar. */
export const TAB_WORKSPACE_EXCLUDED_PREFIXES = [
  "/change-password",
  "/change-pin",
  "/login",
  "/platform",
  "/subscribe",
];

export function isTabWorkspaceEnabled(capabilities) {
  return capabilities?.platform_tab_workspace_enabled !== false;
}

export function isTabWorkspaceRoute(pathname) {
  if (!pathname || pathname === "/") return true;
  return !TAB_WORKSPACE_EXCLUDED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function normalizeTabHref(href) {
  if (!href) return "/";
  try {
    const url = new URL(href, "http://local");
    const path = normalizePathname(url.pathname);
    return `${path}${url.search}`;
  } catch {
    const withoutHash = href.split("#")[0] || "/";
    const [pathPart, ...queryParts] = withoutHash.split("?");
    const path = normalizePathname(pathPart || "/");
    const query = queryParts.length > 0 ? `?${queryParts.join("?")}` : "";
    return `${path}${query}`;
  }
}

function normalizePathname(pathname) {
  if (!pathname || pathname === "/") return "/";
  return pathname.replace(/\/+$/, "") || "/";
}

/** Pathname only — tab identity ignores ?query so list search does not spawn duplicate tabs. */
export function pathOnlyFromHref(href) {
  const normalized = normalizeTabHref(href || "/");
  const q = normalized.indexOf("?");
  return q === -1 ? normalized : normalized.slice(0, q);
}

/** Normalize a Next.js `Link` href prop (string or route object). */
export function hrefFromLinkProp(href) {
  if (!href) return "/";
  if (typeof href === "string") return normalizeTabHref(href);

  const pathname = href.pathname ?? "/";
  if (href.search) return normalizeTabHref(`${pathname}${href.search}`);

  if (href.query && typeof href.query === "object") {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(href.query)) {
      if (value != null && value !== "") params.set(key, String(value));
    }
    const qs = params.toString();
    return normalizeTabHref(qs ? `${pathname}?${qs}` : pathname);
  }

  return normalizeTabHref(pathname);
}

/** @param {{ href: string }[]} tabs */
export function findOpenTab(tabs, href) {
  if (!Array.isArray(tabs)) return null;
  const normalized = hrefFromLinkProp(href);
  const exact = tabs.find((tab) => tab.href === normalized);
  if (exact) return exact;
  const path = pathOnlyFromHref(normalized);
  return tabs.find((tab) => pathOnlyFromHref(tab.href) === path) ?? null;
}

/** Whether an anchor click should switch to an already-open tab instead of default nav. */
export function shouldReuseOpenTab(anchor, event) {
  if (!anchor || !event) return false;
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
    return false;
  }
  if (anchor.target && anchor.target !== "_self") return false;
  if (anchor.hasAttribute("download")) return false;
  if (anchor.closest("[data-tab-nav-ignore]")) return false;

  const rawHref = anchor.getAttribute("href");
  if (!rawHref || rawHref.startsWith("#")) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(rawHref)) return false;

  return true;
}

export function titleFromPathname(pathname) {
  const path = normalizeTabHref(pathname);
  const segments = path.split("/").filter(Boolean);
  if (segments.length === 0) return "Home";
  if (path === "/spa") return "Dashboard";

  if (segments[0] === "reports" && segments[1] && segments[1] !== "custom" && segments[1] !== "builder") {
    return lookupReportLabel(segments[1]);
  }

  // LPO detail: "LPO - 37" (refined to display/PO number once the screen loads).
  if (segments[0] === "lpo" && segments.length === 2 && /^\d+$/.test(segments[1])) {
    return `LPO - ${segments[1]}`;
  }

  const last = segments[segments.length - 1];
  if (/^\d+$/.test(last) && segments.length > 1) {
    return humanizeSegment(segments[segments.length - 2]);
  }

  return humanizeSegment(last);
}

function humanizeSegment(segment) {
  return segment
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function tabStorageKey(organizationId) {
  return `centrix-tab-workspace:${organizationId ?? "default"}`;
}

/** @typedef {{ href: string, title: string, dirty?: boolean, lastActiveAt?: number }} TabWorkspaceTab */

/** @typedef {{ tabs: TabWorkspaceTab[], activeHref: string | null }} TabWorkspaceState */

/** @typedef {Record<string, TabWorkspaceState>} TabWorkspaceStore */

function emptyWorkspaceState() {
  return { tabs: [], activeHref: null };
}

function hrefHasBrokenRouteParam(href) {
  return /\/(undefined|null)(?=\/|$|\?)/i.test(pathOnlyFromHref(href));
}

function sanitizeTabsForWorkspace(tabs, workspaceId) {
  if (!Array.isArray(tabs) || !workspaceId) return [];
  return tabs.filter(
    (tab) =>
      tab &&
      typeof tab.href === "string" &&
      isTabWorkspaceRoute(tab.href) &&
      pathBelongsToWorkspace(tab.href, workspaceId) &&
      !hrefHasBrokenRouteParam(tab.href),
  );
}

function normalizeWorkspaceState(state, workspaceId) {
  const tabs = sanitizeTabsForWorkspace(state?.tabs, workspaceId);
  const activeHref =
    state?.activeHref &&
    tabs.some((tab) => tab.href === state.activeHref)
      ? state.activeHref
      : tabs[0]?.href ?? null;

  return { tabs, activeHref };
}

function normalizeStore(raw) {
  if (!raw || typeof raw !== "object") return {};

  if (Array.isArray(raw)) {
    return { backoffice: normalizeWorkspaceState({ tabs: raw, activeHref: null }, "backoffice") };
  }

  /** @type {TabWorkspaceStore} */
  const store = {};
  for (const [workspaceId, state] of Object.entries(raw)) {
    store[workspaceId] = normalizeWorkspaceState(state, workspaceId);
  }
  return store;
}

/** @returns {TabWorkspaceStore} */
export function readTabWorkspaceStore(organizationId) {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(tabStorageKey(organizationId));
    if (!raw) return {};
    return normalizeStore(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** @param {TabWorkspaceStore} store */
export function writeTabWorkspaceStore(organizationId, store) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(tabStorageKey(organizationId), JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

/** @returns {TabWorkspaceState} */
export function getWorkspaceTabState(store, workspaceId) {
  if (!workspaceId) return emptyWorkspaceState();
  return store[workspaceId] ?? emptyWorkspaceState();
}

/**
 * Resume the last active tab in a workspace when switching applications.
 * @returns {string | null}
 */
export function recallWorkspaceTabLandingPath(organizationId, workspaceId) {
  if (!workspaceId) return null;

  const { tabs, activeHref } = getWorkspaceTabState(
    readTabWorkspaceStore(organizationId),
    workspaceId,
  );

  if (activeHref && tabs.some((tab) => tab.href === activeHref)) {
    return activeHref;
  }

  if (tabs.length === 0) return null;

  const sorted = [...tabs].sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0));
  return sorted[0]?.href ?? null;
}

/**
 * Seed the target workspace tab row when switching applications so the landing
 * route is active. Preserves other open tabs and promotes the landing href
 * (first Backoffice visit → Business summary; later visits → resumed tab/route).
 * @returns {TabWorkspaceStore}
 */
export function seedWorkspaceTabLanding(organizationId, workspaceId, landingHref, options = {}) {
  if (typeof window === "undefined") return {};
  if (!organizationId || !workspaceId || !landingHref) {
    return readTabWorkspaceStore(organizationId);
  }

  const normalized = normalizeTabHref(landingHref);
  if (!isTabWorkspaceRoute(normalized) || !pathBelongsToWorkspace(normalized, workspaceId)) {
    return readTabWorkspaceStore(organizationId);
  }

  const store = readTabWorkspaceStore(organizationId);
  const current = getWorkspaceTabState(store, workspaceId);
  const pathKey = pathOnlyFromHref(normalized);
  const now = Date.now();
  const resolvedTitle =
    options.title ??
    (pathKey === "/dashboard" ? "Business summary" : titleFromPathname(normalized));

  const existing = current.tabs.find((tab) => pathOnlyFromHref(tab.href) === pathKey);
  const landingTab = {
    ...(existing ?? {}),
    href: normalized,
    title: resolvedTitle,
    dirty: false,
    lastActiveAt: now,
  };

  const nextTabs = [
    landingTab,
    ...current.tabs.filter((tab) => pathOnlyFromHref(tab.href) !== pathKey),
  ];

  const nextStore = {
    ...store,
    [workspaceId]: {
      tabs: nextTabs.slice(0, TAB_WORKSPACE_MAX_TABS),
      activeHref: normalized,
    },
  };
  writeTabWorkspaceStore(organizationId, nextStore);
  return nextStore;
}

export function clearAllTabWorkspaceMemory() {
  if (typeof window === "undefined") return;
  try {
    const keys = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key?.startsWith("centrix-tab-workspace:")) keys.push(key);
    }
    keys.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}

/** @type {((href: string) => boolean) | null} */
let openTabReuseChecker = null;

/** Register whether an href should reuse a mounted tab (skips nav loading skeleton). */
export function setOpenTabReuseChecker(checker) {
  openTabReuseChecker = typeof checker === "function" ? checker : null;
}

/** True when navigating to an already-open workspace tab (keep-alive reuse). */
export function shouldReuseOpenTabHref(href) {
  if (!href || !openTabReuseChecker) return false;
  try {
    return Boolean(openTabReuseChecker(href));
  } catch {
    return false;
  }
}
