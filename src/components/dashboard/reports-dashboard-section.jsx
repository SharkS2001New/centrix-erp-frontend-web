"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api"
import { fetchBranchesCached } from "@/lib/reference-data-cache";
import { useAuth } from "@/contexts/auth-context";
import { useGlobalBranchId } from "@/hooks/use-global-branch-id";
import { clampDashboardDateRange } from "@/lib/dashboard-dates";
import { defaultReportBranchId } from "@/lib/reports/report-filters";
import {
  CHART_COLORS,
  DonutChart,
  SalesTrendChart,
  channelLabel,
} from "@/components/reports/report-charts";
import {
  DashboardChartsGrid,
  DashboardDateRangeBar,
  DashboardKpiGrid,
  DashboardPanel,
  DashboardRefreshButton,
} from "@/components/dashboard/dashboard-shared";
import { resolveDashboardAnalyticsScope } from "@/lib/workspace-reports";
import { getReportsDefaultDateRange } from "@/lib/sales-settings";
import { P } from "@/lib/permission-codes";
import { reportProductLabel } from "@/lib/catalog-mode";
import { enrichReportProductRows } from "@/lib/reports/product-metadata";

export function useReportsDashboard({
  fromDate,
  toDate,
  branchId,
  organizationId,
  enabled = true,
}) {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const reload = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const searchParams = { from_date: fromDate, to_date: toDate };
    if (branchId) searchParams.branch_id = branchId;
    apiRequest("/reports/dashboard", { searchParams, loading: false })
      .then(async (data) => {
        const topProducts = await enrichReportProductRows(
          data?.top_products ?? [],
          organizationId,
        );
        if (!cancelled) setDashboard({ ...data, top_products: topProducts });
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load dashboard");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fromDate, toDate, branchId, organizationId, enabled, reloadToken]);

  return { dashboard, loading, error, reload };
}

export function ReportsDashboardSection({
  fromDate: controlledFrom,
  toDate: controlledTo,
  branchId: controlledBranch,
  showFilters = true,
  showKpis = true,
  showCharts = true,
  compact = false,
  workspaceScope = "backoffice",
  onError,
  enabled: enabledProp,
  refreshKey = 0,
}) {
  const { user, organization, isOrgWide, isOrgAdmin, hasPermission, capabilities } = useAuth();
  const globalBranchId = useGlobalBranchId();
  const canViewReports = hasPermission(P.reports.hub.view);
  const scope = resolveDashboardAnalyticsScope(workspaceScope, hasPermission);
  const kpiKeys =
    capabilities?.module_settings?.sales?.enable_shop_debtors === false
      ? scope.kpis.filter((key) => key !== "receivables")
      : scope.kpis;
  const hasScopedAnalytics = Boolean(kpiKeys.length || scope.charts.length);
  // Business summary alone must not load sales analytics payloads.
  const enabled = enabledProp ?? (canViewReports && hasScopedAnalytics);
  const defaults = useMemo(
    () => getReportsDefaultDateRange(capabilities?.module_settings),
    [capabilities?.module_settings],
  );
  const [fromDate, setFromDate] = useState(controlledFrom ?? defaults.from);
  const [toDate, setToDate] = useState(controlledTo ?? defaults.to);
  const [appliedFrom, setAppliedFrom] = useState(controlledFrom ?? defaults.from);
  const [appliedTo, setAppliedTo] = useState(controlledTo ?? defaults.to);
  const [branchId, setBranchId] = useState(controlledBranch ?? "");
  const [branches, setBranches] = useState([]);

  const datesAreControlled = controlledFrom !== undefined;
  const effectiveFrom = datesAreControlled ? controlledFrom : appliedFrom;
  const effectiveTo = datesAreControlled ? controlledTo : appliedTo;
  const effectiveBranch = controlledBranch ?? branchId;

  const applyFromDate = useCallback((nextFrom) => {
    const clamped = clampDashboardDateRange(nextFrom, toDate, {
      minInclusiveDays: 1,
      changed: "from",
    });
    setFromDate(clamped.from);
    setToDate(clamped.to);
  }, [toDate]);

  const applyToDate = useCallback((nextTo) => {
    const clamped = clampDashboardDateRange(fromDate, nextTo, {
      minInclusiveDays: 1,
      changed: "to",
    });
    setFromDate(clamped.from);
    setToDate(clamped.to);
  }, [fromDate]);

  const applyDateFilters = useCallback(() => {
    const clamped = clampDashboardDateRange(fromDate, toDate, {
      minInclusiveDays: 1,
      changed: "from",
    });
    setFromDate(clamped.from);
    setToDate(clamped.to);
    setAppliedFrom(clamped.from);
    setAppliedTo(clamped.to);
  }, [fromDate, toDate]);

  const { dashboard, loading, error, reload } = useReportsDashboard({
    fromDate: effectiveFrom,
    toDate: effectiveTo,
    branchId: effectiveBranch,
    organizationId: organization?.id ?? user?.organization_id,
    enabled,
  });

  useEffect(() => {
    if (refreshKey > 0) reload();
  }, [refreshKey, reload]);

  useEffect(() => {
    if (error && enabled) onError?.(error);
  }, [error, enabled, onError]);

  useEffect(() => {
    if (!enabled || !isOrgWide()) {
      setBranches([]);
      return;
    }
    fetchBranchesCached()
      .then((rows) => setBranches(rows ?? []))
      .catch(() => setBranches([]));
  }, [enabled, isOrgWide]);

  useEffect(() => {
    if (controlledBranch !== undefined || !user) return;
    setBranchId(defaultReportBranchId(user, isOrgWide, globalBranchId));
  }, [user, isOrgWide, controlledBranch, globalBranchId]);

  const topProductSegments = useMemo(
    () =>
      (dashboard?.top_products ?? []).map((p, i) => ({
        label: reportProductLabel(p),
        value: p.revenue,
        sharePct: p.share_pct,
        color: CHART_COLORS[i % CHART_COLORS.length],
      })),
    [dashboard],
  );

  const channelSegments = useMemo(
    () =>
      (dashboard?.sales_by_channel ?? []).map((c, i) => ({
        label: c.channel_label ?? channelLabel(c.channel),
        value: c.revenue,
        sharePct: c.share_pct,
        color: CHART_COLORS[i % CHART_COLORS.length],
      })),
    [dashboard],
  );

  const kpiItems = [
    {
      id: "total_sales",
      label: "Total Sales",
      value: dashboard?.kpis?.total_sales?.value,
      changePct: dashboard?.kpis?.total_sales?.change_pct,
    },
    {
      id: "gross_profit",
      label: "Gross Profit",
      value: dashboard?.kpis?.gross_profit?.value,
      changePct: dashboard?.kpis?.gross_profit?.change_pct,
    },
    {
      id: "receivables",
      label: "Receivables",
      value: dashboard?.kpis?.receivables?.value,
      changePct: dashboard?.kpis?.receivables?.change_pct,
    },
    {
      id: "inventory_value",
      label: "Stock Value",
      value: dashboard?.kpis?.inventory_value?.value,
      changePct: dashboard?.kpis?.inventory_value?.change_pct,
    },
  ].filter((item) => kpiKeys.includes(item.id));

  const showSalesTrend = scope.charts.includes("sales_trend");
  const showTopProducts = scope.charts.includes("top_products");
  const showSalesByChannel = scope.charts.includes("sales_by_channel");
  const showDateFilters = showFilters && controlledFrom === undefined;

  if (!enabled) {
    return null;
  }

  if (!kpiItems.length && !showSalesTrend && !showTopProducts && !showSalesByChannel) {
    return null;
  }

  return (
    <div className={compact ? "space-y-4" : "space-y-6"}>
      {showDateFilters ? (
        <DashboardDateRangeBar
          fromDate={fromDate}
          toDate={toDate}
          branchId={branchId}
          branches={branches}
          showBranch={Boolean(isOrgAdmin?.()) && branches.length > 1}
          onFromDateChange={applyFromDate}
          onToDateChange={applyToDate}
          onBranchChange={setBranchId}
          onApply={applyDateFilters}
          applyDisabled={loading}
          onRefresh={reload}
          refreshing={loading}
          minRangeDays={1}
        />
      ) : (
        <div className="mb-2 flex justify-end">
          <DashboardRefreshButton onClick={reload} loading={loading} />
        </div>
      )}

      {showKpis && kpiItems.length ? <DashboardKpiGrid items={kpiItems} variant="hub" /> : null}

      {showCharts && (showSalesTrend || showTopProducts || showSalesByChannel) ? (
        <DashboardChartsGrid>
          {showSalesTrend ? (
          <DashboardPanel
            title="Sales trend"
            subtitle="This period vs last period"
            className="xl:col-span-2"
          >
            <SalesTrendChart points={dashboard?.sales_trend} loading={loading} />
          </DashboardPanel>
          ) : null}
          {showTopProducts ? (
          <DashboardPanel title="Top products" subtitle="By revenue in selected period">
            <DonutChart segments={topProductSegments} loading={loading} />
          </DashboardPanel>
          ) : null}
          {showSalesByChannel ? (
          <DashboardPanel title="Sales by channel" subtitle="Revenue distribution" className="xl:col-span-3 lg:col-span-1">
            <DonutChart segments={channelSegments} loading={loading} emptyMessage="No channel sales in this period." />
          </DashboardPanel>
          ) : null}
        </DashboardChartsGrid>
      ) : null}
    </div>
  );
}
