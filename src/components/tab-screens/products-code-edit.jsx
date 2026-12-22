"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiRequest, ApiError, deleteProductImage, importProductImageFromUrl, uploadProductImage } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useTabPaneActive } from "@/contexts/tab-pane-activity-context";
import { useTabFormDirty } from "@/hooks/use-tab-form-dirty";
import { tabEditTitle, useTabFormExit } from "@/hooks/use-tab-form-exit";
import { TabFormCancelButton } from "@/components/layout/tab-form-exit-button";
import { useTabWorkspace } from "@/contexts/tab-workspace-context";
import { defaultProductBranchId } from "@/lib/catalog-scope";
import { isVatEnabled, mergeSalesSettings } from "@/lib/sales-settings";
import { isProductShelfLocationEnabled } from "@/lib/distribution-settings";
import {
  buildProductBody,
  EMPTY_PRODUCT_FORM,
  loadRetailPackageForProduct,
  preferredVatIdForDisabledVat,
  ProductFormCard,
  ProductFormFields,
  ProductFormPageShell,
  productToForm,
  saveRetailPackageSetting,
  useProductFormResources,
  validateProductVatId,
  validateRetailPackage,
} from "@/components/products/product-form";
import { SubcategoryCreateModal } from "@/components/products/subcategory-create-modal";
import { productsCatalogHref } from "@/lib/products-list-state";
import { formDraftKey } from "@/stores/form-drafts";
import { isFormValuesEqual, useFormDraft } from "@/hooks/use-form-draft";
import { isHotelCatalogueContext, isStyleSizeCatalogue, productImagesEnabled } from "@/lib/catalog-mode";
import {
  isImportableImageUrl,
  resolveProductImageUrlForEditor,
} from "@/components/products/product-image-field";
import { productPhotoFileUrl } from "@/components/media/entity-photo-display";
import { SerializedStockReconciliation } from "@/components/inventory/serialized-stock-reconciliation";

export function ProductsCodeEditScreen() {
  const params = useParams();
  const { abortSignal } = useTabPaneActive();
  const { workspaceId } = useTabWorkspace();
  const { capabilities, user, isOrgWide, hasPermission, isOrgAdmin } = useAuth();
  const hotelCatalogue = isHotelCatalogueContext(capabilities, workspaceId);
  const serializedInventoryEnabled = Boolean(
    capabilities?.module_settings?.sales?.serialized_inventory_enabled,
  );
  const showProductImages = productImagesEnabled(capabilities, workspaceId);
  const salesSettings = mergeSalesSettings(capabilities?.module_settings);
  const vatEnabled = isVatEnabled(capabilities?.module_settings);
  const allowDiscounts = Boolean(salesSettings.allow_discounts);
  const intermediaryPriceEnabled = Boolean(salesSettings.sales_rep_stock_enabled);
  const includeShelfLocation = isProductShelfLocationEnabled(capabilities);
  const productCode = decodeURIComponent(params.code);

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
    loading: metaLoading,
    error: metaError,
    reload,
  } = useProductFormResources();

  const [form, setForm] = useState(EMPTY_PRODUCT_FORM);
  const [serverForm, setServerForm] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [imageSource, setImageSource] = useState("upload");
  const [imageUrlDraft, setImageUrlDraft] = useState("");
  const [hadStoredImage, setHadStoredImage] = useState(false);
  const [imageRemoved, setImageRemoved] = useState(false);
  const [subcategoryModalOpen, setSubcategoryModalOpen] = useState(false);
  const [productLoading, setProductLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [isDirty, setIsDirty] = useState(false);
  const productLoadedRef = useRef(false);

  useEffect(() => {
    void loadProductAttributes(form.branch_id);
  }, [form.branch_id, loadProductAttributes]);

  useTabFormDirty(isDirty);

  const isBaseline = useCallback(
    (value) => {
      if (!serverForm || !value) return true;
      return isFormValuesEqual(value, serverForm);
    },
    [serverForm],
  );

  const { clearDraft } = useFormDraft({
    draftKey: formDraftKey("product", productCode),
    value: form,
    setValue: setForm,
    enabled: !productLoading && serverForm != null,
    debounceMs: 800,
    isBaseline,
  });

  const loadProduct = useCallback(async () => {
    if (abortSignal?.aborted) return;
    setLoadError(null);
    setProductLoading(true);
    try {
      const branchId = isOrgWide() ? null : user?.branch_id;
      const [productRes, retailPackage] = await Promise.all([
        apiRequest(`/products/${encodeURIComponent(productCode)}`, {
          searchParams: branchId ? { branch_id: branchId } : {},
          signal: abortSignal ?? undefined,
        }),
        hotelCatalogue
          ? Promise.resolve(null)
          : loadRetailPackageForProduct(productCode).catch(() => null),
      ]);
      if (abortSignal?.aborted) return;
      const product = productRes.data ?? productRes;
      // UOM list may still be loading; productToForm tolerates a missing UOM.
      const next = productToForm({ ...product, is_active: !product.deleted_at }, retailPackage, null);
      if (hotelCatalogue) {
        next.sell_on_retail = false;
      }
      setServerForm(next);
      setForm(next);
      setImageFile(null);
      setImageRemoved(false);
      const hasImage = showProductImages && Boolean(product.image_path || product.image_url);
      // Only a public import source belongs in Image URL — never the local /image/file link.
      const currentUrl = showProductImages ? resolveProductImageUrlForEditor(product) : "";
      setHadStoredImage(hasImage);
      setImageUrlDraft(currentUrl);
      setImageSource(isImportableImageUrl(currentUrl) ? "url" : "upload");
      if (hasImage) {
        setImagePreview(productPhotoFileUrl(productCode));
      } else {
        setImagePreview(null);
      }
    } catch (e) {
      if (e?.name === "AbortError" || abortSignal?.aborted) return;
      setLoadError(e instanceof Error ? e.message : "Failed to load product");
    } finally {
      setProductLoading(false);
    }
  }, [abortSignal, productCode, isOrgWide, user?.branch_id, hotelCatalogue, showProductImages]);

  const { isActive } = useTabPaneActive();

  useEffect(() => {
    if (productLoading || metaLoading || !serverForm || serverForm.branch_id) return;
    const branchId = defaultProductBranchId(capabilities, user, branches, null);
    if (!branchId) return;
    setForm((current) => current.branch_id
      ? current
      : { ...current, catalog_scope: "branch", branch_id: branchId },
    );
    setServerForm((current) => current?.branch_id
      ? current
      : { ...current, catalog_scope: "branch", branch_id: branchId },
    );
  }, [branches, capabilities, metaLoading, productLoading, serverForm, user]);

  useEffect(() => {
    if (!isActive || productLoadedRef.current) return undefined;
    let cancelled = false;
    void (async () => {
      await loadProduct();
      if (!cancelled) productLoadedRef.current = true;
    })();
    return () => {
      cancelled = true;
    };
  }, [isActive, loadProduct]);

  useEffect(() => {
    return () => {
      if (imagePreview?.startsWith("blob:")) {
        URL.revokeObjectURL(imagePreview);
      }
    };
  }, [imagePreview]);

  // Only wait on the product record for draft hydration — reference dropdowns fill while form paints.
  const error = loadError || (!productLoading && metaError && !serverForm ? metaError : null);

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
    setImageRemoved(false);
    setImageSource("upload");
    setImageUrlDraft("");
    setImagePreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
    setImageFile(file || null);
  }, []);

  const onImageSourceChange = useCallback(
    (next) => {
      setIsDirty(true);
      setImageSource(next);
      if (next === "url") {
        setImageFile(null);
        // Keep showing the stored photo; seed the URL field with whatever is current.
        setImageUrlDraft((prev) => {
          const trimmed = String(prev ?? "").trim();
          if (trimmed) return trimmed;
          if (hadStoredImage && productCode) return productPhotoFileUrl(productCode);
          return "";
        });
      }
    },
    [hadStoredImage, productCode],
  );

  const onImageUrlChange = useCallback((value) => {
    setIsDirty(true);
    setImageRemoved(false);
    setImageSource("url");
    setImageFile(null);
    setImageUrlDraft(value);
  }, []);

  const onImageRemove = useCallback(() => {
    setIsDirty(true);
    setImageRemoved(true);
    setImageFile(null);
    setImageUrlDraft("");
    setImagePreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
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

  const displayName = useMemo(
    () => form.product_name || productCode,
    [form.product_name, productCode],
  );
  const editTabTitle = hotelCatalogue
    ? tabEditTitle("menu product", displayName)
    : tabEditTitle("Product", displayName);
  const { exitTo } = useTabFormExit(editTabTitle);
  const detailHref = `/products/${encodeURIComponent(productCode)}`;

  async function saveProduct(e) {
    e.preventDefault();
    if (productAttributesLoading || productAttributeLoadError) {
      setFormError(productAttributeLoadError || "Wait for branch product fields to finish loading.");
      return;
    }
    if (productLoading || metaLoading) return;
    if (!form.product_name.trim()) {
      setFormError("Product name is required.");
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
        includeShelfLocation,
        hotelCatalogue,
        intermediaryPriceEnabled,
        includeCostPrice:
          Boolean(isOrgAdmin) ||
          Boolean(user?.is_super_admin) ||
          hasPermission("catalogue.cost_price.view"),
      });
      await apiRequest(`/products/${encodeURIComponent(productCode)}`, {
        method: "PUT",
        body,
      });
      if (showProductImages && imageSource === "url" && isImportableImageUrl(imageUrlDraft)) {
        await importProductImageFromUrl(productCode, imageUrlDraft);
      } else if (showProductImages && imageFile) {
        await uploadProductImage(productCode, imageFile);
      } else if (showProductImages && imageRemoved && hadStoredImage) {
        await deleteProductImage(productCode);
      }
      await saveRetailPackageSetting(form, productCode, { hotelCatalogue });
      setIsDirty(false);
      clearDraft();
      exitTo(detailHref);
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "Failed to save product");
    } finally {
      setSaving(false);
    }
  }

  function handleCancel() {
    clearDraft();
  }

  return (
    <ProductFormPageShell
      backHref={detailHref}
      backLabel={hotelCatalogue ? "← Back to menu product" : "← Back to product"}
      title={hotelCatalogue ? "Edit menu product" : "Edit product"}
      subtitle={displayName}
    >
      {error ? (
        <div>
          <p className="text-sm text-red-600">{error}</p>
          <Link href={productsCatalogHref()} className="mt-3 inline-block text-sm text-[#185FA5] hover:underline">
            Back to products
          </Link>
        </div>
      ) : (
        <>
          {productLoading ? (
            <p className="mb-3 text-xs text-slate-500">Loading product…</p>
          ) : metaLoading ? (
            <p className="mb-3 text-xs text-slate-500">Loading dropdown options…</p>
          ) : null}
          {!productLoading && !hotelCatalogue && serializedInventoryEnabled && !form.track_imei ? (
            <SerializedStockReconciliation
              productCode={productCode}
              branches={branches}
              onEnabled={() => {
                setForm((current) => ({ ...current, track_imei: true }));
                setServerForm((current) => current ? { ...current, track_imei: true } : current);
                setIsDirty(false);
                clearDraft();
              }}
            />
          ) : null}
          <ProductFormCard
            onSubmit={saveProduct}
            actions={
              <>
                {formError ? (
                  <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>
                ) : null}
                <div className="mt-6 flex gap-2 border-t border-slate-200 pt-4">
                  <TabFormCancelButton href={detailHref} onClick={handleCancel} />
                  <button
                    type="submit"
                    disabled={saving || productLoading || metaLoading}
                    className="rounded-lg bg-[#185FA5] px-6 py-2 text-sm font-medium text-[#E6F1FB] hover:bg-[#144f8a] disabled:opacity-50"
                  >
                    {saving
                      ? "Saving…"
                      : productLoading || metaLoading
                        ? "Loading…"
                        : "Save changes"}
                  </button>
                </div>
              </>
            }
          >
            <ProductFormFields
              form={form}
              mode="edit"
              onChange={updateField}
              categories={categories}
              subCategories={subCategories}
              suppliers={suppliers}
              uoms={uoms}
              vats={vats}
              globalReorderLevel={globalReorderLevel}
              imagePreview={imagePreview}
              imageFileUrl={!imageFile && !imageRemoved && hadStoredImage && imageSource === "upload" ? productPhotoFileUrl(productCode) : null}
              imageSource={imageSource}
              imageUrl={imageUrlDraft}
              onImageSourceChange={onImageSourceChange}
              onImageSelect={onImageSelect}
              onImageUrlChange={onImageUrlChange}
              onImageRemove={onImageRemove}
              onOpenSubcategoryModal={openSubcategoryModal}
              allowDiscounts={allowDiscounts}
              branches={branches}
              serviceComponentProducts={serviceComponentProducts}
              serviceComponentError={serviceComponentError}
              productAttributeDefinitions={productAttributeDefinitions}
              productAttributeLoadError={productAttributeLoadError}
              onRetryProductAttributes={() => loadProductAttributes(form.branch_id)}
              refsLoading={productLoading || metaLoading}
            />
          </ProductFormCard>

          <SubcategoryCreateModal
            open={subcategoryModalOpen}
            categories={categories}
            onClose={() => setSubcategoryModalOpen(false)}
            onCreated={handleSubcategoryCreated}
          />
        </>
      )}
    </ProductFormPageShell>
  );
}
