"use client";

import { notifyError } from "@/lib/notify";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { tabAddTitle, useTabFormExit } from "@/hooks/use-tab-form-exit";
import { TabFormCancelButton } from "@/components/layout/tab-form-exit-button";
import { apiRequest, ApiError } from "@/lib/api";
import { fetchProductsByCodesCached } from "@/lib/catalog-cache";
import { fetchSuppliersCached, fetchUomsCached } from "@/lib/reference-data-cache";
import { useAuth } from "@/contexts/auth-context";
import { useBranchScope } from "@/hooks/use-branch-scope";
import { Field, PrimaryButton, SearchableSelect, inputClassName } from "@/components/catalog/catalog-shared";
import { lineFromEnrichedProduct } from "@/components/lpo/lpo-product-utils";
import {
  formatLpoKes,
  lpoRowDisplayNumber,
} from "@/components/lpo/lpo-shared";
import { SupplierInvoiceModal } from "@/components/lpo/supplier-invoice-modal";
import {
  InventoryProductLines,
  useInventoryCatalogMaps,
} from "@/components/inventory/inventory-product-lines";
import { SerializedImeiInput } from "@/components/inventory/serialized-imei-input";
import { countImeiDevices, parseImeiRows } from "@/lib/serialized-imei-import";
import {
  initStockTakeCounts,
  ReadonlyHierarchyQty,
  StockTakeCountInputs,
} from "@/components/inventory/stock-take-count-inputs";
import {
  applyLpoReceiveCountUpdate,
  buildInitialLineUnitCosts,
  buildInitialReceiveCounts,
  fillReceiveCountsForLines,
  formatLinePackQty,
  lpoLineCanReceive,
  lpoLineOpenRemainingBase,
  lpoReceiveSessionTotal,
  lpoLineDisplayAmount,
  lpoSessionOfferBase,
  packQtyFromReceiveBase,
  receiveBaseForLine,
  resolveLineUnitCost,
  uomForManualReceiveLine,
  uomForLpoReceiveLine,
} from "@/components/inventory/lpo-receive-stock";
import { LpoReceiveSessionFooter } from "@/components/inventory/lpo-receive-session-footer";
import { LpoSupplierInvoicePicker } from "@/components/inventory/lpo-supplier-invoice-picker";
import {
  formatQty,
  InventoryPageShell,
  productDisplayName,
} from "@/components/inventory/inventory-shared";
import { LpoReceivedQtyCell } from "@/components/lpo/lpo-received-qty";
import { uomStockTakeLevels } from "@/lib/uom-packaging";
import { baseToDisplayQty } from "@/lib/stock-uom";
import {
  availableStockLocations,
  defaultStockLocation,
} from "@/lib/inventory-settings";
import { isStyleSizeCatalogue } from "@/lib/catalog-mode";
import { formDraftKey } from "@/stores/form-drafts";
import { useFormDraft } from "@/hooks/use-form-draft";

function makeReceiptRef(userRef) {
  const trimmed = userRef?.trim();
  if (trimmed) return trimmed;
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `SR-${stamp}-${suffix}`;
}

const EMPTY_RECEIVE_FORM = {
  supplier_id: "",
  lpo_no: "",
  stock_location: "store",
  invoice_number: "",
};

export function InventoryReceiptsReceiveScreen() {
  const { exitTo } = useTabFormExit(tabAddTitle("stock receipt"));
  const searchParams = useSearchParams();
  const { user, capabilities, organization } = useAuth();
  const styleSizeCatalogue = isStyleSizeCatalogue(capabilities, organization);
  const { branches, showBranchFilter, effectiveBranchId, globalBranchId } = useBranchScope();
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const defaultLocation = defaultStockLocation(capabilities, "store");
  const locationOptions = availableLocations.map((location) => ({
    value: location,
    label: location === "shop" ? "Shop" : "Store / warehouse",
  }));
  const batchTrackingEnabled = Boolean(
    capabilities?.module_settings?.inventory?.enable_receive_batch_tracking,
  );
  const serializedInventoryEnabled = Boolean(
    capabilities?.module_settings?.sales?.serialized_inventory_enabled,
  );

  const [mode, setMode] = useState("lpo");
  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [uoms, setUoms] = useState([]);
  const [lpoOptions, setLpoOptions] = useState([]);
  const [lpoData, setLpoData] = useState(null);
  const [receiveCounts, setReceiveCounts] = useState({});
  const [serialInputs, setSerialInputs] = useState({});
  const [lineUnitCosts, setLineUnitCosts] = useState({});
  const [lineLotMeta, setLineLotMeta] = useState({});
  const [manualLines, setManualLines] = useState([]);
  const [form, setForm] = useState({ ...EMPTY_RECEIVE_FORM, stock_location: defaultLocation });
  const [selectedInvoiceId, setSelectedInvoiceId] = useState("");
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [loadingLpo, setLoadingLpo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [prefillDone, setPrefillDone] = useState(false);
  const lpoBranchId = lpoData?.lpo?.branch_id;
  const branchId =
    mode === "lpo" && lpoBranchId != null
      ? String(lpoBranchId)
      : showBranchFilter
        ? selectedBranchId
        : effectiveBranchId;

  useEffect(() => {
    if (!availableLocations.includes(form.stock_location)) {
        setForm((current) => ({ ...current, stock_location: defaultLocation }));
    }
  }, [availableLocations, defaultLocation, form.stock_location]);

  useEffect(() => {
    setSelectedBranchId(globalBranchId);
  }, [globalBranchId]);

  const draftValue = useMemo(
    () => ({ mode, form, receiveCounts, lineUnitCosts, lineLotMeta, manualLines, selectedInvoiceId }),
    [mode, form, receiveCounts, lineUnitCosts, lineLotMeta, manualLines, selectedInvoiceId],
  );
  const draftValueRef = useRef(draftValue);
  useEffect(() => {
    draftValueRef.current = draftValue;
  }, [draftValue]);

  const applyDraft = useCallback((next) => {
    const value = typeof next === "function" ? next(draftValueRef.current) : next;
    if (!value || typeof value !== "object") return;
    if (value.mode === "lpo" || value.mode === "manual") setMode(value.mode);
    if (value.form && typeof value.form === "object") {
      setForm({
        ...value.form,
        stock_location: availableLocations.includes(value.form.stock_location)
          ? value.form.stock_location
          : defaultLocation,
      });
    }
    if (value.receiveCounts && typeof value.receiveCounts === "object") {
      setReceiveCounts(value.receiveCounts);
    }
    if (value.lineUnitCosts && typeof value.lineUnitCosts === "object") {
      setLineUnitCosts(value.lineUnitCosts);
    }
    if (value.lineLotMeta && typeof value.lineLotMeta === "object") {
      setLineLotMeta(value.lineLotMeta);
    }
    if (Array.isArray(value.manualLines)) setManualLines(value.manualLines);
    if (value.selectedInvoiceId != null) setSelectedInvoiceId(String(value.selectedInvoiceId));
  }, [availableLocations, defaultLocation]);

  const isBaseline = useCallback((value) => {
    if (!value) return true;
    const emptyForm = Object.keys(EMPTY_RECEIVE_FORM).every(
      (key) =>
        String(value.form?.[key] ?? "") ===
        String(key === "stock_location" ? defaultLocation : EMPTY_RECEIVE_FORM[key]),
    );
    const emptyCounts = !value.receiveCounts || Object.keys(value.receiveCounts).length === 0;
    const emptyCosts = !value.lineUnitCosts || Object.keys(value.lineUnitCosts).length === 0;
    const emptyManual = !value.manualLines?.length;
    return (value.mode ?? "lpo") === "lpo" && emptyForm && emptyCounts && emptyCosts && emptyManual;
  }, [defaultLocation]);

  const { clearDraft } = useFormDraft({
    draftKey: formDraftKey("grn-receive", "new"),
    value: draftValue,
    setValue: applyDraft,
    enabled: prefillDone,
    isBaseline,
  });

  useEffect(() => {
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
  }, [user?.organization_id]);

  const { uomById } = useInventoryCatalogMaps(uoms);
  const productByCode = useMemo(
    () => new Map(products.map((p) => [p.product_code, p])),
    [products],
  );

  const supplierInvoices = useMemo(() => {
    const lpoNo = form.lpo_no;
    return (lpoData?.supplier_invoices ?? []).filter(
      (inv) => inv.id != null && Number(inv.lpo_no) === Number(lpoNo),
    );
  }, [lpoData?.supplier_invoices, form.lpo_no]);

  function mergeProducts(nextProducts) {
    if (!nextProducts?.length) return;
    setProducts((prev) => {
      const map = new Map(prev.map((p) => [p.product_code, p]));
      for (const product of nextProducts) {
        if (product?.product_code) map.set(product.product_code, product);
      }
      return [...map.values()];
    });
  }

  function setReceiveCount(key, value) {
    setReceiveCounts((prev) => ({ ...prev, [key]: value }));
  }

  function setLpoReceiveCount(key, value) {
    setReceiveCounts((prev) =>
      applyLpoReceiveCountUpdate(prev, key, value, lpoData?.lines, uomById),
    );
  }

  function serialKey(modeKey, lineKey) {
    return `${modeKey}:${lineKey}`;
  }

  function updateLpoSerialInput(line, value) {
    const lineKey = String(line.id);
    setSerialInputs((prev) => ({
      ...prev,
      [serialKey("lpo", line.id)]: value,
    }));
    const lineUom = uomForLpoReceiveLine(line, uomById);
    setReceiveCounts((prev) => ({
      ...prev,
      ...initStockTakeCounts(
        lineKey,
        countImeiDevices(value),
        lineUom,
        uomStockTakeLevels(lineUom),
      ),
    }));
  }

  function isImeiTracked(line) {
    return Boolean(line?.track_imei || productByCode.get(line?.product_code)?.track_imei);
  }

  function receiptSerialUnits(key, unitsReceived, productName) {
    const serialUnits = parseImeiRows(serialInputs[key] ?? "");
    if (
      Math.abs(unitsReceived - Math.round(unitsReceived)) > 0.0001 ||
      serialUnits.length !== Math.round(unitsReceived)
    ) {
      throw new Error(`Enter one IMEI record for each whole ${productName || "device"} received.`);
    }
    return serialUnits;
  }

  function ensureUniqueReceiptImeis(entries) {
    const seen = new Set();
    for (const entry of entries) {
      for (const unit of entry.serialUnits ?? []) {
        for (const value of [unit.imei, unit.imei_2].filter(Boolean)) {
          const imei = String(value).replace(/[\s-]+/g, "");
          if (!/^\d{15}$/.test(imei)) {
            throw new Error("Each device IMEI must contain exactly 15 digits.");
          }
          if (seen.has(imei)) {
            throw new Error("The same IMEI appears more than once in this receipt.");
          }
          seen.add(imei);
        }
      }
    }
  }

  function fillAllRemaining() {
    setReceiveCounts((prev) =>
      fillReceiveCountsForLines(lpoData?.lines, uomById, prev),
    );
  }

  function addManualProduct(product) {
    if (manualLines.some((l) => l.product_code === product.product_code)) return;
    mergeProducts([product]);
    const uom = uomForManualReceiveLine(product, uomById);
    setManualLines((prev) => [
      ...prev,
      { ...lineFromEnrichedProduct(product), unit_uom: uom ?? null },
    ]);
    const levels = uomStockTakeLevels(uom);
    setReceiveCounts((prev) => ({
      ...prev,
      ...initStockTakeCounts(product.product_code, 0, uom, levels),
    }));
  }

  function addManualProducts(productsToAdd) {
    for (const product of productsToAdd) {
      addManualProduct(product);
    }
  }

  useEffect(() => {
    if (mode !== "lpo" || !form.supplier_id) {
      setLpoOptions([]);
      return;
    }
    apiRequest("/lpo-mst", {
      searchParams: { per_page: 100, supplier_id: form.supplier_id },
    })
      .then((res) => setLpoOptions(res.data ?? []))
      .catch(() => setLpoOptions([]));
  }, [mode, form.supplier_id]);

  const applyInvoiceSelection = useCallback((invoiceId, invoices) => {
    const id = String(invoiceId ?? "");
    setSelectedInvoiceId(id);
    if (!id) return;
    const inv = (invoices ?? []).find((row) => String(row.id) === id);
    if (inv?.supplier_invoice_number) {
      setForm((p) => ({
        ...p,
        invoice_number: String(inv.supplier_invoice_number).trim(),
      }));
    }
  }, []);

  const loadLpo = useCallback(
    async (lpoNo) => {
      if (!lpoNo) {
        setLpoData(null);
        setReceiveCounts({});
        setLineUnitCosts({});
        setLineLotMeta({});
        setSelectedInvoiceId("");
        return;
      }
      setLoadingLpo(true);
      try {
        const res = await apiRequest(`/lpo-mst/${lpoNo}/summary`);
        setLpoData(res);
        setLineUnitCosts(buildInitialLineUnitCosts(res.lines));
        setReceiveCounts((prev) => {
          const initial = buildInitialReceiveCounts(res.lines, uomById, 0);
          const hasDrafted = Object.keys(prev || {}).some((key) => {
            const raw = prev[key];
            if (raw == null || raw === "") return false;
            return Number(raw) !== 0;
          });
          return hasDrafted ? { ...initial, ...prev } : initial;
        });
        const codes = (res.lines ?? []).map((line) => line.product_code).filter(Boolean);
        const catalog = await fetchProductsByCodesCached(user?.organization_id, codes, {
          status: "all",
        });
        mergeProducts(catalog);
        const invoices = (res.supplier_invoices ?? []).filter(
          (inv) => inv.id != null && Number(inv.lpo_no) === Number(lpoNo),
        );
        if (invoices.length > 0) {
          setSelectedInvoiceId((prev) =>
            prev && invoices.some((inv) => String(inv.id) === String(prev))
              ? String(prev)
              : String(invoices[0].id),
          );
        } else {
          setSelectedInvoiceId("");
        }
      } catch (e) {
        notifyError(e instanceof Error ? e.message : "Failed to load purchase order");
        setLpoData(null);
      } finally {
        setLoadingLpo(false);
      }
    },
    [uomById, user?.organization_id, applyInvoiceSelection],
  );

  useEffect(() => {
    if (mode === "lpo" && form.lpo_no) loadLpo(form.lpo_no);
  }, [mode, form.lpo_no, loadLpo]);

  useEffect(() => {
    if (prefillDone) return;
    const lpoNo = searchParams.get("lpo_no");
    const supplierId = searchParams.get("supplier_id");
    if (!lpoNo && !supplierId) {
      setPrefillDone(true);
      return;
    }
    setMode("lpo");
    setForm((p) => ({
      ...p,
      supplier_id: supplierId ? String(supplierId) : p.supplier_id,
      lpo_no: lpoNo ? String(lpoNo) : p.lpo_no,
    }));
    setPrefillDone(true);
  }, [searchParams, prefillDone]);

  function updateManualLine(index, patch) {
    setManualLines((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function submitLpo(e) {
    e.preventDefault();
    if (!branchId) {
      notifyError("Could not determine the branch for this purchase-order receipt.");
      return;
    }
    const lines = lpoData?.lines ?? [];
    const toPost = lines.filter((line) => {
      if (isImeiTracked(line)) {
        return String(serialInputs[serialKey("lpo", line.id)] ?? "").trim() !== "";
      }
      const uom = uomForLpoReceiveLine(line, uomById);
      return receiveBaseForLine(String(line.id), uom, receiveCounts) > 0;
    });
    if (toPost.length === 0) {
      notifyError("Enter quantity to receive for at least one line.");
      return;
    }
    let receiptEntries;
    try {
      receiptEntries = toPost.map((line) => {
        const uom = uomForLpoReceiveLine(line, uomById);
        const serialUnits = isImeiTracked(line)
          ? receiptSerialUnits(
              serialKey("lpo", line.id),
              countImeiDevices(serialInputs[serialKey("lpo", line.id)] ?? ""),
              line.product_name,
            )
          : [];
        const receiveBase = isImeiTracked(line)
          ? serialUnits.length
          : receiveBaseForLine(String(line.id), uom, receiveCounts);
        return {
          line,
          uom,
          receiveBase,
          serialUnits,
        };
      });
      ensureUniqueReceiptImeis(receiptEntries);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Check the device IMEIs.");
      return;
    }
    if (batchTrackingEnabled) {
      const missing = toPost.find((line) => {
        const meta = lineLotMeta[String(line.id)] ?? {};
        return !String(meta.batch_no ?? "").trim() || !String(meta.expiry_date ?? "").trim();
      });
      if (missing) {
        notifyError(`${missing.product_name ?? missing.name ?? "Each item"} needs a batch / lot number and expiry date.`);
        return;
      }
    }
    if (supplierInvoices.length === 0) {
      notifyError("Attach the supplier invoice for this LPO before receiving items.");
      setInvoiceModalOpen(true);
      return;
    }
    if (!selectedInvoiceId) {
      notifyError("Select the supplier invoice that covers these items.");
      return;
    }
    if (supplierInvoices.length > 1) {
      const missingAmount = supplierInvoices.filter(
        (inv) => !(Number(inv.invoice_amount) > 0),
      );
      if (missingAmount.length > 0) {
        notifyError(
          "This LPO has more than one invoice. Enter each invoice amount so accounts can pay against the correct invoice number.",
        );
        const firstMissing = missingAmount[0];
        setEditingInvoice(firstMissing);
        setInvoiceModalOpen(true);
        return;
      }
    }

    const receiptRef = makeReceiptRef(form.invoice_number);
    setSaving(true);
    try {
      for (const { line, uom, receiveBase, serialUnits } of receiptEntries) {
        const unitCost = resolveLineUnitCost(line, lineUnitCosts);
        await apiRequest("/inventory/receive", {
          method: "POST",
          body: {
            product_code: line.product_code,
            branch_id: Number(branchId),
            units_received: receiveBase,
            pack_qty: packQtyFromReceiveBase(receiveBase, uom),
            stock_location: form.stock_location,
            cost_price: unitCost,
            invoice_number: receiptRef,
            lpo_no: Number(form.lpo_no),
            lpo_txn_id: line.id,
            ...(isImeiTracked(line) ? { serial_units: serialUnits } : {}),
            ...lotPayloadForLine(line.id),
          },
        });
      }
      clearDraft();
      exitTo(`/inventory/receipts/${encodeURIComponent(receiptRef)}`);
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : err.message ?? "Receipt failed");
    } finally {
      setSaving(false);
    }
  }

  async function submitManual(e) {
    e.preventDefault();
    if (!branchId) {
      notifyError("Select a branch before receiving stock.");
      return;
    }
    const toPost = manualLines.filter((line) => {
      const uom = uomForManualReceiveLine(line, uomById);
      return receiveBaseForLine(line.product_code, uom, receiveCounts) > 0;
    });
    if (toPost.length === 0) {
      notifyError("Add at least one product with a quantity.");
      return;
    }
    let receiptEntries;
    try {
      receiptEntries = toPost.map((line) => {
        const uom = uomForManualReceiveLine(line, uomById);
        const receiveBase = receiveBaseForLine(line.product_code, uom, receiveCounts);
        return {
          line,
          receiveBase,
          serialUnits: isImeiTracked(line)
            ? receiptSerialUnits(
                serialKey("manual", line.product_code),
                receiveBase,
                line.product_name ?? line.name,
              )
            : [],
        };
      });
      ensureUniqueReceiptImeis(receiptEntries);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Check the device IMEIs.");
      return;
    }
    if (batchTrackingEnabled) {
      const missing = toPost.find((line) => {
        const meta = lineLotMeta[String(line.product_code)] ?? {};
        return !String(meta.batch_no ?? "").trim() || !String(meta.expiry_date ?? "").trim();
      });
      if (missing) {
        notifyError(`${missing.product_name ?? missing.name ?? "Each item"} needs a batch / lot number and expiry date.`);
        return;
      }
    }

    const receiptRef = makeReceiptRef(form.invoice_number);
    setSaving(true);
    try {
      for (const { line, receiveBase, serialUnits } of receiptEntries) {
        const uom = uomForManualReceiveLine(line, uomById);
        const product = productByCode.get(line.product_code);
        await apiRequest("/inventory/receive", {
          method: "POST",
          body: {
            product_code: line.product_code,
            branch_id: Number(branchId),
            units_received: receiveBase,
            pack_qty: packQtyFromReceiveBase(receiveBase, uom),
            stock_location: form.stock_location,
            cost_price: line.cost_price
              ? Number(line.cost_price)
              : product?.last_cost_price ?? null,
            invoice_number: receiptRef,
            ...(isImeiTracked(line) ? { serial_units: serialUnits } : {}),
            ...lotPayloadForLine(line.product_code),
          },
        });
      }
      clearDraft();
      exitTo(`/inventory/receipts/${encodeURIComponent(receiptRef)}`);
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Receipt failed");
    } finally {
      setSaving(false);
    }
  }

  const lpoLines = lpoData?.lines ?? [];
  const selectedSupplierInvoice = supplierInvoices.find(
    (inv) => String(inv.id) === String(selectedInvoiceId),
  );
  const sessionTotal = useMemo(
    () => lpoReceiveSessionTotal(lpoLines, uomById, receiveCounts, lineUnitCosts),
    [lpoLines, uomById, receiveCounts, lineUnitCosts],
  );

  function setLineLotField(lineKey, field, value) {
    setLineLotMeta((prev) => ({
      ...prev,
      [String(lineKey)]: {
        batch_no: prev[String(lineKey)]?.batch_no ?? "",
        expiry_date: prev[String(lineKey)]?.expiry_date ?? "",
        [field]: value,
      },
    }));
  }

  function lotPayloadForLine(lineKey) {
    if (!batchTrackingEnabled) return {};
    const meta = lineLotMeta[String(lineKey)] ?? {};
    const batch = String(meta.batch_no ?? "").trim();
    const expiry = String(meta.expiry_date ?? "").trim();
    return {
      ...(batch ? { batch_no: batch } : {}),
      ...(expiry ? { expiry_date: expiry } : {}),
    };
  }

  function setLineUnitCost(lineId, value) {
    setLineUnitCosts((prev) => ({ ...prev, [String(lineId)]: value }));
  }

  return (
    <InventoryPageShell
      title="Receive stock"
      subtitle="Record goods received against a purchase order or as a manual delivery"
      backHref="/inventory/receipts"
      backLabel="Back to stock receipts"
    >
      {styleSizeCatalogue ? (
        <p className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          Receive sized products by size. Each size is a separate SKU with its own quantity and stock.
        </p>
      ) : null}
      {serializedInventoryEnabled ? (
        <p className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          IMEI intake is enabled per product. Turn on <strong>Track each device by IMEI</strong> in product setup before receiving phones; other products remain quantity-based.
        </p>
      ) : null}
      <div className="mb-4 flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 max-w-md">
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

      <div className="theme-panel rounded-xl border p-6 shadow-sm">
        {mode === "lpo" ? (
          <form onSubmit={submitLpo} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Supplier">
                <SearchableSelect
                  className={inputClassName()}
                  value={form.supplier_id}
                  onChange={(v) => setForm((p) => ({ ...p, supplier_id: v, lpo_no: "" }))}
                  placeholder="Select supplier…"
                  options={[
                    { value: "", label: "Select supplier…" },
                    ...suppliers.map((s) => ({
                      value: String(s.id),
                      label: s.supplier_name,
                    })),
                  ]}
                />
              </Field>
              <Field label="Purchase order">
                <SearchableSelect
                  className={inputClassName()}
                  value={form.lpo_no}
                  onChange={(v) => setForm((p) => ({ ...p, lpo_no: v }))}
                  disabled={!form.supplier_id}
                  placeholder="Select purchase order…"
                  options={[
                    { value: "", label: "Select purchase order…" },
                    ...lpoOptions.map((l) => ({
                      value: l.lpo_no,
                      label: lpoRowDisplayNumber(l),
                    })),
                  ]}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Stock location">
                <SearchableSelect
                  className={inputClassName()}
                  value={form.stock_location}
                  onChange={(v) => setForm((p) => ({ ...p, stock_location: v }))}
                  options={locationOptions}
                />
              </Field>
              <Field label="Receipt reference">
                <input
                  className={inputClassName()}
                  value={form.invoice_number}
                  onChange={(e) => setForm((p) => ({ ...p, invoice_number: e.target.value }))}
                  placeholder="Filled from supplier invoice"
                />
              </Field>
            </div>

            {form.lpo_no && !loadingLpo ? (
              <section className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Supplier invoice</h3>
                    <p className="text-xs text-slate-500">
                      Attach the invoice covering the items you are receiving.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingInvoice(null);
                      setInvoiceModalOpen(true);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                  >
                    {supplierInvoices.length ? "Attach another" : "Attach invoice"}
                  </button>
                </div>
                {supplierInvoices.length === 0 ? (
                  <p className="text-sm text-amber-800">
                    No supplier invoice on this LPO yet. Attach the invoice document before
                    completing the receipt.
                  </p>
                ) : (
                  <LpoSupplierInvoicePicker
                    invoices={supplierInvoices}
                    selectedInvoiceId={selectedInvoiceId}
                    onSelect={(id) => applyInvoiceSelection(id, supplierInvoices)}
                    onEdit={(inv) => {
                      setEditingInvoice(inv);
                      setInvoiceModalOpen(true);
                    }}
                  />
                )}
              </section>
            ) : null}

            {loadingLpo ? (
              <p className="text-sm text-slate-500">Loading order lines…</p>
            ) : lpoLines.length > 0 ? (
              <div>
                <div className="mb-2 flex justify-end">
                  <button
                    type="button"
                    onClick={fillAllRemaining}
                    className="text-sm font-medium text-[#185FA5] hover:underline"
                  >
                    Fill all remaining
                  </button>
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className={`w-full border-collapse text-sm ${batchTrackingEnabled ? "min-w-[1100px]" : "min-w-[900px]"}`}>
                    <thead>
                      <tr className="theme-table-head-row text-left text-xs uppercase tracking-wide">
                        <th className="px-3 py-2 font-medium">Product</th>
                        <th className="px-3 py-2 font-medium text-right">Ordered</th>
                        <th className="px-3 py-2 font-medium text-right">Received</th>
                        <th className="px-3 py-2 font-medium text-right">Remaining</th>
                        <th className="px-3 py-2 font-medium text-right">Receiving now</th>
                        <th className="px-3 py-2 font-medium text-right">Cost per unit</th>
                        {batchTrackingEnabled ? (
                          <>
                            <th className="px-3 py-2 font-medium">Batch / lot *</th>
                            <th className="px-3 py-2 font-medium">Expiry *</th>
                          </>
                        ) : null}
                        <th className="px-3 py-2 font-medium text-right">Total amount</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lpoLines.map((line) => {
                        const lineUom = uomForLpoReceiveLine(line, uomById);
                        const lineKey = String(line.id);
                        const openRemainingBase = lpoLineOpenRemainingBase(line, lineUom);
                        const receivingNowBase = isImeiTracked(line)
                          ? countImeiDevices(serialInputs[serialKey("lpo", line.id)] ?? "")
                          : receiveBaseForLine(lineKey, lineUom, receiveCounts);
                        const adjustedRemainingBase = Math.max(
                          0,
                          openRemainingBase - receivingNowBase,
                        );
                        const status =
                          line.receive_status ??
                          (openRemainingBase <= 0 ? "complete" : "open");
                        const canReceive = lpoLineCanReceive(line);
                        const sessionOfferBase = lpoSessionOfferBase(
                          line,
                          lineUom,
                          receiveCounts,
                        );
                        const packLabel =
                          line.package_name ||
                          line.packaging_label ||
                          lineUom?.package_name ||
                          "pack";
                        const unitCost = resolveLineUnitCost(line, lineUnitCosts);
                        const lineAmount = lpoLineDisplayAmount(
                          line,
                          lineUom,
                          receiveCounts,
                          unitCost,
                        );
                        const poUnitCost = Number(line.cost_price ?? 0);
                        return (
                          <tr key={line.id} className="border-b border-slate-100">
                            <td className="px-3 py-2.5">
                              <p className="font-medium text-slate-900">
                                {productDisplayName(line, productByCode)}
                              </p>
                              <p className="text-xs text-slate-500">
                                {line.packaging_label || line.package_name}
                              </p>
                              {isImeiTracked(line) ? (
                                <SerializedImeiInput
                                  value={serialInputs[serialKey("lpo", line.id)] ?? ""}
                                  onChange={(value) => updateLpoSerialInput(line, value)}
                                  disabled={!canReceive || saving}
                                />
                              ) : null}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {formatLinePackQty(line.ordered_qty, lineUom)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                              <LpoReceivedQtyCell line={line} uom={lineUom} />
                            </td>
                            <td className="px-3 py-2.5 text-right align-top">
                              {lineUom ? (
                                <ReadonlyHierarchyQty
                                  baseQty={adjustedRemainingBase}
                                  uom={lineUom}
                                  highlight={receivingNowBase > 0}
                                />
                              ) : (
                                <span className="tabular-nums font-medium">
                                  {formatQty(baseToDisplayQty(adjustedRemainingBase, 1))}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              {canReceive ? (
                                <div>
                                  {isImeiTracked(line) ? (
                                    <ReadonlyHierarchyQty
                                      baseQty={receivingNowBase}
                                      uom={lineUom}
                                      highlight={receivingNowBase > 0}
                                    />
                                  ) : (
                                    <StockTakeCountInputs
                                      lineId={lineKey}
                                      uom={lineUom}
                                      counts={receiveCounts}
                                      onChange={setLpoReceiveCount}
                                      showPreview
                                    />
                                  )}
                                  {sessionOfferBase > 0 ? (
                                    <p className="mt-1 text-right text-[11px] font-medium text-amber-700">
                                      +{" "}
                                      {formatLinePackQty(
                                        packQtyFromReceiveBase(sessionOfferBase, lineUom),
                                        lineUom,
                                      )}{" "}
                                      offer
                                    </p>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="block text-right text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right align-top tabular-nums">
                              <div className="inline-flex flex-col items-end gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  className={`${inputClassName()} w-28 text-right`}
                                  value={lineUnitCosts[lineKey] ?? ""}
                                  onChange={(e) => setLineUnitCost(lineKey, e.target.value)}
                                  disabled={!canReceive}
                                />
                                <p className="text-[11px] text-slate-500">per {packLabel}</p>
                                {poUnitCost > 0 &&
                                Math.abs(unitCost - poUnitCost) > 0.00005 ? (
                                  <p className="text-[11px] font-medium text-slate-500">
                                    PO {formatLpoKes(poUnitCost)}
                                  </p>
                                ) : null}
                              </div>
                            </td>
                            {batchTrackingEnabled ? (
                              <>
                                <td className="px-3 py-2.5 align-top">
                                  <input
                                    className={`${inputClassName()} w-32`}
                                    value={lineLotMeta[lineKey]?.batch_no ?? ""}
                                    onChange={(e) =>
                                      setLineLotField(lineKey, "batch_no", e.target.value)
                                    }
                                    disabled={!canReceive}
                                    placeholder="Batch / lot"
                                  />
                                </td>
                                <td className="px-3 py-2.5 align-top">
                                  <input
                                    type="date"
                                    className={`${inputClassName()} w-36`}
                                    value={lineLotMeta[lineKey]?.expiry_date ?? ""}
                                    onChange={(e) =>
                                      setLineLotField(lineKey, "expiry_date", e.target.value)
                                    }
                                    disabled={!canReceive}
                                  />
                                </td>
                              </>
                            ) : null}
                            <td className="px-3 py-2.5 text-right tabular-nums font-medium text-slate-900">
                              {formatLpoKes(lineAmount)}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${
                                  status === "complete"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : status === "partial"
                                      ? "bg-amber-50 text-amber-700"
                                      : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {status}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <LpoReceiveSessionFooter
                  sessionTotal={sessionTotal}
                  supplierInvoice={selectedSupplierInvoice}
                />
              </div>
            ) : form.lpo_no ? (
              <p className="text-sm text-slate-500">No open lines on this purchase order.</p>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <TabFormCancelButton href="/inventory/receipts" />
              <PrimaryButton type="submit" showIcon={false} disabled={saving || !form.lpo_no}>
                {saving ? "Saving…" : "Complete receipt"}
              </PrimaryButton>
            </div>
          </form>
        ) : (
          <form onSubmit={submitManual} className="space-y-5">
            {showBranchFilter ? (
              <Field label="Branch">
                <SearchableSelect
                  className={inputClassName()}
                  value={selectedBranchId}
                  onChange={(value) => {
                    setSelectedBranchId(value);
                    setManualLines([]);
                    setReceiveCounts({});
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
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Stock location">
                <SearchableSelect
                  className={inputClassName()}
                  value={form.stock_location}
                  onChange={(v) => setForm((p) => ({ ...p, stock_location: v }))}
                  options={locationOptions}
                />
              </Field>
              <Field label="Receipt reference (optional)">
                <input
                  className={inputClassName()}
                  value={form.invoice_number}
                  onChange={(e) => setForm((p) => ({ ...p, invoice_number: e.target.value }))}
                  placeholder="Supplier invoice or GRN number"
                />
              </Field>
            </div>

            <InventoryProductLines
              lines={manualLines}
              onChange={setManualLines}
              uomById={uomById}
              branchId={branchId ? Number(branchId) : null}
              onAddProduct={addManualProduct}
              onAddProducts={addManualProducts}
              tableHeaders={[
                { key: "product", label: "Product" },
                { key: "qty", label: "Qty received", align: "right" },
                { key: "cost", label: "Cost", align: "right" },
                ...(batchTrackingEnabled
                  ? [
                      { key: "batch", label: "Batch / lot *" },
                      { key: "expiry", label: "Expiry *" },
                    ]
                  : []),
              ]}
              emptyMessage="Search and add products received."
              renderCells={(line, index) => {
                const uom = uomForManualReceiveLine(line, uomById);
                const lineKey = line.product_code;
                return (
                  <>
                    <td className="px-3 py-2">
                      <StockTakeCountInputs
                        lineId={line.product_code}
                        uom={uom}
                        counts={receiveCounts}
                        onChange={setReceiveCount}
                        showPreview
                      />
                      {isImeiTracked(line) ? (
                        <SerializedImeiInput
                          value={serialInputs[serialKey("manual", line.product_code)] ?? ""}
                          onChange={(value) =>
                            setSerialInputs((prev) => ({
                              ...prev,
                              [serialKey("manual", line.product_code)]: value,
                            }))
                          }
                          disabled={saving}
                        />
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className={`${inputClassName()} w-24 text-right`}
                        value={line.cost_price}
                        onChange={(e) => updateManualLine(index, { cost_price: e.target.value })}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </td>
                    {batchTrackingEnabled ? (
                      <>
                        <td className="px-3 py-2">
                          <input
                            className={`${inputClassName()} w-32`}
                            value={lineLotMeta[lineKey]?.batch_no ?? ""}
                            onChange={(e) =>
                              setLineLotField(lineKey, "batch_no", e.target.value)
                            }
                            onClick={(e) => e.stopPropagation()}
                            placeholder="Batch / lot"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="date"
                            className={`${inputClassName()} w-36`}
                            value={lineLotMeta[lineKey]?.expiry_date ?? ""}
                            onChange={(e) =>
                              setLineLotField(lineKey, "expiry_date", e.target.value)
                            }
                            onClick={(e) => e.stopPropagation()}
                          />
                        </td>
                      </>
                    ) : null}
                  </>
                );
              }}
            />

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <TabFormCancelButton href="/inventory/receipts" />
              <PrimaryButton type="submit" showIcon={false} disabled={saving}>
                {saving ? "Saving…" : "Complete receipt"}
              </PrimaryButton>
            </div>
          </form>
        )}
      </div>

      {form.lpo_no && form.supplier_id ? (
        <SupplierInvoiceModal
          open={invoiceModalOpen}
          onClose={() => {
            setInvoiceModalOpen(false);
            setEditingInvoice(null);
          }}
          lpoNo={form.lpo_no}
          supplierId={form.supplier_id}
          invoice={editingInvoice}
          existingInvoiceCount={
            editingInvoice
              ? supplierInvoices.filter((inv) => String(inv.id) !== String(editingInvoice.id))
                  .length
              : supplierInvoices.length
          }
          onSaved={async () => {
            await loadLpo(form.lpo_no);
          }}
        />
      ) : null}
    </InventoryPageShell>
  );
}
