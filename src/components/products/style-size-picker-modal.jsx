"use client";

import { useEffect, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { formatOrgCurrency } from "@/lib/format";
import { productDisplayName } from "@/lib/catalog-mode";

/**
 * Modal to pick a size SKU under a style (POS / stock flows).
 */
export function StyleSizePickerModal({
  open,
  styleCode,
  styleName = "",
  branchId = null,
  onClose,
  onSelect,
}) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open || !styleCode) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRows([]);
    apiRequest(`/product-styles/${encodeURIComponent(styleCode)}/sizes`, {
      searchParams: branchId ? { branch_id: branchId } : undefined,
    })
      .then((res) => {
        if (cancelled) return;
        setRows(Array.isArray(res?.data) ? res.data : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : "Could not load sizes.");
        setRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branchId, open, styleCode]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md rounded-2xl bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Choose size</h2>
            <p className="text-sm text-slate-500">{styleName || styleCode}</p>
          </div>
          <button type="button" className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100" onClick={onClose}>
            Close
          </button>
        </div>
        {loading ? <p className="text-sm text-slate-500">Loading sizes…</p> : null}
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {!loading && !error && rows.length === 0 ? (
          <p className="text-sm text-slate-500">No sizes found for this style.</p>
        ) : null}
        <ul className="mt-2 max-h-[50vh] space-y-2 overflow-y-auto">
          {rows.map((row) => {
            const shop = Number(row.stock_in_shop) || 0;
            const store = Number(row.stock_in_store) || 0;
            return (
              <li key={row.product_code}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-3 text-left hover:border-[#185FA5] hover:bg-sky-50"
                  onClick={() => onSelect?.(row)}
                >
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">
                      Size {row.size_label}
                    </span>
                    <span className="block font-mono text-xs text-slate-500">{row.product_code}</span>
                    <span className="block text-xs text-slate-500">
                      Shop {shop} · Store {store}
                    </span>
                  </span>
                  <span className="text-sm font-medium text-slate-800">
                    {formatOrgCurrency(row.unit_price)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-slate-400">
          Cart and receipts show {productDisplayName({ product_name: styleName || "Style", size_label: "…" })}.
        </p>
      </div>
    </div>
  );
}
