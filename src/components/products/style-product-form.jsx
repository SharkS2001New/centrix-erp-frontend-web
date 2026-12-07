"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAppRouter } from "@/lib/use-app-router";
import { apiRequest, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { rowIdInOrganization, rowsForActiveOrganization } from "@/lib/admin";
import { Field, inputClassName } from "@/components/catalog/catalog-shared";
import { SearchableSelect } from "@/components/catalog/searchable-select";
import { CustomerFormPageShell } from "@/components/customers/customer-form";
import { sizeLabelsFromStyleOptions, StyleSizeFields } from "@/components/products/style-size-fields";
import {
  fetchBranchesCached,
  fetchSubCategoriesCached,
  fetchSuppliersCached,
  fetchUomsCached,
  fetchVatsCached,
} from "@/lib/reference-data-cache";
import { useAuth } from "@/contexts/auth-context";
import { activeProductBranches, canSelectProductCatalogScope } from "@/lib/catalog-scope";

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

const emptyRefs = { subcategories: [], uoms: [], vats: [], suppliers: [], branches: [] };

export function StyleProductForm({ styleCode = null }) {
  const router = useAppRouter();
  const { user, organization, isOrgAdmin } = useAuth();
  const orgId = organization?.id ?? user?.organization_id ?? null;
  const seenOrgRef = useRef(orgId);
  const [form, setForm] = useState(emptyForm);
  const [refs, setRefs] = useState(emptyRefs);
  const [sizeOptions, setSizeOptions] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(Boolean(styleCode));
  const isEdit = Boolean(styleCode);
  const activeBranches = useMemo(() => activeProductBranches(refs.branches), [refs.branches]);
  const showBranchSelection = canSelectProductCatalogScope(Boolean(isOrgAdmin?.()), activeBranches);

  useEffect(() => {
    const orgChanged = seenOrgRef.current !== orgId;
    seenOrgRef.current = orgId;
    if (orgChanged) {
      setForm({ ...emptyForm });
      setSizeOptions([]);
      setRefs({ ...emptyRefs });
    }
    if (!orgId) {
      setSizeOptions([]);
      setRefs({ ...emptyRefs });
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    (async () => {
      try {
        const [subcategories, uoms, vats, suppliers, branches, optionsRes] = await Promise.all([
          fetchSubCategoriesCached(orgId),
          fetchUomsCached(orgId),
          fetchVatsCached(orgId),
          fetchSuppliersCached(orgId),
          fetchBranchesCached(orgId),
          apiRequest("/product-styles/options").catch(() => null),
        ]);
        if (cancelled) return;
        const scoped = (rows) => rowsForActiveOrganization(rows || [], orgId);
        const scopedBranches = scoped(branches);
        const scopedSubcategories = scoped(subcategories);
        const scopedUoms = scoped(uoms);
        const scopedVats = scoped(vats);
        const scopedSuppliers = scoped(suppliers);
        setRefs({
          subcategories: scopedSubcategories,
          uoms: scopedUoms,
          vats: scopedVats,
          suppliers: scopedSuppliers,
          branches: scopedBranches,
        });
        const optionData = optionsRes?.data ?? optionsRes ?? {};
        setSizeOptions(sizeLabelsFromStyleOptions(optionData, orgId));
        if (styleCode) {
          const res = await apiRequest(`/product-styles/${encodeURIComponent(styleCode)}`);
          const style = res?.data;
          if (cancelled) return;
          if (
            style?.organization_id != null &&
            style.organization_id !== "" &&
            String(style.organization_id) !== String(orgId)
          ) {
            toast.error("That style is not in this organisation.");
            return;
          }
          if (style) {
            const branchAllowed = rowIdInOrganization(scopedBranches, style.branch_id, orgId);
            setForm({
              product_name: style.product_name || "",
              style_code: style.style_code || "",
              sizes: (style.sizes || [])
                .map((row) => {
                  if (typeof row === "string" || typeof row === "number") return String(row).trim();
                  return String(row?.size_label ?? "").trim();
                })
                .filter(Boolean),
              unit_price: style.unit_price ?? "",
              last_cost_price: style.last_cost_price ?? "",
              subcategory_id: rowIdInOrganization(scopedSubcategories, style.subcategory_id, orgId)
                ? String(style.subcategory_id)
                : "",
              unit_id: rowIdInOrganization(scopedUoms, style.unit_id, orgId) ? String(style.unit_id) : "",
              vat_id: rowIdInOrganization(scopedVats, style.vat_id, orgId) ? String(style.vat_id) : "",
              supplier_id: rowIdInOrganization(scopedSuppliers, style.supplier_id, orgId)
                ? String(style.supplier_id)
                : "",
              catalog_scope: style.branch_id && branchAllowed ? "branch" : "organization",
              branch_id: branchAllowed ? String(style.branch_id) : "",
              manage_stock: true,
              sell_on_retail: true,
            });
          }
        } else {
          const branchOptions = activeProductBranches(scopedBranches);
          setForm((current) => ({
            ...current,
            branch_id: rowIdInOrganization(branchOptions, current.branch_id, orgId)
              ? current.branch_id
              : branchOptions[0]
                ? String(branchOptions[0].id)
                : "",
            vat_id: rowIdInOrganization(scopedVats, current.vat_id, orgId)
              ? current.vat_id
              : scopedVats[0]
                ? String(scopedVats[0].id)
                : "",
            unit_id: rowIdInOrganization(scopedUoms, current.unit_id, orgId)
              ? current.unit_id
              : scopedUoms[0]
                ? String(scopedUoms[0].id)
                : "",
            subcategory_id: rowIdInOrganization(scopedSubcategories, current.subcategory_id, orgId)
              ? current.subcategory_id
              : scopedSubcategories[0]
                ? String(scopedSubcategories[0].id)
                : "",
          }));
        }
      } catch (error) {
        if (!cancelled) {
          toast.error(error instanceof ApiError ? error.message : "Could not load style form.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [styleCode, orgId]);

  async function persistCustomSize(label) {
    const trimmed = String(label || "").trim();
    if (!trimmed || !orgId) return;
    if (sizeOptions.includes(trimmed)) return;
    try {
      await apiRequest("/product-sizes", {
        method: "POST",
        body: { size_label: trimmed, is_active: true },
      });
      setSizeOptions((current) =>
        current.includes(trimmed) ? current : [...current, trimmed],
      );
    } catch {
      // Best-effort sync into the master list; local chip already selected.
    }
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
    if (!form.product_name.trim()) {
      toast.error("Enter the product name.");
      return;
    }
    if (!form.sizes.length) {
      toast.error("Select at least one size.");
      return;
    }
    if (!orgId) {
      toast.error("Organisation context is missing.");
      return;
    }
    if (!rowIdInOrganization(refs.subcategories, form.subcategory_id, orgId)) {
      toast.error("Choose a category in this organisation.");
      return;
    }
    if (!rowIdInOrganization(refs.uoms, form.unit_id, orgId)) {
      toast.error("Choose a unit in this organisation.");
      return;
    }
    if (!rowIdInOrganization(refs.vats, form.vat_id, orgId)) {
      toast.error("Choose a VAT rate in this organisation.");
      return;
    }
    if (form.supplier_id && !rowIdInOrganization(refs.suppliers, form.supplier_id, orgId)) {
      toast.error("Choose a supplier in this organisation.");
      return;
    }
    const branchAllowed =
      form.catalog_scope === "branch" && rowIdInOrganization(activeBranches, form.branch_id, orgId);
    if (form.catalog_scope === "branch" && !branchAllowed) {
      toast.error("Choose a branch in this organisation.");
      return;
    }
    setSaving(true);
    try {
      const body = {
        product_name: form.product_name.trim(),
        style_code: form.style_code.trim() || undefined,
        sizes: form.sizes,
        unit_price: Number(form.unit_price) || 0,
        last_cost_price: form.last_cost_price === "" ? null : Number(form.last_cost_price),
        subcategory_id: Number(form.subcategory_id),
        unit_id: Number(form.unit_id),
        vat_id: Number(form.vat_id),
        supplier_id: form.supplier_id ? Number(form.supplier_id) : null,
        catalog_scope: form.catalog_scope,
        branch_id: branchAllowed ? Number(form.branch_id) : null,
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

  if (loading) {
    return <p className="p-6 text-sm text-slate-500">Loading style…</p>;
  }

  return (
    <CustomerFormPageShell
      title={isEdit ? "Edit style & sizes" : "Add style & sizes"}
      subtitle="One name and price for every size. Stock is tracked per size."
      backHref="/products"
    >
      <form onSubmit={save} className="space-y-4">
        <div className="theme-panel rounded-xl border p-6 shadow-sm md:p-8">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Product name *">
              <input
                className={inputClassName}
                value={form.product_name}
                onChange={(e) => setForm((c) => ({ ...c, product_name: e.target.value }))}
                required
              />
            </Field>
            <Field label="Selling price (KES) *">
              <input
                className={inputClassName}
                type="number"
                min="0"
                step="0.01"
                value={form.unit_price}
                onChange={(e) => setForm((c) => ({ ...c, unit_price: e.target.value }))}
                required
              />
            </Field>
            <Field label="Cost price (KES)">
              <input
                className={inputClassName}
                type="number"
                min="0"
                step="0.01"
                value={form.last_cost_price}
                onChange={(e) => setForm((c) => ({ ...c, last_cost_price: e.target.value }))}
              />
            </Field>
            <Field label="Subcategory *">
              <SearchableSelect
                className={inputClassName}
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
                className={inputClassName}
                value={form.unit_id}
                onChange={(value) => setForm((c) => ({ ...c, unit_id: value }))}
                options={refs.uoms.map((row) => ({
                  value: String(row.id),
                  label: row.uom_name || row.name || String(row.id),
                }))}
              />
            </Field>
            <Field label="VAT *">
              <SearchableSelect
                className={inputClassName}
                value={form.vat_id}
                onChange={(value) => setForm((c) => ({ ...c, vat_id: value }))}
                options={refs.vats.map((row) => ({
                  value: String(row.id),
                  label: row.vat_name || row.name || String(row.id),
                }))}
              />
            </Field>
            <Field label="Supplier">
              <SearchableSelect
                className={inputClassName}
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
            {showBranchSelection ? (
              <Field label="Catalogue scope">
                <SearchableSelect
                  className={inputClassName}
                  value={form.catalog_scope}
                  onChange={(value) => setForm((c) => ({ ...c, catalog_scope: value }))}
                  options={[
                    { value: "organization", label: "Organization" },
                    { value: "branch", label: "Branch" },
                  ]}
                />
              </Field>
            ) : null}
            {form.catalog_scope === "branch" && branchOptions.length ? (
              <Field label="Branch">
                <SearchableSelect
                  className={inputClassName}
                  value={form.branch_id}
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

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {saving ? "Saving…" : isEdit ? "Save style" : "Create style"}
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
