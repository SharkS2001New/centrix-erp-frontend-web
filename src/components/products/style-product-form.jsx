"use client";

import { useEffect, useMemo, useState } from "react";
import { useAppRouter } from "@/lib/use-app-router";
import { apiRequest, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Field, inputClassName } from "@/components/catalog/catalog-shared";
import { SearchableSelect } from "@/components/catalog/searchable-select";
import { CustomerFormPageShell } from "@/components/customers/customer-form";
import { StyleSizeFields } from "@/components/products/style-size-fields";
import {
  fetchBranchesCached,
  fetchProductStyleOptionsCached,
  fetchSubCategoriesCached,
  fetchSuppliersCached,
  fetchUomsCached,
  fetchVatsCached,
  invalidateProductStyleOptionsCache,
} from "@/lib/reference-data-cache";
import { useAuth } from "@/contexts/auth-context";
import { activeProductBranches } from "@/lib/catalog-scope";
import { isVatEnabled } from "@/lib/sales-settings";
import { preferredVatIdForDisabledVat } from "@/components/products/product-form";
import { availableStockLocations } from "@/lib/inventory-settings";
import { smallPackagingLabel } from "@/lib/uom-packaging";
import { previewStyleSizeSkuCode } from "@/lib/style-size-code";
import { parseOpeningStockQuantity } from "@/lib/style-size-validation";

const emptyForm = {
  product_name: "",
  style_code: "",
  sizes: [],
  unit_price: "",
  last_cost_price: "",
  subcategory_id: "",
  unit_id: "",
  vat_id: "",
  supplier_id: "",
  catalog_scope: "branch",
  branch_id: "",
  manage_stock: true,
  sell_on_retail: true,
};

export function StyleProductForm({ styleCode = null, addSizeOnly = false }) {
  const router = useAppRouter();
  const { user, capabilities, hasPermission, isOrgAdmin } = useAuth();
  const vatEnabled = isVatEnabled(capabilities?.module_settings);
  const canViewCostPrice =
    Boolean(isOrgAdmin) ||
    Boolean(user?.is_super_admin) ||
    hasPermission("catalogue.cost_price.view");
  const [form, setForm] = useState(emptyForm);
  const [refs, setRefs] = useState({ subcategories: [], uoms: [], vats: [], suppliers: [], branches: [] });
  const [sizeOptions, setSizeOptions] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(Boolean(styleCode));
  const [styleDetails, setStyleDetails] = useState(null);
  const [styleLoadError, setStyleLoadError] = useState(null);
  const [sizeLabel, setSizeLabel] = useState("");
  const [openingStock, setOpeningStock] = useState({
    shop_quantity: "",
    store_quantity: "",
    batch_no: "",
    expiry_date: "",
  });
  const isEdit = Boolean(styleCode);
  const activeBranches = useMemo(() => activeProductBranches(refs.branches), [refs.branches]);
  const inventorySettings = capabilities?.module_settings?.inventory ?? {};
  const batchTrackingEnabled = Boolean(inventorySettings.enable_receive_batch_tracking);
  const stockLocations = availableStockLocations(capabilities);
  const selectedUom = refs.uoms.find((row) => String(row.id) === String(form.unit_id));
  const styleSizes = styleDetails?.sizes ?? [];
  const existingSizeLabels = new Set(styleSizes.map((row) => String(row.size_label)));
  const availableSizeOptions = sizeOptions.filter((option) => !existingSizeLabels.has(String(option)));
  const sizeSkuPreview = previewStyleSizeSkuCode(styleCode, sizeLabel);
  const selectedBranchId = styleDetails?.branch_id ?? form.branch_id;
  const branchName =
    refs.branches.find((row) => String(row.id) === String(selectedBranchId))?.branch_name ??
    refs.branches.find((row) => String(row.id) === String(selectedBranchId))?.name ??
    "";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [subcategories, uoms, vats, suppliers, branches, optionData, styleRes] = await Promise.all([
          fetchSubCategoriesCached(),
          fetchUomsCached(),
          fetchVatsCached(),
          fetchSuppliersCached(),
          fetchBranchesCached(),
          fetchProductStyleOptionsCached(user?.organization_id).catch(() => ({})),
          styleCode
            ? apiRequest(`/product-styles/${encodeURIComponent(styleCode)}`)
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setRefs({
          subcategories: subcategories || [],
          uoms: uoms || [],
          vats: vats || [],
          suppliers: suppliers || [],
          branches: branches || [],
        });
        const orgSizes = Array.isArray(optionData?.sizes) ? optionData.sizes : [];
        const defaults = Array.isArray(optionData?.default_sizes) ? optionData.default_sizes : [];
        const normalizeSize = (s) => {
          if (s == null) return "";
          if (typeof s === "string" || typeof s === "number") return String(s).trim();
          if (typeof s === "object") return String(s.size_label ?? s.label ?? s.name ?? "").trim();
          return String(s).trim();
        };
        const normalizedOrg = orgSizes.map(normalizeSize).filter(Boolean);
        const normalizedDefaults = defaults.map(normalizeSize).filter(Boolean);
        setSizeOptions(normalizedOrg.length > 0 ? normalizedOrg : normalizedDefaults);
        if (styleCode) {
          const style = styleRes?.data;
          if (!cancelled && style) {
            setStyleDetails(style);
            setForm({
              product_name: style.product_name || "",
              style_code: style.style_code || "",
              sizes: (style.sizes || []).map((row) => String(row.size_label)),
              unit_price: style.unit_price ?? "",
              last_cost_price: style.last_cost_price ?? "",
              subcategory_id: style.subcategory_id ? String(style.subcategory_id) : "",
              unit_id: style.unit_id ? String(style.unit_id) : "",
              vat_id: style.vat_id ? String(style.vat_id) : "",
              supplier_id: style.supplier_id ? String(style.supplier_id) : "",
              catalog_scope: "branch",
              branch_id: style.branch_id
                ? String(style.branch_id)
                : String(activeProductBranches(branches || [])[0]?.id || ""),
              manage_stock: true,
              sell_on_retail: true,
            });
          } else if (!cancelled) {
            setStyleLoadError("The selected style could not be found.");
          }
        } else {
          const branchOptions = activeProductBranches(branches || []);
          setForm((current) => ({
            ...current,
            branch_id: current.branch_id || (branchOptions[0] ? String(branchOptions[0].id) : ""),
            vat_id: current.vat_id || (vats?.[0] ? String(vats[0].id) : ""),
            unit_id: current.unit_id || (uoms?.[0] ? String(uoms[0].id) : ""),
            subcategory_id: current.subcategory_id || (subcategories?.[0] ? String(subcategories[0].id) : ""),
          }));
        }
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof ApiError ? error.message : "Could not load style form.";
          setStyleLoadError(message);
          toast.error(message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [styleCode, user]);

  async function persistCustomSize(label) {
    const trimmed = String(label || "").trim();
    if (!trimmed) return;
    if (sizeOptions.includes(trimmed)) return;
    await apiRequest("/product-sizes", {
      method: "POST",
      body: { size_label: trimmed, is_active: true },
    });
    invalidateProductStyleOptionsCache(user?.organization_id);
    setSizeOptions((current) =>
      current.includes(trimmed) ? current : [...current, trimmed],
    );
  }

  const branchOptions = useMemo(
    () =>
      activeBranches.map((b) => ({
        value: String(b.id),
        label: b.branch_name || b.name || `Branch ${b.id}`,
      })),
    [activeBranches],
  );

  async function save(event) {
    event.preventDefault();
    if (addSizeOnly) {
      await saveAdditionalSize();
      return;
    }
    if (!form.product_name.trim()) {
      toast.error("Enter the product name.");
      return;
    }
    if (!form.sizes.length) {
      toast.error("Select at least one size.");
      return;
    }
    setSaving(true);
    try {
      let vatId = Number(form.vat_id);
      if (!vatEnabled) {
        vatId = preferredVatIdForDisabledVat(refs.vats) ?? vatId;
        if (!vatId) {
          toast.error("No VAT rate available — create a 0% VAT rate first.");
          setSaving(false);
          return;
        }
      } else if (!vatId) {
        toast.error("Select a VAT rate.");
        setSaving(false);
        return;
      }
      const body = {
        product_name: form.product_name.trim(),
        style_code: form.style_code.trim() || undefined,
        sizes: form.sizes,
        unit_price: Number(form.unit_price) || 0,
        ...(canViewCostPrice
          ? {
              last_cost_price:
                form.last_cost_price === "" ? null : Number(form.last_cost_price),
            }
          : {}),
        subcategory_id: Number(form.subcategory_id),
        unit_id: Number(form.unit_id),
        vat_id: vatId,
        supplier_id: form.supplier_id ? Number(form.supplier_id) : null,
        catalog_scope: form.catalog_scope,
        branch_id: form.catalog_scope === "branch" && form.branch_id ? Number(form.branch_id) : null,
        manage_stock: Boolean(form.manage_stock),
        sell_on_retail: Boolean(form.sell_on_retail),
      };
      const res = isEdit
        ? await apiRequest(`/product-styles/${encodeURIComponent(styleCode)}`, { method: "PUT", body })
        : await apiRequest("/product-styles", { method: "POST", body });
      toast.success(isEdit ? "Style updated." : "Style created.");
      const code = res?.data?.style_code || styleCode;
      router.push(code ? `/products?style=${encodeURIComponent(code)}` : "/products");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not save style.");
    } finally {
      setSaving(false);
    }
  }

  async function saveAdditionalSize() {
    const trimmedSize = sizeLabel.trim();
    if (!trimmedSize) {
      toast.error("Enter or select a size.");
      return;
    }
    if (trimmedSize.length > 40) {
      toast.error("Size must be at most 40 characters.");
      return;
    }
    if (existingSizeLabels.has(trimmedSize)) {
      toast.error("This size already exists for the selected style.");
      return;
    }
    if (!sizeSkuPreview) {
      toast.error("Enter a size containing at least one letter or number.");
      return;
    }
    const shopQuantity = parseOpeningStockQuantity(openingStock.shop_quantity);
    const storeQuantity = parseOpeningStockQuantity(openingStock.store_quantity);
    if (shopQuantity == null || storeQuantity == null) {
      toast.error("Enter valid non-negative opening stock quantities.");
      return;
    }
    const hasOpeningStock = shopQuantity > 0 || storeQuantity > 0;
    const branchId = Number(selectedBranchId);
    if (hasOpeningStock && (!Number.isInteger(branchId) || branchId <= 0)) {
      toast.error("Select a branch for the initial stock.");
      return;
    }
    if (
      hasOpeningStock &&
      batchTrackingEnabled &&
      styleDetails?.track_batch_expiry &&
      (!openingStock.batch_no.trim() || !openingStock.expiry_date)
    ) {
      toast.error("Enter a batch number and expiry date for the initial stock.");
      return;
    }

    setSaving(true);
    try {
      const body = {
        size_label: trimmedSize,
        ...(hasOpeningStock
          ? {
              opening_stock: {
                branch_id: branchId,
                shop_quantity: shopQuantity,
                store_quantity: storeQuantity,
                ...(batchTrackingEnabled && styleDetails?.track_batch_expiry
                  ? {
                      batch_no: openingStock.batch_no.trim(),
                      expiry_date: openingStock.expiry_date,
                    }
                  : {}),
              },
            }
          : {}),
      };
      await apiRequest(`/product-styles/${encodeURIComponent(styleCode)}/sizes`, {
        method: "POST",
        body,
      });
      invalidateProductStyleOptionsCache(user?.organization_id);
      toast.success(`Size ${trimmedSize} added to ${styleDetails?.product_name || "style"}.`);
      router.push(`/products?style=${encodeURIComponent(styleCode)}`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not add size.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="p-6 text-sm text-slate-500">Loading style…</p>;
  }
  if (addSizeOnly && !styleDetails) {
    return (
      <div className="space-y-3 p-6">
        <p className="text-sm text-red-700">{styleLoadError || "Could not load this style."}</p>
        <button
          type="button"
          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700"
          onClick={() => router.push("/products")}
        >
          Back to products
        </button>
      </div>
    );
  }

  return (
    <CustomerFormPageShell
      title={
        addSizeOnly
          ? `Add size to ${styleDetails?.product_name || "style"}`
          : isEdit
            ? "Edit style & sizes"
            : "Add style & sizes"
      }
      subtitle={
        addSizeOnly
          ? "The new size will use this product name and style code, with its own SKU and stock."
          : "One name and price for every size. Stock is tracked per size."
      }
      backHref="/products"
    >
      <form onSubmit={save} className="space-y-4">
        {addSizeOnly ? (
          <>
            <div className="theme-panel space-y-4 rounded-xl border p-6 shadow-sm md:p-8">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Product name">
                  <input className={inputClassName()} value={styleDetails?.product_name ?? ""} readOnly />
                </Field>
                <Field label="Style code">
                  <input className={inputClassName()} value={styleCode ?? ""} readOnly />
                </Field>
                <Field label="Size *">
                  <input
                    className={inputClassName()}
                    list="existing-style-size-options"
                    value={sizeLabel}
                    onChange={(event) => setSizeLabel(event.target.value)}
                    maxLength={40}
                    placeholder="Select or enter a size"
                    required
                  />
                  <datalist id="existing-style-size-options">
                    {availableSizeOptions.map((option) => (
                      <option key={option} value={option} />
                    ))}
                  </datalist>
                </Field>
                <Field label="Generated product code">
                  <input className={inputClassName()} value={sizeSkuPreview || "Enter a size to preview"} readOnly />
                  <p className="mt-1 text-xs text-slate-500">
                    Existing product codes remain unchanged. A suffix is added automatically if this code is already used.
                  </p>
                </Field>
                {styleDetails?.branch_id ? (
                  <Field label="Branch">
                    <input className={inputClassName()} value={branchName || `Branch ${styleDetails.branch_id}`} readOnly />
                  </Field>
                ) : activeBranches.length ? (
                  <Field label="Branch for initial stock">
                    <SearchableSelect
                      className={inputClassName()}
                      value={form.branch_id}
                      onChange={(value) => setForm((current) => ({ ...current, branch_id: value }))}
                      options={branchOptions}
                    />
                  </Field>
                ) : null}
              </div>
            </div>

            {styleDetails?.manage_stock !== false ? (
              <div className="theme-panel rounded-xl border p-6 shadow-sm md:p-8">
                <h2 className="text-sm font-semibold">Initial stock (optional)</h2>
                <p className="theme-subtext mt-1 text-xs">
                  Enter the opening quantity for this size in {smallPackagingLabel(selectedUom)}.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {stockLocations.includes("shop") ? (
                    <Field label={`Shop quantity (${smallPackagingLabel(selectedUom)})`}>
                      <input
                        className={inputClassName()}
                        type="number"
                        min="0"
                        step="any"
                        value={openingStock.shop_quantity}
                        onChange={(event) =>
                          setOpeningStock((current) => ({ ...current, shop_quantity: event.target.value }))
                        }
                      />
                    </Field>
                  ) : null}
                  {stockLocations.includes("store") ? (
                    <Field label={`Store quantity (${smallPackagingLabel(selectedUom)})`}>
                      <input
                        className={inputClassName()}
                        type="number"
                        min="0"
                        step="any"
                        value={openingStock.store_quantity}
                        onChange={(event) =>
                          setOpeningStock((current) => ({ ...current, store_quantity: event.target.value }))
                        }
                      />
                    </Field>
                  ) : null}
                  {batchTrackingEnabled && styleDetails?.track_batch_expiry ? (
                    <>
                      <Field label="Batch number *">
                        <input
                          className={inputClassName()}
                          value={openingStock.batch_no}
                          onChange={(event) =>
                            setOpeningStock((current) => ({ ...current, batch_no: event.target.value }))
                          }
                        />
                      </Field>
                      <Field label="Expiry date *">
                        <input
                          className={inputClassName()}
                          type="date"
                          value={openingStock.expiry_date}
                          onChange={(event) =>
                            setOpeningStock((current) => ({ ...current, expiry_date: event.target.value }))
                          }
                        />
                      </Field>
                    </>
                  ) : null}
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <>
        <div className="theme-panel rounded-xl border p-6 shadow-sm md:p-8">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Product name *">
              <input
                className={inputClassName()}
                value={form.product_name}
                onChange={(e) => setForm((c) => ({ ...c, product_name: e.target.value }))}
                required
              />
            </Field>
            <Field label="Selling price (KES) *">
              <input
                className={inputClassName()}
                type="number"
                min="0"
                step="0.01"
                value={form.unit_price}
                onChange={(e) => setForm((c) => ({ ...c, unit_price: e.target.value }))}
                required
              />
            </Field>
            {canViewCostPrice ? (
              <Field label="Cost price (KES)">
                <input
                  className={inputClassName()}
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.last_cost_price}
                  onChange={(e) => setForm((c) => ({ ...c, last_cost_price: e.target.value }))}
                />
              </Field>
            ) : null}
            <Field label="Subcategory *">
              <SearchableSelect
                className={inputClassName()}
                value={form.subcategory_id}
                onChange={(value) => setForm((c) => ({ ...c, subcategory_id: value }))}
                options={refs.subcategories.map((row) => ({
                  value: String(row.id),
                  label: row.subcategory_name || row.name || String(row.id),
                }))}
              />
            </Field>
            <Field label="Unit *">
              <SearchableSelect
                className={inputClassName()}
                value={form.unit_id}
                onChange={(value) => setForm((c) => ({ ...c, unit_id: value }))}
                options={refs.uoms.map((row) => ({
                  value: String(row.id),
                  label: row.uom_name || row.name || String(row.id),
                }))}
              />
            </Field>
            {vatEnabled ? (
              <Field label="VAT *">
                <SearchableSelect
                  className={inputClassName()}
                  value={form.vat_id}
                  onChange={(value) => setForm((c) => ({ ...c, vat_id: value }))}
                  options={refs.vats.map((row) => ({
                    value: String(row.id),
                    label: row.vat_name || row.name || String(row.id),
                  }))}
                />
              </Field>
            ) : null}
            <Field label="Supplier">
              <SearchableSelect
                className={inputClassName()}
                value={form.supplier_id}
                onChange={(value) => setForm((c) => ({ ...c, supplier_id: value }))}
                options={[
                  { value: "", label: "None" },
                  ...refs.suppliers.map((row) => ({
                    value: String(row.id),
                    label: row.supplier_name || row.name || String(row.id),
                  })),
                ]}
              />
            </Field>
            {form.catalog_scope === "branch" && branchOptions.length ? (
              <Field label="Branch">
                <SearchableSelect
                  className={inputClassName()}
                  value={form.branch_id}
                  disabled={isEdit}
                  onChange={(value) => setForm((c) => ({ ...c, branch_id: value }))}
                  options={branchOptions}
                />
              </Field>
            ) : null}
          </div>
        </div>

        <StyleSizeFields
          sizes={form.sizes}
          onChange={(sizes) => setForm((c) => ({ ...c, sizes }))}
          styleCode={form.style_code}
          onStyleCodeChange={isEdit ? undefined : (style_code) => setForm((c) => ({ ...c, style_code }))}
          sizeOptions={sizeOptions}
          onCustomSizeAdded={persistCustomSize}
        />
          </>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={saving || loading}
            className="rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {saving
              ? "Saving…"
              : addSizeOnly
                ? "Add size"
                : isEdit
                  ? "Save style"
                  : "Create style"}
          </button>
          <button
            type="button"
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            onClick={() => router.push("/products")}
          >
            Cancel
          </button>
        </div>
      </form>
    </CustomerFormPageShell>
  );
}
