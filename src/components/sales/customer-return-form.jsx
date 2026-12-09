"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { tabAddTitle, tabEditTitle, useTabFormExit } from "@/hooks/use-tab-form-exit";
import { TabFormCancelButton, TabFormPageHeader } from "@/components/layout/tab-form-exit-button";
import { apiRequest, apiRequestMultipart, ApiError } from "@/lib/api";
import { notifySuccess } from "@/lib/notify";
import { useAuth } from "@/contexts/auth-context";
import { Field, PrimaryButton, SearchableSelect, inputClassName } from "@/components/catalog/catalog-shared";
import { ReturnProofField } from "@/components/returns/return-proof-field";
import { formatReceiptNumber, formatSaleKes } from "@/lib/sales";
import { saleLineProductName } from "@/lib/sale-line-items";
import {
  resolveCustomerReturnStatuses,
  salesSettingsFromCapabilities,
} from "@/lib/sales-settings";
import {
  REFUND_METHODS,
  RETURN_REASONS,
  parseReturnReason,
  resolveReturnReason,
  customerReturnLineQtyLabel,
  customerReturnLineUnitLabel,
  customerReturnSoldUnitPrice,
  emptyReturnLineFromSaleItem,
  normalizeReturnImeiQuery,
  initReturnLineCounts,
  parseInvoiceNumber,
  salesReturnSearchParams,
  applyReturnAllLines,
  buildReturnCountsForLines,
  clearReturnAllLines,
  isFullOrderReturn,
  recalcReturnLine,
  recalcReturnLineFromCounts,
  resolveCustomerReturnLineUom,
  returnLineCountId,
  totalReturnAmount,
} from "@/components/sales/customer-returns-shared";
import { ReturnReasonFields, isReturnReasonValid } from "@/components/returns/return-reason-fields";
import { CustomerReturnQtyInputs } from "@/components/sales/customer-return-qty-inputs";
import {
  availableStockLocations,
  defaultStockLocation,
  stockLocationOptionsFor,
} from "@/lib/inventory-settings";

export function CustomerReturnForm({
  editing,
  onSaved,
  onCancel,
  backHref = "/sales/returns",
  backLabel = "← Back to returns",
  initialSaleId = "",
}) {
  const { exitTo } = useTabFormExit(
    editing
      ? tabEditTitle("customer return", editing.return_no)
      : tabAddTitle("customer return"),
  );
  const { user, capabilities } = useAuth();
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const defaultLocation = defaultStockLocation(capabilities, "shop");
  const locationOptions = stockLocationOptionsFor(capabilities, [
    { value: "shop", label: "Shop floor" },
    { value: "store", label: "Store / warehouse" },
  ]);
  const returnSearchStatuses = useMemo(
    () => resolveCustomerReturnStatuses(salesSettingsFromCapabilities(capabilities)),
    [capabilities],
  );
  const [invoiceQuery, setInvoiceQuery] = useState("");
  const [saleOptions, setSaleOptions] = useState([]);
  const [saleId, setSaleId] = useState("");
  const [saleBranchId, setSaleBranchId] = useState("");
  const [customerNum, setCustomerNum] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [returnDate, setReturnDate] = useState(new Date().toISOString().slice(0, 10));
  const [refundMethod, setRefundMethod] = useState("CASH");
  const [reasonPreset, setReasonPreset] = useState(RETURN_REASONS[0]);
  const [reasonOther, setReasonOther] = useState("");
  const [notes, setNotes] = useState("");
  const [stockLocation, setStockLocation] = useState(defaultLocation);
  const [lines, setLines] = useState([]);
  const [loadingSale, setLoadingSale] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [invoiceHint, setInvoiceHint] = useState(null);
  const [uoms, setUoms] = useState([]);
  const [returnCounts, setReturnCounts] = useState({});
  const [returnAll, setReturnAll] = useState(false);
  const [proofFile, setProofFile] = useState(null);

  const uomById = useMemo(() => new Map(uoms.map((u) => [u.id, u])), [uoms]);
  const totalRefund = useMemo(() => totalReturnAmount(lines), [lines]);

  useEffect(() => {
    apiRequest("/uoms", { searchParams: { per_page: 200 } })
      .then((res) => setUoms(res.data ?? []))
      .catch(() => setUoms([]));
  }, []);

  useEffect(() => {
    if (!editing) return;
    setSaleId(editing.sale_id ? String(editing.sale_id) : "");
    setSaleBranchId(
      editing.branch_id != null
        ? String(editing.branch_id)
        : editing.sale?.branch_id != null
          ? String(editing.sale.branch_id)
          : "",
    );
    setCustomerNum(editing.customer_num ? String(editing.customer_num) : "");
    setCustomerName(editing.customer?.customer_name ?? "");
    setReturnDate(editing.return_date?.slice?.(0, 10) ?? editing.return_date ?? returnDate);
    setRefundMethod(editing.refund_method ?? "CASH");
    const parsedReason = parseReturnReason(editing.reason);
    setReasonPreset(parsedReason.preset);
    setReasonOther(parsedReason.other);
    setNotes(editing.notes ?? "");
    setStockLocation(
      availableLocations.includes(editing.stock_location)
        ? editing.stock_location
        : defaultLocation,
    );
    const nextLines = (editing.lines ?? []).map((line) =>
      recalcReturnLine({
        sale_item_id: line.sale_item_id,
        product_code: line.product_code,
        product_name: saleLineProductName(line) ?? line.product_name,
        style_code: line.style_code ?? line.product?.style_code ?? null,
        size_label: line.size_label ?? line.product?.size_label ?? null,
        uom: line.uom,
        product: line.product ?? null,
        quantity_sold: line.quantity_sold,
        already_returned: line.already_returned,
        max_return_qty: line.max_return_qty,
        return_qty: line.return_qty,
        unit_price: line.unit_price,
        line_total: line.line_total ?? line.amount,
        amount: line.amount,
        line_no: line.line_no,
        on_wholesale_retail: line.on_wholesale_retail,
        display_uom_mode: line.display_uom_mode ?? "centrix",
      }),
    );
    setLines(nextLines);
    const nextCounts = {};
    for (const line of nextLines) {
      const uom = resolveCustomerReturnLineUom(line, uomById);
      Object.assign(nextCounts, initReturnLineCounts(line, uom, line.return_qty));
    }
    setReturnCounts(nextCounts);
    setReturnAll(isFullOrderReturn(nextLines));
    if (editing.sale) {
      setInvoiceQuery(formatReceiptNumber(editing.sale));
    }
  }, [availableLocations, defaultLocation, editing, uomById]);

  useEffect(() => {
    if (!availableLocations.includes(stockLocation)) {
      setStockLocation(defaultLocation);
    }
  }, [availableLocations, defaultLocation, stockLocation]);

  useEffect(() => {
    const q = invoiceQuery.trim();
    if (q.length < 2) {
      setSaleOptions([]);
      return;
    }
    const timer = setTimeout(() => {
      apiRequest("/sales", {
        searchParams: salesReturnSearchParams(q, returnSearchStatuses),
      })
        .then((res) => setSaleOptions(res.data ?? []))
        .catch(() => setSaleOptions([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [invoiceQuery, returnSearchStatuses]);

  const loadSale = useCallback(async (id, displayQuery, matchedImei = null) => {
    if (!id) return;
    setLoadingSale(true);
    setError(null);
    setInvoiceHint(null);
    try {
      const res = await apiRequest(`/sales/${id}/return-lines`);
      const sale = res.sale ?? res;
      setSaleId(String(sale.id));
      setSaleBranchId(sale.branch_id != null ? String(sale.branch_id) : "");
      setCustomerNum(sale.customer_num ? String(sale.customer_num) : "");
      setCustomerName(sale.customer_name_override ?? res.customer?.customer_name ?? "");
      setInvoiceQuery(displayQuery ?? formatReceiptNumber(sale));
      const nextLines = (res.lines ?? sale.items ?? []).map((item) =>
        emptyReturnLineFromSaleItem(item),
      );
      setLines(nextLines);
      const nextCounts = {};
      for (const line of nextLines) {
        const uom = resolveCustomerReturnLineUom(line, uomById);
        Object.assign(nextCounts, initReturnLineCounts(line, uom));
      }
      setReturnCounts(nextCounts);
      setReturnAll(false);
      const pendingLines = nextLines.filter((line) => Number(line.pending_return_qty) > 0);
      if (pendingLines.length > 0) {
        const pendingParts = pendingLines.map(
          (line) =>
            `${saleLineProductName(line) || line.product_code}: ${customerReturnLineQtyLabel(line, uomById, "pending_return_qty")}`,
        );
        setInvoiceHint(
          `Loaded ${nextLines.length} item(s). Pending return already holds ${pendingParts.join("; ")} — approve or edit that return; only the leftover quantity can be returned here.`,
        );
      } else {
        setInvoiceHint(`Loaded ${nextLines.length} item(s) from invoice.`);
      }
      if (matchedImei) {
        setInvoiceHint(`Found IMEI ${matchedImei} on invoice ${formatReceiptNumber(sale)}.`);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load invoice");
      setLines([]);
    } finally {
      setLoadingSale(false);
    }
  }, [uomById]);

  useEffect(() => {
    if (editing || !initialSaleId) return;
    if (String(initialSaleId) === "undefined" || String(initialSaleId) === "null") return;
    loadSale(initialSaleId);
  }, [editing, initialSaleId, loadSale]);

  const resolveAndLoadInvoice = useCallback(async () => {
    const q = invoiceQuery.trim();
    if (!q) return;
    const imeiSearch = normalizeReturnImeiQuery(q);

    const exactOption = saleOptions.find(
      (sale) => imeiSearch
        ? (sale.items ?? []).some((item) =>
            [item.serial_unit?.imei, item.serial_unit?.imei_2]
              .some((value) => normalizeReturnImeiQuery(value) === imeiSearch),
          )
        : formatReceiptNumber(sale).toLowerCase() === q.toLowerCase(),
    );
    if (exactOption) {
      await loadSale(exactOption.id, undefined, imeiSearch);
      return;
    }

    const orderNum = parseInvoiceNumber(q);
    if (orderNum != null && !imeiSearch) {
      const match = saleOptions.find(
        (sale) => Number(sale.order_num) === orderNum || Number(sale.id) === orderNum,
      );
      if (match) {
        await loadSale(match.id);
        return;
      }
    }

    setLoadingSale(true);
    setError(null);
    try {
      const looksLikeAr = /^AR-?/i.test(q) || (!orderNum && /[A-Za-z]/.test(q));
      if (looksLikeAr) {
        const invRes = await apiRequest("/customer-invoices", {
          searchParams: { q, per_page: 15 },
        });
        const invoices = invRes.data ?? [];
        const invMatch =
          invoices.find(
            (inv) => String(inv.invoice_number ?? "").toLowerCase() === q.toLowerCase(),
          ) ??
          (invoices.length === 1 ? invoices[0] : null);
        if (invMatch?.sale_id) {
          await loadSale(invMatch.sale_id, invMatch.invoice_number ?? q);
          return;
        }
      }

      const res = await apiRequest("/sales", {
        searchParams: salesReturnSearchParams(q, returnSearchStatuses),
      });
      const sales = res.data ?? [];
      const match = imeiSearch
        ? sales.find((sale) =>
            (sale.items ?? []).some((item) =>
              [item.serial_unit?.imei, item.serial_unit?.imei_2]
                .some((value) => normalizeReturnImeiQuery(value) === imeiSearch),
            ),
          ) ??
          sales.find(
            (sale) => Number(sale.order_num) === orderNum || Number(sale.id) === orderNum,
          )
        : sales.find((sale) => formatReceiptNumber(sale).toLowerCase() === q.toLowerCase()) ??
          (orderNum != null
            ? sales.find(
                (sale) => Number(sale.order_num) === orderNum || Number(sale.id) === orderNum,
              )
            : null) ??
          (sales.length === 1 ? sales[0] : null);

      if (!match) {
        setError("No matching invoice found. Check the number and try again.");
        setLines([]);
        return;
      }

      await loadSale(match.id, undefined, imeiSearch);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not find invoice");
    } finally {
      setLoadingSale(false);
    }
  }, [invoiceQuery, saleOptions, loadSale, returnSearchStatuses]);

  function updateLine(index, returnQty) {
    setReturnAll(false);
    setLines((prev) =>
      prev.map((line, i) => (i === index ? recalcReturnLine({ ...line, return_qty: returnQty }) : line)),
    );
  }

  function updateLineFromCounts(index, key, value) {
    setReturnAll(false);
    setReturnCounts((prev) => {
      const nextCounts = { ...prev, [key]: value };
      setLines((prevLines) =>
        prevLines.map((line, i) =>
          i === index ? recalcReturnLineFromCounts(line, nextCounts, uomById) : line,
        ),
      );
      return nextCounts;
    });
  }

  function updateLineFromCountsPatch(index, patch) {
    setReturnAll(false);
    setReturnCounts((prev) => {
      const nextCounts = { ...prev, ...patch };
      setLines((prevLines) =>
        prevLines.map((line, i) =>
          i === index ? recalcReturnLineFromCounts(line, nextCounts, uomById) : line,
        ),
      );
      return nextCounts;
    });
  }

  function removeLine(index) {
    setReturnAll(false);
    setLines((prev) => {
      const line = prev[index];
      if (line) {
        const lineId = returnLineCountId(line);
        setReturnCounts((counts) => {
          const next = { ...counts };
          for (const key of Object.keys(next)) {
            if (key.startsWith(`${lineId}:`)) delete next[key];
          }
          return next;
        });
      }
      return prev.filter((_, i) => i !== index);
    });
  }

  function handleReturnAllToggle(checked) {
    setReturnAll(checked);
    if (!lines.length) return;

    if (checked) {
      const nextLines = applyReturnAllLines(lines, uomById);
      setLines(nextLines);
      setReturnCounts(buildReturnCountsForLines(nextLines, uomById));
      return;
    }

    const cleared = clearReturnAllLines(lines);
    setLines(cleared);
    const nextCounts = {};
    for (const line of cleared) {
      const uom = resolveCustomerReturnLineUom(line, uomById);
      Object.assign(nextCounts, initReturnLineCounts(line, uom, 0));
    }
    setReturnCounts(nextCounts);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const branchId = saleBranchId ?? user?.branch_id;
    if (!branchId) {
      setError("Could not determine the branch for this return.");
      return;
    }
    const payloadLines = lines.filter((l) => Number(l.return_qty) > 0);
    if (!payloadLines.length) {
      setError("Set a return quantity for at least one product.");
      return;
    }
    if (!isReturnReasonValid(reasonPreset, reasonOther)) {
      setError("Reason for return is required.");
      return;
    }
    const resolvedReason = resolveReturnReason(reasonPreset, reasonOther);

    setSaving(true);
    setError(null);
    try {
      const body = {
        sale_id: saleId ? Number(saleId) : null,
        customer_num: customerNum ? Number(customerNum) : null,
        branch_id: Number(branchId),
        return_date: returnDate,
        refund_method: refundMethod,
        reason: resolvedReason,
        notes: notes.trim() || null,
        stock_location: stockLocation,
        lines: payloadLines.map((line) => ({
          sale_item_id: line.sale_item_id,
          product_code: line.product_code,
          product_name: saleLineProductName(line) ?? line.product_name,
          uom: line.uom ?? null,
          quantity_sold: line.quantity_sold,
          return_qty: line.return_qty,
          unit_price: line.unit_price,
          amount: line.amount,
          line_no: line.line_no,
        })),
      };
      let createdReturn = null;

      if (editing?.id) {
        if (proofFile) {
          await apiRequestMultipart(`/customer-returns/${editing.id}`, { ...body, proof: proofFile }, { method: "PUT" });
        } else {
          await apiRequest(`/customer-returns/${editing.id}`, { method: "PUT", body });
        }
      } else if (proofFile) {
        createdReturn = await apiRequestMultipart("/customer-returns", { ...body, proof: proofFile });
      } else {
        createdReturn = await apiRequest("/customer-returns", { method: "POST", body });
      }
      if (createdReturn?.status === "pending") {
        notifySuccess("Return submitted for approval. Stock updates after the return is approved.");
      }
      if (onSaved) {
        await onSaved();
      } else {
        exitTo("/sales/returns");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save return");
    } finally {
      setSaving(false);
    }
  }


  return (
    <form onSubmit={handleSubmit} className="theme-panel rounded-xl border p-5 shadow-sm">
      <TabFormPageHeader
        backHref={backHref}
        backLabel={backLabel}
        title={editing ? `Edit ${editing.return_no}` : "Create new return"}
        subtitle="Enter an invoice number or a 15-digit IMEI to load returnable items."
        titleClassName="text-xl font-semibold text-slate-900"
        subtitleClassName="text-sm text-slate-500"
        className="mb-4 flex items-start gap-3"
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Invoice number or IMEI">
          <div className="flex gap-2">
            <input
              className={inputClassName()}
              value={invoiceQuery}
              onChange={(e) => setInvoiceQuery(e.target.value)}
              onBlur={() => resolveAndLoadInvoice()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  resolveAndLoadInvoice();
                }
              }}
              placeholder="S0168, AR-168, 168, or a 15-digit IMEI"
              list="return-sale-options"
            />
            <button
              type="button"
              onClick={() => resolveAndLoadInvoice()}
              disabled={loadingSale || !invoiceQuery.trim()}
              className="shrink-0 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Load
            </button>
          </div>
          <datalist id="return-sale-options">
            {saleOptions.map((sale) => (
              <option
                key={sale.id}
                value={formatReceiptNumber(sale)}
                label={`${formatReceiptNumber(sale)} · ${formatSaleKes(sale.order_total)}`}
              />
            ))}
          </datalist>
          {invoiceHint ? (
            <p
              className={`mt-1 text-xs ${
                /pending return/i.test(invoiceHint) ? "text-amber-800" : "text-emerald-700"
              }`}
            >
              {invoiceHint}
            </p>
          ) : null}
          <div className="mt-1 flex flex-wrap gap-2">
            {saleOptions.slice(0, 5).map((sale) => (
              <button
                key={sale.id}
                type="button"
                onClick={() => loadSale(sale.id)}
                className="text-xs font-medium text-[var(--theme-primary)] hover:underline"
              >
                {formatReceiptNumber(sale)}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Customer">
          <input
            className={inputClassName()}
            value={customerName || (customerNum ? `Customer #${customerNum}` : "")}
            readOnly
            placeholder="Loads when invoice is found"
          />
        </Field>
        <Field label="Return date">
          <input
            type="date"
            className={inputClassName()}
            value={returnDate}
            onChange={(e) => setReturnDate(e.target.value)}
            required
          />
        </Field>
        <Field label="Refund method">
          <SearchableSelect
            value={refundMethod}
            onChange={setRefundMethod}
            options={REFUND_METHODS}
          />
        </Field>
        <ReturnReasonFields
          preset={reasonPreset}
          otherText={reasonOther}
          onPresetChange={setReasonPreset}
          onOtherTextChange={setReasonOther}
        />
        <Field label="Restock location">
          <SearchableSelect
            value={stockLocation}
            onChange={setStockLocation}
            options={locationOptions}
          />
        </Field>
      </div>

      {lines.length > 0 ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              checked={returnAll}
              onChange={(e) => handleReturnAllToggle(e.target.checked)}
              disabled={loadingSale || !lines.some((line) => Number(line.max_return_qty) > 0)}
              className="h-4 w-4 rounded border-slate-300 text-[var(--theme-primary)] focus:ring-[var(--theme-primary)]"
            />
            Return all
          </label>
          <p className="text-xs text-slate-500">
            {returnAll
              ? "All returnable quantities are filled. Uncheck to enter partial returns."
              : "Check to return the full remaining order without entering each quantity."}
          </p>
        </div>
      ) : null}

      <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2.5">Product</th>
              <th className="px-3 py-2.5 text-right">Qty sold</th>
              <th className="px-3 py-2.5 text-right">Already returned</th>
              <th className="px-3 py-2.5 text-right">Return qty</th>
              <th className="px-3 py-2.5 text-right">Unit price</th>
              <th className="px-3 py-2.5 text-right">Amount</th>
              <th className="w-10 px-2 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {loadingSale ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                  Loading invoice lines…
                </td>
              </tr>
            ) : lines.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                  Enter an invoice number and press Enter or Load to fetch products.
                </td>
              </tr>
            ) : (
              lines.map((line, index) => (
                <tr key={`${line.product_code}-${index}`} className="border-t border-slate-100">
                  <td className="px-3 py-3">
                    <p className="font-medium text-slate-900">{saleLineProductName(line) ?? line.product_name}</p>
                    <p className="font-mono text-xs text-slate-400">{line.product_code}</p>
                    {line.serial_unit?.imei ? (
                      <p className="font-mono text-xs text-slate-500">
                        IMEI: {line.serial_unit.imei}
                        {line.serial_unit.imei_2 ? ` · IMEI 2: ${line.serial_unit.imei_2}` : ""}
                      </p>
                    ) : null}
                    <p className="text-xs text-slate-500">
                      Unit: {customerReturnLineUnitLabel(line, uomById)}
                    </p>
                    {Number(line.max_return_qty) <= 0 ? (
                      <p className="mt-1 text-xs text-amber-700">Fully returned</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-600">
                    {customerReturnLineQtyLabel(line, uomById, "quantity_sold")}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-500">
                    {customerReturnLineQtyLabel(line, uomById, "already_returned")}
                    {Number(line.pending_return_qty) > 0 ? (
                      <p className="mt-1 text-[10px] text-amber-700">
                        Pending {customerReturnLineQtyLabel(line, uomById, "pending_return_qty")}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <CustomerReturnQtyInputs
                      line={line}
                      uomById={uomById}
                      counts={returnCounts}
                      onCountsChange={(key, value) => updateLineFromCounts(index, key, value)}
                      onCountsPatch={(patch) => updateLineFromCountsPatch(index, patch)}
                      onSimpleQtyChange={(value) => updateLine(index, value)}
                      disabled={Number(line.max_return_qty) <= 0 || returnAll}
                    />
                    {Number(line.return_qty) > 0 ? (
                      <p className="mt-1 text-xs text-slate-500">
                        {customerReturnLineQtyLabel(line, uomById, "return_qty")}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-600">
                    {formatSaleKes(customerReturnSoldUnitPrice(line))}
                  </td>
                  <td className="px-3 py-3 text-right font-medium text-slate-900">
                    {formatSaleKes(line.amount)}
                  </td>
                  <td className="px-2 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => removeLine(index)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4">
        <ReturnProofField
          file={proofFile}
          onChange={setProofFile}
          existingProof={editing?.proof ?? null}
          disabled={saving || loadingSale}
        />
      </div>

      <div className="mt-4">
        <Field label="Notes">
          <textarea
            className={inputClassName()}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes for this return"
          />
        </Field>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-violet-50 px-4 py-3">
        <span className="text-sm font-medium text-violet-900">Total refund</span>
        <span className="text-xl font-semibold text-violet-900">{formatSaleKes(totalRefund)}</span>
      </div>

      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <div className="mt-4 flex justify-end gap-2">
        <TabFormCancelButton
          href={backHref}
          onClick={(e) => {
            if (onCancel) {
              e.preventDefault();
              onCancel();
            }
          }}
        />
        <PrimaryButton type="submit" showIcon={false} disabled={saving || loadingSale}>
          {saving ? "Saving…" : editing ? "Update return" : "Submit return"}
        </PrimaryButton>
      </div>
    </form>
  );
}
