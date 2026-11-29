"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { fetchUomsCached, fetchSuppliersCached } from "@/lib/reference-data-cache";
import { useAuth } from "@/contexts/auth-context";
import { useBranchScope } from "@/hooks/use-branch-scope";
import {
  Field,
  FormDrawer,
  PrimaryButton,
  SearchableSelect,
  inputClassName,
} from "@/components/catalog/catalog-shared";
import { ProductSearchSelect } from "@/components/catalog/product-search-select";
import { formatPackagingLabel } from "@/components/lpo/lpo-product-utils";
import { lpoRowDisplayNumber } from "@/components/lpo/lpo-shared";
import { displayToBaseQty } from "@/lib/stock-uom";
import { formatQty } from "@/components/inventory/inventory-shared";
import { parseImeiRows } from "@/components/products/product-form";
import { readSerializedImeiExcelFile } from "@/lib/serialized-imei-import";
import {
  availableStockLocations,
  defaultStockLocation,
} from "@/lib/inventory-settings";

export function ReceiveStockDrawer({ open, onClose, onSaved }) {
  const { user, capabilities } = useAuth();
  const { branches, effectiveBranchId, showBranchFilter } = useBranchScope();
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const defaultLocation = defaultStockLocation(
    capabilities,
    capabilities?.module_settings?.inventory?.default_receive_location ?? "store",
  );
  const locationOptions = availableLocations.map((location) => ({
    value: location,
    label: location === "shop" ? "Shop" : "Store / warehouse",
  }));
  const batchTrackingEnabled = Boolean(
    capabilities?.module_settings?.inventory?.enable_receive_batch_tracking,
  );

  const [mode, setMode] = useState("lpo");
  const [suppliers, setSuppliers] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [uoms, setUoms] = useState([]);
  const [lpoOptions, setLpoOptions] = useState([]);
  const [lpoData, setLpoData] = useState(null);
  const [receiveQty, setReceiveQty] = useState({});
  const [serialRowsByLine, setSerialRowsByLine] = useState({});
  const [manualSerialText, setManualSerialText] = useState("");
  const [branchId, setBranchId] = useState("");
  const [form, setForm] = useState({
    supplier_id: "",
    lpo_no: "",
    stock_location: defaultLocation,
    invoice_number: "",
    product_code: "",
    cost_price: "",
    batch_no: "",
    expiry_date: "",
  });
  const [loadingLpo, setLoadingLpo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) setBranchId(effectiveBranchId || "");
  }, [effectiveBranchId, open]);

  useEffect(() => {
    if (open) {
      setForm((current) => ({ ...current, stock_location: defaultLocation }));
    }
  }, [defaultLocation, open]);

  useEffect(() => {
    if (!open) return;
    Promise.all([
      fetchSuppliersCached(user?.organization_id),
      fetchUomsCached(user?.organization_id),
    ])
      .then(([supRows, uomRows]) => {
        setSuppliers(supRows ?? []);
        setUoms(uomRows ?? []);
      })
      .catch(() => {
        setSuppliers([]);
        setUoms([]);
      });
  }, [open, user?.organization_id]);

  const uomById = useMemo(() => new Map(uoms.map((u) => [u.id, u])), [uoms]);

  const manualProduct = useMemo(() => {
    if (!form.product_code || !selectedProduct) return null;
    const uom = uomById.get(selectedProduct.unit_id);
    return { ...selectedProduct, uom, factor: Number(uom?.conversion_factor ?? 1) };
  }, [form.product_code, selectedProduct, uomById]);

  useEffect(() => {
    if (!open || mode !== "lpo" || !form.supplier_id) {
      setLpoOptions([]);
      return;
    }
    apiRequest("/lpo-mst", {
      searchParams: { per_page: 100, supplier_id: form.supplier_id },
    })
      .then((res) => setLpoOptions(res.data ?? []))
      .catch(() => setLpoOptions([]));
  }, [open, mode, form.supplier_id]);

  const loadLpo = useCallback(async (lpoNo) => {
    if (!lpoNo) {
      setLpoData(null);
      setReceiveQty({});
      setSerialRowsByLine({});
      return;
    }
    setLoadingLpo(true);
    setError(null);
    try {
      const res = await apiRequest(`/lpo-mst/${lpoNo}/summary`);
      setLpoData(res);
      const initial = {};
      const serialInitial = {};
      for (const line of res.lines ?? []) {
        initial[line.id] = String(line.remaining_qty ?? 0);
        serialInitial[line.id] = "";
      }
      setReceiveQty(initial);
      setSerialRowsByLine(serialInitial);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load LPO");
      setLpoData(null);
    } finally {
      setLoadingLpo(false);
    }
  }, []);

  useEffect(() => {
    if (open && mode === "lpo" && form.lpo_no) {
      loadLpo(form.lpo_no);
    }
  }, [open, mode, form.lpo_no, loadLpo]);

  function reset() {
    setMode("lpo");
    setForm({
      supplier_id: "",
      lpo_no: "",
      stock_location: defaultLocation,
      invoice_number: "",
      product_code: "",
      cost_price: "",
      batch_no: "",
      expiry_date: "",
    });
    setSelectedProduct(null);
    setLpoData(null);
    setReceiveQty({});
    setSerialRowsByLine({});
    setManualSerialText("");
    setError(null);
  }

  function lotPayloadFromForm() {
    if (!batchTrackingEnabled) return {};
    const batch = String(form.batch_no ?? "").trim();
    const expiry = String(form.expiry_date ?? "").trim();
    return {
      ...(batch ? { batch_no: batch } : {}),
      ...(expiry ? { expiry_date: expiry } : {}),
    };
  }

  function hasRequiredLotMeta() {
    if (!batchTrackingEnabled) return true;
    if (String(form.batch_no ?? "").trim() && String(form.expiry_date ?? "").trim()) {
      return true;
    }
    setError("Enter both a batch / lot number and expiry date.");
    return false;
  }

  function handleClose() {
    if (saving) return;
    reset();
    onClose();
  }

  async function submitLpo(e) {
    e.preventDefault();
    const receiptBranchId = lpoData?.branch_id ?? branchId;
    if (!receiptBranchId) {
      setError("Select a branch before receiving stock.");
      return;
    }
    const lines = lpoData?.lines ?? [];
    const toPost = lines.filter((line) =>
      line.manage_stock !== false &&
      line.manage_stock !== 0 &&
      Number(receiveQty[line.id] ?? 0) > 0
    );
    const unmanagedCount = lines.filter((line) =>
      (line.manage_stock === false || line.manage_stock === 0) &&
      Number(receiveQty[line.id] ?? 0) > 0
    ).length;
    if (unmanagedCount > 0) {
      setError("Stock is not managed for one or more selected products.");
      return;
    }
    if (toPost.length === 0) {
      setError("Enter quantity to receive for at least one line.");
      return;
    }
    if (!hasRequiredLotMeta()) return;

    const receiptEntries = [];
    try {
      for (const line of toPost) {
        const packQty = Number(receiveQty[line.id]);
        const factor = Number(line.conversion_factor ?? 1);
        const unitsReceived = displayToBaseQty(packQty, factor);
        const serialUnits = line.track_imei
          ? parseImeiRows(serialRowsByLine[line.id] ?? "")
          : [];
        if (line.track_imei
            && (Math.abs(unitsReceived - Math.round(unitsReceived)) > 0.0001
              || serialUnits.length !== Math.round(unitsReceived))) {
          throw new Error(`Enter one IMEI record for each whole ${line.product_name} device received.`);
        }
        receiptEntries.push({ line, packQty, unitsReceived, serialUnits });
      }
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : "Check the device IMEIs.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      for (const { line, packQty, unitsReceived, serialUnits } of receiptEntries) {
        await apiRequest("/inventory/receive", {
          method: "POST",
          body: {
            product_code: line.product_code,
            branch_id: Number(receiptBranchId),
            units_received: unitsReceived,
            pack_qty: packQty,
            stock_location: form.stock_location,
            cost_price: line.cost_price,
            invoice_number: form.invoice_number.trim() || null,
            lpo_no: Number(form.lpo_no),
            lpo_txn_id: line.id,
            ...(line.track_imei ? { serial_units: serialUnits } : {}),
            ...lotPayloadFromForm(),
          },
        });
      }
      reset();
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err.message ?? "Receipt failed");
    } finally {
      setSaving(false);
    }
  }

  async function submitManual(e) {
    e.preventDefault();
    if (!branchId) {
      setError("Select a branch before receiving stock.");
      return;
    }
    if (!form.product_code || !receiveQty.manual) {
      setError("Select a product and enter quantity received.");
      return;
    }
    if (manualProduct?.manage_stock === false || manualProduct?.manage_stock === 0) {
      setError("This product does not manage stock. Stock cannot be received.");
      return;
    }
    const packQty = Number(receiveQty.manual);
    if (packQty <= 0) {
      setError("Enter a valid quantity.");
      return;
    }
    const unitsReceived = displayToBaseQty(packQty, manualProduct?.factor ?? 1);
    let serialUnits = [];
    if (manualProduct?.track_imei) {
      try {
        serialUnits = parseImeiRows(manualSerialText);
      } catch (parseError) {
        setError(parseError instanceof Error ? parseError.message : "Check the device IMEIs.");
        return;
      }
      if (Math.abs(unitsReceived - Math.round(unitsReceived)) > 0.0001
          || serialUnits.length !== Math.round(unitsReceived)) {
        setError("Enter one IMEI record for each whole device received.");
        return;
      }
    }
    if (!hasRequiredLotMeta()) return;

    setSaving(true);
    setError(null);
    try {
      await apiRequest("/inventory/receive", {
        method: "POST",
        body: {
          product_code: form.product_code,
          branch_id: Number(branchId),
          units_received: unitsReceived,
          stock_location: form.stock_location,
          cost_price: form.cost_price ? Number(form.cost_price) : manualProduct?.last_cost_price ?? null,
          invoice_number: form.invoice_number.trim() || null,
          ...(manualProduct?.track_imei ? { serial_units: serialUnits } : {}),
          ...lotPayloadFromForm(),
        },
      });
      reset();
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Receipt failed");
    } finally {
      setSaving(false);
    }
  }

  const lines = lpoData?.lines ?? [];

  return (
    <FormDrawer
      title="Receive stock"
      subtitle="Record goods received into shop or warehouse stock"
      open={open}
      onClose={handleClose}
      wide
    >
      <div className="mb-4 flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
        <button
          type="button"
          onClick={() => setMode("lpo")}
          className={`flex-1 rounded-md px-3 py-2 text-sm font-medium ${
            mode === "lpo" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
          }`}
        >
          From purchase order
        </button>
        <button
          type="button"
          onClick={() => setMode("manual")}
          className={`flex-1 rounded-md px-3 py-2 text-sm font-medium ${
            mode === "manual" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
          }`}
        >
          Manual receipt
        </button>
      </div>

      {mode === "lpo" ? (
        <form onSubmit={submitLpo} className="space-y-4">
          {error ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}

          <Field label="Supplier">
            <SearchableSelect
              value={form.supplier_id}
              onChange={(next) =>
                setForm((p) => ({ ...p, supplier_id: next, lpo_no: "" }))
              }
              placeholder="Select supplier…"
              options={[
                { value: "", label: "Select supplier…" },
                ...suppliers.map((s) => ({ value: String(s.id), label: s.supplier_name })),
              ]}
            />
          </Field>

          <Field label="Purchase order">
            <SearchableSelect
              value={form.lpo_no}
              onChange={(next) => setForm((p) => ({ ...p, lpo_no: next }))}
              disabled={!form.supplier_id}
              placeholder="Select purchase order…"
              options={[
                { value: "", label: "Select purchase order…" },
                ...lpoOptions.map((l) => ({
                  value: String(l.lpo_no),
                  label: lpoRowDisplayNumber(l),
                })),
              ]}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Stock location">
              <SearchableSelect
                value={form.stock_location}
                onChange={(next) => setForm((p) => ({ ...p, stock_location: next }))}
                options={locationOptions}
              />
            </Field>
            <Field label="Supplier invoice / GRN ref">
              <input
                className={inputClassName()}
                value={form.invoice_number}
                onChange={(e) => setForm((p) => ({ ...p, invoice_number: e.target.value }))}
              />
            </Field>
          </div>

          {batchTrackingEnabled ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Batch / lot number *">
                <input
                  className={inputClassName()}
                  value={form.batch_no}
                  onChange={(e) => setForm((p) => ({ ...p, batch_no: e.target.value }))}
                  placeholder="Supplier batch or lot"
                />
              </Field>
              <Field label="Expiry date *">
                <input
                  type="date"
                  className={inputClassName()}
                  value={form.expiry_date}
                  onChange={(e) => setForm((p) => ({ ...p, expiry_date: e.target.value }))}
                />
              </Field>
            </div>
          ) : null}

          {loadingLpo ? (
            <p className="text-sm text-slate-500">Loading order lines…</p>
          ) : lines.length > 0 ? (
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Items</p>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {lines.map((line) => (
                  <li key={line.id} className="space-y-3 px-3 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">{line.product_name}</p>
                        <p className="text-xs text-slate-500">
                          Ordered {formatQty(line.ordered_qty)} {line.package_name || line.uom} · Received{" "}
                          {formatQty(line.received_qty ?? 0)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {line.manage_stock === false || line.manage_stock === 0 ? (
                          <span className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-600">
                            Stock not managed
                          </span>
                        ) : (
                          <>
                            <span className="text-xs text-slate-500">{line.package_name || "Qty"}</span>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className={`${inputClassName()} w-24 text-right`}
                              value={receiveQty[line.id] ?? ""}
                              onChange={(e) =>
                                setReceiveQty((p) => ({ ...p, [line.id]: e.target.value }))
                              }
                            />
                          </>
                        )}
                      </div>
                    </div>
                    {line.track_imei ? (
                      <Field label="Device IMEIs (one row per received unit)">
                        <textarea
                          rows={3}
                          className={inputClassName()}
                          value={serialRowsByLine[line.id] ?? ""}
                          onChange={(event) =>
                            setSerialRowsByLine((current) => ({
                              ...current,
                              [line.id]: event.target.value,
                            }))
                          }
                          placeholder="IMEI[,IMEI2] per line"
                        />
                        <input
                          type="file"
                          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                          className="mt-2 block w-full text-xs"
                          onChange={async (event) => {
                            const file = event.target.files?.[0];
                            if (!file) return;
                            try {
                              const isExcel = file.name.toLowerCase().endsWith(".xlsx");
                              const text = isExcel
                                ? await readSerializedImeiExcelFile(file)
                                : await file.text();
                              setSerialRowsByLine((current) => ({ ...current, [line.id]: text }));
                              setError("");
                            } catch (readError) {
                              setError(readError instanceof Error
                                ? readError.message
                                : "Could not read the IMEI file.");
                            } finally {
                              event.target.value = "";
                            }
                          }}
                        />
                      </Field>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : form.lpo_no ? (
            <p className="text-sm text-slate-500">No open lines on this purchase order.</p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <PrimaryButton type="submit" disabled={saving || !form.lpo_no}>
              {saving ? "Saving…" : "Complete receipt"}
            </PrimaryButton>
          </div>
        </form>
      ) : (
        <form onSubmit={submitManual} className="space-y-4">
          {error ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}

          {showBranchFilter ? (
            <Field label="Branch" required>
              <SearchableSelect
                value={branchId}
                onChange={setBranchId}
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

          <Field label="Product">
            <ProductSearchSelect
              value={form.product_code}
              onChange={(code) => {
                setForm((p) => ({ ...p, product_code: code }));
                if (!code) setSelectedProduct(null);
              }}
              onProductSelect={(product) => {
                setSelectedProduct(product);
                setForm((p) => ({
                  ...p,
                  product_code: product?.product_code ?? "",
                  cost_price:
                    product?.last_cost_price != null ? String(product.last_cost_price) : p.cost_price,
                }));
              }}
              required
            />
          </Field>

          {manualProduct?.uom ? (
            <p className="text-xs text-slate-500">
              Unit: {formatPackagingLabel(manualProduct.uom)} — enter quantity in{" "}
              {manualProduct.uom.full_name || manualProduct.uom.uom_type}
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Quantity received${manualProduct?.uom ? ` (${manualProduct.uom.full_name || manualProduct.uom.uom_type})` : ""}`}>
              <input
                type="number"
                min="0.001"
                step="any"
                className={inputClassName()}
                value={receiveQty.manual ?? ""}
                onChange={(e) => setReceiveQty((p) => ({ ...p, manual: e.target.value }))}
                required
              />
            </Field>
            <Field label="Cost price (optional)">
              <input
                type="number"
                min="0"
                step="any"
                className={inputClassName()}
                value={form.cost_price}
                onChange={(e) => setForm((p) => ({ ...p, cost_price: e.target.value }))}
                placeholder={manualProduct?.last_cost_price ?? ""}
              />
            </Field>
          </div>

          {manualProduct?.track_imei ? (
            <Field label="Device IMEIs (one row per received unit)">
              <textarea
                rows={5}
                className={inputClassName()}
                value={manualSerialText}
                onChange={(event) => setManualSerialText(event.target.value)}
                placeholder={"imei,imei_2\n356789012345678\n356789012345679,867530900000001"}
              />
              <p className="mt-1 text-xs text-slate-500">
                Paste scanned values or CSV rows. The number of rows must match the received base-unit quantity.
              </p>
              <input
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="mt-2 block w-full text-xs"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  try {
                    const isExcel = file.name.toLowerCase().endsWith(".xlsx");
                    setManualSerialText(isExcel
                      ? await readSerializedImeiExcelFile(file)
                      : await file.text());
                    setError("");
                  } catch (readError) {
                    setError(readError instanceof Error ? readError.message : "Could not read the IMEI file.");
                  } finally {
                    event.target.value = "";
                  }
                }}
              />
            </Field>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Stock location">
              <SearchableSelect
                value={form.stock_location}
                onChange={(next) => setForm((p) => ({ ...p, stock_location: next }))}
                options={locationOptions}
              />
            </Field>
            <Field label="Invoice / GRN ref (optional)">
              <input
                className={inputClassName()}
                value={form.invoice_number}
                onChange={(e) => setForm((p) => ({ ...p, invoice_number: e.target.value }))}
              />
            </Field>
          </div>

          {batchTrackingEnabled ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Batch / lot number *">
                <input
                  className={inputClassName()}
                  value={form.batch_no}
                  onChange={(e) => setForm((p) => ({ ...p, batch_no: e.target.value }))}
                  placeholder="Supplier batch or lot"
                />
              </Field>
              <Field label="Expiry date *">
                <input
                  type="date"
                  className={inputClassName()}
                  value={form.expiry_date}
                  onChange={(e) => setForm((p) => ({ ...p, expiry_date: e.target.value }))}
                />
              </Field>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? "Saving…" : "Complete receipt"}
            </PrimaryButton>
          </div>
        </form>
      )}
    </FormDrawer>
  );
}
