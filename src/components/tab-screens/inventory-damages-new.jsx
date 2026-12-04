"use client";

import { notifyError, notifySuccess } from "@/lib/notify";
import { useEffect, useMemo, useRef, useState } from "react";
import { tabAddTitle, useTabFormExit } from "@/hooks/use-tab-form-exit";
import { TabFormCancelButton } from "@/components/layout/tab-form-exit-button";
import { apiRequest, ApiError } from "@/lib/api";
import { canDirectInventoryAction } from "@/lib/approval-permissions";
import { useAuth } from "@/contexts/auth-context";
import { useGlobalBranchId } from "@/hooks/use-global-branch-id";
import { fetchBranchesCached, fetchUomsCached } from "@/lib/reference-data-cache";
import { isDamageWriteOffApprovalEnabled } from "@/lib/sales-settings";
import { Field, PrimaryButton, SearchableSelect, inputClassName } from "@/components/catalog/catalog-shared";
import { lineFromEnrichedProduct } from "@/components/lpo/lpo-product-utils";
import {
  DamageMeasureSelect,
  defaultDamagePackageType,
} from "@/components/inventory/damage-measure-select";
import {
  InventoryProductLines,
  useInventoryCatalogMaps,
} from "@/components/inventory/inventory-product-lines";
import { InventoryPageShell } from "@/components/inventory/inventory-shared";
import { damageMeasureLabel, damageQtyToBase } from "@/lib/stock-uom";
import { availableStockLocations, defaultStockLocation } from "@/lib/inventory-settings";

function lineFromProduct(product, stockLocation = "shop") {
  const uom = product.uom;
  return {
    ...lineFromEnrichedProduct(product),
    quantity: "1",
    package_type: defaultDamagePackageType(uom),
    stock_location: stockLocation,
  };
}

export function InventoryDamagesNewScreen() {
  const { exitTo } = useTabFormExit(tabAddTitle("damage"));
  const { user, capabilities, hasPermission, isOrgAdmin } = useAuth();
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const defaultLocation = defaultStockLocation(capabilities, "shop");
  const locationOptions = availableLocations.map((location) => ({
    value: location,
    label: location === "shop" ? "Shop" : "Store",
  }));
  const globalBranchId = useGlobalBranchId();

  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState("");
  const [uoms, setUoms] = useState([]);
  const [lines, setLines] = useState([]);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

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
    fetchUomsCached(user?.organization_id)
      .then((rows) => setUoms(rows ?? []))
      .catch(() => setUoms([]));
  }, [user?.organization_id]);

  useEffect(() => {
    let cancelled = false;
    fetchBranchesCached(user?.organization_id)
      .then((rows) => {
        if (cancelled) return;
        const list = rows ?? [];
        setBranches(list);
        setBranchId(
          isOrgAdmin?.()
            ? globalBranchId || (list.length === 1 ? String(list[0].id) : "")
            : user?.branch_id != null
              ? String(user.branch_id)
              : list.length === 1
                ? String(list[0].id)
                : "",
        );
      })
      .catch(() => {
        if (!cancelled) setBranches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [globalBranchId, isOrgAdmin, user?.organization_id, user?.branch_id]);

  const { uomById } = useInventoryCatalogMaps(uoms);
  const canPickBranch = Boolean(isOrgAdmin?.());

  function addProduct(product) {
    const code = product.product_code;
    if (lines.some((l) => l.product_code === code)) return;
    setLines((prev) => [...prev, lineFromProduct(product, defaultLocation)]);
  }

  function addProducts(products) {
    const existing = new Set(lines.map((l) => l.product_code));
    const toAdd = products.filter((p) => !existing.has(p.product_code));
    if (!toAdd.length) return;
    setLines((prev) => [...prev, ...toAdd.map((product) => lineFromProduct(product, defaultLocation))]);
  }

  function updateLine(index, patch) {
    setLines((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function submit(e) {
    e.preventDefault();
    if (!branchId) {
      notifyError("Select a branch before recording damage.");
      return;
    }
    const toPost = lines.filter((line) => line.product_code && Number(line.quantity) > 0);
    if (toPost.length === 0) {
      notifyError("Add at least one product with a quantity.");
      return;
    }

    setSaving(true);
    const reasonText = [reason.trim(), notes.trim()].filter(Boolean).join(" — ");
    const useRequestFlow =
      isDamageWriteOffApprovalEnabled(capabilities?.module_settings) &&
      !canDirectInventoryAction({ hasPermission, capabilities });
    try {
      for (const line of toPost) {
        const uom = uomById.get(line.unit_id);
        const body = {
          product_code: line.product_code,
          branch_id: Number(branchId),
          quantity: damageQtyToBase(line.quantity, line.package_type, uom),
          package_type: line.package_type,
          uom_label: damageMeasureLabel(uom, line.package_type),
          stock_location: line.stock_location,
          reason: reasonText || null,
        };
        const res = await apiRequest(useRequestFlow ? "/damages/request" : "/damages", {
          method: "POST",
          body,
        });
        if (res?.pending_approval) {
          notifySuccess("Write-off submitted for manager approval.");
        }
      }
      if (!useRequestFlow) {
        notifySuccess("Damage recorded.");
      }
      exitTo("/inventory/damages");
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Failed to record damage");
    } finally {
      setSaving(false);
    }
  }

  return (
    <InventoryPageShell
      title="Record damage"
      subtitle="Write off damaged, expired, or lost stock"
      backHref="/inventory/damages"
      backLabel="Back to damages"
    >
      <form
        onSubmit={submit}
        className="space-y-5 theme-panel rounded-xl border p-6 shadow-sm"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {branches.length > 0 ? (
            <Field label="Branch">
              {canPickBranch && branches.length > 1 ? (
                <SearchableSelect
                  className={inputClassName()}
                  value={branchId}
                  onChange={(v) => {
                    setBranchId(v);
                    setLines([]);
                  }}
                  required
                  placeholder="Select branch…"
                  options={[
                    { value: "", label: "Select branch…" },
                    ...branches.map((b) => ({
                      value: String(b.id),
                      label: b.branch_name ?? b.name ?? b.branch_code ?? `Branch ${b.id}`,
                    })),
                  ]}
                />
              ) : (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  {branches.find((branch) => String(branch.id) === String(branchId))?.branch_name ??
                    (branchId ? `Branch #${branchId}` : "Assigned branch")}
                </p>
              )}
            </Field>
          ) : null}
          <Field label="Reason">
            <input
              className={inputClassName()}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Expired stock"
            />
          </Field>
          <Field label="Notes">
            <input
              className={inputClassName()}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional details"
            />
          </Field>
        </div>

        <InventoryProductLines
          lines={lines}
          onChange={setLines}
          uomById={uomById}
          branchId={branchId ? Number(branchId) : null}
          onAddProduct={addProduct}
          onAddProducts={addProducts}
          tableHeaders={[
            { key: "product", label: "Product" },
            { key: "measure", label: "Measured as" },
            { key: "qty", label: "Qty", align: "right" },
            { key: "loc", label: "Location" },
          ]}
          emptyMessage={
            branchId
              ? "Search and add products to record damage."
              : "Select a branch, then search and add products."
          }
          renderCells={(line, index) => {
            const uom = uomById.get(line.unit_id);
            return (
            <>
              <td className="px-3 py-2">
                <DamageMeasureSelect
                  uom={uom}
                  value={line.package_type}
                  onChange={(package_type) => updateLine(index, { package_type })}
                  onClick={(e) => e.stopPropagation()}
                />
              </td>
              <td className="px-3 py-2 text-right">
                <input
                  type="number"
                  min="0.001"
                  step="any"
                  className={`${inputClassName()} w-24 text-right`}
                  value={line.quantity}
                  onChange={(e) => updateLine(index, { quantity: e.target.value })}
                  onClick={(e) => e.stopPropagation()}
                />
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
        />

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <TabFormCancelButton href="/inventory/damages" />
          <PrimaryButton type="submit" showIcon={false} disabled={saving || !branchId}>
            {saving ? "Saving…" : "Save damages"}
          </PrimaryButton>
        </div>
      </form>
    </InventoryPageShell>
  );
}
