"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import {
  filterSerializedUnitsToBranch,
  groupSerializedUnitsByAssignedUser,
  hasInsufficientImeiSearchDigits,
  normalizeImeiSearch,
} from "@/lib/serialized-unit-groups";

const SERIALIZED_UNITS_PER_PAGE = 100;

function SerializedUnitList({ units, canManage, selectedUnitIds, onSelectionChange, disabled }) {
  return (
    <ul className="divide-y divide-slate-100">
      {units.map((unit) => (
        <li key={unit.id ?? `${unit.stock_location}-${unit.imei}`} className="flex flex-wrap items-center gap-x-3 py-2">
          {canManage ? (
            <input
              type="checkbox"
              aria-label={`Select IMEI ${unit.imei}`}
              checked={selectedUnitIds.includes(Number(unit.id))}
              onChange={(event) => onSelectionChange(Number(unit.id), event.target.checked)}
              disabled={
                disabled ||
                (selectedUnitIds.length >= 500 && !selectedUnitIds.includes(Number(unit.id)))
              }
            />
          ) : null}
          <span className="font-mono font-medium text-slate-800">{unit.imei || "IMEI unavailable"}</span>
          {unit.imei_2 ? <span className="font-mono text-slate-500">IMEI 2: {unit.imei_2}</span> : null}
          {unit.stock_location === "store" ? (
            <span className="text-slate-500">Store</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function SerializedStockImeiExpansion({
  productCode,
  productName,
  branchId,
  stockLocations,
  isAdmin,
  canManage,
  unitStatus = "allocated",
}) {
  const locationsKey = JSON.stringify(stockLocations ?? []);
  const locations = useMemo(() => JSON.parse(locationsKey), [locationsKey]);
  const requestGeneration = useRef(0);
  const cursor = useRef({ locationIndex: 0, page: 1 });
  const hasMoreRef = useRef(false);
  const busy = useRef(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [selectedUnitIds, setSelectedUnitIds] = useState([]);
  const [releasing, setReleasing] = useState(false);
  const debouncedSearchTerm = useDebouncedValue(searchTerm);
  const searchDigits = normalizeImeiSearch(debouncedSearchTerm);
  const searchTooShort = hasInsufficientImeiSearchDigits(debouncedSearchTerm);
  const searchInputTooShort = hasInsufficientImeiSearchDigits(searchTerm);

  const loadPage = useCallback(
    async (reset = false) => {
      if (!branchId) return;
      if (!reset && (busy.current || !hasMoreRef.current)) return;

      const generation = reset ? ++requestGeneration.current : requestGeneration.current;
      busy.current = true;
      setError("");
      if (reset) {
        cursor.current = { locationIndex: 0, page: 1 };
        hasMoreRef.current = false;
        setSelectedUnitIds([]);
        setUnits([]);
        setHasMore(false);
        setLoading(true);
      } else {
        setLoadingMore(true);
      }

      let locationIndex = reset ? 0 : cursor.current.locationIndex;
      let page = reset ? 1 : cursor.current.page;

      try {
        let nextUnits = [];
        while (locationIndex < locations.length) {
          const response = await apiRequest("/inventory/serialized-units", {
            searchParams: {
              product_code: productCode,
              branch_id: branchId,
              stock_location: locations[locationIndex],
              status: unitStatus,
              per_page: SERIALIZED_UNITS_PER_PAGE,
              page,
              ...(searchDigits ? { q: searchDigits } : {}),
            },
            loading: false,
          });
          if (generation !== requestGeneration.current) return;
          if (!Array.isArray(response?.data)) {
            throw new Error("The allocated-device response was invalid.");
          }

          nextUnits = filterSerializedUnitsToBranch(
            response.data.map((unit) => ({
              ...unit,
              branch_id: unit?.branch_id ?? branchId,
            })),
            branchId,
          );
          const currentPage = Number(response.current_page ?? page);
          const lastPage = Number(response.last_page ?? currentPage);
          if (currentPage < lastPage) {
            page = currentPage + 1;
            break;
          }

          locationIndex += 1;
          page = 1;
          if (nextUnits.length) break;
        }

        if (generation !== requestGeneration.current) return;
        cursor.current = { locationIndex, page };
        hasMoreRef.current = locationIndex < locations.length;
        setHasMore(hasMoreRef.current);
        setUnits((current) => (reset ? nextUnits : [...current, ...nextUnits]));
      } catch (requestError) {
        if (generation === requestGeneration.current) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Could not load allocated devices.",
          );
        }
      } finally {
        if (generation === requestGeneration.current) {
          busy.current = false;
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [branchId, locations, productCode, searchDigits, unitStatus],
  );

  const allocatedView = unitStatus === "allocated";

  useEffect(() => {
    if (!branchId) {
      requestGeneration.current += 1;
      busy.current = false;
      setUnits([]);
      setHasMore(false);
      setLoading(false);
      setError("");
      return undefined;
    }
    if (searchTooShort) {
      requestGeneration.current += 1;
      busy.current = false;
      cursor.current = { locationIndex: 0, page: 1 };
      hasMoreRef.current = false;
      setSelectedUnitIds([]);
      setUnits([]);
      setHasMore(false);
      setLoading(false);
      setLoadingMore(false);
      setError("");
      return;
    }

    void loadPage(true);
    return () => {
      requestGeneration.current += 1;
      busy.current = false;
    };
  }, [branchId, loadPage, searchTooShort]);

  const groups = useMemo(() => groupSerializedUnitsByAssignedUser(units), [units]);

  async function releaseSelectedUnits() {
    if (!selectedUnitIds.length || releasing) return;
    setReleasing(true);
    try {
      await apiRequest("/sales/rep-stock-allocations/serialized-release", {
        method: "POST",
        body: { unit_ids: selectedUnitIds },
        loading: false,
      });
      setSelectedUnitIds([]);
      notifySuccess("Selected devices returned to branch stock.");
      await loadPage(true);
    } catch (releaseError) {
      notifyError(releaseError instanceof Error ? releaseError.message : "Could not release devices");
    } finally {
      setReleasing(false);
    }
  }

  function updateSelection(unitId, selected) {
    setSelectedUnitIds((current) => {
      if (!selected) return current.filter((id) => id !== unitId);
      return current.includes(unitId) ? current : [...current, unitId];
    });
  }

  if (!branchId) {
    return <p className="text-sm text-slate-500">Select a branch to view devices.</p>;
  }

  if (!locations.length) {
    return <p className="text-sm text-slate-500">No stock locations are enabled.</p>;
  }

  return (
    <section aria-label={`${allocatedView ? "Allocated IMEIs" : "IMEIs"} for ${productName}`}>
      <label className="mb-3 flex w-full max-w-2xl flex-col gap-1.5 text-xs font-medium text-slate-600 sm:flex-row sm:items-center sm:gap-3">
        <span className="shrink-0">
          {allocatedView ? "Search allocated devices by IMEI" : "Search devices by IMEI"}
        </span>
        <input
          type="search"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Enter at least 4 IMEI digits"
          className="w-full min-w-0 rounded-md border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 placeholder:text-slate-400 focus:border-[#185FA5] focus:outline-none focus:ring-2 focus:ring-blue-100 sm:flex-1"
        />
      </label>
      {searchInputTooShort ? (
        <p className="mb-3 text-xs text-slate-500">Enter at least 4 digits to search by IMEI.</p>
      ) : null}
      {canManage && allocatedView ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-600">
            {selectedUnitIds.length.toLocaleString()} device(s) selected · up to 500 at a time
          </p>
          <button
            type="button"
            onClick={() => void releaseSelectedUnits()}
            disabled={releasing || selectedUnitIds.length === 0}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white disabled:opacity-50"
          >
            {releasing ? "Releasing…" : "Release selected to branch"}
          </button>
        </div>
      ) : null}

      {loading && units.length === 0 ? (
        <p className="text-sm text-slate-500">
          {allocatedView ? "Loading allocated devices…" : "Loading devices…"}
        </p>
      ) : units.length === 0 && !error && !searchTooShort ? (
        <p className="text-sm text-slate-500">
          {searchDigits
            ? allocatedView
              ? "No allocated devices match this IMEI."
              : "No devices match this IMEI."
            : allocatedView
              ? "No allocated devices found."
              : "No devices found for this branch."}
        </p>
      ) : null}

      {isAdmin
        ? groups.map((group) => (
            <section key={group.userId} className="mb-3 last:mb-0">
              <h4 className="mb-1 text-sm font-semibold text-slate-700">
                {group.name} <span className="font-normal text-slate-500">({group.units.length})</span>
              </h4>
              <SerializedUnitList
                units={group.units}
                canManage={canManage}
                selectedUnitIds={selectedUnitIds}
                onSelectionChange={updateSelection}
                disabled={releasing}
              />
            </section>
          ))
        : units.length
          ? (
            <SerializedUnitList
              units={units}
              canManage={canManage}
              selectedUnitIds={selectedUnitIds}
              onSelectionChange={updateSelection}
              disabled={releasing}
            />
          )
          : null}

      {error ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void loadPage(units.length === 0)}
            className="text-sm font-medium text-[#185FA5] hover:underline"
          >
            Retry
          </button>
        </div>
      ) : null}

      {hasMore ? (
        <button
          type="button"
          onClick={() => void loadPage()}
          disabled={loadingMore}
          className="mt-3 rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {loadingMore ? "Loading…" : "Load more devices"}
        </button>
      ) : null}
    </section>
  );
}
