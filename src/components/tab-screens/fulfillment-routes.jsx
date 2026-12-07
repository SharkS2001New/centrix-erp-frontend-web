"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useListRefreshUi } from "@/lib/list-refresh-ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiRequest, ApiError } from "@/lib/api";
import { buildPageParams, parsePaginator } from "@/lib/paginated-api";
import {
  EMPTY_ROUTE_FORM,
  RouteFormFields,
  buildRouteBody,
  formatRouteKes,
  normalizeRouteId,
  resolveRouteFormBranchId,
  routeToForm,
  updateRouteFormField,
  useRouteFormResources,
} from "@/components/routes/route-form";
import { CatalogListExport } from "@/components/catalog/catalog-list-export";
import { BranchFilterField } from "@/components/catalog/branch-filter-field";
import {
  CatalogDataImportButton,
  filterNonEmptyImportRows,
  mapImportHeaders,
} from "@/components/catalog/catalog-data-import";
import { ROUTE_EXPORT_COLUMNS } from "@/lib/catalog-list-exports";
import { useConfirm } from "@/lib/use-confirm";
import {
  CatalogPageShell,
  Field,
  IconButton,
  PaginationBar,
  PencilIcon,
  SearchInput,
  SECONDARY_BTN_CLASS,
  StatCard,
  TrashIcon,
  inputClassName,
} from "@/components/catalog/catalog-shared";
import { defaultDateRange, formatCompactDateRange } from "@/lib/datetime";
import { useListPageSize } from "@/lib/use-list-page-controls";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useListUrlSearch } from "@/lib/use-list-url-search";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import {
  BatchActionBar,
  BatchDeleteButton,
  TableRowSelectCell,
  TableSelectAllHeader,
  batchDeleteWithConfirm,
  usePageRowSelection,
} from "@/components/catalog/table-row-selection";
import { CreateDispatchTripDialog } from "@/components/fulfillment/create-dispatch-trip-dialog";
import { InlineActionError } from "@/components/shared/inline-action-error";
import { useAuth } from "@/contexts/auth-context";
import { isDistributionOpsEnabled } from "@/lib/distribution-settings";


export function FulfillmentRoutesScreen() {
  const confirm = useConfirm();
  const router = useRouter();
  const searchParams = useSearchParams();
  const handledParams = useRef("");
  const { capabilities } = useAuth();
  const distributionEnabled = isDistributionOpsEnabled(capabilities);
  const {
    branches,
    paybillAccounts,
    equityAccounts,
    showBranchSelect,
    defaultBranch,
    isOrgWide,
    loading: branchesLoading,
    loadError: branchesLoadError,
    user,
  } = useRouteFormResources();
  const [branchFilter, setBranchFilter] = useState("");
  const branchId = showBranchSelect ? branchFilter : (user?.branch_id ?? "");

  const [routes, setRoutes] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const { search, setSearch, debouncedSearch } = useListUrlSearch();
  const defaultRange = useMemo(() => defaultDateRange(7), []);
  const [fromDate, setFromDate] = useState(defaultRange.from);
  const [toDate, setToDate] = useState(defaultRange.to);
  const [appliedFrom, setAppliedFrom] = useState(defaultRange.from);
  const [appliedTo, setAppliedTo] = useState(defaultRange.to);
  const [page, setPage] = useState(1);
  const { pageSize, setPageSize } = useListPageSize(10);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState("create");
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_ROUTE_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [createTripRouteIds, setCreateTripRouteIds] = useState([]);
  const {
    selectedIds,
    selectedCount,
    toggleOne,
    toggleAllOnPage,
    clearSelection,
    isAllOnPageSelected,
    isSomeOnPageSelected,
  } = usePageRowSelection();

  const loadData = useCallback(async () => {
    setListLoading(true);
    try {
      const leanParams = buildPageParams({
        page,
        perPage: pageSize,
        q: debouncedSearch,
        extra: branchId ? { branch_id: branchId } : {},
      });
      const routeRes = await apiRequest("/routes", { searchParams: leanParams });
      const parsed = parsePaginator(routeRes);
      setRoutes(parsed.items);
      setTotal(parsed.total);
      setTotalPages(parsed.totalPages);

      // Stats (sales/orders/customers) enrich after first paint.
      void apiRequest("/routes", {
        searchParams: buildPageParams({
          page,
          perPage: pageSize,
          q: debouncedSearch,
          extra: {
            include_stats: 1,
            stats_from_date: appliedFrom,
            stats_to_date: appliedTo,
            ...(branchId ? { branch_id: branchId } : {}),
          },
        }),
        loading: false,
      })
        .then((statsRes) => {
          const withStats = parsePaginator(statsRes);
          setRoutes(withStats.items);
          setTotal(withStats.total);
          setTotalPages(withStats.totalPages);
        })
        .catch(() => {});
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to load routes");
    } finally {
      setLoading(false);
      setListLoading(false);
    }
  }, [page, pageSize, debouncedSearch, appliedFrom, appliedTo, branchId]);

  useTabAwareDataLoad(loadData);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, appliedFrom, appliedTo, branchFilter]);

  const routeStatsById = useMemo(() => {
    const map = new Map();
    for (const route of routes) {
      const routeId = normalizeRouteId(route.id);
      if (routeId == null) continue;
      map.set(routeId, {
        total: Number(route.sales_total ?? 0),
        count: Number(route.orders_count ?? 0),
        customers: Number(route.customer_count ?? 0),
      });
    }
    return map;
  }, [routes]);

  const periodLabel = formatCompactDateRange(appliedFrom, appliedTo);

  const safePage = Math.min(page, totalPages);
  const pageRowIds = useMemo(() => routes.map((r) => r.id), [routes]);
  const allOnPageSelected = isAllOnPageSelected(pageRowIds);
  const someOnPageSelected = isSomeOnPageSelected(pageRowIds);
  const routeById = useMemo(() => new Map(routes.map((r) => [String(r.id), r])), [routes]);
  const listRefresh = useListRefreshUi({
    loading,
    listLoading,
    hasRows: routes.length > 0,
  });
  const tableLoading = listRefresh.showInitialLoading;

  function handlePageSizeChange(size) {
    setPageSize(size);
    setPage(1);
  }

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  useEffect(() => {
    if (!drawerOpen || drawerMode !== "create" || branches.length === 0) return;
    setForm((prev) => {
      const nextBranch = defaultBranch || (showBranchSelect ? "" : String(branches[0].id));
      if (prev.branch_id === nextBranch) return prev;
      return { ...prev, branch_id: nextBranch };
    });
  }, [drawerOpen, drawerMode, branches, defaultBranch, showBranchSelect]);

  function openCreateDrawer() {
    setDrawerMode("create");
    setEditingId(null);
    const formBranchId =
      defaultBranch || (showBranchSelect ? "" : branches.length === 1 ? String(branches[0].id) : "");
    setForm({ ...EMPTY_ROUTE_FORM, branch_id: formBranchId });
    setFormError(null);
    setDrawerOpen(true);
  }

  function openEditDrawer(route) {
    setDrawerMode("edit");
    setEditingId(route.id);
    const nextForm = routeToForm(route);
    if (!nextForm.branch_id && branches.length === 1) {
      nextForm.branch_id = String(branches[0].id);
    }
    setForm(nextForm);
    setFormError(null);
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setFormError(null);
  }

  function updateField(key, value) {
    setForm((prev) => updateRouteFormField(prev, key, value));
  }

  function patchForm(updates) {
    setForm((prev) => ({ ...prev, ...updates }));
  }

  async function saveRoute(e) {
    e.preventDefault();
    const selectedBranchId = resolveRouteFormBranchId(form, branches, user, isOrgWide);
    if (isOrgWide && !selectedBranchId) {
      setFormError("Select a branch for this route.");
      return;
    }
    setSaving(true);
    setFormError(null);
    const body = buildRouteBody({ ...form, branch_id: selectedBranchId });
    try {
      if (drawerMode === "edit" && editingId != null) {
        await apiRequest(`/routes/${editingId}`, {
          method: "PUT",
          body,
        });
      } else {
        await apiRequest("/routes", { method: "POST", body });
      }
      await loadData();
      closeDrawer();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (tableLoading) return;
    const paramKey = `${searchParams.get("create") ?? ""}:${searchParams.get("edit") ?? ""}`;
    if (paramKey === ":" || handledParams.current === paramKey) return;
    handledParams.current = paramKey;

    const create = searchParams.get("create");
    const editId = searchParams.get("edit");

    if (create === "1") {
      openCreateDrawer();
    } else if (editId) {
      const route = routes.find((r) => String(r.id) === editId);
      if (route) {
        openEditDrawer(route);
      } else {
        apiRequest(`/routes/${editId}`, {
          searchParams: branchId ? { branch_id: branchId } : undefined,
        })
          .then(openEditDrawer)
          .catch(() => notifyError("Route not found"));
      }
    }

    router.replace("/fulfillment/routes", { scroll: false });
  }, [tableLoading, searchParams, routes, router, branchId]);

  async function deleteRoute(route) {
    const count = Number(route.customer_count ?? 0);
    const msg =
      count > 0
        ? `"${route.route_name}" has ${count} customer(s). Delete anyway?`
        : `Delete route "${route.route_name}"?`;
    const ok = await confirm({
      title: "Delete route",
      message: msg,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiRequest(`/routes/${route.id}`, {
        method: "DELETE",
        searchParams: route.branch_id != null ? { branch_id: route.branch_id } : undefined,
      });
      await loadData();
      notifySuccess(`"${route.route_name}" deleted`);
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Delete failed");
    }
  }

  async function deleteSelectedRoutes() {
    setBatchDeleting(true);
    try {
      await batchDeleteWithConfirm({
        confirm,
        selectedIds,
        entityName: "route",
        deleteItem: async (id) => {
          const route = routeById.get(String(id));
          await apiRequest(`/routes/${id}`, {
            method: "DELETE",
            searchParams: route?.branch_id != null ? { branch_id: route.branch_id } : undefined,
          });
        },
        clearSelection,
        reload: loadData,
        notifySuccess,
        notifyError,
        labelForId: (id) => routeById.get(String(id))?.route_name ?? id,
      });
    } finally {
      setBatchDeleting(false);
    }
  }

  const buildExportSearchParams = useCallback(() => {
    return buildPageParams({
      page: 1,
      perPage: 200,
      q: debouncedSearch,
      extra: {
        ...(branchId ? { branch_id: branchId } : {}),
        include_stats: 1,
        stats_from_date: appliedFrom,
        stats_to_date: appliedTo,
      },
    });
  }, [debouncedSearch, appliedFrom, appliedTo, branchId]);

  return (
    <CatalogPageShell
      title="Routes"
      subtitle="Manage delivery and sales routes"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading || listLoading}
            className={SECONDARY_BTN_CLASS}
          >
            {loading || listLoading ? "Refreshing…" : "Refresh"}
          </button>
          <CatalogDataImportButton
            title="Import routes"
            description="Upload CSV or Excel. Required column: route_name (or Route). Optional: direction, route_markup_price, is_active."
            sampleHeaders={["route_name", "direction", "route_markup_price", "is_active"]}
            sampleRows={[
              ["Westlands", "Outbound", "0", "true"],
              ["Karen", "Inbound", "50", "true"],
              ["Industrial Area", "", "0", "true"],
            ]}
            apiPath="/routes/import-batch"
            permission="fulfillment.routes.create"
            normalizeRows={(rows) =>
              filterNonEmptyImportRows(mapImportHeaders(rows, ROUTE_EXPORT_COLUMNS), ["route_name"])
            }
            onImported={loadData}
            importPage="routes"
          />
          <CatalogListExport
            title="Routes"
            filename="routes"
            apiPath="/routes"
            columns={ROUTE_EXPORT_COLUMNS}
            totalCount={total}
            getSearchParams={buildExportSearchParams}
            disabled={loading || listLoading}
          />
          <button
            type="button"
            onClick={openCreateDrawer}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-[#E6F1FB] hover:bg-[#144f8a]"
          >
            <PlusIcon />
            Add Route
          </button>
        </div>
      }
      banner={
        !listRefresh.showInitialLoading ? (
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total routes" value={total.toLocaleString()} />
          </div>
        ) : null
      }
      toolbar={
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search route…"
          />
          <Field label="From">
            <input
              type="date"
              className={inputClassName()}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              className={inputClassName()}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </Field>
          <button
            type="button"
            className={SECONDARY_BTN_CLASS}
            disabled={loading || listLoading}
            onClick={() => {
              setPage(1);
              setAppliedFrom(fromDate);
              setAppliedTo(toDate);
            }}
          >
            Filter
          </button>
          {showBranchSelect ? (
            <BranchFilterField
              value={branchFilter}
              onChange={setBranchFilter}
              branches={branches}
            />
          ) : null}
        </div>
      }
    >
      <div className="theme-panel theme-table-shell overflow-hidden rounded-xl shadow-sm">
        {tableLoading ? (
          <p className="p-8 text-sm text-slate-500">Loading routes…</p>
        ) : (
          <div className={listRefresh.contentClassName}>
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-sm">
                <thead>
                  <tr className="theme-table-head-row text-left text-xs font-medium">
                    <TableSelectAllHeader
                      checked={allOnPageSelected}
                      indeterminate={someOnPageSelected}
                      onChange={(checked) => toggleAllOnPage(checked, pageRowIds)}
                    />
                    <th className="w-[70px] px-4 py-2.5">ID</th>
                    <th className="px-4 py-2.5">Route name</th>
                    <th className="px-4 py-2.5">Region</th>
                    <th className="px-4 py-2.5 text-right">Markup price</th>
                    <th className="px-4 py-2.5">Customers</th>
                    <th className="px-4 py-2.5 text-right">
                      Sales ({periodLabel})
                    </th>
                    <th className="px-4 py-2.5 text-right">Orders</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="w-[110px] px-4 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {routes.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-12 text-center text-slate-500">
                        No routes found.
                      </td>
                    </tr>
                  ) : (
                    routes.map((route) => {
                      const routeId = normalizeRouteId(route.id);
                      const routeSales = routeStatsById.get(routeId);
                      return (
                        <tr
                          key={route.id}
                          className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50"
                        >
                          <TableRowSelectCell
                            checked={selectedIds.has(String(route.id))}
                            onChange={() => toggleOne(route.id)}
                            label={`Select ${route.route_name}`}
                          />
                          <td className="px-4 py-3 font-mono text-slate-600">{route.id}</td>
                          <td className="px-4 py-3">
                            <Link
                              href={`/fulfillment/routes/${route.id}`}
                              className="font-medium text-[#185FA5] hover:text-[#144f8a] hover:underline"
                            >
                              {route.route_name}
                            </Link>
                          </td>
                          <td className="px-4 py-3 text-slate-700">{route.direction || "—"}</td>
                          <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-800">
                            {formatRouteKes(route.route_markup_price)}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {routeSales?.customers ?? 0}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-slate-800">
                            {formatRouteKes(routeSales?.total ?? 0)}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-700">
                            {routeSales?.count ?? 0}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge active={route.is_active !== false} />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1">
                              <IconButton
                                label="View"
                                onClick={() => router.push(`/fulfillment/routes/${route.id}`)}
                              >
                                <ViewIcon />
                              </IconButton>
                              <IconButton
                                label="Edit"
                                onClick={() => openEditDrawer(route)}
                              >
                                <PencilIcon />
                              </IconButton>
                              <IconButton label="Delete" danger onClick={() => deleteRoute(route)}>
                                <TrashIcon />
                              </IconButton>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={safePage}
              totalPages={totalPages}
              total={total}
              pageSize={pageSize}
              onChange={setPage}
              onPageSizeChange={handlePageSizeChange}
            />
          </>
        </div>
        )}
      </div>

      {drawerOpen && (
        <>
          <button
            type="button"
            className="fixed inset-0 z-40 bg-black/30"
            aria-label="Close drawer"
            onClick={closeDrawer}
          />
          <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-[15px] font-medium text-slate-900">
                {drawerMode === "edit" ? "Edit route" : "Add route"}
              </h2>
              <button
                type="button"
                onClick={closeDrawer}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close"
              >
                <CloseIcon />
              </button>
            </div>

            <form onSubmit={saveRoute} className="flex flex-1 flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto px-5 py-4">
                <RouteFormFields
                  form={form}
                  onChange={updateField}
                  onPatch={patchForm}
                  branches={branches}
                  paybillAccounts={paybillAccounts}
                  equityAccounts={equityAccounts}
                  showBranchSelect={showBranchSelect}
                  branchesLoading={branchesLoading}
                />
              </div>

              {branchesLoadError ? (
                <div className="mx-5 mb-2">
                  <InlineActionError message={branchesLoadError} />
                </div>
              ) : null}

              {formError ? (
                <div className="mx-5 mb-2">
                  <InlineActionError message={formError} />
                </div>
              ) : null}

              <div className="border-t border-slate-200 px-5 py-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-lg bg-[#185FA5] py-2.5 text-sm font-medium text-[#E6F1FB] hover:bg-[#144f8a] disabled:opacity-50"
                >
                  {saving
                    ? "Saving…"
                    : drawerMode === "edit"
                      ? "Save changes"
                      : "Create route"}
                </button>
              </div>
            </form>
          </aside>
        </>
      )}

      {distributionEnabled ? (
        <CreateDispatchTripDialog
          open={createTripOpen}
          onClose={() => {
            setCreateTripOpen(false);
            setCreateTripRouteIds([]);
            clearSelection();
          }}
          routes={routes}
          defaultRouteIds={createTripRouteIds}
          description={
            createTripRouteIds.length
              ? "Routes from your selection are already included. Select more routes if needed, then assign the driver and vehicle."
              : "Select routes going the same direction, then assign the driver and vehicle for this trip chart."
          }
        />
      ) : null}

      <BatchActionBar count={selectedCount} onClear={clearSelection}>
        {distributionEnabled ? (
          <button
            type="button"
            className="rounded-lg bg-[var(--theme-primary)] px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-[var(--theme-primary-hover)]"
            onClick={() => {
              setCreateTripRouteIds([...selectedIds].map((id) => Number(id)).filter((id) => id > 0));
              setCreateTripOpen(true);
            }}
          >
            Create trip chart
          </button>
        ) : null}
        <BatchDeleteButton
          count={selectedCount}
          busy={batchDeleting}
          onClick={() => void deleteSelectedRoutes()}
        />
      </BatchActionBar>
    </CatalogPageShell>
  );
}

function StatusBadge({ active }) {
  return active ? (
    <span className="inline-flex rounded-full bg-[#EAF3DE] px-2.5 py-0.5 text-[11px] font-medium text-[#27500A]">
      Active
    </span>
  ) : (
    <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500">
      Inactive
    </span>
  );
}

function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function ViewIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}
