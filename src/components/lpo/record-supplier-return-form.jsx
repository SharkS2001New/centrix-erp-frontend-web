"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import {
  availableStockLocations,
  defaultStockLocation,
} from "@/lib/inventory-settings";
import { useGlobalBranchId } from "@/hooks/use-global-branch-id";
import { TabFormCancelButton, TabFormPageHeader } from "@/components/layout/tab-form-exit-button";
import { Field, SearchableSelect, inputClassName } from "@/components/catalog/catalog-shared";
import {
  lpoReturnableLines,
  lpoCanRecordReturn,
  lpoStockDeductQty,
  lpoRowDisplayNumber,
} from "./lpo-shared";
import {
  formatStockLocationLabel,
  lpoReceivedLocationMeta,
  stockLocationSelectOptions,
} from "@/components/suppliers/supplier-return-shared";
import { productDisplayName } from "@/lib/catalog-mode";

export function RecordSupplierReturnForm({
  lpoNo,
  supplierId,
  lines = [],
  lpoStatusCode = 0,
  presetProductCode = null,
  onSuccess,
  backHref,
  backLabel = "← Back to LPO",
  pageTitle,
  pageSubtitle,
  lpoSummary = null,
}) {
  const { user, capabilities, isOrgAdmin } = useAuth();
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const defaultLocation = defaultStockLocation(capabilities, "store");
  const globalBranchId = useGlobalBranchId();
  const returnableLines = useMemo(() => lpoReturnableLines(lines), [lines]);
  const canRecord = lpoCanRecordReturn({ lpo_status_code: lpoStatusCode }, lines);

  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState("");
  const [form, setForm] = useState({
    product_code: "",
    quantity: "",
    package_type: "partial",
    stock_location: defaultLocation,
    reason: "",
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);

  const selectedLine = useMemo(
    () => returnableLines.find((l) => l.product_code === form.product_code),
    [returnableLines, form.product_code],
  );
  const selectedLocationMeta = useMemo(
    () => (selectedLine ? lpoReceivedLocationMeta(selectedLine, capabilities) : null),
    [capabilities, selectedLine],
  );
  const locationOptions = useMemo(
    () =>
      stockLocationSelectOptions({
        mode: "lpo",
        lpoLine: selectedLine,
        stockSettings: capabilities,
      }),
    [capabilities, selectedLine],
  );
  const stockDeductPreview = useMemo(() => {
    if (!selectedLine) return null;
    return lpoStockDeductQty(selectedLine, form.quantity);
  }, [selectedLine, form.quantity]);
  const canSelectBranch = Boolean(isOrgAdmin?.()) && branches.length > 1;
  const selectedBranchName =
    branches.find((branch) => String(branch.id) === String(branchId))?.branch_name ??
    user?.branch?.branch_name ??
    (branchId ? `Branch ${branchId}` : "Assigned branch");

  useEffect(() => {
    apiRequest("/branches", { searchParams: { per_page: 50 } })
      .then((res) => {
        const list = res.data ?? res ?? [];
        setBranches(list);
      })
      .catch(() => setBranches([]));
  }, [user?.organization_id]);

  useEffect(() => {
    if (isOrgAdmin?.() && globalBranchId) {
      setBranchId(globalBranchId);
    } else if (!isOrgAdmin?.() && user?.branch_id != null) {
      setBranchId(String(user.branch_id));
    } else if (branches.length === 1) {
      setBranchId(String(branches[0].id));
    } else {
      setBranchId("");
    }
  }, [branches, globalBranchId, isOrgAdmin, user?.branch_id]);

  const defaultProductCode = useMemo(() => {
    if (presetProductCode) {
      const preset = returnableLines.find((l) => l.product_code === presetProductCode);
      if (preset) return preset.product_code;
    }
    return returnableLines[0]?.product_code ?? "";
  }, [returnableLines, presetProductCode]);

  useEffect(() => {
    setForm((p) => {
      if (!defaultProductCode) {
        if (!p.product_code && !p.quantity) return p;
        return { ...p, product_code: "", quantity: "" };
      }
      const line = returnableLines.find((l) => l.product_code === defaultProductCode);
      const { primary } = line
        ? lpoReceivedLocationMeta(line, capabilities)
        : { primary: defaultLocation };
      if (p.product_code === defaultProductCode && p.quantity === "1" && p.stock_location === primary) {
        return p;
      }
      return { ...p, product_code: defaultProductCode, quantity: "1", stock_location: primary };
    });
  }, [capabilities, defaultLocation, defaultProductCode, returnableLines]);

  useEffect(() => {
    if (!availableLocations.includes(form.stock_location)) {
      setForm((current) => ({ ...current, stock_location: defaultLocation }));
    }
  }, [availableLocations, defaultLocation, form.stock_location]);

  async function submit(e) {
    e.preventDefault();
    if (!canRecord || returnableLines.length === 0) return;

    const qty = Number(form.quantity);
    if (!form.product_code) {
      setFormError("Select a product.");
      return;
    }
    if (!qty || qty <= 0) {
      setFormError("Enter a return quantity.");
      return;
    }
    if (!form.reason.trim()) {
      setFormError("Enter a reason (e.g. damaged on delivery).");
      return;
    }
    if (!branchId) {
      setFormError("Select the branch returning stock from.");
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await apiRequest(`/lpo-mst/${lpoNo}/supplier-returns`, {
        method: "POST",
        body: {
          branch_id: Number(branchId),
          supplier_id: Number(supplierId),
          product_code: form.product_code,
          quantity: qty,
          package_type: form.package_type,
          uom_label: selectedLine?.uom ?? selectedLine?.package_name ?? null,
          stock_location: form.stock_location,
          reason: form.reason.trim(),
        },
      });
      await onSuccess?.();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Return failed");
    } finally {
      setSaving(false);
    }
  }

  const title = pageTitle ?? `Supplier return — ${lpoRowDisplayNumber(lpoSummary ?? { lpo_no: lpoNo })}`;
  const subtitle =
    pageSubtitle ??
    "Record damaged or rejected goods from this LPO. Stock is removed and the payable amount for received items is reduced.";

  return (
    <div className="theme-workspace min-h-full">
      <div className="mx-auto max-w-xl">
        <TabFormPageHeader
          backHref={backHref}
          backLabel={backLabel}
          title={title}
          subtitle={subtitle}
        />

        {Number(lpoStatusCode) < 3 ? (
          <p className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Mark this LPO as sent to the supplier before recording returns.
          </p>
        ) : returnableLines.length === 0 ? (
          <div className="mt-6 space-y-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p>No received stock is available to return yet.</p>
            <Link
              href={`/lpo/${lpoNo}/receive`}
              className="inline-block font-medium text-[#185FA5] hover:underline"
            >
              Receive stock first →
            </Link>
          </div>
        ) : (
          <form
            onSubmit={submit}
            className="mt-6 space-y-4 theme-panel rounded-xl border p-6 shadow-sm"
          >
            <Field label="Branch (stock location)">
              {canSelectBranch ? (
                <SearchableSelect
                  value={branchId}
                  onChange={(next) => setBranchId(next)}
                  required
                  placeholder="Select branch"
                  options={[
                    { value: "", label: "Select branch" },
                    ...branches.map((b) => ({ value: String(b.id), label: b.branch_name })),
                  ]}
                />
              ) : (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  {selectedBranchName}
                </p>
              )}
            </Field>

            <Field label="Product">
              <SearchableSelect
                value={form.product_code}
                onChange={(next) => {
                  const line = returnableLines.find((l) => l.product_code === next);
                  const { primary } = line ? lpoReceivedLocationMeta(line) : { primary: "store" };
                  setForm((p) => ({
                    ...p,
                    product_code: next,
                    quantity: line ? String(Math.min(1, Number(line.returnable_qty))) : "",
                    stock_location: primary,
                  }));
                }}
                required
                placeholder="Select product"
                options={[
                  { value: "", label: "Select product" },
                  ...returnableLines.map((line) => ({
                    value: line.product_code,
                    label: `${productDisplayName(line)} — max return ${line.max_return_qty ?? line.returnable_qty} ${line.package_name || "packs"}`,
                  })),
                ]}
              />
            </Field>

            <Field label="Quantity to return (packs)">
              <input
                type="number"
                min="0"
                step="any"
                className={inputClassName()}
                value={form.quantity}
                onChange={(e) => setForm((p) => ({ ...p, quantity: e.target.value }))}
                required
              />
              {selectedLine ? (
                <p className="mt-1 text-xs text-slate-500">
                  Max {selectedLine.max_return_qty ?? selectedLine.returnable_qty} on line
                  (received {selectedLine.received_qty}
                  {Number(selectedLine.returned_qty) > 0
                    ? `, returned ${selectedLine.returned_qty}`
                    : ""}
                  )
                  {stockDeductPreview != null ? (
                    <>
                      {" "}
                      · stock deduction: {stockDeductPreview} pack
                      {stockDeductPreview === 1 ? "" : "s"}
                    </>
                  ) : null}
                </p>
              ) : null}
            </Field>

            <Field label="Return from">
              {selectedLocationMeta?.locked ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
                  {formatStockLocationLabel(form.stock_location)}
                  <span className="mt-0.5 block text-xs font-normal text-slate-500">
                    Stock for this LPO line was received here
                  </span>
                </p>
              ) : (
                <SearchableSelect
                  value={form.stock_location}
                  onChange={(next) => setForm((p) => ({ ...p, stock_location: next }))}
                  options={locationOptions}
                />
              )}
            </Field>

            <Field label="Package type">
              <SearchableSelect
                value={form.package_type}
                onChange={(next) => setForm((p) => ({ ...p, package_type: next }))}
                options={[
                  { value: "full_package", label: "Full package" },
                  { value: "partial", label: "Partial package" },
                  { value: "pieces", label: "Pieces" },
                ]}
              />
            </Field>

            <Field label="Reason" required>
              <textarea
                className={`${inputClassName()} min-h-[88px]`}
                value={form.reason}
                onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
                placeholder="e.g. Damaged cartons, short expiry, wrong product"
                required
              />
            </Field>

            {formError ? (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>
            ) : null}

            <div className="flex gap-2 border-t border-slate-100 pt-4">
              <TabFormCancelButton href={backHref} />
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#185FA5] px-5 py-2 text-sm font-medium text-[#E6F1FB] hover:bg-[#144f8a] disabled:opacity-50"
              >
                {saving ? "Saving…" : "Record supplier return"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
