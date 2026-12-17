"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { fetchProductsByCodesCached } from "@/lib/catalog-cache";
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
import { StyleSizePickerModal } from "@/components/products/style-size-picker-modal";
import { formatPackagingLabel } from "@/components/lpo/lpo-product-utils";
import { lpoRowDisplayNumber } from "@/components/lpo/lpo-shared";
import { displayToBaseQty } from "@/lib/stock-uom";
import { formatQty, productDisplayName } from "@/components/inventory/inventory-shared";
import { countImeiDevices, parseImeiRows } from "@/lib/serialized-imei-import";
import {
  packQtyFromReceiveBase,
  receiveLpoEntries,
  resolveReceiveLineUom,
} from "@/components/inventory/lpo-receive-stock";
import { SerializedImeiInput } from "@/components/inventory/serialized-imei-input";
import {
  availableStockLocations,
  defaultStockLocation,
} from "@/lib/inventory-settings";
import { isStyleSizeCatalogue, styleSizePickerRequest } from "@/lib/catalog-mode";

export function ReceiveStockDrawer({ open, onClose, onSaved }) {
  const { user, capabilities, organization } = useAuth();
  const styleSizeCatalogue = isStyleSizeCatalogue(capabilities, organization);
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
  const [styleSizePicker, setStyleSizePicker] = useState(null);
  const [uoms, setUoms] = useState([]);
  const [lpoOptions, setLpoOptions] = useState([]);
  const [lpoData, setLpoData] = useState(null);
  const [products, setProducts] = useState([]);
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
  const productByCode = useMemo(
    () => new Map(products.map((product) => [String(product.product_code), product])),
    [products],
  );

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

  const loadLpo = useCallback(
    async (lpoNo, { preserveReceiveQty = false, clearReceiveLineIds = [] } = {}) => {
      if (!lpoNo) {
        setLpoData(null);
        setProducts([]);
        setReceiveQty({});
        setSerialRowsByLine({});
        return;
      }
      setLoadingLpo(true);
      setError(null);
      try {
        const res = await apiRequest(`/lpo-mst/${lpoNo}/summary`);
        const productCodes = (res.lines ?? []).map((line) => line.product_code).filter(Boolean);
        const catalogProducts = await fetchProductsByCodesCached(
          user?.organization_id,
          productCodes,
          { status: "all" },
        );
        setLpoData(res);
        setProducts(catalogProducts);
        const initial = {};
        const serialInitial = {};
        for (const line of res.lines ?? []) {
          initial[line.id] = String(line.remaining_qty ?? 0);
          serialInitial[line.id] = "";
        }
        if (preserveReceiveQty) {
          const clearedIds = new Set(clearReceiveLineIds.map(String));
          setReceiveQty((previous) => ({
            ...initial,
            ...Object.fromEntries(
              Object.entries(previous).filter(([lineId]) => !clearedIds.has(lineId)),
            ),
          }));
          setSerialRowsByLine((previous) => ({
            ...serialInitial,
            ...Object.fromEntries(
              Object.entries(previous).filter(([lineId]) => !clearedIds.has(lineId)),
            ),
          }));
        } else {
          setReceiveQty(initial);
          setSerialRowsByLine(serialInitial);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load LPO");
        setLpoData(null);
        setProducts([]);
      } finally {
        setLoadingLpo(false);
      }
    },
    [user?.organization_id],
  );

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
    setStyleSizePicker(null);
    setLpoData(null);
    setProducts([]);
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
      (line.track_imei
        ? String(serialRowsByLine[line.id] ?? "").trim() !== ""
        : Number(receiveQty[line.id] ?? 0) > 0)
    );
    const unmanagedCount = lines.filter((line) =>
      (line.manage_stock === false || line.manage_stock === 0) &&
      (line.track_imei
        ? String(serialRowsByLine[line.id] ?? "").trim() !== ""
        : Number(receiveQty[line.id] ?? 0) > 0)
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
        const receiveUom = resolveReceiveLineUom(line, uomById);
        const lineFactor = Number(line.conversion_factor ?? 0);
        const catalogFactor = Number(receiveUom?.conversion_factor ?? 0);
        const factor = lineFactor > 1 ? lineFactor : catalogFactor > 1 ? catalogFactor : 1;
        const serialUnits = line.track_imei
          ? parseImeiRows(serialRowsByLine[line.id] ?? "")
          : [];
        if (line.track_imei && serialUnits.length === 0) {
          throw new Error(`Scan or import at least one ${line.product_name} device IMEI.`);
        }
        const unitsReceived = line.track_imei
          ? serialUnits.length
          : displayToBaseQty(Number(receiveQty[line.id]), factor);
        const packQty = line.track_imei
          ? packQtyFromReceiveBase(unitsReceived, resolveReceiveLineUom(line, uomById))
          : Number(receiveQty[line.id]);
        receiptEntries.push({ line, packQty, unitsReceived, serialUnits });
      }
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : "Check the device IMEIs.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const { received, failures, notAttempted } = await receiveLpoEntries(
        receiptEntries,
        async ({ line, packQty, unitsReceived, serialUnits }) => {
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
        },
      );
      if (failures.length > 0) {
        if (received.length > 0) {
          const receivedIds = new Set(received.map(({ line }) => String(line.id)));
          setReceiveQty((previous) =>
            Object.fromEntries(
              Object.entries(previous).filter(([lineId]) => !receivedIds.has(lineId)),
            ),
          );
          setSerialRowsByLine((previous) =>
            Object.fromEntries(
              Object.entries(previous).filter(([lineId]) => !receivedIds.has(lineId)),
            ),
          );
          await loadLpo(form.lpo_no, {
            preserveReceiveQty: true,
            clearReceiveLineIds: [...receivedIds],
          });
          onSaved?.();
        }
        const failureDetails = failures
          .map(({ entry, error: receiveError }) => {
            const name = productDisplayName(entry.line, productByCode);
            const message = receiveError instanceof Error
              ? receiveError.message
              : String(receiveError ?? "Receipt failed");
            return `${name}: ${message}`;
          })
          .join(" ");
        setError(
          `Received ${received.length} of ${receiptEntries.length} products. ` +
            `${failureDetails}` +
            (notAttempted > 0 ? ` ${notAttempted} later product(s) were not attempted.` : ""),
        );
        return;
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
    if (!form.product_code || (!manualProduct?.track_imei && !receiveQty.manual)) {
      setError("Select a product and enter quantity received.");
      return;
    }
    if (manualProduct?.manage_stock === false || manualProduct?.manage_stock === 0) {
      setError("This product does not manage stock. Stock cannot be received.");
      return;
    }
    let packQty = Number(receiveQty.manual);
    let unitsReceived = 0;
    let serialUnits = [];
    if (manualProduct?.track_imei) {
      try {
        serialUnits = parseImeiRows(manualSerialText);
      } catch (parseError) {
        setError(parseError instanceof Error ? parseError.message : "Check the device IMEIs.");
        return;
      }
      unitsReceived = serialUnits.length;
      packQty = unitsReceived;
      if (unitsReceived <= 0) {
        setError("Scan or import at least one device IMEI.");
        return;
      }
    } else {
      if (packQty <= 0) {
        setError("Enter a valid quantity.");
        return;
      }
      unitsReceived = displayToBaseQty(packQty, manualProduct?.factor ?? 1);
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

      {styleSizeCatalogue ? (
        <p className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          Receive sized products by size. Each size is a separate SKU with its own quantity and stock.
        </p>
      ) : null}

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
                        <p className="text-sm font-medium text-slate-900">
                          {productDisplayName(line, productByCode)}
                        </p>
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
                            <span className="text-xs text-slate-500">
                              {line.track_imei ? "Devices" : line.package_name || "Qty"}
                            </span>
                            <input
                              type="number"
                              min="0"
                              step={line.track_imei ? "1" : "any"}
                              className={`${inputClassName()} w-24 text-right`}
                              value={
                                line.track_imei
                                  ? countImeiDevices(serialRowsByLine[line.id] ?? "")
                                  : receiveQty[line.id] ?? ""
                              }
                              onChange={
                                line.track_imei
                                  ? undefined
                                  : (e) =>
                                      setReceiveQty((p) => ({ ...p, [line.id]: e.target.value }))
                              }
                              readOnly={Boolean(line.track_imei)}
                              aria-label={
                                line.track_imei
                                  ? `Devices received for ${line.product_name}`
                                  : `Quantity received for ${line.product_name}`
                              }
                            />
                          </>
                        )}
                      </div>
                    </div>
                    {line.track_imei ? (
                      <SerializedImeiInput
                        label="Device IMEIs (one row per received unit)"
                        value={serialRowsByLine[line.id] ?? ""}
                        onChange={(value) =>
                          setSerialRowsByLine((current) => ({
                            ...current,
                            [line.id]: value,
                          }))
                        }
                        disabled={saving}
                      />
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
              lockedProduct={selectedProduct}
              onChange={(code) => {
                setForm((p) => ({ ...p, product_code: code }));
                if (!code) setSelectedProduct(null);
              }}
              onProductSelect={(product, options = {}) => {
                const pickerRequest = options.sizeResolved
                  ? null
                  : styleSizePickerRequest(product, styleSizeCatalogue);
                if (pickerRequest) {
                  setSelectedProduct(null);
                  setForm((p) => ({ ...p, product_code: "" }));
                  setReceiveQty((p) => ({ ...p, manual: "" }));
                  setManualSerialText("");
                  setStyleSizePicker(pickerRequest);
                  return;
                }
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

          <StyleSizePickerModal
            open={Boolean(styleSizePicker)}
            styleCode={styleSizePicker?.styleCode}
            branchId={branchId || effectiveBranchId || null}
            styleName={styleSizePicker?.styleName}
            onClose={() => setStyleSizePicker(null)}
            onSelect={(sizeSku) => {
              const picker = styleSizePicker;
              setStyleSizePicker(null);
              const product = {
                ...sizeSku,
                product_name: sizeSku.product_name || picker?.styleName,
                style_code: sizeSku.style_code || picker?.styleCode,
                size_label: sizeSku.size_label,
              };
              setSelectedProduct(product);
              setForm((p) => ({
                ...p,
                product_code: product.product_code,
                cost_price:
                  product.last_cost_price != null
                    ? String(product.last_cost_price)
                    : p.cost_price,
              }));
            }}
          />

          {manualProduct?.uom ? (
            <p className="text-xs text-slate-500">
              {manualProduct.track_imei
                ? `Unit: ${formatPackagingLabel(manualProduct.uom)} — received device count is based on the IMEIs below.`
                : `Unit: ${formatPackagingLabel(manualProduct.uom)} — enter quantity in ${manualProduct.uom.full_name || manualProduct.uom.uom_type}`}
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={
                manualProduct?.track_imei
                  ? "Devices received"
                  : `Quantity received${manualProduct?.uom ? ` (${manualProduct.uom.full_name || manualProduct.uom.uom_type})` : ""}`
              }
            >
              <input
                type="number"
                min={manualProduct?.track_imei ? "0" : "0.001"}
                step={manualProduct?.track_imei ? "1" : "any"}
                className={inputClassName()}
                value={
                  manualProduct?.track_imei
                    ? countImeiDevices(manualSerialText)
                    : receiveQty.manual ?? ""
                }
                onChange={
                  manualProduct?.track_imei
                    ? undefined
                    : (e) => setReceiveQty((p) => ({ ...p, manual: e.target.value }))
                }
                readOnly={Boolean(manualProduct?.track_imei)}
                required={!manualProduct?.track_imei}
                aria-label={
                  manualProduct?.track_imei
                    ? "Devices received"
                    : "Quantity received"
                }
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
            <SerializedImeiInput
              label="Device IMEIs (one row per received unit)"
              value={manualSerialText}
              onChange={setManualSerialText}
              disabled={saving}
            />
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
