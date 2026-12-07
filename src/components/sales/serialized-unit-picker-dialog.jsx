"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";
import { filterSerializedUnitsToBranch } from "@/lib/serialized-unit-groups";

export function filterSerializedUnitsByImei(units, searchText) {
  const searchDigits = searchText.trim().replace(/\D/g, "");
  if (!searchText.trim()) return units;
  if (!searchDigits) return [];
  return units.filter((unit) => {
    const imeis = `${unit.imei ?? ""} ${unit.imei_2 ?? unit.imei2 ?? ""}`.replace(
      /\D/g,
      "",
    );
    return imeis.includes(searchDigits);
  });
}

export function SerializedUnitPickerDialog({
  open,
  product,
  branchId,
  stockLocation,
  excludeIds = [],
  onSelect,
  onCancel,
}) {
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [searchText, setSearchText] = useState("");
  const excludedIdsKey = excludeIds.map(String).join(",");
  const productCode = product?.product_code;
  const visibleUnits = filterSerializedUnitsByImei(units, searchText);

  useEffect(() => {
    if (open) setSearchText("");
  }, [open, productCode]);

  useEffect(() => {
    if (!open || !productCode || !branchId) return;
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const rows = [];
        let page = 1;
        let lastPage = 1;
        do {
          const response = await apiRequest("/inventory/serialized-units", {
            searchParams: {
              branch_id: branchId,
              product_code: productCode,
              stock_location: stockLocation,
              status: "available",
              page,
              per_page: 200,
            },
            loading: false,
          });
          rows.push(...(response?.data ?? []));
          lastPage = Number(response?.last_page ?? 1);
          page += 1;
        } while (page <= lastPage);
        if (active) {
          const excluded = new Set(excludedIdsKey.split(",").filter(Boolean));
          setUnits(
            filterSerializedUnitsToBranch(
              rows.map((unit) => ({
                ...unit,
                branch_id: unit?.branch_id ?? branchId,
              })),
              branchId,
            ).filter((unit) => !excluded.has(String(unit.id))),
          );
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load available devices",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [branchId, excludedIdsKey, open, productCode, stockLocation]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4">
      <section
        aria-labelledby="serialized-unit-picker-title"
        aria-modal="true"
        className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-xl bg-white shadow-xl"
        role="dialog"
      >
        <header className="border-b border-slate-200 px-5 py-4">
          <h2
            className="text-base font-semibold text-slate-900"
            id="serialized-unit-picker-title"
          >
            Select device for {product?.product_name ?? product?.product_code}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Choose one available IMEI device. Reopen this picker to select additional devices.
          </p>
        </header>
        <div className="min-h-24 flex-1 overflow-y-auto p-3">
          <label className="mb-3 block">
            <span className="sr-only">Search devices by IMEI</span>
            <input
              aria-label="Search devices by IMEI"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Search by IMEI"
              type="search"
              value={searchText}
            />
          </label>
          {loading ? (
            <p className="p-3 text-sm text-slate-500">Loading devices…</p>
          ) : error ? (
            <p className="p-3 text-sm text-red-700">{error}</p>
          ) : units.length === 0 ? (
            <p className="p-3 text-sm text-slate-500">
              No available devices remain for this product and location.
            </p>
          ) : visibleUnits.length === 0 ? (
            <p className="p-3 text-sm text-slate-500">
              No available device matches that IMEI.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {visibleUnits.map((unit) => (
                <li key={unit.id}>
                  <button
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-3 text-left hover:bg-slate-50"
                    onClick={() => onSelect(unit)}
                    type="button"
                  >
                    <span>
                      <span className="block font-medium text-slate-900">
                        IMEI: {unit.imei}
                      </span>
                      {unit.imei_2 ? (
                        <span className="mt-1 block text-xs text-slate-500">
                          IMEI 2: {unit.imei_2}
                        </span>
                      ) : null}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      Select
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer className="flex justify-end border-t border-slate-200 px-5 py-3">
          <button
            className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
        </footer>
      </section>
    </div>
  );
}
