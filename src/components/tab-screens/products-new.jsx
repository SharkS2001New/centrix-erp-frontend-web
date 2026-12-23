"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiRequest, ApiError, importProductImageFromUrl, uploadProductImage } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { isVatEnabled, mergeSalesSettings } from "@/lib/sales-settings";
import { isProductShelfLocationEnabled } from "@/lib/distribution-settings";
import {
  buildProductBody,
  EMPTY_PRODUCT_FORM,
  generateProductSku,
  ProductFormCard,
  ProductFormFields,
  ProductFormPageShell,
  saveRetailPackageSetting,
  useProductFormResources,
  preferredVatIdForDisabledVat,
  validateProductVatId,
  validateRetailPackage,
} from "@/components/products/product-form";
import { registerProductsOnKraDevice } from "@/lib/kra-product-registration";
import { isKraDeviceConfigured } from "@/lib/finance-settings";
import { notifyError, notifySuccess } from "@/lib/notify";
import { resolveOpeningStockBranchId } from "@/components/products/product-inventory-fields";
import { SubcategoryCreateModal } from "@/components/products/subcategory-create-modal";
import { useTabFormDirty } from "@/hooks/use-tab-form-dirty";
import { tabAddTitle, useTabFormExit } from "@/hooks/use-tab-form-exit";
import { TabFormCancelButton } from "@/components/layout/tab-form-exit-button";
import { useTabWorkspace } from "@/contexts/tab-workspace-context";
import { formDraftKey } from "@/stores/form-drafts";
import { isFormValuesEqual, useFormDraft } from "@/hooks/use-form-draft";
import {
  isHotelCatalogueContext,
  isStyleSizeCatalogue,
  productImagesEnabled,
} from "@/lib/catalog-mode";
import { defaultProductBranchId } from "@/lib/catalog-scope";
import { isReceiveBatchTrackingEnabled } from "@/lib/inventory-settings";
import { isImportableImageUrl } from "@/components/products/product-image-field";

export function ProductsNewScreen() {
  const { capabilities, organization, user, isOrgWide, hasPermission, isOrgAdmin } = useAuth();
  const { workspaceId } = useTabWorkspace();
  const hotelCatalogue = isHotelCatalogueContext(capabilities, workspaceId);
  const styleSizeCatalogue = isStyleSizeCatalogue(capabilities, organization);
  const showProductImages = productImagesEnabled(capabilities, workspaceId);
  const addTabTitle = hotelCatalogue ? tabAddTitle("menu product") : tabAddTitle("product");
  const { exitTo } = useTabFormExit(addTabTitle);
  const salesSettings = mergeSalesSettings(capabilities?.module_settings);
  const vatEnabled = isVatEnabled(capabilities?.module_settings);
  const allowDiscounts = Boolean(salesSettings.allow_discounts);
  const intermediaryPriceEnabled = Boolean(salesSettings.sales_rep_stock_enabled);
  const includeShelfLocation = isProductShelfLocationEnabled(capabilities);
  const {
    categories,
    subCategories,
    setSubCategories,
    suppliers,
    uoms,
    vats,
    branches,
    serviceComponentProducts,
    serviceComponentError,
    productAttributeDefinitions,
    productAttributeLoadError,
    productAttributesLoading,
    loadProductAttributes,
    globalReorderLevel,
    loading,
    error: loadError,
    reload,
  } = useProductFormResources();

  const [form, setForm] = useState(EMPTY_PRODUCT_FORM);
  const [imagePreview, setImagePreview] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [imageSource, setImageSource] = useState("upload");
  const [imageUrlDraft, setImageUrlDraft] = useState("");
  const [subcategoryModalOpen, setSubcategoryModalOpen] = useState(false);
  const [generatingSku, setGeneratingSku] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [isDirty, setIsDirty] = useState(false);

  useTabFormDirty(isDirty);

  const isBaseline = useCallback(
    (value) => isFormValuesEqual(value, EMPTY_PRODUCT_FORM, { ignoreKeys: ["unit_id"] }),
    [],
  );

  const { clearDraft } = useFormDraft({
    draftKey: formDraftKey("product", "new"),
    value: form,
    setValue: setForm,
    enabled: true,
    debounceMs: 800,
    isBaseline,
  });

  useEffect(() => {
    const defaultUnit =
      uoms.find((u) => Number(u.conversion_factor ?? 1) === 1)?.id ?? uoms[0]?.id;
    if (!defaultUnit) return;
    setForm((prev) => ({
      ...prev,
      unit_id: prev.unit_id || (defaultUnit ? String(defaultUnit) : ""),
    }));
  }, [uoms]);

  useEffect(() => {
    const branchId = defaultProductBranchId(capabilities, user, branches, null);
    if (!branchId) return;
    setForm((prev) => prev.branch_id
      ? prev
      : { ...prev, catalog_scope: "branch", branch_id: branchId },
    );
  }, [branches, capabilities, user]);

  useEffect(() => {
    void loadProductAttributes(form.branch_id);
  }, [form.branch_id, loadProductAttributes]);

  useEffect(() => {
    return () => {
      if (imagePreview?.startsWith("blob:")) {
        URL.revokeObjectURL(imagePreview);
      }
    };
  }, [imagePreview]);

  const updateField = useCallback((key, value) => {
    setIsDirty(true);
    setFormError(null);
    setForm((prev) => ({
      ...prev,
      [key]: value,
      ...(key === "branch_id" ? { extra_attributes: {} } : {}),
    }));
  }, []);

  const onImageSelect = useCallback((file) => {
    setIsDirty(true);
    setImageSource("upload");
    setImageUrlDraft("");
    setImagePreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
    setImageFile(file || null);
  }, []);

  const onImageSourceChange = useCallback((next) => {
    setIsDirty(true);
    setImageSource(next);
    if (next === "url") {
      setImageFile(null);
      setImagePreview((prev) => {
        if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
        return null;
      });
    }
  }, []);

  const onImageUrlChange = useCallback((value) => {
    setIsDirty(true);
    setImageSource("url");
    setImageFile(null);
    setImageUrlDraft(value);
  }, []);

  const onImageRemove = useCallback(() => {
    setIsDirty(true);
    setImageFile(null);
    setImageUrlDraft("");
    setImagePreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const onGenerateSku = useCallback(async () => {
    setGeneratingSku(true);
    setFormError(null);
    try {
      const code = await generateProductSku();
      if (code) {
        setIsDirty(true);
        setForm((prev) => ({ ...prev, product_code: code }));
      }
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "Could not generate SKU");
    } finally {
      setGeneratingSku(false);
    }
  }, []);

  const handleSubcategoryCreated = useCallback(
    (sub) => {
      setSubCategories((prev) => [...prev, sub]);
      reload();
      updateField("subcategory_id", String(sub.id));
    },
    [reload, setSubCategories, updateField],
  );

  const openSubcategoryModal = useCallback(() => setSubcategoryModalOpen(true), []);

  async function saveProduct(e) {
    e.preventDefault();
    if (productAttributesLoading || productAttributeLoadError) {
      setFormError(productAttributeLoadError || "Wait for branch product fields to finish loading.");
      return;
    }
    if (!form.product_name.trim()) {
      setFormError("Product name is required.");
      return;
    }
    if (!form.product_code.trim()) {
      setFormError("SKU / barcode is required — scan one or click Generate SKU.");
      return;
    }
    if (!form.subcategory_id) {
      setFormError("Select a sub-category.");
      return;
    }
    if (!form.unit_id) {
      setFormError("Select a unit of measure.");
      return;
    }
    const vatError = validateProductVatId(form, { vatEnabled });
    if (vatError) {
      setFormError(vatError);
      return;
    }
    let submissionForm = form;
    if (!vatEnabled && !form.vat_id) {
      const fallbackVatId = preferredVatIdForDisabledVat(vats);
      if (!fallbackVatId) {
        setFormError("No VAT rate available — create a 0% VAT rate on Centrix web first.");
        return;
      }
      submissionForm = { ...form, vat_id: String(fallbackVatId) };
    }
    const retailError = validateRetailPackage(form, { hotelCatalogue });
    if (retailError) {
      setFormError(retailError);
      return;
    }
    if (isOrgWide() && !form.branch_id) {
      setFormError("Select a branch for this product.");
      return;
    }
    if (showProductImages && imageSource === "url" && String(imageUrlDraft ?? "").trim()) {
      if (!isImportableImageUrl(imageUrlDraft)) {
        setFormError(
          "Paste a public image link (http/https). The app’s local /image/file URL cannot be used here.",
        );
        return;
      }
    }

    setSaving(true);
    setFormError(null);
    try {
      const uom = uoms.find((u) => String(u.id) === String(form.unit_id)) ?? null;
      const body = buildProductBody(submissionForm, uom, {
        allowDiscounts,
        openingStockBranchId: resolveOpeningStockBranchId(form, user),
        includeShelfLocation,
        hotelCatalogue,
        intermediaryPriceEnabled,
        includeCostPrice:
          Boolean(isOrgAdmin) ||
          Boolean(user?.is_super_admin) ||
          hasPermission("catalogue.cost_price.view"),
        batchTrackingEnabled: isReceiveBatchTrackingEnabled(capabilities),
      });
      const res = await apiRequest("/products", { method: "POST", body });
      const saved = res.data ?? res;
      const code = saved.product_code ?? form.product_code.trim();
      if (showProductImages && imageSource === "url" && isImportableImageUrl(imageUrlDraft)) {
        await importProductImageFromUrl(code, imageUrlDraft);
      } else if (showProductImages && imageFile) {
        await uploadProductImage(code, imageFile);
      }
      await saveRetailPackageSetting(form, code, { hotelCatalogue });
      if (isKraDeviceConfigured(capabilities?.module_settings, capabilities)) {
        try {
          await registerProductsOnKraDevice({
            productCodes: [code],
            moduleSettings: capabilities?.module_settings,
            capabilities,
          });
          notifySuccess(`Product saved and uploaded to the KRA device.`);
        } catch (kraErr) {
          notifyError(
            kraErr instanceof ApiError
              ? `Product saved, but KRA upload failed: ${kraErr.message}`
              : "Product saved, but KRA upload failed.",
          );
        }
      }
      setIsDirty(false);
      clearDraft();
      exitTo(`/products/${encodeURIComponent(code)}`);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to save product");
    } finally {
      setSaving(false);
    }
  }

  function handleCancel() {
    clearDraft();
  }

  return (
    <ProductFormPageShell
      backHref="/products"
      backLabel={hotelCatalogue ? "← Back to menu products" : "← Back to products"}
      title={hotelCatalogue ? "Add menu product" : "Add product"}
      subtitle={
        hotelCatalogue
          ? "Register a Hotel POS menu item with channels, pricing, and opening stock"
          : "Register a new product with pricing and opening stock"
      }
    >
      {loadError ? (
        <p className="mb-4 text-sm text-red-600">{loadError}</p>
      ) : null}
      {loading ? (
        <p className="mb-3 text-xs text-slate-500">Loading dropdown options…</p>
      ) : null}
      {!hotelCatalogue && styleSizeCatalogue ? (
        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          Size is optional on this form. Leave it blank for a product without sizes, or choose one size now.
          To create several sizes at once,{" "}
          <Link href="/products/styles/new" className="font-semibold underline">
            create a style &amp; sizes
          </Link>
          .
        </div>
      ) : null}
      <>
          <ProductFormCard
            onSubmit={saveProduct}
            actions={
              <>
                {formError ? (
                  <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>
                ) : null}
                <div className="mt-6 flex gap-2 border-t border-slate-200 pt-4">
                  <TabFormCancelButton href="/products" onClick={handleCancel} />
                  <button
                    type="submit"
                    disabled={saving || loading}
                    className="rounded-lg bg-[#185FA5] px-6 py-2 text-sm font-medium text-[#E6F1FB] hover:bg-[#144f8a] disabled:opacity-50"
                  >
                    {saving ? "Saving…" : loading ? "Loading…" : "Save product"}
                  </button>
                </div>
              </>
            }
          >
            <ProductFormFields
              form={form}
              mode="create"
              onChange={updateField}
              categories={categories}
              subCategories={subCategories}
              suppliers={suppliers}
              uoms={uoms}
              vats={vats}
              globalReorderLevel={globalReorderLevel}
              imagePreview={imagePreview}
              imageSource={imageSource}
              imageUrl={imageUrlDraft}
              onImageSourceChange={onImageSourceChange}
              onImageSelect={onImageSelect}
              onImageUrlChange={onImageUrlChange}
              onImageRemove={onImageRemove}
              onOpenSubcategoryModal={openSubcategoryModal}
              generatingSku={generatingSku}
              onGenerateSku={onGenerateSku}
              allowDiscounts={allowDiscounts}
              branches={branches}
              serviceComponentProducts={serviceComponentProducts}
              serviceComponentError={serviceComponentError}
              productAttributeDefinitions={productAttributeDefinitions}
              productAttributeLoadError={productAttributeLoadError}
              onRetryProductAttributes={() => loadProductAttributes(form.branch_id)}
              refsLoading={loading}
            />
          </ProductFormCard>

          <SubcategoryCreateModal
            open={subcategoryModalOpen}
            categories={categories}
            onClose={() => setSubcategoryModalOpen(false)}
            onCreated={handleSubcategoryCreated}
          />
      </>
    </ProductFormPageShell>
  );
}
