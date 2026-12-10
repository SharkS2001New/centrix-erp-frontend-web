"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useGlobalBranchId } from "@/hooks/use-global-branch-id";
import { inputClassName } from "@/components/catalog/catalog-shared";
import { TABLE_ROW_CHECKBOX_CLASS } from "@/components/catalog/table-row-selection";
import { formatMixedStockDisplay } from "@/lib/stock-uom";
import { productStockAtLocation } from "@/lib/pos-stock";
import { availableStockLocations } from "@/lib/inventory-settings";
import {
  groupProductSearchResults,
  isStyleSizeCatalogue,
  productDisplayName,
  styleSizePickerRequest,
} from "@/lib/catalog-mode";
import { StyleSizePickerModal } from "@/components/products/style-size-picker-modal";
import { enrichProductForLpo } from "./lpo-product-utils";

function formatStock(baseQty, product) {
  const { text } = formatMixedStockDisplay(
    baseQty,
    product.uom ?? product.conversion_factor ?? 1,
    product.package_name,
  );
  return text;
}

/**
 * Product finder for LPO and inventory forms — search by name/code with location stock.
 */
export function LpoProductSearchPanel({
  uomById,
  vatById = new Map(),
  branchId: branchIdProp = null,
  onSelect,
  onSelectMany,
  actionLabel = "Add selected to order",
  /** When multiple items are selected, `{n}` is replaced with the count. */
  multiActionLabel,
  hint = "Click a row to select, double-click or use the button to add.",
  /** "multiple" allows checkboxes and batch add; "single" keeps one highlighted row. */
  selectionMode = "single",
  /** When false, search stays open after choose (caller shows add bar). */
  clearOnSelect = true,
  disabled = false,
  resultsMaxHeight = "max-h-[min(52vh,520px)]",
  /** Cap scroll area ~half viewport; height grows with rows until cap (supplier return page). */
  compactHalfPage = false,
}) {
  const { capabilities, organization, user, isOrgWide } = useAuth();
  const styleSizeCatalogue = isStyleSizeCatalogue(capabilities, organization);
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const globalBranchId = useGlobalBranchId();
  const branchId =
    branchIdProp ??
    (globalBranchId || (!isOrgWide() ? user?.branch_id ?? null : null));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [selectedCode, setSelectedCode] = useState(null);
  const [selectedCodes, setSelectedCodes] = useState(() => new Set());
  const [styleSizePicker, setStyleSizePicker] = useState(null);
  const searchSeq = useRef(0);
  const uomByIdRef = useRef(uomById);
  const vatByIdRef = useRef(vatById);
  const multiple = selectionMode === "multiple" && !styleSizeCatalogue;
  const searchRows = useMemo(
    () => groupProductSearchResults(results, styleSizeCatalogue),
    [results, styleSizeCatalogue],
  );

  useEffect(() => {
    uomByIdRef.current = uomById;
    vatByIdRef.current = vatById;
  }, [uomById, vatById]);

  const searchAbortRef = useRef(null);

  const searchProducts = useCallback(async (q) => {
    const trimmed = q.trim();
    const seq = ++searchSeq.current;
    searchAbortRef.current?.abort();
    const abort = new AbortController();
    searchAbortRef.current = abort;

    if (trimmed.length < 1) {
      setResults([]);
      setSearchError(null);
      setSearching(false);
      return;
    }

    setSearching(true);
    setSearchError(null);
    try {
      const searchParams = { per_page: 40, q: trimmed, fields: "lean" };
      if (branchId) searchParams.branch_id = branchId;
      const res = await apiRequest("/products", {
        searchParams,
        signal: abort.signal,
      });
      if (seq !== searchSeq.current || abort.signal.aborted) return;

      const list = (res.data ?? []).map((p) =>
        enrichProductForLpo(p, uomByIdRef.current, vatByIdRef.current),
      );
      setResults(list.slice(0, 40));
    } catch {
      if (abort.signal.aborted || seq !== searchSeq.current) return;
      setSearchError("Could not search products.");
      setResults([]);
    } finally {
      if (seq === searchSeq.current) setSearching(false);
    }
  }, [branchId]);

  useEffect(() => {
    const t = setTimeout(() => searchProducts(query), 220);
    return () => clearTimeout(t);
  }, [query, searchProducts]);

  useEffect(() => {
    if (!multiple) return;
    const visible = new Set(results.map((p) => p.product_code));
    setSelectedCodes((prev) => {
      const next = new Set([...prev].filter((code) => visible.has(code)));
      return next.size === prev.size ? prev : next;
    });
  }, [results, multiple]);

  function clearProductSearch() {
    searchSeq.current += 1;
    setSearching(false);
    setQuery("");
    setResults([]);
    setSelectedCode(null);
    setSelectedCodes(new Set());
    setSearchError(null);
  }

  function toggleProductSelection(productCode) {
    if (multiple) {
      setSelectedCodes((prev) => {
        const next = new Set(prev);
        if (next.has(productCode)) next.delete(productCode);
        else next.add(productCode);
        return next;
      });
      return;
    }
    setSelectedCode(productCode);
  }

  function confirmSelect(product) {
    if (!product || disabled) return;
    const pickerRequest = styleSizePickerRequest(product, styleSizeCatalogue);
    if (pickerRequest) {
      setStyleSizePicker(pickerRequest);
    } else {
      onSelect?.(product);
    }
    if (clearOnSelect) clearProductSearch();
  }

  function confirmSelected() {
    if (multiple) {
      const selected = results.filter((p) => selectedCodes.has(p.product_code));
      if (!selected.length || disabled) return;
      if (typeof onSelectMany === "function") {
        onSelectMany(selected);
      } else {
        for (const product of selected) {
          onSelect?.(product);
        }
      }
      if (clearOnSelect) clearProductSearch();
      else setSelectedCodes(new Set());
      return;
    }

    const product = results.find((p) => p.product_code === selectedCode);
    if (product) confirmSelect(product);
  }

  const selectedCount = multiple ? selectedCodes.size : selectedCode ? 1 : 0;
  const resultCodes = useMemo(() => results.map((p) => p.product_code), [results]);
  const allResultsSelected =
    multiple && resultCodes.length > 0 && resultCodes.every((code) => selectedCodes.has(code));
  const someResultsSelected =
    multiple &&
    resultCodes.some((code) => selectedCodes.has(code)) &&
    !allResultsSelected;

  function toggleAllResults(checked) {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      for (const code of resultCodes) {
        if (checked) next.add(code);
        else next.delete(code);
      }
      return next;
    });
  }

  const addButtonLabel =
    multiple && selectedCount > 1
      ? (multiActionLabel ?? `Add ${selectedCount} selected to order`).replace(
          "{n}",
          String(selectedCount),
        )
      : actionLabel;

  const scrollClass = compactHalfPage
    ? "max-h-[min(42vh,400px)] overflow-auto"
    : `${resultsMaxHeight} overflow-auto`;

  const rootClass = disabled ? "pointer-events-none opacity-60" : undefined;
  const showEmpty = results.length === 0;
  const emptyMessage = query.trim() ? "No products found." : "Type to search products.";

  return (
    <div className={rootClass}>
      <div className="mb-2 flex shrink-0 gap-2">
        <input
          className={`${inputClassName()} min-w-0 flex-1`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find product by name or code…"
          disabled={disabled}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              confirmSelected();
            }
          }}
        />
        <button
          type="button"
          onClick={() => searchProducts(query)}
          disabled={disabled}
          className="theme-secondary-btn shrink-0 rounded-lg px-3 text-sm font-medium shadow-sm disabled:opacity-40"
        >
          Find
        </button>
      </div>
      {searchError ? <p className="mb-2 text-xs text-red-600">{searchError}</p> : null}
      <div className="theme-table-shell relative overflow-hidden rounded-lg border">
        {searching ? (
          <div className="theme-subtext pointer-events-none absolute right-2 top-2 z-20 rounded bg-[var(--theme-page-bg)]/90 px-1.5 py-0.5 text-[10px]">
            Searching…
          </div>
        ) : null}
        <div className={`${scrollClass} min-h-[220px]`}>
          <table className="theme-table w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-[var(--theme-surface-muted)]">
              <tr className="theme-table-head-row text-left font-semibold">
                {multiple ? (
                  <th className="w-10 px-2 py-2">
                    <input
                      type="checkbox"
                      className={TABLE_ROW_CHECKBOX_CLASS}
                      checked={allResultsSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someResultsSelected;
                      }}
                      onChange={(e) => toggleAllResults(e.target.checked)}
                      disabled={disabled || !resultCodes.length}
                      title="Select all results"
                      onClick={(e) => e.stopPropagation()}
                    />
                  </th>
                ) : null}
                <th className="px-2 py-2">Product Name</th>
                {availableLocations.includes("shop") ? (
                  <th className="px-2 py-2 text-right">Available in Shop</th>
                ) : null}
                {availableLocations.includes("store") ? (
                  <th className="px-2 py-2 text-right">Available in Store</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {showEmpty ? (
                <tr>
                  <td
                    colSpan={1 + Number(multiple) + availableLocations.length}
                    className="theme-subtext px-2 py-6 text-center"
                  >
                    {searching && query.trim() ? "Searching…" : emptyMessage}
                  </td>
                </tr>
              ) : (
                searchRows.map((row) => {
                  const product = row.product;
                  const selected = multiple
                    ? selectedCodes.has(product.product_code)
                    : row.productCodes.includes(selectedCode);
                  return (
                    <tr
                      key={row.key}
                      onClick={() => toggleProductSelection(product.product_code)}
                      onDoubleClick={() => confirmSelect(product)}
                      className={`theme-table-body-row cursor-pointer border-b border-[var(--theme-border)] ${
                        selected ? "bg-[var(--theme-primary-subtle)]" : "hover:bg-[var(--theme-hover)]"
                      }`}
                    >
                      {multiple ? (
                        <td className="px-2 py-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            className={TABLE_ROW_CHECKBOX_CLASS}
                            checked={selected}
                            onChange={() => toggleProductSelection(product.product_code)}
                            disabled={disabled}
                            aria-label={`Select ${product.product_name}`}
                          />
                        </td>
                      ) : null}
                      <td className="px-2 py-2 font-medium">
                        {row.isStyleGroup
                          ? product.product_name
                          : productDisplayName(product)}
                        {row.isStyleGroup ? null : (
                          <span className="theme-subtext mt-0.5 block font-mono text-[10px] font-normal">
                            {product.product_code}
                          </span>
                        )}
                      </td>
                      {availableLocations.includes("shop") ? (
                        <td className="theme-text-muted px-2 py-2 text-right">
                          {row.isStyleGroup
                            ? "Choose size"
                            : formatStock(productStockAtLocation(product, "shop"), product)}
                        </td>
                      ) : null}
                      {availableLocations.includes("store") ? (
                        <td className="theme-text-muted px-2 py-2 text-right">
                          {row.isStyleGroup
                            ? "Choose size"
                            : formatStock(productStockAtLocation(product, "store"), product)}
                        </td>
                      ) : null}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      <button
        type="button"
        onClick={confirmSelected}
        disabled={selectedCount === 0 || disabled}
        className="theme-primary-btn mt-2 w-full shrink-0 rounded-lg py-2 text-sm font-medium shadow-sm disabled:opacity-40"
      >
        {addButtonLabel}
      </button>
      <p className="theme-subtext mt-1 shrink-0 text-[11px]">
        {styleSizeCatalogue ? "Choose a style, then select its size to add it." : hint}
      </p>
      <StyleSizePickerModal
        open={Boolean(styleSizePicker)}
        styleCode={styleSizePicker?.styleCode}
        branchId={branchId}
        styleName={styleSizePicker?.styleName}
        onClose={() => setStyleSizePicker(null)}
        onSelect={(sizeSku) => {
          const picker = styleSizePicker;
          setStyleSizePicker(null);
          onSelect?.(
            {
              ...sizeSku,
              product_name: sizeSku.product_name || picker?.styleName,
              style_code: sizeSku.style_code || picker?.styleCode,
              size_label: sizeSku.size_label,
            },
            { sizeResolved: true },
          );
        }}
      />
    </div>
  );
}
