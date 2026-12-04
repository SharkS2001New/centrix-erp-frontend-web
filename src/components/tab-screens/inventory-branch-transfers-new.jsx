"use client";

import { notifyError } from "@/lib/notify";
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
    if (!multiBranch || !orgWide) {
      router.replace("/inventory/transfers");
    }
  }, [multiBranch, orgWide, router]);

  useEffect(() => {
    const defaultLocation = defaultStockLocation(capabilities, "store");
    if (!availableLocations.includes(fromLocation)) setFromLocation(defaultLocation);
    if (!availableLocations.includes(toLocation)) setToLocation(defaultLocation);
  }, [availableLocations, capabilities, fromLocation, toLocation]);

  useEffect(() => {
    if (!multiBranch || !orgWide) return;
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
    setPackageType(defaultUomMeasureLevel(product.uom));
    setQty("1");
  }, []);

  if (!multiBranch || !orgWide) {
    return (
      <InventoryPageShell title="Inter-branch transfer" subtitle="Redirecting…">
        <p className="text-sm text-slate-500">
          {!multiBranch
            ? "Inter-branch transfers require more than one branch."
            : "Inter-branch transfers require organization-wide branch access."}
        </p>
      </InventoryPageShell>
    );
  }

  async function submit(e) {
    e.preventDefault();
    if (!selected) {
      notifyError("Select a product to transfer.");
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
      const uom = selected.uom ?? uomById.get(selected.unit_id);
      await apiRequest("/inventory/branch-transfer", {
        method: "POST",
        body: {
          from_branch_id: Number(fromBranchId),
          to_branch_id: Number(toBranchId),
          product_code: selected.product_code,
          quantity: damageQtyToBase(qty, packageType, uom),
          from_location: fromLocation,
          to_location: toLocation,
          notes: notes.trim() || undefined,
        },
      });
      exitTo("/inventory/transactions?type=TRANSFER");
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Branch transfer failed");
    } finally {
      setSaving(false);
    }
  }

  const measureLabel = uomMeasureLabel(selected?.uom, packageType);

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
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <TabFormCancelButton href="/inventory/transfers" />
          <PrimaryButton type="submit" showIcon={false} disabled={saving || !selected}>
            {saving ? "Transferring…" : "Transfer between branches"}
          </PrimaryButton>
        </div>
      </form>
    </InventoryPageShell>
  );
}
