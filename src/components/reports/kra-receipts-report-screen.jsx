"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiRequest, ApiError } from "@/lib/api";
import { fetchBranchesCached } from "@/lib/reference-data-cache";
import { useAuth } from "@/contexts/auth-context";
import { useGlobalBranchId } from "@/hooks/use-global-branch-id";
import {
  invalidateTabAwareDataLoad,
  markTabAwareDataLoaded,
  useTabAwareDataLoad,
  useTabPaneActive,
} from "@/contexts/tab-pane-activity-context";
import { useClearOnScopeChange } from "@/hooks/use-clear-on-scope-change";
import { isMultiBranchCatalog } from "@/lib/catalog-scope";
import { isOrgAdministrator } from "@/lib/admin-scope";
import {
  PaginationBar,
  SearchableSelect,
  SECONDARY_BTN_CLASS,
  TABLE_BODY_ROW_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_SHELL_CLASS,
} from "@/components/catalog/catalog-shared";
import {
  usePageRowSelection,
  TABLE_ROW_CHECKBOX_CLASS,
  BatchActionBar,
  runSequentialActions,
} from "@/components/catalog/table-row-selection";
import { formatReportCell, formatReportKes, sumField } from "@/lib/reports/format";
import { normalizeReportMeta, normalizeReportRows, normalizeReportSummary } from "@/lib/reports/api-response";
import {
  ReportBadge,
  ReportFilterBar,
  ReportKpiGrid,
  ReportPageShell,
} from "@/components/reports/report-screen-shared";
import { resolveListPageSize, useListPageSize } from "@/lib/use-list-page-controls";
import { reportCacheMatchesPageSize } from "@/lib/reports/report-page-size";
import { defaultReportBranchId } from "@/lib/reports/report-filters";
import { KraResponseDetailDialog } from "@/components/reports/kra-invoice-preview-dialog";
import { KraFailureReasonDialog } from "@/components/reports/kra-failure-reason-dialog";
import { salesChannelLabel } from "@/lib/user-facing-labels";
import { formatKraReportOrderNo } from "@/lib/sales";
import { useReportFilterOptions } from "@/lib/reports/use-report-filter-options";
import {
  canOfferKraCreditThisSale,
  isKraCreditNoteRow,
  isKraSaleAlreadyCredited,
  kraDocumentTypeLabel,
  kraReportRowId,
  printKraFiscalReceipts,
  resolveKraDocumentType,
} from "@/lib/kra-fiscal-receipt-print";
import { KRA_REFUND_REASON_OPTIONS } from "@/lib/reports/report-filter-config";
import { notifyError, notifySuccess } from "@/lib/notify";
import { isKraDeviceConfigured } from "@/lib/finance-settings";
import { getReportsDefaultDateRange } from "@/lib/sales-settings";
import { readTabPaneCache, writeTabPaneCache, clearTabPaneCache } from "@/lib/tab-pane-session-cache";
import { useConfirm } from "@/lib/use-confirm";
import { P } from "@/lib/permission-codes";

const DEFAULT_PAGE_SIZE = 25;
/** Heavy fiscal payloads — don't inherit the global 100-row preference. */
const KRA_MAX_PAGE_SIZE = 50;
const CACHE_SLOT = "kra-receipts-report";
const KRA_INVOICE_COLUMNS_STORAGE_KEY = "centrix-erp-kra-invoices-visible-columns";

/** Optional columns for KRA invoices — hidden by default; enable via Columns picker. */
const KRA_INVOICE_OPTIONAL_COLUMNS = [
  { id: "customer_name", label: "Customer" },
  { id: "serial_number", label: "SCU / serial" },
  { id: "channel", label: "Channel" },
];

function defaultOptionalColumnIds() {
  return [];
}

function normalizeOptionalColumnIds(ids) {
  const valid = new Set(KRA_INVOICE_OPTIONAL_COLUMNS.map((c) => c.id));
  const normalized = (Array.isArray(ids) ? ids : []).filter((id) => valid.has(id));
  return KRA_INVOICE_OPTIONAL_COLUMNS.filter((c) => normalized.includes(c.id)).map((c) => c.id);
}

function readStoredOptionalColumnIds() {
  if (typeof window === "undefined") return defaultOptionalColumnIds();
  try {
    const raw = localStorage.getItem(KRA_INVOICE_COLUMNS_STORAGE_KEY);
    if (!raw) return defaultOptionalColumnIds();
    return normalizeOptionalColumnIds(JSON.parse(raw));
  } catch {
    return defaultOptionalColumnIds();
  }
}

function CreditSaleIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  );
}

function statusBadge(row) {
  const status = String(row.status ?? "").toLowerCase();
  const payload = row?.response_payload && typeof row.response_payload === "object"
    ? row.response_payload
    : {};
  const autoRetryExhausted =
    payload.auto_retry_exhausted === true ||
    payload.auto_retry_exhausted === 1 ||
    payload.auto_retry_exhausted === "1" ||
    Number(payload.auto_retry_count ?? 0) >= 3;

  if (status === "success") return { label: "Success", tone: "success" };
  if (autoRetryExhausted && (status === "failed" || status === "pending")) {
    return { label: "Needs manual retry", tone: "danger" };
  }
  if (status === "failed") return { label: "Failed", tone: "danger" };
  if (status === "skipped") return { label: "Skipped", tone: "warning" };
  if (status === "pending") return { label: "Pending", tone: "warning" };
  return status ? { label: status, tone: "neutral" } : null;
}

function documentTypeBadge(row) {
  const type = resolveKraDocumentType(row);
  if (type === "credit_note") return { label: "Credit note", tone: "warning" };
  return { label: "Invoice sale", tone: "neutral" };
}

function isPrintableKraRow(row) {
  return String(row?.status ?? "").toLowerCase() === "success";
}

function isRetryableKraRow(row) {
  return !isPrintableKraRow(row) && row?.sale_id != null && kraReportRowId(row) != null;
}

function isTestModeKraRow(row) {
  return row?.is_test === true || row?.is_test === 1 || row?.is_test === "1";
}

function isLiveReplayInProgress(row) {
  return (
    row?.is_live_replay_in_progress === true ||
    row?.is_live_replay_in_progress === 1 ||
    row?.is_live_replay_in_progress === "1"
  );
}

export function KraReceiptsReportScreen({ definition }) {
  const isInvoicesView = definition.variant === "kra-invoices";
  const confirm = useConfirm();
  const { user, isOrgWide, capabilities, organization, hasPermission } = useAuth();
  const globalBranchId = useGlobalBranchId();
  const { paneHref } = useTabPaneActive();
  const multiBranch = isMultiBranchCatalog(capabilities);
  const queryFilterOptions = useReportFilterOptions(definition.key);
  // Follow org/platform reports_default_date_range_days (daily vs monthly, etc.).
  // Wide windows stay fast because Filter/Apply gates the fetch — dates alone do not refetch.
  const defaultRange = useMemo(
    () => getReportsDefaultDateRange(capabilities?.module_settings),
    [capabilities?.module_settings],
  );
  const defaultBranch = useMemo(
    () => defaultReportBranchId(user, isOrgWide, globalBranchId),
    [globalBranchId, user, isOrgWide],
  );
  const canCreditKraSale =
    isInvoicesView &&
    (hasPermission?.(P.pricing_tax.kra_invoices.credit) ||
      hasPermission?.("admin.manage") ||
      isOrgAdministrator(user, capabilities));

  const cachedBundle = paneHref ? readTabPaneCache(paneHref, CACHE_SLOT) : null;
  const initialPageSize = resolveListPageSize(DEFAULT_PAGE_SIZE, {
    maxSize: KRA_MAX_PAGE_SIZE,
  }).pageSize;
  const cacheMatchesDefinition =
    cachedBundle &&
    cachedBundle.reportKey === definition.key &&
    cachedBundle.apiPath === definition.apiPath &&
    reportCacheMatchesPageSize(cachedBundle, initialPageSize);

  const [rows, setRows] = useState(() => (cacheMatchesDefinition ? cachedBundle.rows ?? [] : []));
  const [reportMeta, setReportMeta] = useState(() =>
    cacheMatchesDefinition ? cachedBundle.reportMeta ?? null : null,
  );
  const [reportSummary, setReportSummary] = useState(() =>
    cacheMatchesDefinition ? cachedBundle.reportSummary ?? null : null,
  );
  const [loading, setLoading] = useState(
    () => !(cacheMatchesDefinition && (cachedBundle.rows?.length || cachedBundle.reportMeta)),
  );
  const [error, setError] = useState(null);
  const [page, setPage] = useState(() => (cacheMatchesDefinition ? cachedBundle.page ?? 1 : 1));
  const { pageSize, setPageSize, pageSizeOptions, pageSizeReady } = useListPageSize(DEFAULT_PAGE_SIZE, {
    maxSize: KRA_MAX_PAGE_SIZE,
  });
  const [fromDate, setFromDate] = useState(() =>
    cacheMatchesDefinition ? cachedBundle.fromDate ?? defaultRange.from : defaultRange.from,
  );
  const [toDate, setToDate] = useState(() =>
    cacheMatchesDefinition ? cachedBundle.toDate ?? defaultRange.to : defaultRange.to,
  );
  const [branchId, setBranchId] = useState(() =>
    cacheMatchesDefinition ? cachedBundle.branchId ?? defaultBranch : defaultBranch,
  );
  const [queryFilters, setQueryFilters] = useState(() =>
    cacheMatchesDefinition
      ? cachedBundle.queryFilters ?? { status: "", channel: "", document_type: "", q: "" }
      : { status: "", channel: "", document_type: "", q: "" },
  );
  const [branches, setBranches] = useState([]);
  const [previewRow, setPreviewRow] = useState(null);
  const [failureReasonRow, setFailureReasonRow] = useState(null);
  const [printing, setPrinting] = useState(false);
  const [retryingId, setRetryingId] = useState(null);
  const [batchRetrying, setBatchRetrying] = useState(false);
  const [batchRetryProgress, setBatchRetryProgress] = useState(null);
  const [batchLiveReplay, setBatchLiveReplay] = useState(false);
  const [liveReplayProgress, setLiveReplayProgress] = useState(null);
  const [liveReplayAvailability, setLiveReplayAvailability] = useState({
    key: null,
    available: false,
  });
  const [creditRow, setCreditRow] = useState(null);
  const [creditReasonCode, setCreditReasonCode] = useState("06");
  const [crediting, setCrediting] = useState(false);
  const [creditProgress, setCreditProgress] = useState(0);
  const [optionalColumnIds, setOptionalColumnIds] = useState(defaultOptionalColumnIds);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [applied, setApplied] = useState(() =>
    cacheMatchesDefinition && cachedBundle.applied
      ? cachedBundle.applied
      : {
          fromDate: cacheMatchesDefinition ? cachedBundle.fromDate ?? defaultRange.from : defaultRange.from,
          toDate: cacheMatchesDefinition ? cachedBundle.toDate ?? defaultRange.to : defaultRange.to,
          branchId: cacheMatchesDefinition ? cachedBundle.branchId ?? defaultBranch : defaultBranch,
          queryFilters: cacheMatchesDefinition
            ? cachedBundle.queryFilters ?? { status: "", channel: "", document_type: "", q: "" }
            : { status: "", channel: "", document_type: "", q: "" },
        },
  );
  const screenMountedRef = useRef(false);

  useEffect(() => {
    if (!user) return;
    setBranchId((prev) => (prev === defaultBranch ? prev : defaultBranch));
    setApplied((prev) =>
      prev.branchId === defaultBranch ? prev : { ...prev, branchId: defaultBranch },
    );
    setPage(1);
  }, [defaultBranch, user]);

  const {
    selectedIds,
    toggleOne,
    toggleAllOnPage,
    clearSelection,
    isAllOnPageSelected,
    isSomeOnPageSelected,
  } = usePageRowSelection();

  const kraDeviceReady = isKraDeviceConfigured(
    capabilities?.module_settings,
    capabilities,
  );

  useEffect(() => {
    if (!isInvoicesView) return;
    setOptionalColumnIds(readStoredOptionalColumnIds());
  }, [isInvoicesView]);

  useEffect(() => {
    screenMountedRef.current = true;
    return () => {
      screenMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isInvoicesView) return;
    localStorage.setItem(KRA_INVOICE_COLUMNS_STORAGE_KEY, JSON.stringify(optionalColumnIds));
  }, [isInvoicesView, optionalColumnIds]);

  const showOptionalColumn = useCallback(
    (id) => {
      if (!isInvoicesView) {
        return id !== "customer_name";
      }
      return optionalColumnIds.includes(id);
    },
    [isInvoicesView, optionalColumnIds],
  );

  function toggleOptionalColumn(id) {
    setOptionalColumnIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      return normalizeOptionalColumnIds([...prev, id]);
    });
  }

  function resetOptionalColumns() {
    setOptionalColumnIds(defaultOptionalColumnIds());
  }

  useEffect(() => {
    fetchBranchesCached()
      .then((list) => setBranches(list ?? []))
      .catch(() => setBranches([]));
  }, []);

  const appliedKey = useMemo(() => JSON.stringify(applied), [applied]);
  const depsKey = pageSizeReady
    ? `${definition.apiPath}|${page}|${pageSize}|${appliedKey}`
    : `${definition.apiPath}|page-size-pending`;

  useEffect(() => {
    let active = true;
    let timer = null;
    setLiveReplayAvailability({ key: appliedKey, available: false });

    const filters = applied.queryFilters ?? {};
    if (
      !isInvoicesView ||
      !canCreditKraSale ||
      !applied.fromDate ||
      !applied.toDate ||
      (filters.status && filters.status !== "success") ||
      (filters.document_type && filters.document_type !== "sale")
    ) {
      return () => {
        active = false;
      };
    }

    const searchParams = {
      from_date: applied.fromDate,
      to_date: applied.toDate,
      per_page: 1,
      page: 1,
    };
    if (applied.branchId) searchParams.branch_id = applied.branchId;
    if (filters.channel) searchParams.channel = filters.channel;
    if (filters.q) searchParams.q = filters.q;

    // Defer probe so the main report paints first; silence soft failures (don't toast).
    timer = setTimeout(() => {
      apiRequest("/kra/live-replay-candidates", { searchParams, loading: false, reportIssues: false })
        .then((response) => {
          if (active) {
            setLiveReplayAvailability({
              key: appliedKey,
              available: Array.isArray(response?.data) && response.data.length > 0,
            });
          }
        })
        .catch(() => {
          /* background probe — ignore */
        });
    }, 400);

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [applied, appliedKey, canCreditKraSale, isInvoicesView]);

  function handlePageSizeChange(next) {
    setPageSize(next);
    setPage(1);
  }

  const reportRequestRef = useRef(0);

  const loadReport = useCallback(async () => {
    if (!pageSizeReady) return;
    const requestId = ++reportRequestRef.current;
    setLoading(true);
    setError(null);
    try {
      const searchParams = {
        per_page: pageSize,
        page,
        date_column: isInvoicesView ? "sale_date" : "receipt_date",
      };
      if (applied.fromDate) searchParams.from_date = applied.fromDate;
      if (applied.toDate) searchParams.to_date = applied.toDate;
      if (applied.branchId) searchParams.branch_id = applied.branchId;
      if (applied.queryFilters?.channel) searchParams.channel = applied.queryFilters.channel;
      if (applied.queryFilters?.status) searchParams.status = applied.queryFilters.status;
      if (applied.queryFilters?.document_type) {
        searchParams.document_type = applied.queryFilters.document_type;
      }
      if (applied.queryFilters?.q) searchParams.q = applied.queryFilters.q;
      const res = await apiRequest(definition.apiPath, { searchParams, loading: false });
      if (requestId !== reportRequestRef.current) return;
      const nextRows = normalizeReportRows(res);
      const nextMeta = normalizeReportMeta(res, page, pageSize);
      const nextSummary = normalizeReportSummary(res);
      setRows(nextRows);
      setReportMeta(nextMeta);
      setReportSummary(nextSummary);
      writeTabPaneCache(paneHref, CACHE_SLOT, {
        reportKey: definition.key,
        apiPath: definition.apiPath,
        rows: nextRows,
        reportMeta: nextMeta,
        reportSummary: nextSummary,
        page,
        pageSize,
        fromDate: applied.fromDate,
        toDate: applied.toDate,
        branchId: applied.branchId,
        queryFilters: applied.queryFilters,
        applied,
      });
      markTabAwareDataLoaded(paneHref, depsKey);
      clearSelection();
    } catch (e) {
      if (requestId !== reportRequestRef.current) return;
      setError(e instanceof Error ? e.message : "Failed to load KRA receipts");
      setRows([]);
      setReportMeta(null);
      setReportSummary(null);
    } finally {
      if (requestId === reportRequestRef.current) setLoading(false);
    }
  }, [
    applied,
    definition.apiPath,
    definition.key,
    depsKey,
    isInvoicesView,
    page,
    pageSize,
    pageSizeReady,
    paneHref,
    clearSelection,
  ]);

  const hasData = pageSizeReady && (rows.length > 0 || reportMeta != null);
  useTabAwareDataLoad(loadReport, { depsKey, hasData });
  useClearOnScopeChange(`${user?.organization_id ?? ""}:${applied.branchId ?? ""}`, () => {
    setRows([]);
    setReportMeta(null);
    setReportSummary(null);
  });

  function refreshReport() {
    invalidateTabAwareDataLoad(paneHref);
    void loadReport();
  }

  const pageRowIds = useMemo(
    () => rows.map((row) => kraReportRowId(row)).filter((id) => id != null),
    [rows],
  );

  /** Sale IDs that already have a successful credit note on this page (UI fallback). */
  const creditedSaleIdsOnPage = useMemo(() => {
    const ids = new Set();
    for (const row of rows) {
      if (
        isKraCreditNoteRow(row) &&
        String(row?.status ?? "").toLowerCase() === "success" &&
        row?.sale_id
      ) {
        ids.add(Number(row.sale_id));
      }
    }
    return ids;
  }, [rows]);

  const selectedRows = useMemo(
    () => rows.filter((row) => selectedIds.has(String(kraReportRowId(row)))),
    [rows, selectedIds],
  );

  const selectedPrintableRows = useMemo(
    () => selectedRows.filter(isPrintableKraRow),
    [selectedRows],
  );

  const selectedRetryableRows = useMemo(
    () => selectedRows.filter(isRetryableKraRow),
    [selectedRows],
  );

  async function handlePrintRows(targetRows, label) {
    const printable = targetRows.filter(isPrintableKraRow);
    if (!printable.length) {
      notifyError("No successful KRA receipts to print.");
      return;
    }
    setPrinting(true);
    try {
      await printKraFiscalReceipts(printable, {
        orgName: organization?.org_name,
        title: label,
      });
      notifySuccess(
        printable.length === 1
          ? "KRA receipt sent to printer."
          : `${printable.length} KRA receipts sent to printer.`,
      );
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to print KRA receipts");
    } finally {
      setPrinting(false);
    }
  }

  async function handleRetryRow(row) {
    const responseId = kraReportRowId(row);
    if (!responseId || !row?.sale_id) return;
    if (!kraDeviceReady) {
      notifyError("Enable the KRA device in Finance settings before retrying.");
      return;
    }
    setRetryingId(responseId);
    try {
      const res = await apiRequest(`/kra-responses/${responseId}/retry`, { method: "POST" });
      notifySuccess(res.message ?? "Retry succeeded.");
      await loadReport();
      if (res.kra_response) setPreviewRow(res.kra_response);
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Retry failed");
    } finally {
      setRetryingId(null);
    }
  }

  async function handleBatchRetry() {
    const targets = selectedRetryableRows;
    if (!targets.length) return;
    if (!kraDeviceReady) {
      notifyError("Enable the KRA device in Finance settings before retrying.");
      return;
    }

    setBatchRetrying(true);
    setBatchRetryProgress({
      done: 0,
      total: targets.length,
      percent: 0,
      succeeded: 0,
      failed: 0,
      current: null,
    });

    let succeeded = [];
    let failed = [];
    try {
      ({ succeeded, failed } = await runSequentialActions({
        items: targets,
        onProgress: ({ index, total, item, succeeded: ok, failed: bad }) => {
          const responseId = kraReportRowId(item);
          const percent = total > 0 ? Math.round((index / total) * 100) : 0;
          setRetryingId(responseId);
          setBatchRetryProgress({
            done: index,
            total,
            percent,
            succeeded: ok,
            failed: bad,
            current: formatKraReportOrderNo(item) ?? String(responseId ?? ""),
          });
        },
        action: async (row) => {
          const responseId = kraReportRowId(row);
          await apiRequest(`/kra-responses/${responseId}/retry`, { method: "POST" });
        },
      }));
    } finally {
      setRetryingId(null);
      setBatchRetrying(false);
      setBatchRetryProgress(null);
      clearSelection();
      await loadReport();
    }

    if (failed.length === 0) {
      notifySuccess(
        succeeded.length === 1
          ? "Invoice retried successfully."
          : `${succeeded.length} invoices retried successfully.`,
      );
      return;
    }
    if (succeeded.length === 0) {
      notifyError(
        failed.length === 1
          ? (failed[0]?.message ?? "Retry failed.")
          : `All ${failed.length} retries failed.`,
      );
      return;
    }
    notifySuccess(
      `${succeeded.length} retried; ${failed.length} failed and were skipped.`,
    );
  }

  async function handleLiveReplay() {
    if (!isInvoicesView || !canCreditKraSale) return;
    if (!applied.fromDate || !applied.toDate) {
      notifyError("Select and apply both a start and end sale date first.");
      return;
    }
    if (
      (applied.queryFilters?.status && applied.queryFilters.status !== "success") ||
      (applied.queryFilters?.document_type && applied.queryFilters.document_type !== "sale")
    ) {
      notifyError("Clear the status filter or choose Success, and clear the document type filter or choose Invoice sale.");
      return;
    }
    if (!kraDeviceReady) {
      notifyError("Enable the KRA device in Finance settings before re-fiscalizing.");
      return;
    }
    if (capabilities?.module_settings?.finance?.kra_device_test_mode) {
      notifyError("Turn off KRA device test mode in Finance settings before re-fiscalizing live.");
      return;
    }

    setBatchLiveReplay(true);
    try {
      const searchParams = {
        from_date: applied.fromDate,
        to_date: applied.toDate,
        per_page: 1,
        page: 1,
      };
      if (applied.branchId) searchParams.branch_id = applied.branchId;
      if (applied.queryFilters?.channel) searchParams.channel = applied.queryFilters.channel;
      if (applied.queryFilters?.q) searchParams.q = applied.queryFilters.q;
      const response = await apiRequest("/kra/live-replay-candidates", {
        searchParams,
        loading: false,
      });
      const targetCount = Math.max(
        0,
        Number(response?.total ?? (Array.isArray(response?.data) ? response.data.length : 0)),
      );

      if (targetCount === 0) {
        notifySuccess("No eligible test-mode invoices were found for the applied sale-date range.");
        return;
      }

      const confirmed = await confirm({
        title: "Re-fiscalize the date range as live invoices?",
        message: `Submit all ${targetCount} eligible test-mode invoice(s) from ${applied.fromDate} through ${applied.toDate} to KRA in live mode? This is an irreversible tax submission. Successful test responses will be replaced in the report, with their original payloads retained in response history.`,
        confirmLabel: `Submit ${targetCount} live invoices`,
        destructive: true,
      });
      if (!confirmed) return;

      clearSelection();
      setBatchLiveReplay(true);
      setLiveReplayProgress({
        done: 0,
        total: targetCount,
        percent: 0,
        succeeded: 0,
        failed: 0,
        current: null,
      });

      const candidates = [];
      const pageSize = 200;
      const firstPage = await apiRequest("/kra/live-replay-candidates", {
        searchParams: { ...searchParams, per_page: pageSize },
        loading: false,
      });
      candidates.push(...(Array.isArray(firstPage?.data) ? firstPage.data : []));
      const lastPage = Math.max(1, Number(firstPage?.last_page ?? 1));
      for (let pageNumber = 2; pageNumber <= lastPage; pageNumber += 1) {
        const pageResult = await apiRequest("/kra/live-replay-candidates", {
          searchParams: { ...searchParams, per_page: pageSize, page: pageNumber },
          loading: false,
        });
        candidates.push(...(Array.isArray(pageResult?.data) ? pageResult.data : []));
      }

      if (candidates.length === 0) {
        notifySuccess("No eligible test-mode invoices remain in the applied sale-date range.");
        return;
      }

      setLiveReplayProgress((progress) => ({
        ...progress,
        total: candidates.length,
      }));
      const { succeeded, failed } = await runSequentialActions({
        items: candidates,
        onProgress: ({ index, total, item, succeeded: ok, failed: bad }) => {
          setLiveReplayProgress({
            done: index,
            total,
            percent: total > 0 ? Math.round((index / total) * 100) : 0,
            succeeded: ok,
            failed: bad,
            current: formatKraReportOrderNo(item) ?? String(item?.kra_response_id ?? ""),
          });
        },
        action: async (candidate) => {
          const responseId = Number(candidate?.kra_response_id);
          if (!Number.isInteger(responseId) || responseId <= 0) {
            throw new Error("Candidate invoice is missing a valid KRA response ID.");
          }
          try {
            await apiRequest(`/kra-responses/${responseId}/re-fiscalize-live`, {
              method: "POST",
            });
          } catch (error) {
            if (
              error instanceof ApiError &&
              (error.body?.code === "network_unavailable" ||
                [502, 503, 504, 520, 522, 524].includes(error.status))
            ) {
              throw new Error(
                "The connection to the server was interrupted while waiting for KRA/Comstore. This does not necessarily mean your internet is offline. Check this invoice's status before retrying; the live submission may already have completed.",
              );
            }
            throw error;
          }
        },
      });

      if (failed.length === 0) {
        notifySuccess(
          succeeded.length === 1
            ? "Invoice re-fiscalized in live mode."
            : `${succeeded.length} invoices re-fiscalized in live mode.`,
        );
      } else if (succeeded.length === 0) {
        notifyError(
          `All ${failed.length} live re-fiscalizations failed. The test records were preserved. ${failed[0]?.message ?? ""}`,
        );
      } else {
        const interrupted = failed.find(({ message }) =>
          String(message ?? "").startsWith("The connection to the server was interrupted"),
        );
        if (interrupted) {
          notifyError(
            `${succeeded.length} succeeded; ${failed.length} response(s) failed or were interrupted. ${interrupted.message}`,
          );
        } else {
          notifySuccess(
            `${succeeded.length} re-fiscalized live; ${failed.length} failed and their test records were preserved.`,
          );
        }
      }
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Live re-fiscalization failed.");
    } finally {
      if (screenMountedRef.current) {
        setBatchLiveReplay(false);
        setLiveReplayProgress(null);
        clearSelection();
        await loadReport();
      }
    }
  }

  function rowAlreadyHasKraCredit(row) {
    if (isKraSaleAlreadyCredited(row)) return true;
    const saleId = Number(row?.sale_id);
    return Number.isFinite(saleId) && saleId > 0 && creditedSaleIdsOnPage.has(saleId);
  }

  function openCreditSaleDialog(row) {
    if (!canOfferKraCreditThisSale(row) || rowAlreadyHasKraCredit(row)) {
      notifyError(
        rowAlreadyHasKraCredit(row)
          ? "This sale already has a successful KRA credit note."
          : "Only successful original KRA invoice sales can be credited.",
      );
      return;
    }
    if (!row?.sale_id || !kraReportRowId(row)) {
      notifyError("This invoice is missing a linked sale or KRA response id.");
      return;
    }
    if (!kraDeviceReady) {
      notifyError("Enable the KRA device in Finance settings before crediting a sale.");
      return;
    }
    setCreditReasonCode("06");
    setCreditProgress(0);
    setCreditRow(row);
  }

  async function handleCreditSale() {
    const responseId = kraReportRowId(creditRow);
    if (!responseId || !creditRow?.sale_id) {
      notifyError("This invoice is missing a linked sale or KRA response id.");
      return;
    }
    if (!kraDeviceReady) {
      notifyError("Enable the KRA device in Finance settings before crediting a sale.");
      return;
    }
    if (rowAlreadyHasKraCredit(creditRow)) {
      notifyError("This sale already has a successful KRA credit note.");
      setCreditRow(null);
      return;
    }

    setCrediting(true);
    setCreditProgress(12);
    let progressTimer = null;
    try {
      progressTimer = window.setInterval(() => {
        setCreditProgress((prev) => (prev >= 88 ? prev : prev + 8));
      }, 400);

      const res = await apiRequest(`/kra-responses/${responseId}/credit`, {
        method: "POST",
        body: { refund_reason_code: creditReasonCode || "06" },
        loading: false,
      });
      setCreditProgress(100);
      notifySuccess(
        res.message ??
          (res.already_credited
            ? "This sale already has a successful KRA credit note."
            : "KRA credit note submitted. Centrix sale was not changed."),
      );
      setCreditRow(null);
      await loadReport();
      if (res.kra_response) setPreviewRow(res.kra_response);
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "KRA credit failed");
    } finally {
      if (progressTimer != null) window.clearInterval(progressTimer);
      setCrediting(false);
      setCreditProgress(0);
    }
  }

  const exportColumns = useMemo(
    () => [
      {
        key: isInvoicesView ? "sale_date" : "receipt_date",
        label: isInvoicesView ? "Sale date" : "Date",
        accessor: (r) => (isInvoicesView ? r.sale_date ?? r.receipt_date : r.receipt_date),
      },
      { key: "order_no", label: "Order #", accessor: (r) => formatKraReportOrderNo(r) },
      ...(showOptionalColumn("customer_name")
        ? [{ key: "customer_name", label: "Customer", accessor: (r) => r.customer_name ?? "—" }]
        : []),
      { key: "invoice_number", label: "CU number", accessor: (r) => r.invoice_number || "—" },
      ...(showOptionalColumn("serial_number")
        ? [{ key: "serial_number", label: "SCU / serial", accessor: (r) => r.serial_number || "—" }]
        : []),
      {
        key: "document_type",
        label: "Type",
        accessor: (r) => kraDocumentTypeLabel(r),
      },
      { key: "status", label: "Status", accessor: (r) => r.status },
      ...(multiBranch ? [{ key: "branch_name", label: "Branch", accessor: (r) => r.branch_name }] : []),
      ...(showOptionalColumn("channel")
        ? [
            {
              key: "channel",
              label: "Channel",
              accessor: (r) => salesChannelLabel(r.channel) || r.channel,
            },
          ]
        : []),
      { key: "order_total", label: "eTIMS total", accessor: (r) => r.order_total, align: "right", total: true },
      { key: "total_vat", label: "eTIMS VAT", accessor: (r) => r.total_vat, align: "right", total: true },
    ],
    [isInvoicesView, multiBranch, showOptionalColumn],
  );

  const kpis = useMemo(() => {
    const listedRows = reportMeta?.total ?? reportSummary?.row_count ?? rows.length;
    // Money KPIs = live successful uploads only (matches backend lean_summary_money_scope).
    const portalRows = rows.filter(
      (row) => String(row.status ?? "").toLowerCase() === "success" && !isTestModeKraRow(row),
    );
    const uploadedCount =
      reportSummary?.etims_invoice_count ?? portalRows.length;
    const etimsTotal =
      reportSummary?.order_total ?? sumField(portalRows, "order_total");
    const etimsVat = reportSummary?.total_vat ?? sumField(portalRows, "total_vat");
    return [
      {
        id: "receipts",
        label: "Listed receipts",
        value: String(Math.round(Number(listedRows) || 0)),
      },
      {
        id: "uploaded",
        label: "eTIMS uploaded",
        value: String(Math.round(Number(uploadedCount) || 0)),
      },
      {
        id: "total",
        label: "eTIMS total",
        value: formatReportKes(etimsTotal),
      },
      {
        id: "vat",
        label: "eTIMS VAT",
        value: formatReportKes(etimsVat),
      },
    ];
  }, [reportMeta, reportSummary, rows]);

  const footerTotals = useMemo(() => {
    const portalRows = rows.filter(
      (row) => String(row.status ?? "").toLowerCase() === "success" && !isTestModeKraRow(row),
    );
    const orderTotal = reportSummary?.order_total ?? sumField(portalRows, "order_total");
    const vatTotal = reportSummary?.total_vat ?? sumField(portalRows, "total_vat");
    return {
      order_total: formatReportCell("order_total", orderTotal),
      total_vat: formatReportCell("total_vat", vatTotal),
    };
  }, [reportSummary, rows]);

  const branchLabel =
    branches.find((b) => String(b.id) === applied.branchId)?.branch_name ??
    (applied.branchId ? "" : "All branches");

  const typeColSpan =
    1 + // checkbox
    1 + // date
    1 + // order #
    (showOptionalColumn("customer_name") ? 1 : 0) +
    1 + // CU
    (showOptionalColumn("serial_number") ? 1 : 0) +
    1 + // type
    1 + // status
    (multiBranch ? 1 : 0) +
    (showOptionalColumn("channel") ? 1 : 0);

  return (
    <>
      <ReportPageShell
        section={definition.section}
        title={definition.title}
        subtitle={isInvoicesView ? undefined : definition.subtitle}
        onRefresh={() => void refreshReport()}
        refreshLoading={loading}
        exportConfig={{
          filename: definition.key ?? "kra-receipts",
          columns: exportColumns.map((col) => ({
            ...col,
            accessor: (row) => formatReportCell(col.key, col.accessor(row)),
          })),
          exportSource: {
            path: definition.apiPath,
            searchParams: {
              date_column: isInvoicesView ? "sale_date" : "receipt_date",
              ...(applied.fromDate ? { from_date: applied.fromDate } : {}),
              ...(applied.toDate ? { to_date: applied.toDate } : {}),
              ...(applied.branchId ? { branch_id: applied.branchId } : {}),
              ...(applied.queryFilters?.channel ? { channel: applied.queryFilters.channel } : {}),
              ...(applied.queryFilters?.status ? { status: applied.queryFilters.status } : {}),
              ...(applied.queryFilters?.document_type
                ? { document_type: applied.queryFilters.document_type }
                : {}),
              ...(applied.queryFilters?.q ? { q: applied.queryFilters.q } : {}),
            },
          },
          meta: {
            fromDate: applied.fromDate,
            toDate: applied.toDate,
            branchName: branchLabel,
          },
          footerRow: footerTotals,
          disabled: loading,
        }}
      >
        {error ? (
          <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        ) : null}

        <ReportFilterBar
          reportKey={definition.key}
          fromDate={fromDate}
          toDate={toDate}
          branchId={branchId}
          branches={branches}
          queryFilterValues={queryFilters}
          queryFilterOptions={queryFilterOptions}
          onQueryFilterChange={(id, value) =>
            setQueryFilters((prev) => ({ ...prev, [id]: value }))
          }
          onFromDateChange={setFromDate}
          onToDateChange={setToDate}
          onBranchChange={setBranchId}
          onExtraChange={() => {}}
          onFilter={() => {
            setPage(1);
            setApplied({
              fromDate,
              toDate,
              branchId,
              queryFilters: {
                status: queryFilters.status ?? "",
                channel: queryFilters.channel ?? "",
                document_type: queryFilters.document_type ?? "",
                q: String(queryFilters.q ?? "").trim(),
              },
            });
          }}
          onReset={() => {
            const range = getReportsDefaultDateRange(capabilities?.module_settings);
            const bid = defaultReportBranchId(user, isOrgWide);
            clearTabPaneCache(paneHref, CACHE_SLOT);
            setFromDate(range.from);
            setToDate(range.to);
            setBranchId(bid);
            setQueryFilters({ status: "", channel: "", document_type: "", q: "" });
            setPage(1);
            setApplied({
              fromDate: range.from,
              toDate: range.to,
              branchId: bid,
              queryFilters: { status: "", channel: "", document_type: "", q: "" },
            });
          }}
          loading={loading}
          showBranchFilter={multiBranch && isOrgAdministrator(user, capabilities)}
        />

        {isInvoicesView &&
        canCreditKraSale &&
        liveReplayAvailability.key === appliedKey &&
        liveReplayAvailability.available ? (
          <div className="mb-3 flex flex-col items-end">
            <button
              type="button"
              disabled={batchLiveReplay || batchRetrying || printing}
              onClick={() => void handleLiveReplay()}
              className="rounded-full bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {batchLiveReplay
                ? liveReplayProgress
                  ? `Re-fiscalizing live ${liveReplayProgress.done}/${liveReplayProgress.total} (${liveReplayProgress.percent}%)…`
                  : "Preparing live re-fiscalization…"
                : "Re-fiscalize date range as live"}
            </button>
            {batchLiveReplay && liveReplayProgress ? (
              <div className="mt-2 flex flex-col items-end gap-1">
                <div
                  className="h-1.5 w-56 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={liveReplayProgress.percent}
                  aria-label="Live re-fiscalization progress"
                >
                  <div
                    className="h-full rounded-full bg-red-700 transition-[width] duration-200"
                    style={{ width: `${liveReplayProgress.percent}%` }}
                  />
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {liveReplayProgress.succeeded} succeeded · {liveReplayProgress.failed} failed
                  {liveReplayProgress.current ? ` · Order ${liveReplayProgress.current}` : ""}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        {!loading && !isInvoicesView ? <ReportKpiGrid items={kpis} /> : null}

        {isInvoicesView ? (
          <div className="mb-3 flex justify-end">
            <ColumnPicker
              open={columnsOpen}
              onToggle={() => setColumnsOpen((v) => !v)}
              onClose={() => setColumnsOpen(false)}
              visibleColumnIds={optionalColumnIds}
              onToggleColumn={toggleOptionalColumn}
              onReset={resetOptionalColumns}
            />
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-slate-500">Loading report…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">No rows for this filter.</p>
        ) : (
          <>
            <div className={TABLE_SHELL_CLASS}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-max border-collapse text-sm">
                  <thead>
                    <tr className={`${TABLE_HEAD_ROW_CLASS} font-semibold`}>
                      <th className="whitespace-nowrap px-4 py-3 text-left">
                        <input
                          type="checkbox"
                          className={TABLE_ROW_CHECKBOX_CLASS}
                          checked={isAllOnPageSelected(pageRowIds)}
                          ref={(el) => {
                            if (el) el.indeterminate = isSomeOnPageSelected(pageRowIds);
                          }}
                          onChange={(e) => toggleAllOnPage(e.target.checked, pageRowIds)}
                          aria-label="Select all receipts on this page"
                        />
                      </th>
                      <th className="whitespace-nowrap px-4 py-3 text-left">
                        {isInvoicesView ? "Sale date" : "Date"}
                      </th>
                      <th className="whitespace-nowrap px-4 py-3 text-left">Order #</th>
                      {showOptionalColumn("customer_name") ? (
                        <th className="whitespace-nowrap px-4 py-3 text-left">Customer</th>
                      ) : null}
                      <th className="whitespace-nowrap px-4 py-3 text-left">CU number</th>
                      {showOptionalColumn("serial_number") ? (
                        <th className="whitespace-nowrap px-4 py-3 text-left">SCU / serial</th>
                      ) : null}
                      <th className="whitespace-nowrap px-4 py-3 text-left">Type</th>
                      <th className="whitespace-nowrap px-4 py-3 text-left">Status</th>
                      {multiBranch ? (
                        <th className="whitespace-nowrap px-4 py-3 text-left">Branch</th>
                      ) : null}
                      {showOptionalColumn("channel") ? (
                        <th className="whitespace-nowrap px-4 py-3 text-left">Channel</th>
                      ) : null}
                      <th className="whitespace-nowrap px-4 py-3 text-right">eTIMS total</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">VAT</th>
                      <th className="whitespace-nowrap px-4 py-3 text-left">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, idx) => {
                      const rowId = kraReportRowId(row);
                      const badge = statusBadge(row);
                      const typeBadge = documentTypeBadge(row);
                      const printable = isPrintableKraRow(row);
                      const isFailed = String(row?.status ?? "").toLowerCase() === "failed";
                      const canCreditRow =
                        canCreditKraSale &&
                        canOfferKraCreditThisSale(row) &&
                        !rowAlreadyHasKraCredit(row);
                      return (
                        <tr key={rowId ?? idx} className={`${TABLE_BODY_ROW_CLASS} theme-text-muted`}>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <input
                              type="checkbox"
                              className={TABLE_ROW_CHECKBOX_CLASS}
                              checked={selectedIds.has(String(rowId))}
                              onChange={() => toggleOne(rowId)}
                              aria-label={`Select receipt ${row.order_no ?? rowId}`}
                            />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {formatReportCell(
                              "receipt_date",
                              isInvoicesView ? row.sale_date ?? row.receipt_date : row.receipt_date,
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            {formatReportCell("order_no", formatKraReportOrderNo(row))}
                          </td>
                          {showOptionalColumn("customer_name") ? (
                            <td className="max-w-[12rem] truncate px-4 py-2.5" title={row.customer_name ?? ""}>
                              {row.customer_name || "—"}
                            </td>
                          ) : null}
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">
                            {row.invoice_number || "—"}
                          </td>
                          {showOptionalColumn("serial_number") ? (
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">
                              {row.serial_number || "—"}
                            </td>
                          ) : null}
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <ReportBadge label={typeBadge.label} tone={typeBadge.tone} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {badge ? <ReportBadge label={badge.label} tone={badge.tone} /> : "—"}
                              {Number(row?.response_payload?.auto_retry_count ?? 0) > 0 &&
                              badge?.label !== "Needs manual retry" ? (
                                <ReportBadge
                                  label={`Auto-retry ${Number(row.response_payload.auto_retry_count)}/3`}
                                  tone="warning"
                                />
                              ) : null}
                              {isInvoicesView && isTestModeKraRow(row) ? (
                                <ReportBadge label="Test mode" tone="warning" />
                              ) : null}
                              {isInvoicesView && isLiveReplayInProgress(row) ? (
                                <ReportBadge label="Live submission in progress" tone="warning" />
                              ) : null}
                            </div>
                          </td>
                          {multiBranch ? (
                            <td className="whitespace-nowrap px-4 py-2.5">{row.branch_name || "—"}</td>
                          ) : null}
                          {showOptionalColumn("channel") ? (
                            <td className="whitespace-nowrap px-4 py-2.5">
                              {salesChannelLabel(row.channel) || row.channel || "—"}
                            </td>
                          ) : null}
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            {formatReportCell("order_total", row.order_total)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            {formatReportCell("total_vat", row.total_vat)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setPreviewRow(row)}
                                className="font-medium text-[#185FA5] hover:underline"
                              >
                                Details
                              </button>
                              {!printable && isFailed ? (
                                <button
                                  type="button"
                                  onClick={() => setFailureReasonRow(row)}
                                  className="font-medium text-red-700 hover:underline"
                                >
                                  View reason
                                </button>
                              ) : null}
                              {!printable && row.sale_id ? (
                                <button
                                  type="button"
                                  disabled={batchRetrying || retryingId === rowId}
                                  onClick={() => void handleRetryRow(row)}
                                  className="font-medium text-amber-800 hover:underline disabled:opacity-50"
                                >
                                  {retryingId === rowId ? "Retrying…" : "Retry"}
                                </button>
                              ) : null}
                              {canCreditRow ? (
                                <button
                                  type="button"
                                  disabled={crediting}
                                  onClick={() => openCreditSaleDialog(row)}
                                  className="theme-secondary-btn inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium disabled:opacity-50"
                                  title="Credits this sale on the KRA device only. Centrix order is unchanged."
                                >
                                  <CreditSaleIcon />
                                  Credit This Sale
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50 font-medium">
                      <td className="px-4 py-2.5" colSpan={typeColSpan}>
                        Page total
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">{footerTotals.order_total}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">{footerTotals.total_vat}</td>
                      <td className="px-4 py-2.5" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
            <PaginationBar
              page={page}
              totalPages={reportMeta?.last_page ?? 1}
              total={reportMeta?.total ?? rows.length}
              pageSize={pageSize}
              pageSizeOptions={pageSizeOptions}
              onChange={setPage}
              onPageSizeChange={handlePageSizeChange}
            />
          </>
        )}
      </ReportPageShell>

      <KraResponseDetailDialog
        open={Boolean(previewRow)}
        row={previewRow}
        onClose={() => setPreviewRow(null)}
      />

      <KraFailureReasonDialog
        open={Boolean(failureReasonRow)}
        row={failureReasonRow}
        onClose={() => setFailureReasonRow(null)}
      />

      {creditRow ? (
        <div
          className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kra-credit-sale-title"
          onClick={() => {
            if (!crediting) setCreditRow(null);
          }}
        >
          <div
            className="theme-modal w-full max-w-md rounded-xl border p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="kra-credit-sale-title" className="theme-heading text-base font-semibold">
              Credit This Sale on KRA?
            </h2>
            <p className="theme-subtext mt-2 text-sm">
              This submits a KRA credit note for order {formatKraReportOrderNo(creditRow)} (CU{" "}
              {creditRow.invoice_number || "—"}). The Centrix sale stays unchanged — this is not a
              return.
            </p>
            <div className="relative z-10 mt-4">
              <p className="block text-sm font-medium text-slate-700">Refund reason</p>
              <SearchableSelect
                className="theme-input mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                value={creditReasonCode}
                disabled={crediting}
                onChange={setCreditReasonCode}
                options={KRA_REFUND_REASON_OPTIONS}
              />
            </div>
            {crediting ? (
              <div className="mt-4 space-y-2" aria-live="polite">
                <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                  <span>Submitting credit to KRA device…</span>
                  <span>{Math.min(100, Math.round(creditProgress))}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-[#185FA5] transition-[width] duration-300 ease-out"
                    style={{ width: `${Math.min(100, Math.max(8, creditProgress))}%` }}
                  />
                </div>
              </div>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={crediting}
                onClick={() => setCreditRow(null)}
                className="theme-secondary-btn rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={crediting}
                onClick={() => void handleCreditSale()}
                className="theme-primary-btn inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50"
              >
                <CreditSaleIcon />
                {crediting ? "Crediting…" : "Credit This Sale"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <BatchActionBar
        count={selectedIds.size}
        onClear={batchRetrying || batchLiveReplay ? undefined : clearSelection}
      >
        {selectedRetryableRows.length > 0 ? (
          <>
            <button
              type="button"
              disabled={batchRetrying || batchLiveReplay || printing}
              onClick={() => void handleBatchRetry()}
              className="rounded-full bg-amber-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {batchRetrying
                ? `Retrying ${batchRetryProgress?.done ?? 0}/${batchRetryProgress?.total ?? selectedRetryableRows.length} (${batchRetryProgress?.percent ?? 0}%)…`
                : `Retry (${selectedRetryableRows.length})`}
            </button>
            {batchRetrying && batchRetryProgress ? (
              <div className="flex min-w-[10rem] flex-col gap-1">
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={batchRetryProgress.percent}
                  aria-label="Retry progress"
                >
                  <div
                    className="h-full rounded-full bg-amber-600 transition-[width] duration-200"
                    style={{ width: `${batchRetryProgress.percent}%` }}
                  />
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {batchRetryProgress.percent}% · {batchRetryProgress.done}/{batchRetryProgress.total}
                  {" · "}
                  {batchRetryProgress.succeeded} ok · {batchRetryProgress.failed} failed
                  {batchRetryProgress.current ? ` · ${batchRetryProgress.current}` : ""}
                </span>
              </div>
            ) : null}
          </>
        ) : null}
        <button
          type="button"
          disabled={printing || batchRetrying || batchLiveReplay || selectedPrintableRows.length === 0}
          onClick={() =>
            void handlePrintRows(
              selectedPrintableRows,
              isInvoicesView
                ? `KRA invoices (${selectedPrintableRows.length})`
                : `KRA receipts (${selectedPrintableRows.length})`,
            )
          }
          className="theme-primary-btn rounded-full px-4 py-1.5 text-sm font-medium disabled:opacity-50"
        >
          {printing ? "Printing…" : "Print"}
        </button>
      </BatchActionBar>
    </>
  );
}

function ColumnPicker({ open, onToggle, onClose, visibleColumnIds, onToggleColumn, onReset }) {
  const buttonRef = useRef(null);
  const [menuStyle, setMenuStyle] = useState(null);

  useEffect(() => {
    if (!open || !buttonRef.current) {
      setMenuStyle(null);
      return;
    }
    const rect = buttonRef.current.getBoundingClientRect();
    setMenuStyle({
      position: "fixed",
      top: rect.bottom + 8,
      right: Math.max(8, window.innerWidth - rect.right),
      zIndex: 80,
    });
  }, [open]);

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={onToggle}
        className={`${SECONDARY_BTN_CLASS} gap-2 px-3 py-2.5`}
      >
        <ColumnsIcon />
        Columns
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <>
              <button
                type="button"
                className="fixed inset-0 z-[70] cursor-default"
                aria-label="Close column picker"
                onClick={onClose}
              />
              <div
                style={menuStyle ?? undefined}
                className="theme-panel fixed z-[80] w-56 rounded-xl border p-3 shadow-lg"
              >
                <div className="mb-2 flex items-center justify-between">
                  <p className="theme-subtext text-xs font-semibold uppercase tracking-wide">
                    Show columns
                  </p>
                  <button
                    type="button"
                    onClick={onReset}
                    className="text-xs font-medium text-blue-600 hover:text-blue-500"
                  >
                    Reset
                  </button>
                </div>
                <ul className="max-h-72 space-y-1 overflow-y-auto">
                  {KRA_INVOICE_OPTIONAL_COLUMNS.map((col) => {
                    const checked = visibleColumnIds.includes(col.id);
                    return (
                      <li key={col.id}>
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-[var(--theme-text-muted)] hover:bg-[var(--theme-hover)]">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => onToggleColumn(col.id)}
                            className="rounded border-slate-300"
                          />
                          {col.label}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>,
            document.body,
          )
        : null}
    </div>
  );
}

function ColumnsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="7" height="18" rx="1" />
      <rect x="14" y="3" width="7" height="18" rx="1" />
    </svg>
  );
}
