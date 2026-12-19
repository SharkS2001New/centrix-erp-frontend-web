"use client";

import { notifyError, notifySuccess } from "@/lib/notify";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { tabAddTitle, useTabFormExit } from "@/hooks/use-tab-form-exit";
import { TabFormCancelButton } from "@/components/layout/tab-form-exit-button";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { fetchBranchesCached, fetchUomsCached } from "@/lib/reference-data-cache";
import { isMultiBranchCatalog } from "@/lib/catalog-scope";
import { Field, PrimaryButton, SearchableSelect, inputClassName } from "@/components/catalog/catalog-shared";
import { LpoProductSearchPanel } from "@/components/lpo/lpo-product-search-panel";
import { formatPackagingLabel } from "@/components/lpo/lpo-product-utils";
import {
  UomMeasureSelect,
  defaultUomMeasureLevel,
  uomMeasureLabel,
} from "@/components/inventory/damage-measure-select";
import { InventoryPageShell } from "@/components/inventory/inventory-shared";
import { TRANSFER_FROM_OPTIONS } from "@/lib/inventory-transfer-routes";
import { availableStockLocations, defaultStockLocation } from "@/lib/inventory-settings";
import { damageQtyToBase } from "@/lib/stock-uom";

export function InventoryBranchTransfersNewScreen() {
  const router = useRouter();
  const { exitTo } = useTabFormExit(tabAddTitle("branch transfer"));
  const { user, capabilities, isOrgWide } = useAuth();
  const orgWide = isOrgWide();
  const multiBranch = isMultiBranchCatalog(capabilities);
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const locationOptions = useMemo(
    () => TRANSFER_FROM_OPTIONS.filter((option) => availableLocations.includes(option.value)),
    [availableLocations],
  );

  const [branches, setBranches] = useState([]);
  const [uoms, setUoms] = useState([]);
  const [selected, setSelected] = useState(null);
  const [lines, setLines] = useState([]);
  const [fromBranchId, setFromBranchId] = useState(() =>
    !orgWide && user?.branch_id != null ? String(user.branch_id) : "",
  );
  const [toBranchId, setToBranchId] = useState("");
  const [fromLocation, setFromLocation] = useState(() => defaultStockLocation(capabilities, "store"));
  const [toLocation, setToLocation] = useState(() => defaultStockLocation(capabilities, "store"));
  const [packageType, setPackageType] = useState("full");
  const [notes, setNotes] = useState("");
  const [qty, setQty] = useState("1");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!multiBranch) {
      router.replace("/inventory/transfers");
    }
  }, [multiBranch, router]);

  useEffect(() => {
    const defaultLocation = defaultStockLocation(capabilities, "store");
    if (!availableLocations.includes(fromLocation)) setFromLocation(defaultLocation);
    if (!availableLocations.includes(toLocation)) setToLocation(defaultLocation);
  }, [availableLocations, capabilities, fromLocation, toLocation]);

  useEffect(() => {
    if (!multiBranch) return;
    const orgId = user?.organization_id;
    Promise.all([
      fetchBranchesCached(orgId),
      fetchUomsCached(orgId),
    ])
      .then(([branchRows, uomRows]) => {
        const rows = branchRows ?? [];
        setBranches(rows);
        setUoms(uomRows ?? []);
        if (!orgWide && user?.branch_id != null) {
          setFromBranchId(String(user.branch_id));
        } else if (rows.length === 1) {
          setFromBranchId(String(rows[0].id));
        }
      })
      .catch(() => {
        setBranches([]);
        setUoms([]);
      });
  }, [multiBranch, orgWide, user?.branch_id, user?.organization_id]);

  const uomById = useMemo(() => new Map(uoms.map((u) => [u.id, u])), [uoms]);
  const toBranchOptions = useMemo(
    () => branches.filter((b) => String(b.id) !== fromBranchId),
    [branches, fromBranchId],
  );

  const handleSelectProduct = useCallback((product) => {
    setSelected(product);
    setPackageType(defaultUomMeasureLevel(product.uom ?? uomById.get(product.unit_id)));
    setQty("1");
  }, [uomById]);

  function addSelectedProduct() {
    if (!selected) {
      notifyError("Select a product to add.");
      return;
    }
    if (lines.length >= 100) {
      notifyError("A transfer can contain up to 100 products.");
      return;
    }
    if (lines.some((line) => line.product.product_code === selected.product_code)) {
      notifyError("This product is already in the transfer. Edit its quantity below.");
      return;
    }
    const quantity = Number(qty);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      notifyError("Enter a quantity greater than zero.");
      return;
    }

    setLines((current) => [...current, {
      product: selected,
      packageType,
      quantity: String(quantity),
    }]);
    setSelected(null);
    setQty("1");
  }

  if (!multiBranch) {
    return (
      <InventoryPageShell title="Inter-branch transfer" subtitle="Redirecting…">
        <p className="text-sm text-slate-500">
          Inter-branch transfers require more than one branch.
        </p>
      </InventoryPageShell>
    );
  }

  async function submit(e) {
    e.preventDefault();
    if (lines.length === 0) {
      notifyError("Add at least one product to transfer.");
      return;
    }
    if (lines.length > 100) {
      notifyError("A transfer can contain up to 100 products.");
      return;
    }
    if (!fromBranchId) {
      notifyError("Select the source branch.");
      return;
    }
    if (!toBranchId) {
      notifyError("Select a destination branch.");
      return;
    }

    setSaving(true);
    try {
      const response = await apiRequest("/inventory/branch-transfer/bulk", {
        method: "POST",
        body: {
          from_branch_id: Number(fromBranchId),
          to_branch_id: Number(toBranchId),
          items: lines.map((line) => {
            const lineUom = line.product.uom ?? uomById.get(line.product.unit_id);
            return {
              product_code: line.product.product_code,
              quantity: damageQtyToBase(line.quantity, line.packageType, lineUom),
            };
          }),
          from_location: fromLocation,
          to_location: toLocation,
          notes: notes.trim() || undefined,
        },
      });
      notifySuccess(response?.message ?? "Stock transfer submitted.");
      exitTo("/inventory/transactions?type=TRANSFER");
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Branch transfer failed");
    } finally {
      setSaving(false);
    }
  }

  const measureLabel = uomMeasureLabel(
    selected?.uom ?? uomById.get(selected?.unit_id),
    packageType,
  );

  return (
    <InventoryPageShell
      title="Inter-branch transfer"
      subtitle={
        availableLocations.length === 1
          ? `Move stock between branches using the ${availableLocations[0]} location`
          : "Move stock between branches (depot to depot, warehouse to branch shop, etc.)"
      }
      backHref="/inventory/transfers"
      backLabel="Back to branch transfers"
    >
      <form onSubmit={submit} className="space-y-5 theme-panel rounded-xl border p-6 shadow-sm">
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          <div className="min-h-[380px] min-w-0 lg:sticky lg:top-6 lg:self-start">
            <LpoProductSearchPanel
              uomById={uomById}
              branchId={fromBranchId}
              onSelect={handleSelectProduct}
              actionLabel="Select product"
              hint="Search and select the product to transfer."
              clearOnSelect
            />
          </div>
          <div className="space-y-4">
            {selected ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
                <p className="font-medium text-slate-900">{selected.product_name}</p>
                <p className="font-mono text-xs text-slate-500">{selected.product_code}</p>
                {selected.uom ? (
                  <p className="mt-1 text-xs text-slate-500">{formatPackagingLabel(selected.uom)}</p>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No product selected.</p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="From branch">
                <SearchableSelect
                  className={inputClassName()}
                  value={fromBranchId}
                  onChange={(value) => {
                    setFromBranchId(value);
                    setToBranchId("");
                    setSelected(null);
                    setLines([]);
                    setQty("1");
                  }}
                  required
                  disabled={!orgWide && Boolean(user?.branch_id)}
                  placeholder="Select source branch…"
                  options={branches.map((b) => ({
                    value: String(b.id),
                    label: b.branch_name ?? b.branch_code ?? String(b.id),
                  }))}
                />
              </Field>
              <Field label="To branch">
                <SearchableSelect
                  className={inputClassName()}
                  value={toBranchId}
                  onChange={setToBranchId}
                  required
                  placeholder="Select branch…"
                  options={[
                    { value: "", label: "Select branch…" },
                    ...toBranchOptions.map((b) => ({
                      value: String(b.id),
                      label: b.branch_name ?? b.branch_code ?? String(b.id),
                    })),
                  ]}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="From location">
                <SearchableSelect
                  className={inputClassName()}
                  value={fromLocation}
                  onChange={setFromLocation}
                  options={locationOptions}
                />
              </Field>
              <Field label="To location">
                <SearchableSelect
                  className={inputClassName()}
                  value={toLocation}
                  onChange={setToLocation}
                  options={locationOptions}
                />
              </Field>
            </div>

            <Field label="Notes">
              <input
                className={inputClassName()}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional reference or reason"
              />
            </Field>

            <Field label="Measured as">
              <UomMeasureSelect
                uom={selected?.uom ?? uomById.get(selected?.unit_id)}
                value={packageType}
                onChange={setPackageType}
                className={inputClassName()}
              />
            </Field>

            <Field label={`Quantity (${measureLabel})`}>
              <input
                type="number"
                min="0.001"
                step="any"
                className={inputClassName()}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
              />
            </Field>

            <PrimaryButton
              type="button"
              showIcon={false}
              disabled={!selected || saving}
              onClick={addSelectedProduct}
            >
              Add item to transfer
            </PrimaryButton>

            {lines.length > 0 ? (
              <section className="rounded-lg border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
                  <h3 className="text-sm font-medium text-slate-900">Items in this transfer</h3>
                  <span className="text-xs text-slate-500">{lines.length} / 100</span>
                </div>
                <ul className="max-h-64 divide-y divide-slate-200 overflow-y-auto px-3">
                  {lines.map((line) => {
                    const lineUom = line.product.uom ?? uomById.get(line.product.unit_id);
                    return (
                      <li key={line.product.product_code} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-900">{line.product.product_name}</p>
                          <p className="font-mono text-xs text-slate-500">{line.product.product_code}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="sr-only" htmlFor={`transfer-qty-${line.product.product_code}`}>
                            Quantity for {line.product.product_name}
                          </label>
                          <input
                            id={`transfer-qty-${line.product.product_code}`}
                            type="number"
                            min="0.001"
                            step="any"
                            required
                            className={`${inputClassName()} w-24`}
                            value={line.quantity}
                            onChange={(event) => {
                              const quantity = event.target.value;
                              setLines((current) => current.map((item) =>
                                item.product.product_code === line.product.product_code
                                  ? { ...item, quantity }
                                  : item,
                              ));
                            }}
                          />
                          <span className="whitespace-nowrap text-xs text-slate-600">
                            {uomMeasureLabel(lineUom, line.packageType)}
                          </span>
                          <button
                            type="button"
                            className="text-sm font-medium text-red-600 hover:underline"
                            aria-label={`Remove ${line.product.product_name}`}
                            onClick={() => setLines((current) =>
                              current.filter((item) => item.product.product_code !== line.product.product_code),
                            )}
                          >
                            Remove
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <TabFormCancelButton href="/inventory/transfers" />
          <PrimaryButton type="submit" showIcon={false} disabled={saving || lines.length === 0}>
            {saving
              ? "Transferring…"
              : lines.length > 1
                ? `Transfer ${lines.length} items`
                : "Transfer between branches"}
          </PrimaryButton>
        </div>
      </form>
    </InventoryPageShell>
  );
}
