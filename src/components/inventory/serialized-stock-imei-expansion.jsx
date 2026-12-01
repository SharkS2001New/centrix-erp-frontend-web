"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "@/lib/api";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import {
  groupSerializedUnitsByAssignedUser,
  hasInsufficientImeiSearchDigits,
  normalizeImeiSearch,
} from "@/lib/serialized-unit-groups";

const SERIALIZED_UNITS_PER_PAGE = 100;

function SerializedUnitList({ units }) {
  return (
    <ul className="divide-y divide-slate-100">
      {units.map((unit) => (
        <li key={unit.id ?? `${unit.stock_location}-${unit.imei}`} className="flex flex-wrap gap-x-3 py-2">
          <span className="font-mono font-medium text-slate-800">{unit.imei || "IMEI unavailable"}</span>
          {unit.imei_2 ? <span className="font-mono text-slate-500">IMEI 2: {unit.imei_2}</span> : null}
          {unit.stock_location ? (
            <span className="text-slate-500">{unit.stock_location === "shop" ? "Shop" : "Store"}</span>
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
  const debouncedSearchTerm = useDebouncedValue(searchTerm);
  const searchDigits = normalizeImeiSearch(debouncedSearchTerm);
  const searchTooShort = hasInsufficientImeiSearchDigits(debouncedSearchTerm);
  const searchInputTooShort = hasInsufficientImeiSearchDigits(searchTerm);

  const loadPage = useCallback(
    async (reset = false) => {
      if (!reset && (busy.current || !hasMoreRef.current)) return;

      const generation = reset ? ++requestGeneration.current : requestGeneration.current;
      busy.current = true;
      setError("");
      if (reset) {
        cursor.current = { locationIndex: 0, page: 1 };
        hasMoreRef.current = false;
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
              status: "allocated",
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

          nextUnits = response.data;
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
    [branchId, locations, productCode, searchDigits],
  );

  useEffect(() => {
    if (searchTooShort) {
      requestGeneration.current += 1;
      busy.current = false;
      cursor.current = { locationIndex: 0, page: 1 };
      hasMoreRef.current = false;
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
  }, [loadPage, searchTooShort]);

  const groups = useMemo(() => groupSerializedUnitsByAssignedUser(units), [units]);

  if (!locations.length) {
    return <p className="text-sm text-slate-500">No stock locations are enabled.</p>;
  }

  return (
    <section aria-label={`Allocated IMEIs for ${productName}`}>
      <label className="mb-3 block max-w-xl text-xs font-medium text-slate-600">
        Search allocated devices by IMEI
        <input
          type="search"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Enter at least 4 IMEI digits"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 placeholder:text-slate-400 focus:border-[#185FA5] focus:outline-none focus:ring-2 focus:ring-blue-100"
        />
      </label>
      {searchInputTooShort ? (
        <p className="mb-3 text-xs text-slate-500">Enter at least 4 digits to search by IMEI.</p>
      ) : null}

      {loading && units.length === 0 ? (
        <p className="text-sm text-slate-500">Loading allocated devices…</p>
      ) : units.length === 0 && !error && !searchTooShort ? (
        <p className="text-sm text-slate-500">
          {searchDigits ? "No allocated devices match this IMEI." : "No allocated devices found."}
        </p>
      ) : null}

      {isAdmin
        ? groups.map((group) => (
            <section key={group.userId} className="mb-3 last:mb-0">
              <h4 className="mb-1 text-sm font-semibold text-slate-700">
                {group.name} <span className="font-normal text-slate-500">({group.units.length})</span>
              </h4>
              <SerializedUnitList units={group.units} />
            </section>
          ))
        : units.length
          ? <SerializedUnitList units={units} />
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
