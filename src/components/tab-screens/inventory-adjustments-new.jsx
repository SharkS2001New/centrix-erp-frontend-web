"use client";

import { notifyError, notifySuccess } from "@/lib/notify";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { tabAddTitle, useTabFormExit } from "@/hooks/use-tab-form-exit";
import { TabFormCancelButton } from "@/components/layout/tab-form-exit-button";
import { apiRequest } from "@/lib/api";
import { canDirectInventoryAction } from "@/lib/approval-permissions";
import { useAuth } from "@/contexts/auth-context";
import { useBranchScope } from "@/hooks/use-branch-scope";
import { fetchUomsCached } from "@/lib/reference-data-cache";
import { isStockAdjustmentApprovalEnabled } from "@/lib/sales-settings";
import { Field, PrimaryButton, SearchableSelect, inputClassName } from "@/components/catalog/catalog-shared";
import {
  lineFromEnrichedProduct,
  resolveInventoryLineUom,
} from "@/components/lpo/lpo-product-utils";
import {
  InventoryProductLines,
  useInventoryCatalogMaps,
} from "@/components/inventory/inventory-product-lines";
import {
  initStockTakeCounts,
  readStockTakeCounts,
  StockTakeCountInputs,
} from "@/components/inventory/stock-take-count-inputs";
import { InventoryPageShell } from "@/components/inventory/inventory-shared";
import { productStockAtLocation } from "@/lib/pos-stock";
import { availableStockLocations, defaultStockLocation } from "@/lib/inventory-settings";
import { parseImeiRows } from "@/lib/serialized-imei-import";
import { SerializedImeiInput } from "@/components/inventory/serialized-imei-input";
import { SerializedUnitPickerDialog } from "@/components/sales/serialized-unit-picker-dialog";
import { isStyleSizeCatalogue } from "@/lib/catalog-mode";
import { useClearOnScopeChange } from "@/hooks/use-clear-on-scope-change";
import { StyleSizePickerModal } from "@/components/products/style-size-picker-modal";
import {
  formatMixedStockDisplay,
  productSellsRetail,
  stockAdjustmentCountLevels,
  stockTakeCountsToBase,
  uomForAmountStock,
  uomForReceiveCount,
} from "@/lib/stock-uom";

function lineFromProduct(product, stockLocation = "shop") {
  const uom = product.uom;
  const sellOnRetail = productSellsRetail(product);
  const sellByAmount =
    product.sell_by_amount === true ||
    product.sell_by_amount === 1 ||
    product.sell_by_amount === "1";
  return {
    ...lineFromEnrichedProduct(product),
    uom: uom && typeof uom === "object" ? uom : null,
    unit_id: product.unit_id ?? null,
    sell_on_retail: sellOnRetail,
    sell_by_amount: sellByAmount,
    track_imei: product.track_imei === true || product.track_imei === 1 || product.track_imei === "1",
    retail_package: product.retail_package ?? null,
    stock_location: stockLocation,
    direction: "increase",
    stock_in_shop: Number(product.stock_in_shop ?? product.stock_on_hand_shop ?? 0),
    stock_in_store: Number(product.stock_in_store ?? product.stock_on_hand_store ?? 0),
    stock_available_shop: Number(
      product.stock_available_shop ?? product.stock_in_shop ?? product.stock_on_hand_shop ?? 0,
    ),
    stock_available_store: Number(
      product.stock_available_store ?? product.stock_in_store ?? product.stock_on_hand_store ?? 0,
    ),
  };
}

function adjustmentUomForLine(line, uomById) {
  const uom = resolveInventoryLineUom(line, uomById);
  return line?.sell_by_amount ? uomForAmountStock(uom) : uomForReceiveCount(uom);
}

function adjustmentBaseForLine(line, uom, adjustCounts) {
  if (!uom || !line?.product_code) return 0;
  const levels = stockAdjustmentCountLevels(uom, {
    sellOnRetail: productSellsRetail(line),
  });
  const byKey = readStockTakeCounts(line.product_code, levels, adjustCounts);
  return stockTakeCountsToBase(byKey, uom);
}

function seedAdjustCountsForProduct(product, uomById, prev = {}) {
  const baseUom = resolveInventoryLineUom(product, uomById);
  const uom = product.sell_by_amount
    ? uomForAmountStock(baseUom)
    : uomForReceiveCount(baseUom);
  if (!uom || !product?.product_code) return prev;
  const levels = stockAdjustmentCountLevels(uom, {
    sellOnRetail: productSellsRetail(product),
  });
  return {
    ...prev,
    ...initStockTakeCounts(product.product_code, 0, uom, levels),
  };
}

export function InventoryAdjustmentsNewScreen() {
  const { exitTo } = useTabFormExit(tabAddTitle("stock adjustment"));
  const searchParams = useSearchParams();
  const { user, capabilities, organization, hasPermission } = useAuth();
  const { branches, showBranchFilter, effectiveBranchId, globalBranchId } = useBranchScope();
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const defaultLocation = defaultStockLocation(capabilities, "shop");
  const locationOptions = availableLocations.map((location) => ({
    value: location,
    label: location === "shop" ? "Shop" : "Store",
  }));
  const presetProductCode = searchParams.get("product")?.trim() ?? "";
  const styleSizeCatalogue = isStyleSizeCatalogue(capabilities, organization);
  const [styleSizePicker, setStyleSizePicker] = useState(null);

  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [uoms, setUoms] = useState([]);
  const [lines, setLines] = useState([]);
  const [adjustCounts, setAdjustCounts] = useState({});
  const [serialInputs, setSerialInputs] = useState({});
  const [selectedSerialUnits, setSelectedSerialUnits] = useState({});
  const [serialDispositions, setSerialDispositions] = useState({});
  const [selectionLine, setSelectionLine] = useState(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [presetLoaded, setPresetLoaded] = useState(false);
  const branchId = showBranchFilter
    ? selectedBranchId
    : effectiveBranchId;
  const organizationId = organization?.id ?? user?.organization_id ?? null;

  useEffect(() => {
    setSelectedBranchId(globalBranchId);
  }, [globalBranchId]);

  useClearOnScopeChange(`${organizationId ?? ""}:${branchId}`, () => {
    setLines([]);
    setAdjustCounts({});
    setSerialInputs({});
    setSelectedSerialUnits({});
    setSerialDispositions({});
    setSelectionLine(null);
    setPresetLoaded(false);
  });

  useEffect(() => {
    fetchUomsCached(user?.organization_id)
      .then((rows) => setUoms(rows ?? []))
      .catch(() => setUoms([]));
  }, [user?.organization_id]);

  const { uomById } = useInventoryCatalogMaps(uoms);

  useEffect(() => {
    if (!uoms.length) return;
    setLines((prev) => {
      if (!prev.length) return prev;
      let changed = false;
      const next = prev.map((line) => {
        const uom = resolveInventoryLineUom(line, uomById);
        if (!uom) return line;
        const needsUom =
          !line.uom ||
          typeof line.uom !== "object" ||
          line.uom.id !== uom.id ||
          line.uom.uses_small_packaging !== uom.uses_small_packaging;
        if (needsUom) {
          changed = true;
          return { ...line, uom };
        }
        return line;
      });
      return changed ? next : prev;
    });
  }, [uoms, uomById]);

  useEffect(() => {
    setLines((prev) =>
      prev.map((line) =>
        availableLocations.includes(line.stock_location)
          ? line
          : { ...line, stock_location: defaultLocation },
      ),
    );
  }, [availableLocations, defaultLocation]);

  useEffect(() => {
    if (!presetProductCode || presetLoaded || !branchId) return;
    let cancelled = false;
    apiRequest(`/products/${encodeURIComponent(presetProductCode)}`, {
      searchParams: { branch_id: branchId },
    })
      .then((product) => {
        if (cancelled || !product?.product_code) return;
        const uom =
          uomById.get(product.unit_id) ??
          uomById.get(String(product.unit_id ?? "")) ??
          product.uom ??
          null;
        const row = lineFromProduct({ ...product, uom }, defaultLocation);
        setLines([row]);
        setAdjustCounts((prev) => seedAdjustCountsForProduct(row, uomById, prev));
        setPresetLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setPresetLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [presetProductCode, presetLoaded, branchId, uomById, defaultLocation]);

  function setAdjustCount(key, value) {
    setAdjustCounts((prev) => ({ ...prev, [key]: value }));
  }

  function addProduct(product, opts = {}) {
    if (!branchId) {
      notifyError("Select a branch before adding products.");
      return;
    }
    if (
      styleSizeCatalogue &&
      !opts.sizeResolved &&
      String(product?.style_code || "").trim()
    ) {
      setStyleSizePicker({
        styleCode: String(product.style_code).trim(),
        styleName: product.product_name || "",
      });
      return;
    }
    const code = product.product_code;
    if (lines.some((l) => l.product_code === code)) return;
    const row = lineFromProduct(product, defaultLocation);
    setLines((prev) => [...prev, row]);
    setAdjustCounts((prev) => seedAdjustCountsForProduct(row, uomById, prev));
  }

  function addProducts(products) {
    if (!branchId) {
      notifyError("Select a branch before adding products.");
      return;
    }
    const existing = new Set(lines.map((l) => l.product_code));
    const toAdd = products.filter((p) => !existing.has(p.product_code));
    if (!toAdd.length) return;
    const rows = toAdd.map((product) => lineFromProduct(product, defaultLocation));
    setLines((prev) => [...prev, ...rows]);
    setAdjustCounts((prev) => {
      let next = prev;
      for (const row of rows) {
        next = seedAdjustCountsForProduct(row, uomById, next);
      }
      return next;
    });
  }

  function updateLine(index, patch) {
    setLines((prev) => {
      const current = prev[index];
      if (
        Object.hasOwn(patch, "stock_location") &&
        current?.stock_location !== patch.stock_location
      ) {
        setSelectedSerialUnits((units) => ({ ...units, [current.product_code]: [] }));
        setSelectionLine(null);
      }
      return prev.map((row, i) => (i === index ? { ...row, ...patch } : row));
    });
  }

  function updateLines(nextLines) {
    setLines(nextLines);
    const activeCodes = new Set(nextLines.map((line) => line.product_code));
    setSerialInputs((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([code]) => activeCodes.has(code))),
    );
    setSelectedSerialUnits((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([code]) => activeCodes.has(code))),
    );
    setSerialDispositions((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([code]) => activeCodes.has(code))),
    );
    if (selectionLine && !activeCodes.has(selectionLine.product_code)) {
      setSelectionLine(null);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (!branchId) {
      notifyError("Select a branch before adjusting stock.");
      return;
    }
    const toPost = lines.filter((line) => {
      if (line.track_imei) {
        return line.direction === "increase"
          ? Boolean(serialInputs[line.product_code]?.trim())
          : (selectedSerialUnits[line.product_code]?.length ?? 0) > 0;
      }
      const uom = adjustmentUomForLine(line, uomById);
      return line.product_code && adjustmentBaseForLine(line, uom, adjustCounts) > 0;
    });
    if (toPost.length === 0) {
      notifyError("Add at least one product with a quantity.");
      return;
    }

    const noteText = notes.trim();
    const adjustments = [];
    try {
      for (const line of toPost) {
        const uom = adjustmentUomForLine(line, uomById);
        const serialRows = line.track_imei && line.direction === "increase"
          ? parseImeiRows(serialInputs[line.product_code] ?? "")
          : [];
        if (line.track_imei && line.direction === "increase" && serialRows.length === 0) {
          throw new Error(`Import at least one device IMEI for ${line.product_name ?? line.product_code}.`);
        }
        const selectedUnits = selectedSerialUnits[line.product_code] ?? [];
        if (line.track_imei && line.direction === "decrease" && selectedUnits.length === 0) {
          throw new Error(`Select available devices to remove for ${line.product_name ?? line.product_code}.`);
        }
        const baseQty = line.track_imei
          ? line.direction === "increase" ? serialRows.length : selectedUnits.length
          : adjustmentBaseForLine(line, uom, adjustCounts);
        const signedQty = line.direction === "decrease" ? -Math.abs(baseQty) : Math.abs(baseQty);
        const body = {
          branch_id: Number(branchId),
          product_code: line.product_code,
          stock_location: line.stock_location,
          quantity_change: signedQty,
          notes: noteText || null,
        };
        if (line.track_imei) {
          if (line.direction === "increase") {
            body.serial_units = serialRows;
          } else {
            body.serial_unit_ids = selectedUnits.map((unit) => Number(unit.id));
            body.serial_disposition = serialDispositions[line.product_code] ?? "lost";
          }
        }
        adjustments.push(body);
      }
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Check the adjustment quantities.");
      return;
    }

    setSaving(true);
    const useRequestFlow =
      isStockAdjustmentApprovalEnabled(capabilities?.module_settings) &&
      !canDirectInventoryAction({ hasPermission, capabilities });
    try {
      for (const body of adjustments) {
        const res = await apiRequest(useRequestFlow ? "/inventory/adjust/request" : "/inventory/adjust", {
          method: "POST",
          body,
        });
        if (res?.pending_approval) {
          notifySuccess("Adjustment submitted for manager approval.");
        }
      }
      if (!useRequestFlow) {
        notifySuccess("Stock adjusted.");
      }
      exitTo("/inventory/adjustments");
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Failed to save adjustment");
    } finally {
      setSaving(false);
    }
  }

  return (
    <InventoryPageShell
      title="Adjust stock"
      subtitle={
        availableLocations.length === 1
          ? `Increase or decrease ${availableLocations[0]} quantities without a purchase order or stock take`
          : "Increase or decrease shop or store quantities without a purchase order or stock take"
      }
      backHref="/inventory/adjustments"
      backLabel="Back to stock adjustments"
    >
      <form
        onSubmit={submit}
        className="space-y-5 theme-panel rounded-xl border p-6 shadow-sm"
      >
        {showBranchFilter ? (
          <Field label="Branch">
            <SearchableSelect
              className={inputClassName()}
              value={selectedBranchId}
              onChange={(value) => {
                setSelectedBranchId(value);
                setLines([]);
                setAdjustCounts({});
                setSerialInputs({});
                setSelectedSerialUnits({});
                setSerialDispositions({});
                setSelectionLine(null);
                setPresetLoaded(false);
              }}
              required
              placeholder="Select branch"
              options={[
                { value: "", label: "Select branch" },
                ...branches.map((branch) => ({
                  value: String(branch.id),
                  label: branch.branch_name ?? `Branch #${branch.id}`,
                })),
              ]}
            />
          </Field>
        ) : null}
        <Field label="Reason / notes">
          <textarea
            className={`${inputClassName()} min-h-[72px]`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Opening balance, found extra stock, correction after count"
          />
        </Field>

        {!branchId ? (
          <p className="text-sm text-amber-800">Select a branch before adding products.</p>
        ) : <InventoryProductLines
          lines={lines}
          onChange={updateLines}
          uomById={uomById}
          branchId={branchId}
          onAddProduct={addProduct}
          onAddProducts={addProducts}
          tableHeaders={[
            { key: "product", label: "Product" },
            { key: "direction", label: "Direction" },
            { key: "qty", label: "Qty to adjust", align: "right" },
            { key: "loc", label: "Location" },
          ]}
          emptyMessage="Search and add products to adjust."
          renderCells={(line, index) => {
            const uom = adjustmentUomForLine(line, uomById);
            const countLevels = stockAdjustmentCountLevels(uom, {
              sellOnRetail: productSellsRetail(line),
            });
            const stockLabel = formatMixedStockDisplay(
              productStockAtLocation(line, line.stock_location),
              uom,
            ).text;
            return (
              <>
                <td className="px-3 py-2">
                  <SearchableSelect
                    className={`${inputClassName()} text-xs`}
                    value={line.direction}
                    onChange={(direction) => updateLine(index, { direction })}
                    options={[
                      { value: "increase", label: "Increase (+)" },
                      { value: "decrease", label: "Decrease (−)" },
                    ]}
                  />
                </td>
                <td className="px-3 py-2">
                  {line.track_imei ? (
                    line.direction === "increase" ? (
                      <SerializedImeiInput
                        label="New device IMEIs"
                        value={serialInputs[line.product_code] ?? ""}
                        onChange={(value) =>
                          setSerialInputs((prev) => ({ ...prev, [line.product_code]: value }))
                        }
                        disabled={saving}
                      />
                    ) : (
                      <div className="space-y-2">
                        <label className="block text-left text-xs font-medium text-slate-700">
                          Device outcome
                          <SearchableSelect
                            className={`${inputClassName()} mt-1 text-xs`}
                            value={serialDispositions[line.product_code] ?? "lost"}
                            onChange={(value) =>
                              setSerialDispositions((prev) => ({
                                ...prev,
                                [line.product_code]: value,
                              }))
                            }
                            options={[
                              { value: "lost", label: "Lost / missing" },
                              { value: "damaged", label: "Damaged" },
                            ]}
                          />
                        </label>
                        <button
                          type="button"
                          className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          onClick={() => setSelectionLine(line)}
                          disabled={saving}
                        >
                          Select available devices ({selectedSerialUnits[line.product_code]?.length ?? 0})
                        </button>
                        {(selectedSerialUnits[line.product_code] ?? []).length > 0 ? (
                          <ul className="space-y-1">
                            {selectedSerialUnits[line.product_code].map((unit) => (
                              <li key={unit.id} className="flex items-center justify-between gap-2 font-mono text-[11px]">
                                <span>{unit.imei}</span>
                                <button
                                  type="button"
                                  className="text-slate-500 hover:text-red-700"
                                  onClick={() =>
                                    setSelectedSerialUnits((prev) => ({
                                      ...prev,
                                      [line.product_code]: prev[line.product_code].filter(
                                        (selected) => selected.id !== unit.id,
                                      ),
                                    }))
                                  }
                                  aria-label={`Remove selected device ${unit.imei}`}
                                >
                                  Remove
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-[11px] text-slate-500">
                            Choose the exact IMEI devices being removed or damaged.
                          </p>
                        )}
                      </div>
                    )
                  ) : (
                    <StockTakeCountInputs
                      lineId={line.product_code}
                      uom={uom}
                      levels={countLevels}
                      counts={adjustCounts}
                      onChange={setAdjustCount}
                      showPreview
                    />
                  )}
                  <p className="mt-1 text-right text-[10px] text-slate-500">
                    In stock: {stockLabel}
                  </p>
                </td>
                <td className="px-3 py-2">
                  <SearchableSelect
                    className={`${inputClassName()} text-xs`}
                    value={line.stock_location}
                    onChange={(stock_location) => updateLine(index, { stock_location })}
                    options={locationOptions}
                  />
                </td>
              </>
            );
          }}
        />}

        <p className="text-xs text-slate-500">
          Each line posts to the inventory ledger immediately. Use{" "}
          <strong>Goods received</strong> when stock arrives from a supplier, and{" "}
          <strong>Stock take</strong> when reconciling a full physical count.
        </p>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <TabFormCancelButton href="/inventory/adjustments" />
          <PrimaryButton type="submit" showIcon={false} disabled={saving}>
            {saving ? "Saving…" : "Save adjustments"}
          </PrimaryButton>
        </div>
      </form>
      <SerializedUnitPickerDialog
        open={Boolean(selectionLine)}
        product={selectionLine}
        branchId={branchId}
        stockLocation={selectionLine?.stock_location ?? defaultLocation}
        excludeIds={(selectedSerialUnits[selectionLine?.product_code] ?? []).map((unit) => unit.id)}
        onSelect={(unit) => {
          setSelectedSerialUnits((prev) => ({
            ...prev,
            [selectionLine.product_code]: [...(prev[selectionLine.product_code] ?? []), unit],
          }));
          setSelectionLine(null);
        }}
        onCancel={() => setSelectionLine(null)}
      />
      <StyleSizePickerModal
        open={Boolean(styleSizePicker)}
        styleCode={styleSizePicker?.styleCode}
        styleName={styleSizePicker?.styleName}
        branchId={branchId}
        onClose={() => setStyleSizePicker(null)}
        onSelect={(sizeSku) => {
          setStyleSizePicker(null);
          addProduct(
            {
              ...sizeSku,
              product_name: sizeSku.product_name || styleSizePicker?.styleName,
              style_code: sizeSku.style_code || styleSizePicker?.styleCode,
              size_label: sizeSku.size_label,
            },
            { sizeResolved: true },
          );
        }}
      />
    </InventoryPageShell>
  );
}
