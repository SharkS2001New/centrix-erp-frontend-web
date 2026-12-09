"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api"
import { loadFullReportDataset } from "@/lib/paginated-fetch";
import { fetchBranchesCached } from "@/lib/reference-data-cache";
import { useAuth } from "@/contexts/auth-context";
import {
  invalidateTabAwareDataLoad,
  markTabAwareDataLoaded,
  useTabAwareDataLoad,
  useTabPaneActive,
} from "@/contexts/tab-pane-activity-context";
import { getStoredWorkspace } from "@/lib/auth-storage";
import { isMultiBranchCatalog } from "@/lib/catalog-scope";
import { defaultWorkspaceId } from "@/lib/workspace-navigation";
import { PaginationBar } from "@/components/catalog/catalog-shared";
import { formatReportCell, formatReportKes, sumField } from "@/lib/reports/format";
import { normalizeReportMeta, normalizeReportRows, normalizeReportSummary } from "@/lib/reports/api-response";
import {
  ReportFilterBar,
  ReportKpiGrid,
  ReportPageShell,
  ReportTable,
} from "@/components/reports/report-screen-shared";
import { AppBreadcrumb } from "@/components/layout/app-breadcrumb";
import { ReportChartsSection, ReportViewModeToggle } from "@/components/reports/report-charts";
import { filterStructuredReportColumns } from "@/lib/reports/report-column-visibility";
import { resolveListPageSize, useListPageSize } from "@/lib/use-list-page-controls";
import {
  enrichReportProductRows,
  reportRowsWithDisplayProductNames,
} from "@/lib/reports/product-metadata";
import { getReportsDefaultDateRange } from "@/lib/sales-settings";
import { clearTabPaneCache, readTabPaneCache, writeTabPaneCache } from "@/lib/tab-pane-session-cache";
import {
  REPORT_DEFAULT_PAGE_SIZE,
  REPORT_LIST_PAGE_SIZE_OPTIONS,
  reportCacheMatchesPageSize,
} from "@/lib/reports/report-page-size";

const CACHE_SLOT = "custom-report";

export function CustomReportScreen({ templateId }) {
  const { user, organization, capabilities, hasPermission, hasNavPermission, isModuleEnabled, isSuperAdmin, isOrgAdmin } =
    useAuth();
  const { paneHref } = useTabPaneActive();
  const workspaceId =
    getStoredWorkspace() ??
    defaultWorkspaceId(capabilities, {
      user,
      organization,
      isSuperAdmin,
      hasPermission,
      hasNavPermission,
      isModuleEnabled,
    });
  const multiBranch = isMultiBranchCatalog(capabilities);
  const defaultRange = useMemo(
    () => getReportsDefaultDateRange(capabilities?.module_settings),
    [capabilities?.module_settings],
  );
  const cachedBundle = paneHref ? readTabPaneCache(paneHref, CACHE_SLOT) : null;
  const initialPageSize = resolveListPageSize(
    REPORT_DEFAULT_PAGE_SIZE,
    REPORT_LIST_PAGE_SIZE_OPTIONS,
  ).pageSize;
  const cacheMatches =
    cachedBundle &&
    String(cachedBundle.templateId) === String(templateId) &&
    reportCacheMatchesPageSize(cachedBundle, initialPageSize);

  const [definition, setDefinition] = useState(null);
  const [rows, setRows] = useState(() => (cacheMatches ? cachedBundle.rows ?? [] : []));
  const [reportMeta, setReportMeta] = useState(() =>
    cacheMatches ? cachedBundle.reportMeta ?? null : null,
  );
  const [reportSummary, setReportSummary] = useState(() =>
    cacheMatches ? cachedBundle.reportSummary ?? null : null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(() => (cacheMatches ? cachedBundle.page ?? 1 : 1));
  const { pageSize, setPageSize, pageSizeOptions, pageSizeReady } = useListPageSize(
    REPORT_DEFAULT_PAGE_SIZE,
    REPORT_LIST_PAGE_SIZE_OPTIONS,
  );
  const [fromDate, setFromDate] = useState(() =>
    cacheMatches ? cachedBundle.fromDate ?? defaultRange.from : defaultRange.from,
  );
  const [toDate, setToDate] = useState(() =>
    cacheMatches ? cachedBundle.toDate ?? defaultRange.to : defaultRange.to,
  );
  const [branchId, setBranchId] = useState(() =>
    cacheMatches ? cachedBundle.branchId ?? "" : "",
  );
  const [branches, setBranches] = useState([]);
  const [applied, setApplied] = useState(() =>
    cacheMatches && cachedBundle.applied
      ? cachedBundle.applied
      : {
          fromDate: cacheMatches ? cachedBundle.fromDate ?? defaultRange.from : defaultRange.from,
          toDate: cacheMatches ? cachedBundle.toDate ?? defaultRange.to : defaultRange.to,
          branchId: cacheMatches ? cachedBundle.branchId ?? "" : "",
        },
  );
  const [viewMode, setViewMode] = useState("table");

  useEffect(() => {
    Promise.all([
      apiRequest(`/reports/builder/templates/${templateId}`, {
        searchParams: { workspace_id: workspaceId },
        loading: false,
      }),
      fetchBranchesCached().catch(() => []),
    ])
      .then(([res, list]) => {
        setDefinition(res.definition);
        setBranches(list ?? []);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load report"));
  }, [templateId, workspaceId]);

  useEffect(() => {
    if (!user?.branch_id || branchId) return;
    const next = String(user.branch_id);
    setBranchId(next);
    setApplied((prev) => (prev.branchId ? prev : { ...prev, branchId: next }));
  }, [user?.branch_id, branchId]);

  const appliedKey = useMemo(
    () => JSON.stringify({ fromDate: applied.fromDate, toDate: applied.toDate, branchId: applied.branchId }),
    [applied],
  );
  const depsKey = pageSizeReady
    ? `${templateId}|${definition?.apiPath ?? ""}|${page}|${pageSize}|${appliedKey}|${workspaceId}`
    : `${templateId}|page-size-pending`;

  const loadReport = useCallback(async () => {
    if (!definition || !pageSizeReady) return;
    setLoading(true);
    setError(null);
    try {
      const searchParams = {
        per_page: pageSize,
        page,
        workspace_id: workspaceId,
      };
      if (definition.showDateRange) {
        if (applied.fromDate) searchParams.from_date = applied.fromDate;
        if (applied.toDate) searchParams.to_date = applied.toDate;
      }
      if (applied.branchId) searchParams.branch_id = applied.branchId;
      const res = await apiRequest(definition.apiPath, { searchParams, loading: false });
      const nextRows = await enrichReportProductRows(
        normalizeReportRows(res),
        user?.organization_id,
      );
      const nextMeta = normalizeReportMeta(res, page, pageSize);
      const nextSummary = normalizeReportSummary(res);
      setRows(nextRows);
      setReportMeta(nextMeta);
      setReportSummary(nextSummary);
      writeTabPaneCache(paneHref, CACHE_SLOT, {
        templateId,
        rows: nextRows,
        reportMeta: nextMeta,
        reportSummary: nextSummary,
        page,
        pageSize,
        fromDate: applied.fromDate,
        toDate: applied.toDate,
        branchId: applied.branchId,
        applied,
      });
      markTabAwareDataLoaded(paneHref, depsKey);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load report");
      setRows([]);
      setReportMeta(null);
      setReportSummary(null);
    } finally {
      setLoading(false);
    }
  }, [
    definition,
    applied,
    workspaceId,
    page,
    pageSize,
    pageSizeReady,
    paneHref,
    depsKey,
    templateId,
    user?.organization_id,
  ]);

  function handlePageSizeChange(next) {
    setPageSize(next);
    setPage(1);
  }

  const hasData = pageSizeReady && (rows.length > 0 || reportMeta != null);
  useTabAwareDataLoad(loadReport, { depsKey, hasData });

  function refreshReport() {
    invalidateTabAwareDataLoad(paneHref);
    clearTabPaneCache(paneHref, CACHE_SLOT);
    void loadReport();
  }

  const columns = useMemo(
    () =>
      filterStructuredReportColumns(definition?.columns ?? []).map((col) => ({
        ...col,
        accessor: (row) => row[col.key],
      })),
    [definition],
  );

  const totalPages = reportMeta?.last_page ?? 1;

  const kpis = useMemo(() => {
    if (!definition?.kpis?.length) return [];
    return definition.kpis.map((kpi) => {
      const key = kpi.alias ?? kpi.field;
      const total =
        reportSummary?.[key] != null ? Number(reportSummary[key]) || 0 : sumField(rows, key);
      const isMoney = /amount|total|sales|revenue|profit|balance|value|kes|cost|price/i.test(kpi.label);
      return {
        id: kpi.id,
        label: kpi.label,
        value: isMoney ? formatReportKes(total) : String(Math.round(total)),
      };
    });
  }, [rows, reportSummary, definition]);

  const footerTotals = useMemo(() => {
    if (!definition?.footerTotals?.length || !columns.length) return {};
    const totals = { [columns[0]?.key]: "Totals" };
    for (const col of columns) {
      if (!definition.footerTotals.includes(col.key)) continue;
      const value =
        reportSummary?.[col.key] != null
          ? Number(reportSummary[col.key]) || 0
          : sumField(rows, col.key);
      totals[col.key] = formatReportCell(col.key, value);
    }
    return totals;
  }, [rows, columns, definition, reportSummary]);

  function applyFilters() {
    setPage(1);
    setApplied({ fromDate, toDate, branchId });
  }

  function resetFilters() {
    const empty = { fromDate: "", toDate: "", branchId: user?.branch_id ? String(user.branch_id) : "" };
    setFromDate("");
    setToDate("");
    setBranchId(empty.branchId);
    setPage(1);
    setApplied(empty);
  }

  const branchLabel = branches.find((b) => String(b.id) === applied.branchId)?.branch_name
    ?? (applied.branchId ? "" : "All branches");

  const exportSearchParams = useMemo(() => {
    const searchParams = { workspace_id: workspaceId };
    if (definition?.showDateRange) {
      if (applied.fromDate) searchParams.from_date = applied.fromDate;
      if (applied.toDate) searchParams.to_date = applied.toDate;
    }
    if (applied.branchId) searchParams.branch_id = applied.branchId;
    return searchParams;
  }, [applied, definition?.showDateRange, workspaceId]);

  const hasProductColumn = definition?.columns?.some((col) => col.key === "product_name");
  const fetchAllReportRows = useCallback(async () => {
    const allRows = await loadFullReportDataset(definition.apiPath, exportSearchParams, {
      message: `Loading ${definition.title}…`,
    });
    const enrichedRows = await enrichReportProductRows(allRows, user?.organization_id);
    return reportRowsWithDisplayProductNames(enrichedRows);
  }, [definition, exportSearchParams, user?.organization_id]);

  const chartRows = rows;
  const hasCharts = Boolean(definition?.charts?.length);
  const showCharts = hasCharts && (viewMode === "charts" || viewMode === "both");
  const showTable = viewMode === "table" || viewMode === "both" || !hasCharts;

  useEffect(() => {
    setViewMode("table");
  }, [templateId]);

  if (!definition && !error) {
    return <div className="p-6 text-sm text-slate-500">Loading report…</div>;
  }

  if (!definition) {
    return <div className="p-6 text-sm text-red-600">{error}</div>;
  }

  return (
    <>
      <AppBreadcrumb
        items={[
          { label: "Reports", href: "/reports" },
          { label: "Custom reports", href: "/reports/custom" },
          { label: definition.title },
        ]}
      />
      <ReportPageShell
      section={definition.section}
      title={definition.title}
      subtitle={definition.subtitle}
      onRefresh={() => void refreshReport()}
      refreshLoading={loading}
      exportConfig={{
        filename: definition.title,
        columns: columns.map((col) => ({
          ...col,
          accessor: (row) => formatReportCell(col.key, col.accessor(row), undefined, row),
        })),
        ...(hasProductColumn
          ? { getRows: fetchAllReportRows }
          : {
              exportSource: {
                path: definition.apiPath,
                searchParams: exportSearchParams,
              },
            }),
        meta: {
          fromDate: applied.fromDate,
          toDate: applied.toDate,
          branchName: branchLabel,
        },
        footerRow: Object.keys(footerTotals).length ? footerTotals : null,
        disabled: loading,
      }}
    >
      {error ? (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      ) : null}

      <ReportFilterBar
        fromDate={fromDate}
        toDate={toDate}
        branchId={branchId}
        branches={branches}
        showDateRange={definition.showDateRange}
        onFromDateChange={setFromDate}
        onToDateChange={setToDate}
        onBranchChange={setBranchId}
        onExtraChange={() => {}}
        onFilter={applyFilters}
        onReset={resetFilters}
        loading={loading}
        showBranchFilter={multiBranch && Boolean(isOrgAdmin?.())}
      />

      {!loading ? <ReportKpiGrid items={kpis} /> : null}

      {!loading && hasCharts ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-800">
              {viewMode === "charts"
                ? "Graphs & charts"
                : viewMode === "both"
                  ? "Table with graphs"
                  : "Data table"}
            </p>
            <p className="text-xs text-slate-500">
              Switch views to compare the same filtered results as charts or a table.
            </p>
          </div>
          <ReportViewModeToggle value={viewMode} onChange={setViewMode} disabled={loading} />
        </div>
      ) : null}

      {!loading && showCharts ? (
        <ReportChartsSection charts={definition.charts} rows={chartRows} />
      ) : null}

      {loading ? (
        <p className="text-sm text-slate-500">Loading report…</p>
      ) : showTable ? (
        <>
          <ReportTable columns={columns} rows={rows} footerTotals={footerTotals} />
          <PaginationBar
            page={page}
            totalPages={totalPages}
            total={reportMeta?.total ?? rows.length}
            pageSize={pageSize}
            pageSizeOptions={pageSizeOptions}
            onChange={setPage}
            onPageSizeChange={handlePageSizeChange}
          />
        </>
      ) : null}
    </ReportPageShell>
    </>
  );
}
