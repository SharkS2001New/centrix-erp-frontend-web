"use client";

import Link from "next/link";
import { useListRefreshUi } from "@/lib/list-refresh-ui";
import { OrgSettingsPlatformHint } from "@/components/admin/org-settings-platform-hint";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { buildPageParams, parsePaginator } from "@/lib/paginated-api";
import { useAuth } from "@/contexts/auth-context";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { fetchRoutesCached } from "@/lib/reference-data-cache";
import { isDistributionOpsEnabled } from "@/lib/distribution-settings";
import { useConfirm } from "@/lib/use-confirm";
import { notifyError, notifySuccess } from "@/lib/notify";
import { P } from "@/lib/permission-codes";
import {
  CatalogPageShell,
  Field,
  FilterSelect,
  PaginationBar,
  PrimaryButton,
  PrimaryLink,
  SECONDARY_BTN_CLASS,
  SearchInput,
  StatCard,
  inputClassName,
} from "@/components/catalog/catalog-shared";
import { CatalogListExport } from "@/components/catalog/catalog-list-export";
import { DISPATCH_TRIP_EXPORT_COLUMNS } from "@/lib/catalog-list-exports";
import { DashboardErrorBanner } from "@/components/dashboard/dashboard-shared";
import { CreateDispatchTripDialog } from "@/components/fulfillment/create-dispatch-trip-dialog";
import { MergeDispatchTripsDialog } from "@/components/fulfillment/merge-dispatch-trips-dialog";
import { formatTripRoutesLabel } from "@/lib/trip-routes";
import { formatTripProfitMargin, tripStatusLabel } from "@/lib/trip-status";
import { formatSaleKes } from "@/lib/sales";
import { getMobileSheetsDefaultDateRange } from "@/lib/sales-settings";
import { TripDispatchStatusBadge } from "@/components/fulfillment/trip-dispatch-status-badge";
import {
  BatchActionBar,
  TableRowSelectCell,
  TableSelectAllHeader,
  usePageRowSelection,
} from "@/components/catalog/table-row-selection";
import { useListPageSize } from "@/lib/use-list-page-controls";
import { useListUrlSearch } from "@/lib/use-list-url-search";

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "draft", label: "Draft" },
  { value: "loading", label: "Loading" },
  { value: "in_transit", label: "In transit" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

function statusLabel(status) {
  return tripStatusLabel(status);
}

function formatTripCash(trip) {
  const expected = Number(trip.expected_cash ?? 0);
  if (trip.cash_variance != null && trip.settled_at) {
    const variance = Number(trip.cash_variance);
    if (Math.abs(variance) < 0.01) return "Balanced";
    return variance < 0 ? "Short" : "Over";
  }
  return expected > 0 ? "Due" : "—";
}

export function FulfillmentTripsScreen() {
  const { capabilities, user, hasPermission } = useAuth();
  const confirm = useConfirm();
  const distributionEnabled = isDistributionOpsEnabled(capabilities);
  const canDeleteTrip =
    Boolean(user?.is_admin) ||
    hasPermission(P.fulfillment.trips.delete) ||
    hasPermission("fulfillment.manage");

  const [trips, setTrips] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [routes, setRoutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState(null);
  const { search, setSearch, debouncedSearch } = useListUrlSearch();
  const [statusFilter, setStatusFilter] = useState("all");
  const defaultRange = getMobileSheetsDefaultDateRange(capabilities?.module_settings);
  const [fromDate, setFromDate] = useState(defaultRange.from);
  const [toDate, setToDate] = useState(defaultRange.to);
  const [appliedFrom, setAppliedFrom] = useState(defaultRange.from);
  const [appliedTo, setAppliedTo] = useState(defaultRange.to);
  const [page, setPage] = useState(1);
  const { pageSize, setPageSize } = useListPageSize(10);
  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [mergeTripOpen, setMergeTripOpen] = useState(false);
  const {
    selectedIds,
    selectedCount,
    toggleOne,
    toggleAllOnPage,
    clearSelection,
    isAllOnPageSelected,
    isSomeOnPageSelected,
  } = usePageRowSelection();

  const loadRoutes = useCallback(async () => {
    if (!distributionEnabled) {
      setRoutes([]);
      return;
    }
    try {
      const routesData = await fetchRoutesCached(user?.organization_id);
      setRoutes(routesData ?? []);
    } catch {
      /* non-blocking */
    }
  }, [distributionEnabled, user?.organization_id]);

  const loadData = useCallback(async () => {
    if (!distributionEnabled) {
      setTrips([]);
      setTotal(0);
      setTotalPages(1);
      setLoading(false);
      setListLoading(false);
      return;
    }
    setError(null);
    setListLoading(true);
    try {
      const searchParamsApi = buildPageParams({
        page,
        perPage: pageSize,
        q: debouncedSearch,
        filters: statusFilter !== "all" ? { status: statusFilter } : {},
        extra: {
          from_date: appliedFrom,
          to_date: appliedTo,
        },
      });
      const tripRes = await apiRequest("/dispatch-trips", {
        searchParams: searchParamsApi,
        loading: false,
      });
      const parsed = parsePaginator(tripRes);
      setTrips(parsed.items);
      setTotal(parsed.total);
      setTotalPages(parsed.totalPages);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to load trips");
    } finally {
      setLoading(false);
      setListLoading(false);
    }
  }, [distributionEnabled, page, pageSize, debouncedSearch, appliedFrom, appliedTo, statusFilter]);

  useTabAwareDataLoad(loadRoutes);
  useTabAwareDataLoad(loadData);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, appliedFrom, appliedTo, statusFilter]);

  const routeById = useMemo(() => new Map(routes.map((r) => [r.id, r])), [routes]);

  const selectedTrips = useMemo(
    () => trips.filter((trip) => selectedIds.has(String(trip.id))),
    [trips, selectedIds],
  );
  const mergeableTrips = selectedTrips.filter((trip) => trip.status === "draft");
  const pageRowIds = useMemo(() => trips.map((trip) => trip.id), [trips]);
  const allOnPageSelected = isAllOnPageSelected(pageRowIds);
  const someOnPageSelected = isSomeOnPageSelected(pageRowIds);
  const safePage = Math.min(page, totalPages);
  const listRefresh = useListRefreshUi({
    loading,
    listLoading,
    hasRows: trips.length > 0,
  });
  const tableLoading = listRefresh.showInitialLoading;

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  function handlePageSizeChange(size) {
    setPageSize(size);
    setPage(1);
  }

  async function deleteTripChart(trip) {
    if (!trip?.id || !canDeleteTrip || trip.status === "completed") return;

    const needsCancel = !["draft", "cancelled"].includes(String(trip.status ?? ""));
    const ok = await confirm({
      title: needsCancel ? "Cancel and delete trip chart" : "Delete trip chart",
      message: needsCancel
        ? `Cancel trip chart ${trip.trip_code ?? trip.id} and permanently delete it? Assigned orders return to the dispatch board.`
        : `Permanently delete trip chart ${trip.trip_code ?? trip.id}? Assigned orders return to the dispatch board.`,
      confirmLabel: needsCancel ? "Cancel & delete" : "Delete",
      destructive: true,
    });
    if (!ok) return;

    setDeletingId(trip.id);
    setError(null);
    try {
      if (needsCancel) {
        await apiRequest(`/dispatch-trips/${trip.id}/cancel`, { method: "POST" });
      }
      await apiRequest(`/dispatch-trips/${trip.id}`, { method: "DELETE" });
      notifySuccess("Trip chart deleted.");
      clearSelection();
      await loadData();
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Could not delete trip chart";
      setError(message);
      notifyError(message);
    } finally {
      setDeletingId(null);
    }
  }

  const buildExportSearchParams = useCallback(
    () =>
      buildPageParams({
        page: 1,
        perPage: 200,
        q: debouncedSearch,
        filters: statusFilter !== "all" ? { status: statusFilter } : {},
        extra: {
          from_date: appliedFrom,
          to_date: appliedTo,
        },
      }),
    [debouncedSearch, statusFilter, appliedFrom, appliedTo],
  );

  if (!distributionEnabled) {
    return (
      <CatalogPageShell title="Dispatch trips" subtitle="Route runs and loading lists">
        <p className="text-sm text-slate-500">
          Enable distribution operations in <OrgSettingsPlatformHint area="Organization settings → Distribution" />.
          .
        </p>
      </CatalogPageShell>
    );
  }

  return (
    <CatalogPageShell
      title="Dispatch trips"
      subtitle="Plan route runs, build loading lists, and track deliveries"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <CatalogListExport
            title="Dispatch trips"
            filename="dispatch-trips"
            apiPath="/dispatch-trips"
            columns={DISPATCH_TRIP_EXPORT_COLUMNS}
            totalCount={total}
            getSearchParams={buildExportSearchParams}
            disabled={loading || listLoading}
          />
          <PrimaryLink href="/fulfillment/dispatch">Dispatch board</PrimaryLink>
          <PrimaryButton type="button" showIcon={false} onClick={() => setCreateTripOpen(true)}>
            New trip
          </PrimaryButton>
        </div>
      }
    >
      <CreateDispatchTripDialog
        open={createTripOpen}
        onClose={() => setCreateTripOpen(false)}
        routes={routes}
        defaultDate={toDate}
      />
      <MergeDispatchTripsDialog
        open={mergeTripOpen}
        onClose={() => {
          setMergeTripOpen(false);
          clearSelection();
          loadData();
        }}
        trips={mergeableTrips}
      />
      <DashboardErrorBanner message={error} />

      <div className="mb-6 grid gap-4 sm:grid-cols-1 sm:max-w-xs">
        <StatCard label="Trips matching filters" value={total.toLocaleString()} />
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search trip, route, driver…" />
        <Field label="From date">
          <input type="date" className={inputClassName()} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        </Field>
        <Field label="To date">
          <input type="date" className={inputClassName()} value={toDate} onChange={(e) => setToDate(e.target.value)} />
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
        <Field label="Status">
          <FilterSelect
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={STATUS_OPTIONS}
          />
        </Field>
        <PrimaryButton type="button" showIcon={false} onClick={() => loadData()}>
          Refresh
        </PrimaryButton>
      </div>

      {tableLoading ? (
        <p className="text-sm text-slate-500">Loading trips…</p>
      ) : trips.length === 0 ? (
        <p className="text-sm text-slate-500">No trips in this date range. Create one manually or from the dispatch board.</p>
      ) : (
          <div className={listRefresh.contentClassName}>
        <>
          <div className="theme-panel theme-table-shell overflow-x-auto rounded-xl shadow-sm">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <TableSelectAllHeader
                    checked={allOnPageSelected}
                    indeterminate={someOnPageSelected}
                    onChange={(checked) => toggleAllOnPage(checked, pageRowIds)}
                  />
                  <th className="px-4 py-3">Trip</th>
                  <th className="px-4 py-3">Routes</th>
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Turn boys</th>
                  <th className="px-4 py-3">Vehicle</th>
                  <th className="px-4 py-3">Orders</th>
                  <th className="px-4 py-3 text-right">Planned / actual</th>
                  <th className="px-4 py-3 text-right">Profit</th>
                  <th className="px-4 py-3 text-right">Net profit</th>
                  <th className="px-4 py-3 text-right">Margin</th>
                  <th className="px-4 py-3">Cash</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {trips.map((trip) => (
                  <tr key={trip.id} className="border-t border-slate-100">
                    <TableRowSelectCell
                      checked={selectedIds.has(String(trip.id))}
                      onChange={() => toggleOne(trip.id)}
                      label={`Select ${trip.trip_code}`}
                    />
                    <td className="px-4 py-3 font-mono">{trip.trip_code}</td>
                    <td className="px-4 py-3">{formatTripRoutesLabel(trip, routeById)}</td>
                    <td className="px-4 py-3">{trip.driver?.full_name ?? "—"}</td>
                    <td className="px-4 py-3">
                      {Array.isArray(trip.turn_boys) && trip.turn_boys.length
                        ? trip.turn_boys.map((employee) => employee.full_name).join(", ")
                        : "—"}
                    </td>
                    <td className="px-4 py-3">{trip.vehicle?.plate_number ?? trip.vehicle?.vehicle_name ?? "—"}</td>
                    <td className="px-4 py-3">{trip.financial_summary?.order_count ?? trip.sales_count ?? 0}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-medium text-slate-800">
                        {formatSaleKes(trip.financial_summary?.total_amount ?? 0)}
                      </div>
                      <div className="text-xs text-slate-500">
                        Actual {formatSaleKes(trip.financial_summary?.actual_amount ?? trip.financial_summary?.total_amount ?? 0)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {trip.financial_summary?.total_profit == null
                        ? "—"
                        : formatSaleKes(trip.financial_summary.total_profit)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-emerald-800">
                      {trip.financial_summary?.net_profit == null
                        ? "—"
                        : formatSaleKes(trip.financial_summary.net_profit)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {formatTripProfitMargin(trip.financial_summary?.profit_margin_percent)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {trip.settled_at
                        ? "Settled"
                        : trip.expected_cash != null && Number(trip.expected_cash) > 0
                          ? formatTripCash(trip)
                          : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <span>{statusLabel(trip.status)}</span>
                        <TripDispatchStatusBadge status={trip.status} className="w-fit" />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-3">
                        {trip.status === "in_transit" ? (
                          <Link
                            href={`/fulfillment/trips/${trip.id}/close`}
                            className="font-medium text-emerald-700 hover:underline"
                          >
                            Close
                          </Link>
                        ) : null}
                        <Link href={`/fulfillment/trips/${trip.id}`} className="text-[#185FA5] hover:underline">
                          Open
                        </Link>
                        {canDeleteTrip && trip.status !== "completed" ? (
                          <button
                            type="button"
                            className="font-medium text-red-700 hover:underline disabled:opacity-50"
                            disabled={deletingId === trip.id}
                            onClick={() => void deleteTripChart(trip)}
                          >
                            {deletingId === trip.id ? "Deleting…" : "Delete"}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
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

      <BatchActionBar count={selectedCount} onClear={clearSelection}>
        <button
          type="button"
          disabled={mergeableTrips.length < 2}
          className="rounded-lg bg-[var(--theme-primary)] px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-[var(--theme-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() => setMergeTripOpen(true)}
        >
          Merge trip charts
        </button>
      </BatchActionBar>
    </CatalogPageShell>
  );
}
