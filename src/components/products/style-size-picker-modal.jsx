"use client";

import { useEffect, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { formatOrgCurrency } from "@/lib/format";
import { useAuth } from "@/contexts/auth-context";
import { availableStockLocations } from "@/lib/inventory-settings";
import {
  formatInventoryQtyWithUom,
  resolveUomFromInventoryRow,
} from "@/lib/inventory-qty-display";
import { formatDisplayQty, uomConversionFactor } from "@/lib/stock-uom";

export function mergeStyleSizeProducts(sizeRows, products) {
  const byCode = new Map(products.map((product) => [String(product.product_code), product]));
  return sizeRows.flatMap((size) => {
    const product = byCode.get(String(size.product_code));
    return product ? [{ ...size, ...product, style_code: size.style_code, size_label: size.size_label }] : [];
  });
}

export function formatStyleSizeStock(row, locations) {
  return locations
    .map((location) => {
      const quantity =
        location === "shop"
          ? Number(row.stock_available_shop ?? row.stock_in_shop) || 0
          : Number(row.stock_available_store ?? row.stock_in_store) || 0;
      const label = location === "shop" ? "Shop" : "Store";
      const uom = resolveUomFromInventoryRow(row);
      if (uom && uomConversionFactor(uom) === 1) {
        const unit = String(
          row.uom_name ??
            uom.full_name ??
            row.package_name ??
            "",
        ).trim();
        const normalizedUnit = unit.toLowerCase();
        const displayUnit = ["pc", "pcs", "piece", "pieces"].includes(normalizedUnit)
          ? quantity === 1
            ? "piece"
            : "pieces"
          : unit;
        if (displayUnit) {
          return `${label} ${formatDisplayQty(quantity)} ${displayUnit}`;
        }
      }
      return `${label} ${formatInventoryQtyWithUom(quantity, row)}`;
    })
    .join(" · ");
}

/**
 * Modal to pick a size SKU under a style (POS / stock flows).
 */
export function StyleSizePickerModal({
  open,
  styleCode,
  branchId = null,
  styleName = "",
  excludeProductCodes = [],
  onClose,
  onSelect,
}) {
  const { capabilities } = useAuth();
  const stockLocations = availableStockLocations(capabilities);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const excludedCodes = new Set(excludeProductCodes.map(String));
  const availableRows = rows.filter(
    (row) => !excludedCodes.has(String(row.product_code)),
  );

  useEffect(() => {
    if (!open || !styleCode) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRows([]);
    apiRequest(`/product-styles/${encodeURIComponent(styleCode)}/sizes`, {
      searchParams: branchId ? { branch_id: branchId } : undefined,
    })
      .then(async (res) => {
        if (!Array.isArray(res?.data)) throw new Error("Invalid size response.");
        const sizes = res.data;
        if (sizes.some((row) => !row || !String(row.product_code ?? "").trim())) {
          throw new Error("Invalid size SKU.");
        }
        const codes = [...new Set(sizes.map((row) => String(row.product_code || "").trim()).filter(Boolean))];
        const products = [];
        for (let i = 0; i < codes.length; i += 100) {
          const chunk = codes.slice(i, i + 100);
          const page = await apiRequest("/products", {
            searchParams: {
              product_codes: chunk.join(","),
              per_page: chunk.length,
              page: 1,
              fields: "lean",
              include_out_of_stock: 1,
              ...(branchId ? { branch_id: branchId } : {}),
            },
          });
          if (!Array.isArray(page?.data)) throw new Error("Invalid product response.");
          products.push(...page.data);
        }
        if (!cancelled) setRows(mergeStyleSizeProducts(sizes, products));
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
  }, [open, styleCode, branchId]);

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
        {!loading && !error && availableRows.length === 0 ? (
          <p className="text-sm text-slate-500">No sizes found for this style.</p>
        ) : null}
        <ul className="mt-2 max-h-[50vh] space-y-2 overflow-y-auto">
          {availableRows.map((row) => {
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
                      {formatStyleSizeStock(row, stockLocations)}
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
          Cart and receipts show {styleName || "Style"} (Size …).
        </p>
      </div>
    </div>
  );
}
