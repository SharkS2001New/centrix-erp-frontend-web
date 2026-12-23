"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/contexts/auth-context";
import { AppNavLink } from "@/components/layout/app-nav-link";
import { getStoredWorkspace } from "@/lib/auth-storage";
import { isNavItemActive, isNavSectionActive, isNavItemVisible } from "@/lib/nav-config";
import { sidebarChildrenExpanded, toggleSidebarChildren } from "@/lib/sidebar-expansion";
import { isFreePlanPath, isLimitedLicencePath, licenceNeedsPayment, usesPackageOne } from "@/lib/organization-license";
import { defaultWorkspaceId } from "@/lib/workspace-navigation";
import { groupNavSectionsByZone } from "@/lib/workspaces";
import { buildWorkspaceNavSections } from "@/lib/workspace-nav";
import { isTillFloatWorkflowEnabled } from "@/lib/sales-settings";
import { CentrixLogo } from "@/components/branding/centrix-logo";
import { PRODUCT_NAME } from "@/lib/branding";
import { NavItemIcon, NavSectionIcon } from "@/lib/nav-icons";
import { fetchReportBuilderTemplates } from "@/lib/report-builder-templates";
import { P } from "@/lib/permission-codes";
import { CircleHelp } from "lucide-react";
import { openFirstLoginGuide } from "@/components/shared/first-login-guide";
import { guideDescriptionForNavItem } from "@/lib/onboarding-guide";
import {
  buildCustomReportNavItems,
  customReportBelongsToWorkspace,
  injectCustomReportsIntoNavSections,
} from "@/lib/reports/custom-reports";
import { apiRequest } from "@/lib/api";
import {
  PLATFORM_MAIL_AUTO_SYNC_KEY,
  PLATFORM_MAIL_UNREAD_EVENT,
  publishPlatformMailUnread,
} from "@/lib/platform-mailbox-unread";
import {
  PLATFORM_SYSTEM_ISSUES_COUNT_EVENT,
  publishPlatformSystemIssuesSummary,
} from "@/lib/platform-system-issues-count";

const STORAGE_KEY = "sidebar-collapsed-sections-v8";
const ITEMS_STORAGE_KEY = "sidebar-collapsed-items-v1";

function ChevronIcon({ open }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-3.5 w-3.5 shrink-0 text-[#abb9e8] transition-transform duration-200 ${
        open ? "rotate-90" : ""
      }`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function readStoredIds(key) {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function NavZoneLabel({ label, inFlyout = false }) {
  if (!label) return null;
  return (
    <p
      className={`app-sidebar-zone-label pb-1.5 pt-4 text-[10px] font-bold uppercase tracking-[0.14em] first:pt-2 ${
        inFlyout ? "px-4" : "px-[22px]"
      }`}
    >
      {label}
    </p>
  );
}

function NavGroupLabel({ label, inFlyout = false, isFirst = false }) {
  return (
    <p
      className={`app-sidebar-group-parent px-2 pb-0.5 text-[12.5px] font-medium leading-snug ${
        isFirst ? "pt-0.5" : "mt-2 border-t border-white/[0.06] pt-2.5"
      } ${inFlyout ? "mx-2" : ""}`}
    >
      {label}
    </p>
  );
}

function groupNavItemsByLabel(items) {
  const blocks = [];
  let current = { group: undefined, items: [] };

  for (const item of items) {
    const group = item.group ?? null;
    if (group !== current.group && current.items.length > 0) {
      blocks.push(current);
      current = { group, items: [] };
    }
    current.group = group;
    current.items.push(item);
  }

  if (current.items.length > 0) {
    blocks.push(current);
  }

  return blocks;
}

function guideTargetForHref(href) {
  const path = String(href || "").split("?")[0];
  return path ? `sidebar:${path}` : undefined;
}

function SidebarNavLink({ item, sectionId, pathname, onNavigate, inFlyout = false, nested = false, prominent = false, badgeCount = 0, collapsedItems = new Set(), onToggleChildren }) {
  const active = isNavItemActive(item, pathname);
  const showBadge = Number(badgeCount) > 0;
  const guideTarget = guideTargetForHref(item.href);
  const children = Array.isArray(item.children) ? item.children : [];
  const childActive = children.some((child) => isNavItemActive(child, pathname));
  // Parents start open and stay open across navigation until the user collapses them.
  const childrenKey = `${sectionId}:${item.href}`;
  const showChildren = sidebarChildrenExpanded({ collapsedItems, childrenKey });

  const link = (
    <AppNavLink
      href={item.href}
      data-pos-leave-ignore="true"
      data-guide-target={guideTarget}
      data-guide-section={sectionId}
      data-guide-title={item.label}
      data-guide-description={guideDescriptionForNavItem({ ...item, section: sectionId })}
      onClick={onNavigate}
      className={`app-sidebar-link flex items-center transition ${
        prominent
          ? "gap-3 px-[18px] py-2.5 text-[14px] leading-snug"
          : `gap-2.5 py-1.5 text-[13px] leading-snug ${
              nested
                ? inFlyout
                  ? "px-3"
                  : "pr-3 pl-2"
                : inFlyout
                  ? "px-4"
                  : "pr-3 pl-2"
            }`
      } ${active || childActive ? "app-sidebar-link-active" : ""}`}
    >
      <NavItemIcon item={item} sectionId={sectionId} />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {showBadge ? (
        <span className="ml-auto inline-flex min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-[#e5484d] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
          {Number(badgeCount) > 99 ? "99+" : badgeCount}
        </span>
      ) : null}
    </AppNavLink>
  );

  if (children.length === 0) {
    return link;
  }

  return (
    <div>
      <div className="flex items-stretch">
        <div className="min-w-0 flex-1">{link}</div>
        <button
          type="button"
          onClick={() => onToggleChildren?.(childrenKey)}
          aria-expanded={showChildren}
          aria-label={`${showChildren ? "Collapse" : "Expand"} ${item.label}`}
          className="flex w-7 shrink-0 items-center justify-center rounded-md text-[#abb9e8] transition hover:bg-white/10"
        >
          <ChevronIcon open={showChildren} />
        </button>
      </div>
      {showChildren ? (
        <div className={`ml-4 border-l border-white/10 py-0.5 pl-2 ${inFlyout ? "mr-2" : ""}`}>
          {children.map((child) => (
            <SidebarNavLink
              key={child.href}
              item={child}
              sectionId={sectionId}
              pathname={pathname}
              onNavigate={onNavigate}
              inFlyout={inFlyout}
              nested
              collapsedItems={collapsedItems}
              onToggleChildren={onToggleChildren}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SectionNavItems({ items, sectionId, pathname, onNavigate, inFlyout = false, prominent = false, badgeByHref = {}, collapsedItems = new Set(), onToggleChildren }) {
  const hasGroups = items.some((item) => item.group);
  if (!hasGroups) {
    return items.map((item) => (
      <SidebarNavLink
        key={item.href}
        item={item}
        sectionId={sectionId}
        pathname={pathname}
        onNavigate={onNavigate}
        inFlyout={inFlyout}
        prominent={prominent}
        badgeCount={badgeByHref[item.href] || 0}
        collapsedItems={collapsedItems}
        onToggleChildren={onToggleChildren}
      />
    ));
  }

  const blocks = groupNavItemsByLabel(items);

  return blocks.map((block, blockIndex) => (
    <div
      key={`${block.group ?? "ungrouped"}-${blockIndex}`}
      className={block.group ? "app-sidebar-link-block" : "pb-0.5"}
    >
      {block.group ? (
        <NavGroupLabel label={block.group} inFlyout={inFlyout} isFirst={blockIndex === 0} />
      ) : null}
      <div
        className={
          block.group
            ? `app-sidebar-nested-links ml-2 border-l border-white/10 py-0.5 ${inFlyout ? "mr-2" : ""}`
            : ""
        }
      >
        {block.items.map((item) => (
          <SidebarNavLink
            key={item.href}
            item={item}
            sectionId={sectionId}
            pathname={pathname}
            onNavigate={onNavigate}
            inFlyout={inFlyout}
            nested={Boolean(block.group)}
            badgeCount={badgeByHref[item.href] || 0}
            collapsedItems={collapsedItems}
            onToggleChildren={onToggleChildren}
          />
        ))}
      </div>
    </div>
  ));
}

function StandaloneNavSection({ section, pathname, onNavigate }) {
  const item = section.items[0];
  if (!item) return null;
  const active = isNavItemActive(item, pathname);

  return (
    <AppNavLink
      href={item.href}
      data-pos-leave-ignore="true"
      onClick={onNavigate}
      className={`app-sidebar-section-toggle flex w-full items-center gap-3 px-[18px] py-2.5 text-left text-[14px] font-normal transition ${
        active ? "app-sidebar-section-active" : ""
      }`}
    >
      <NavSectionIcon sectionId={section.id} />
      <span className="min-w-0 flex-1 truncate">{section.label}</span>
    </AppNavLink>
  );
}

function CollapsedSectionIcon({
  section,
  pathname,
  isOpen,
  onToggle,
}) {
  const active = isNavSectionActive(section, pathname);

  return (
    <button
      type="button"
      onClick={onToggle}
      className={`app-sidebar-icon-btn flex w-full items-center justify-center py-3 transition ${
        active || isOpen ? "app-sidebar-icon-btn-active" : ""
      }`}
      title={section.label}
      aria-label={section.label}
      aria-expanded={isOpen}
    >
      <NavSectionIcon sectionId={section.id} />
    </button>
  );
}

function CollapsibleNavSection({
  section,
  pathname,
  expanded,
  onToggle,
  iconOnly,
  isFlyoutOpen,
  onIconClick,
  onNavigate,
  badgeByHref = {},
  collapsedItems = new Set(),
  onToggleChildren,
}) {
  if (section.variant === "link") {
    if (iconOnly) {
      const item = section.items[0];
      if (!item) return null;
      const active = isNavItemActive(item, pathname);
      return (
        <AppNavLink
          href={item.href}
          data-pos-leave-ignore="true"
          onClick={onNavigate}
          className={`app-sidebar-icon-btn flex w-full items-center justify-center py-3 transition ${
            active ? "app-sidebar-icon-btn-active" : ""
          }`}
          title={section.label}
          aria-label={section.label}
        >
          <NavSectionIcon sectionId={section.id} />
        </AppNavLink>
      );
    }
    return (
      <div className="app-sidebar-section-block">
        <StandaloneNavSection section={section} pathname={pathname} onNavigate={onNavigate} />
      </div>
    );
  }

  if (iconOnly && section.collapsible !== false && section.label) {
    return (
      <CollapsedSectionIcon
        section={section}
        pathname={pathname}
        isOpen={isFlyoutOpen}
        onToggle={() => onIconClick(section.id)}
      />
    );
  }

  if (iconOnly) {
    return (
      <div className="flex flex-col py-1">
        {section.items.map((item) => {
          const active = isNavItemActive(item, pathname);
          return (
            <AppNavLink
              key={item.href}
              href={item.href}
              data-pos-leave-ignore="true"
              data-guide-target={guideTargetForHref(item.href)}
              data-guide-section={section.id}
              data-guide-title={item.label}
              data-guide-description={guideDescriptionForNavItem({ ...item, section: section.id })}
              onClick={onNavigate}
              className={`app-sidebar-icon-btn flex w-full items-center justify-center py-3 transition ${
                active ? "app-sidebar-icon-btn-active" : ""
              }`}
              title={item.label}
              aria-label={item.label}
            >
              <NavItemIcon item={item} sectionId={section.id} />
            </AppNavLink>
          );
        })}
      </div>
    );
  }

  const active = isNavSectionActive(section, pathname);
  const children = (
    <SectionNavItems
      items={section.items}
      sectionId={section.id}
      pathname={pathname}
      onNavigate={onNavigate}
      inFlyout={false}
      badgeByHref={badgeByHref}
      collapsedItems={collapsedItems}
      onToggleChildren={onToggleChildren}
    />
  );

  if (!section.collapsible || !section.label) {
    return (
      <div className="app-sidebar-section-block flex flex-col py-1">
        <SectionNavItems
          items={section.items}
          sectionId={section.id}
          pathname={pathname}
          onNavigate={onNavigate}
          inFlyout={false}
          prominent
          badgeByHref={badgeByHref}
          collapsedItems={collapsedItems}
          onToggleChildren={onToggleChildren}
        />
      </div>
    );
  }

  return (
    <div className="app-sidebar-section-block">
      <button
        type="button"
        onClick={() => onToggle(section.id)}
        className={`app-sidebar-section-toggle flex w-full items-center gap-3 px-[18px] py-2.5 text-left text-[14px] font-medium transition ${
          active ? "app-sidebar-section-active" : ""
        }`}
        aria-expanded={expanded}
      >
        <NavSectionIcon sectionId={section.id} />
        <span className="min-w-0 flex-1 truncate">{section.label}</span>
        <ChevronIcon open={expanded} />
      </button>
      {expanded ? (
        <div className="app-sidebar-submenu ml-[22px] border-l border-white/10 pb-2 pt-0.5 pl-2">
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function Sidebar({ collapsed = false, mobileOpen = false, onMobileClose }) {
  const pathname = usePathname();
  const { user, organization, capabilities, organizationLicense, isModuleEnabled, hasPermission, hasNavPermission, isSuperAdmin } = useAuth();
  const [activeFlyoutId, setActiveFlyoutId] = useState(null);
  const [customReportTemplates, setCustomReportTemplates] = useState([]);
  const [mailboxUnread, setMailboxUnread] = useState(0);
  const [systemIssuesCount, setSystemIssuesCount] = useState(0);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);

  const navContext = useMemo(
    () => ({
      isModuleEnabled,
      hasPermission,
      hasNavPermission,
      isSuperAdmin,
      requireTillFloat: isTillFloatWorkflowEnabled(capabilities?.module_settings),
      user,
      organization,
      capabilities,
    }),
    [capabilities, hasNavPermission, hasPermission, isModuleEnabled, isSuperAdmin, organization, user],
  );

  const workspaceId =
    getStoredWorkspace() ?? defaultWorkspaceId(capabilities, navContext);

  const platformAdmin = Boolean(isSuperAdmin?.());

  useEffect(() => {
    if (!platformAdmin) {
      setMailboxUnread(0);
      setSystemIssuesCount(0);
      return undefined;
    }

    let cancelled = false;

    async function refreshUnread() {
      try {
        const res = await apiRequest("/admin/platform-mail/messages", {
          searchParams: { folder: "inbox", limit: 1, offset: 0 },
          loading: false,
        });
        if (cancelled) return;
        const accounts = Array.isArray(res.accounts) ? res.accounts : [];
        const next = accounts.length === 0 ? 0 : Number(res.unread_count || 0);
        setMailboxUnread(next);
        publishPlatformMailUnread(next);
      } catch {
        /* ignore */
      }
    }

    async function refreshSystemIssuesCount() {
      try {
        const res = await apiRequest("/admin/system-issue-reports/summary", { loading: false });
        if (cancelled) return;
        const next = publishPlatformSystemIssuesSummary(res);
        setSystemIssuesCount(next);
      } catch {
        /* ignore */
      }
    }

    async function autoSyncOnce() {
      let already = false;
      try {
        already = sessionStorage.getItem(PLATFORM_MAIL_AUTO_SYNC_KEY) === "1";
      } catch {
        already = false;
      }
      if (already) {
        await refreshUnread();
        return;
      }
      try {
        sessionStorage.setItem(PLATFORM_MAIL_AUTO_SYNC_KEY, "1");
      } catch {
        /* ignore */
      }
      try {
        await apiRequest("/admin/platform-mail/sync", {
          method: "POST",
          body: { limit: 50 },
          loading: false,
        });
      } catch {
        /* best-effort */
      }
      await refreshUnread();
    }

    void autoSyncOnce();
    void refreshSystemIssuesCount();

    function onUnread(event) {
      const next = Number(event?.detail?.count);
      if (Number.isFinite(next)) setMailboxUnread(Math.max(0, next));
    }
    function onSystemIssuesCount(event) {
      const next = Number(event?.detail?.count);
      if (Number.isFinite(next)) setSystemIssuesCount(Math.max(0, next));
    }
    window.addEventListener(PLATFORM_MAIL_UNREAD_EVENT, onUnread);
    window.addEventListener(PLATFORM_SYSTEM_ISSUES_COUNT_EVENT, onSystemIssuesCount);
    const interval = window.setInterval(() => {
      void refreshUnread();
      void refreshSystemIssuesCount();
    }, 120000);

    return () => {
      cancelled = true;
      window.removeEventListener(PLATFORM_MAIL_UNREAD_EVENT, onUnread);
      window.removeEventListener(PLATFORM_SYSTEM_ISSUES_COUNT_EVENT, onSystemIssuesCount);
      window.clearInterval(interval);
    };
  }, [platformAdmin]);

  useEffect(() => {
    let cancelled = false;

    async function refreshPendingApprovals() {
      try {
        const res = await apiRequest("/notifications/unread-count", {
          loading: false,
          reportIssues: false,
        });
        if (!cancelled) setPendingApprovalsCount(Math.max(0, Number(res?.pending_approvals_count ?? 0)));
      } catch {
        /* ignore polling errors */
      }
    }

    function onPendingApprovals(event) {
      const next = Number(event?.detail?.count);
      if (Number.isFinite(next)) setPendingApprovalsCount(Math.max(0, next));
    }

    void refreshPendingApprovals();
    window.addEventListener("centrix:pending-approvals-count", onPendingApprovals);
    const interval = window.setInterval(() => {
      void refreshPendingApprovals();
    }, 30000);

    return () => {
      cancelled = true;
      window.removeEventListener("centrix:pending-approvals-count", onPendingApprovals);
      window.clearInterval(interval);
    };
  }, []);

  const badgeByHref = useMemo(
    () => ({
      "/platform/mailbox": mailboxUnread,
      "/platform/system-issues": systemIssuesCount,
      "/sales/orders/queues/pending-approval": pendingApprovalsCount,
    }),
    [mailboxUnread, systemIssuesCount, pendingApprovalsCount],
  );

  useEffect(() => {
    if (!hasPermission(P.reports.builder.view)) {
      setCustomReportTemplates([]);
      return;
    }

    fetchReportBuilderTemplates(workspaceId).then(setCustomReportTemplates);
  }, [hasPermission, workspaceId]);

  const customReportNavItems = useMemo(
    () =>
      buildCustomReportNavItems(
        customReportTemplates.filter((template) => customReportBelongsToWorkspace(template, workspaceId)),
      ).filter((item) => isNavItemVisible(item, navContext)),
    [customReportTemplates, navContext, workspaceId],
  );

  const visibleSections = useMemo(() => {
    const sections = injectCustomReportsIntoNavSections(
      buildWorkspaceNavSections({
        capabilities,
        navContext,
        workspaceId,
        isSuperAdmin,
      }),
      customReportNavItems,
    );
    if (isSuperAdmin?.() || (!licenceNeedsPayment(organizationLicense) && !usesPackageOne(organizationLicense))) return sections;
    const allowPath = (href) => (usesPackageOne(organizationLicense) ? isFreePlanPath(href, organizationLicense) : isLimitedLicencePath(href));
    return sections
      .map((section) => ({
        ...section,
        items: (section.items ?? []).filter((item) => allowPath(item.href)),
      }))
      .filter((section) => section.items.length > 0);
  }, [capabilities, customReportNavItems, isSuperAdmin, navContext, organizationLicense, workspaceId]);

  const navZones = useMemo(
    () => groupNavSectionsByZone(visibleSections, workspaceId),
    [visibleSections, workspaceId],
  );

  // Do not bulk-prefetch every nav href — with tab workspace, route pages are
  // empty stubs and screens load via React.lazy; flooding prefetch fights
  // capabilities/notifications/page data for bandwidth.

  const [collapsedSections, setCollapsedSections] = useState(
    () => new Set(readStoredIds(STORAGE_KEY) ?? []),
  );
  const [collapsedItems, setCollapsedItems] = useState(
    () => new Set(readStoredIds(ITEMS_STORAGE_KEY) ?? []),
  );

  const iconOnly = collapsed && !mobileOpen;
  const activeFlyoutSection = visibleSections.find((s) => s.id === activeFlyoutId) ?? null;
  const showSubnav = iconOnly && activeFlyoutSection != null;

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...collapsedSections]));
  }, [collapsedSections]);

  useEffect(() => {
    window.localStorage.setItem(ITEMS_STORAGE_KEY, JSON.stringify([...collapsedItems]));
  }, [collapsedItems]);

  useEffect(() => {
    if (!iconOnly) {
      setActiveFlyoutId(null);
    }
  }, [iconOnly]);

  useEffect(() => {
    setActiveFlyoutId((prev) => {
      if (!prev) return prev;
      return visibleSections.some((s) => s.id === prev) ? prev : null;
    });
  }, [visibleSections]);

  useEffect(() => {
    if (!showSubnav) return undefined;

    function onPointerDown(event) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest("[data-sidebar-subnav-root]")) return;
      setActiveFlyoutId(null);
    }

    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [showSubnav]);

  const toggleSection = useCallback((sectionId) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) {
        next.delete(sectionId);
      } else {
        next.add(sectionId);
      }
      return next;
    });
  }, []);

  const toggleItemChildren = useCallback((childrenKey) => {
    setCollapsedItems((prev) => toggleSidebarChildren(prev, childrenKey));
  }, []);

  const toggleFlyout = useCallback((sectionId) => {
    setActiveFlyoutId((prev) => (prev === sectionId ? null : sectionId));
  }, []);

  const closeOnMobile = useCallback(() => {
    setActiveFlyoutId(null);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      onMobileClose?.();
    }
  }, [onMobileClose]);

  const handleNavigate = useCallback(() => {
    setActiveFlyoutId(null);
    closeOnMobile();
  }, [closeOnMobile]);

  const railWidthClass = iconOnly ? "w-[70px]" : "w-[264px]";
  const visibilityClass = mobileOpen
    ? "translate-x-0"
    : "-translate-x-full lg:translate-x-0";

  return (
    <div
      data-sidebar-subnav-root
      data-app-shell-nav
      data-pos-leave-ignore="true"
      className={`fixed inset-y-0 left-0 z-40 flex shrink-0 transition-transform duration-200 lg:static ${visibilityClass}`}
    >
      <aside
        className={`app-sidebar velzon-sidebar flex h-full min-h-0 shrink-0 flex-col transition-[width] duration-200 ${railWidthClass} ${
          iconOnly ? "velzon-sidebar-collapsed" : ""
        }`}
      >
        <div
          className={`app-sidebar-brand flex h-[70px] shrink-0 items-center ${
            iconOnly ? "justify-center px-0" : "px-[22px]"
          }`}
        >
          <div className={`flex w-full flex-col ${iconOnly ? "items-center" : "items-start"}`}>
            <AppNavLink href="/dashboard" data-pos-leave-ignore="true" className="flex items-center" title={PRODUCT_NAME}>
              <CentrixLogo collapsed={iconOnly} />
            </AppNavLink>
            {!iconOnly && organization?.org_name ? (
              <div className="mt-1 flex min-w-0 items-center gap-1 pl-[36px]">
                <span className="max-w-[180px] truncate text-[10px] font-medium leading-tight text-white/65" title={organization.org_name}>
                  {organization.org_name}
                </span>
                <button
                  type="button"
                  onClick={() => openFirstLoginGuide("tips")}
                  className="rounded-full p-1 text-white/70 transition hover:bg-white/10 hover:text-white"
                  aria-label="Open usage tips"
                  title="Usage tips"
                >
                  <CircleHelp className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-4 pt-1">
          {navZones.map((zone) => (
            <div key={zone.label ?? "nav"}>
              {zone.label ? <NavZoneLabel label={zone.label} /> : null}
              {zone.sections.map((section) => (
                <CollapsibleNavSection
                  key={section.id}
                  section={section}
                  pathname={pathname}
                  expanded={!collapsedSections.has(section.id)}
                  onToggle={toggleSection}
                  iconOnly={iconOnly}
                  isFlyoutOpen={activeFlyoutId === section.id}
                  onIconClick={toggleFlyout}
                  onNavigate={handleNavigate}
                  badgeByHref={badgeByHref}
                  collapsedItems={collapsedItems}
                  onToggleChildren={toggleItemChildren}
                />
              ))}
            </div>
          ))}
        </nav>
      </aside>

      {showSubnav ? (
        <aside className="velzon-sidebar-subnav flex h-full w-[220px] shrink-0 flex-col border-l border-white/10 shadow-xl">
          <div className="app-sidebar-subnav-brand flex h-[70px] shrink-0 items-center border-b border-white/10 px-4">
            <p className="truncate text-[14px] font-semibold text-white">
              {activeFlyoutSection.label ?? activeFlyoutSection.id}
            </p>
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2">
            <SectionNavItems
              items={activeFlyoutSection.items}
              sectionId={activeFlyoutSection.id}
              pathname={pathname}
              onNavigate={handleNavigate}
              inFlyout
              badgeByHref={badgeByHref}
              collapsedItems={collapsedItems}
              onToggleChildren={toggleItemChildren}
            />
          </nav>
        </aside>
      ) : null}
    </div>
  );
}
