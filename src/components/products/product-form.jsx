"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { isProductCodeInCatalogCached } from "@/lib/catalog-cache";
import { getStoredOrganization } from "@/lib/auth-storage";
import { Field, inputClassName, parseDecimalInput } from "@/components/catalog/catalog-shared";
import { SearchableSelect } from "@/components/catalog/searchable-select";
import { PosSearchableSelect } from "@/components/sales/pos-searchable-select";
import { RetailPricingTiersEditor, defaultRetailPricingTier } from "@/components/catalog/retail-pricing-tiers";
import {
  coercePricingTiersInput,
  fullPackageLabel,
  normalizePricingTiers,
  pricingTiersToApi,
  smallPackagingLabel,
  uomHasFullPack,
  uomHasMiddlePack,
} from "@/lib/uom-packaging";
import { baseToDisplayQty, uomForAmountStock } from "@/lib/stock-uom";
import {
  ProductInventoryFields,
  reorderBaseFromForm,
  resolveOpeningStockBranchId,
  stockBaseFromForm,
  stockHierarchyToForm,
} from "@/components/products/product-inventory-fields";
import { ProductImageField } from "@/components/products/product-image-field";
import { OptionalSingleSizeFields } from "@/components/products/style-size-fields";
import {
  parseImeiRows,
  parseReconciliationImeiRows,
} from "@/lib/serialized-imei-import";
import { SerializedImeiInput } from "@/components/inventory/serialized-imei-input";
import {
  CustomerFormCard,
  CustomerFormPageShell,
} from "@/components/customers/customer-form";
import { useAuth } from "@/contexts/auth-context";
import { isServiceSalesEnabled, mergeSalesSettings } from "@/lib/sales-settings";
import { useTabWorkspace } from "@/contexts/tab-workspace-context";
import { isProductShelfLocationEnabled } from "@/lib/distribution-settings";
import { isLoadTonnageEnabled } from "@/lib/loading-sheet-print-settings";
import { P } from "@/lib/permission-codes";
import { availableStockLocations, isReceiveBatchTrackingEnabled } from "@/lib/inventory-settings";
import {
  activeProductBranches,
  canSelectProductCatalogScope,
} from "@/lib/catalog-scope";
import { isHotelCatalogueContext, isStyleSizeCatalogue, productImagesEnabled } from "@/lib/catalog-mode";
import {
  fetchBranchesCached,
  fetchCategoriesCached,
  fetchSubCategoriesCached,
  fetchSuppliersCached,
  fetchUomsCached,
  fetchProductStyleOptionsCached,
  fetchVatsCached,
  invalidateProductStyleOptionsCache,
} from "@/lib/reference-data-cache";
import { useTabAwareInitialLoad, useTabPaneActive } from "@/contexts/tab-pane-activity-context";

export const EMPTY_PRODUCT_FORM = {
  product_code: "",
  product_name: "",
  size_label: "",
  style_code: "",
  subcategory_id: "",
  supplier_id: "",
  unit_id: "",
  last_cost_price: "",
  unit_price: "",
  intermediary_wholesale_price: "",
  discount_type: "percentage",
  discount_percentage: "",
  discount_value: "",
  product_weight: "",
  shop_stock_full: "0",
  shop_stock_middle: "0",
  shop_stock_small: "0",
  store_stock_full: "0",
  store_stock_middle: "0",
  store_stock_small: "0",
  reorder_packs: "",
  shelf_location: "",
  sell_on_retail: false,
  sell_retail_packages_only: false,
  sell_by_amount: false,
  sell_by_amount_quantity: "",
  sell_by_amount_price: "",
  is_service: false,
  uses_expenses: false,
  service_components: [],
  service_casual_rates: [],
  extra_attributes: {},
  manage_stock: false,
  track_imei: false,
  track_batch_expiry: true,
  opening_shop_imeis: "",
  opening_store_imeis: "",
  opening_batch_no: "",
  opening_expiry_date: "",
  sell_on_bar: true,
  sell_on_hotel: true,
  retail_package_id: "",
  retail_pricing_tiers: [defaultRetailPricingTier(null)],
  vat_id: "",
  catalog_scope: "branch",
  branch_id: "",
  is_active: true,
};

export function productRetailControlVisibility({
  retailPricingEnabled,
  retailPackageSellingEnabled,
  sellOnRetail,
  sellByAmount,
}) {
  const showRetailCard = Boolean(retailPricingEnabled || retailPackageSellingEnabled);

  return {
    showRetailCard,
    showPackageOnlyOption:
      showRetailCard &&
      Boolean(retailPackageSellingEnabled) &&
      Boolean(sellOnRetail) &&
      !Boolean(sellByAmount),
  };
}

export { parseImeiRows, parseReconciliationImeiRows };

export function serializedOpeningStockFields(imeis, location, uom) {
  const prefix = location === "shop" ? "shop" : "store";
  const counts = stockHierarchyToForm(parseImeiRows(imeis).length, uom);
  return {
    [`${prefix}_stock_full`]: counts.full,
    [`${prefix}_stock_middle`]: counts.middle,
    [`${prefix}_stock_small`]: counts.small,
  };
}

export function formatUomOption(uom) {
  const measure = uom.measure_name?.trim();
  const pack = uom.full_name || uom.uom_type || `Unit ${uom.id}`;
  const factor = uom.conversion_factor != null ? Number(uom.conversion_factor) : 1;
  const small = uom.small_packaging_label || uom.uom_type || "units";
  const prefix = measure ? `${measure}: ` : "";
  if (factor > 1) {
    return `${prefix}${pack} (1 = ${factor} ${small})`;
  }
  return `${prefix}${small}`;
}

export function availableProductUoms(
  uoms,
  { retailPricingEnabled, hotelCatalogue } = {},
) {
  if (retailPricingEnabled || hotelCatalogue) return uoms;
  return uoms;
}

export function subcategoryLabel(sub, categoryById) {
  const cat = categoryById.get(sub.category_id);
  const catName = cat?.category_name ?? "Uncategorised";
  return `${sub.subcategory_name} (${catName})`;
}

export function retailPackageToFormFields(row) {
  if (!row) {
    return {
      retail_package_id: "",
      sell_retail_packages_only: false,
      retail_pricing_tiers: [defaultRetailPricingTier(null)],
    };
  }

  const tiers = coercePricingTiersInput(row.pricing_tiers).length
    ? normalizePricingTiers(row.pricing_tiers)
    : normalizePricingTiers([
        {
          min_qty: row.max_qty_measure ?? 1,
          max_qty: row.max_qty_measure,
          measure_level: "small",
          markup_price: row.markup_price ?? 0,
        },
      ]);

  return {
    retail_package_id: row.id != null ? String(row.id) : "",
    sell_retail_packages_only:
      row.sell_retail_packages_only === true ||
      row.sell_retail_packages_only === 1 ||
      row.sell_retail_packages_only === "1",
    retail_pricing_tiers: tiers.length
      ? tiers.map((t) => ({
          ...t,
          measure_level: t.measure_level || "small",
        }))
      : [defaultRetailPricingTier(null)],
  };
}

export function productToForm(product, retailPackage = null, uom = null) {
  const discountType = product.discount_type === "fixed" ? "fixed" : "percentage";
  const sellByAmount = product.sell_by_amount === 1 || product.sell_by_amount === true;
  const stockUom = sellByAmount ? uomForAmountStock(uom) : uom;
  const shopStock = stockHierarchyToForm(product.stock_in_shop ?? 0, stockUom);
  const storeStock = stockHierarchyToForm(product.stock_in_store ?? 0, stockUom);
  const factor = Number(uom?.conversion_factor ?? 1);
  const rp = Number(product.reorder_point ?? 0);
  const reorderPacks =
    rp > 0
      ? sellByAmount
        ? String(rp)
        : factor > 1
          ? String(baseToDisplayQty(rp, factor))
          : String(rp)
      : "";

  return {
    product_name: product.product_name ?? "",
    product_code: product.product_code ?? "",
    size_label: product.size_label ?? "",
    style_code: product.style_code ?? "",
    subcategory_id: product.subcategory_id ? String(product.subcategory_id) : "",
    supplier_id: product.supplier_id ? String(product.supplier_id) : "",
    unit_id: product.unit_id ? String(product.unit_id) : "",
    last_cost_price:
      product.last_cost_price != null ? String(product.last_cost_price) : "",
    unit_price: product.unit_price != null ? String(product.unit_price) : "",
    intermediary_wholesale_price:
      product.intermediary_wholesale_price != null
        ? String(product.intermediary_wholesale_price)
        : "",
    discount_type: discountType,
    discount_percentage:
      product.discount_percentage != null ? String(product.discount_percentage) : "",
    discount_value: product.discount_value != null ? String(product.discount_value) : "",
    product_weight:
      product.product_weight != null ? String(product.product_weight) : "",
    shop_stock_full: shopStock.full,
    shop_stock_middle: shopStock.middle,
    shop_stock_small: shopStock.small,
    store_stock_full: storeStock.full,
    store_stock_middle: storeStock.middle,
    store_stock_small: storeStock.small,
    reorder_packs: reorderPacks,
    shelf_location: product.shelf_location ?? "",
    sell_on_retail: product.sell_on_retail === 1 || product.sell_on_retail === true,
    sell_by_amount: sellByAmount,
    sell_by_amount_quantity:
      product.sell_by_amount_quantity != null ? String(product.sell_by_amount_quantity) : "",
    sell_by_amount_price:
      product.sell_by_amount_price != null ? String(product.sell_by_amount_price) : "",
    is_service: product.is_service === true || product.is_service === 1,
    uses_expenses:
      product.uses_expenses == null
        ? product.is_service === true || product.is_service === 1
        : product.uses_expenses === true ||
          product.uses_expenses === 1 ||
          product.uses_expenses === "1",
    service_components: Array.isArray(product.service_components)
      ? product.service_components.map((component) => ({
          product_code: String(component.product_code ?? ""),
          quantity: component.quantity != null ? String(component.quantity) : "1",
        }))
      : [],
    service_casual_rates: Array.isArray(product.service_casual_rates)
      ? product.service_casual_rates.map((rate) => ({
          level_id: Number(rate.level_id),
          amount: rate.amount != null ? String(rate.amount) : "",
        }))
      : [],
    extra_attributes:
      product.extra_attributes && typeof product.extra_attributes === "object" && !Array.isArray(product.extra_attributes)
        ? { ...product.extra_attributes }
        : {},
    track_imei: product.track_imei === true || product.track_imei === 1,
    track_batch_expiry:
      product.track_batch_expiry !== false &&
      product.track_batch_expiry !== 0 &&
      product.track_batch_expiry !== "0",
    opening_batch_no: "",
    opening_expiry_date: "",
    manage_stock:
      product.manage_stock == null
        ? !sellByAmount
        : product.manage_stock !== false && product.manage_stock !== 0,
    sell_on_bar: product.sell_on_bar !== 0 && product.sell_on_bar !== false,
    sell_on_hotel: product.sell_on_hotel !== 0 && product.sell_on_hotel !== false,
    vat_id: product.vat_id ? String(product.vat_id) : "",
    catalog_scope: "branch",
    branch_id: product.branch_id != null ? String(product.branch_id) : "",
    is_active: product.is_active !== false && !product.deleted_at,
    ...retailPackageToFormFields(retailPackage),
  };
}

export function buildProductBody(form, uom = null, { allowDiscounts = true, openingStockBranchId = null, includeShelfLocation = false, hotelCatalogue = false, intermediaryPriceEnabled = false, includeExtraAttributes = true, includeCostPrice = true, batchTrackingEnabled = false } = {}) {
  const isService = !hotelCatalogue && Boolean(form.is_service);
  const amountMode = !hotelCatalogue && !isService && Boolean(form.sell_by_amount);
  const manageStock = isService ? false : amountMode ? Boolean(form.manage_stock) : true;
  const unitPrice = amountMode ? null : parseDecimalInput(form.unit_price);
  if (isService && (unitPrice == null || !Number.isFinite(unitPrice) || unitPrice <= 0)) {
    throw new Error("Enter a minimum service price greater than zero.");
  }
  const body = {
    product_code: form.product_code.trim(),
    product_name: form.product_name.trim(),
    ...(String(form.size_label ?? "").trim()
      ? { size_label: String(form.size_label).trim() }
      : {}),
    subcategory_id: Number(form.subcategory_id),
    unit_id: Number(form.unit_id),
    unit_price: unitPrice,
    ...(intermediaryPriceEnabled && !isService
      ? {
          intermediary_wholesale_price: String(form.intermediary_wholesale_price ?? "").trim()
            ? parseDecimalInput(form.intermediary_wholesale_price)
            : null,
        }
      : {}),
    last_selling_price: unitPrice,
    ...(includeCostPrice
      ? { last_cost_price: isService ? null : parseDecimalInput(form.last_cost_price) }
      : {}),
    discount_type: "percentage",
    discount_percentage: 0,
    discount_value: 0,
    product_weight: isService ? null : parseDecimalInput(form.product_weight) || null,
    supplier_id: isService ? null : form.supplier_id ? Number(form.supplier_id) : null,
    sell_on_retail: !hotelCatalogue && !isService && Boolean(form.sell_on_retail),
    sell_by_amount: amountMode,
    sell_by_amount_quantity: amountMode
      ? parseDecimalInput(form.sell_by_amount_quantity)
      : null,
    sell_by_amount_price: amountMode
      ? parseDecimalInput(form.sell_by_amount_price)
      : null,
    is_service: isService,
    uses_expenses: isService && Boolean(form.uses_expenses),
    service_components: isService
      ? (form.service_components ?? [])
          .filter((component) => component?.product_code && Number(component.quantity) > 0)
          .map((component) => ({
            product_code: String(component.product_code),
            quantity: Number(component.quantity),
          }))
      : [],
    service_casual_rates: isService
      ? (form.service_casual_rates ?? [])
          .filter((rate) => Number(rate.level_id) > 0 && rate.amount !== "")
          .map((rate) => ({
            level_id: Number(rate.level_id),
            amount: Number(rate.amount),
          }))
      : [],
    ...(includeExtraAttributes ? { extra_attributes: form.extra_attributes ?? {} } : {}),
    manage_stock: manageStock,
    track_imei: !hotelCatalogue && !amountMode && !isService && Boolean(form.track_imei),
    track_batch_expiry: !isService && form.track_batch_expiry !== false,
    sell_on_bar: !isService && Boolean(form.sell_on_bar),
    sell_on_hotel: !isService && Boolean(form.sell_on_hotel),
    vat_id: Number(form.vat_id),
    ...(!isService && (!amountMode || manageStock)
      ? {
          reorder_point: amountMode
            ? parseDecimalInput(form.reorder_packs) || 0
            : reorderBaseFromForm(form, uom),
        }
      : {}),
    deleted_at: form.is_active ? null : new Date().toISOString(),
  };

  if (hotelCatalogue) {
    body.product_weight = null;
    body.supplier_id = null;
    body.discount_type = "percentage";
    body.discount_percentage = 0;
    body.discount_value = 0;
  }

  if (includeShelfLocation) {
    body.shelf_location = form.shelf_location?.trim() || null;
  }

  body.catalog_scope = "branch";
  body.branch_id = form.branch_id ? Number(form.branch_id) : null;

  if (allowDiscounts && !isService) {
    body.discount_type = form.discount_type === "fixed" ? "fixed" : "percentage";
    if (body.discount_type === "fixed") {
      body.discount_value = parseDecimalInput(form.discount_value);
      body.discount_percentage = 0;
    } else {
      body.discount_percentage = parseDecimalInput(form.discount_percentage);
      body.discount_value = 0;
    }
  }

  if (manageStock && openingStockBranchId != null) {
    const shopQty = stockBaseFromForm(form, "shop", uom);
    const storeQty = stockBaseFromForm(form, "store", uom);
    const openingStock = {
      branch_id: openingStockBranchId,
      shop_quantity: shopQty,
      store_quantity: storeQty,
    };
    if (form.track_imei) {
      openingStock.shop_units = parseImeiRows(form.opening_shop_imeis);
      openingStock.store_units = parseImeiRows(form.opening_store_imeis);
      for (const [location, quantity, units] of [
        ["shop", shopQty, openingStock.shop_units],
        ["store", storeQty, openingStock.store_units],
      ]) {
        if (Math.abs(quantity - Math.round(quantity)) > 0.0001 || units.length !== Math.round(quantity)) {
          throw new Error(`Enter one IMEI record for each whole ${location} opening-stock unit.`);
        }
      }
    }
    if (shopQty > 0 || storeQty > 0) {
      const tracksBatches =
        Boolean(batchTrackingEnabled) &&
        !isService &&
        form.track_batch_expiry !== false;
      if (tracksBatches) {
        const batchNo = String(form.opening_batch_no ?? "").trim();
        const expiryDate = String(form.opening_expiry_date ?? "").trim();
        if (!batchNo || !expiryDate) {
          throw new Error("Enter a batch number and expiry date for the opening stock.");
        }
        openingStock.batch_no = batchNo;
        openingStock.expiry_date = expiryDate;
      }
      body.opening_stock = openingStock;
    }
  }

  return body;
}

export function buildRetailPackageBody(form, productCode) {
  return {
    product_code: productCode,
    pricing_tiers: pricingTiersToApi(form.retail_pricing_tiers),
    sell_retail_packages_only: Boolean(form.sell_retail_packages_only),
    max_qty_measure: null,
    max_uom_measure: null,
    markup_price: 0,
    wholesale_qty_measure: 0,
    min_uom_measure: null,
    wholesale_markup_price: 0,
  };
}

export async function loadRetailPackageForProduct(productCode) {
  const res = await apiRequest("/retail-package-settings", {
    searchParams: { per_page: 1, "filter[product_code]": productCode },
  });
  const rows = res.data ?? [];
  return rows[0] ?? null;
}

export async function saveRetailPackageSetting(form, productCode, { hotelCatalogue = false } = {}) {
  if (hotelCatalogue || form.sell_by_amount) {
    return;
  }
  if (form.is_service || !form.sell_on_retail) {
    if (form.retail_package_id) {
      await apiRequest(`/retail-package-settings/${form.retail_package_id}`, {
        method: "DELETE",
      });
    }
    return;
  }

  const body = buildRetailPackageBody(form, productCode);
  if (form.retail_package_id) {
    await apiRequest(`/retail-package-settings/${form.retail_package_id}`, {
      method: "PUT",
      body,
    });
    return;
  }

  // Row may already exist (retail package page / prior save) even when the form
  // has no retail_package_id — POST upserts by product_code on the API.
  const existing = await loadRetailPackageForProduct(productCode);
  if (existing?.id) {
    await apiRequest(`/retail-package-settings/${existing.id}`, {
      method: "PUT",
      body,
    });
    return;
  }

  await apiRequest("/retail-package-settings", { method: "POST", body });
}

export function validateProductVatId(form, { vatEnabled = true } = {}) {
  if (vatEnabled === false) return null;
  if (!form?.vat_id || !String(form.vat_id).trim()) {
    return "Select a VAT rate.";
  }
  return null;
}

/** Prefer 0% / exempt VAT when org VAT is disabled but API still requires vat_id. */
export function preferredVatIdForDisabledVat(vats = []) {
  const rows = Array.isArray(vats) ? vats : [];
  const zero = rows.find((v) => Number(v?.vat_percentage ?? v?.rate ?? -1) === 0);
  const pick = zero ?? rows[0];
  return pick?.id != null ? Number(pick.id) : null;
}

export function validateRetailPackage(form, { hotelCatalogue = false } = {}) {
  if (hotelCatalogue || form.is_service || !form.sell_on_retail || form.sell_by_amount) return null;
  const tiers = pricingTiersToApi(form.retail_pricing_tiers);
  if (!tiers.length) {
    return "Add at least one retail pricing tier when sell on retail is enabled.";
  }
  return null;
}

export function useProductFormResources() {
  const { user } = useAuth();
  const { abortSignal } = useTabPaneActive();
  const [categories, setCategories] = useState([]);
  const [subCategories, setSubCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [uoms, setUoms] = useState([]);
  const [vats, setVats] = useState([]);
  const [branches, setBranches] = useState([]);
  const [serviceComponentProducts, setServiceComponentProducts] = useState([]);
  const [serviceComponentError, setServiceComponentError] = useState(null);
  const [productAttributeDefinitions, setProductAttributeDefinitions] = useState([]);
  const [productAttributeLoadError, setProductAttributeLoadError] = useState(null);
  const [productAttributesLoading, setProductAttributesLoading] = useState(false);
  const productAttributeRequestId = useRef(0);
  const [systemSettings, setSystemSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (abortSignal?.aborted) return;
    setError(null);
    setLoading(true);
    const orgId = user?.organization_id;
    try {
      // Critical for Save: category, unit, VAT. Unlock the form before suppliers/branches.
      const [categories, subCategories, uoms, vats] = await Promise.all([
        fetchCategoriesCached(orgId),
        fetchSubCategoriesCached(orgId),
        fetchUomsCached(orgId),
        fetchVatsCached(orgId),
      ]);
      if (abortSignal?.aborted) return;
      setCategories(categories);
      setSubCategories(subCategories);
      setUoms(uoms);
      setVats(vats ?? []);
      if (!abortSignal?.aborted) setLoading(false);

      // Deferred pickers — fill in without blocking Save.
      void Promise.all([
        fetchSuppliersCached(orgId).catch(() => []),
        fetchBranchesCached(orgId).catch(() => []),
        apiRequest("/products", {
          searchParams: { per_page: 200, fields: "lean" },
          loading: false,
          reportIssues: false,
        }).then((payload) => payload?.data ?? payload ?? []),
      ]).then(([suppliers, branches, products]) => {
        if (abortSignal?.aborted) return;
        setSuppliers(suppliers ?? []);
        setBranches(branches ?? []);
        setServiceComponentProducts(Array.isArray(products) ? products : []);
        setServiceComponentError(null);
      }).catch((loadError) => {
        if (abortSignal?.aborted) return;
        setServiceComponentError(
          loadError instanceof Error ? loadError.message : "Could not load material products.",
        );
      });
    } catch (e) {
      if (e?.name === "AbortError" || abortSignal?.aborted) return;
      setError(e instanceof Error ? e.message : "Failed to load form data");
      if (!abortSignal?.aborted) setLoading(false);
    }

    // Optional reorder hint — never blocks the form shell.
    try {
      const settingsRes = await apiRequest("/system-settings", {
        searchParams: { per_page: 1 },
        signal: abortSignal ?? undefined,
        loading: false,
        reportIssues: false,
      }).catch(() => null);
      if (abortSignal?.aborted) return;
      const settingsRows = settingsRes?.data ?? settingsRes ?? [];
      setSystemSettings(Array.isArray(settingsRows) ? settingsRows[0] : settingsRows);
    } catch {
      /* ignore */
    }
  }, [abortSignal, user?.organization_id]);

  useTabAwareInitialLoad(load);

  const organizationId = user?.organization_id;
  const loadProductAttributes = useCallback(async (branchId) => {
    const requestId = ++productAttributeRequestId.current;
    if (!organizationId || !branchId) {
      setProductAttributeDefinitions([]);
      setProductAttributeLoadError(null);
      setProductAttributesLoading(false);
      return;
    }
    setProductAttributeLoadError(null);
    setProductAttributesLoading(true);
    try {
      const response = await apiRequest("/product-attributes", {
        searchParams: { branch_id: branchId },
        loading: false,
        reportIssues: false,
      });
      if (requestId !== productAttributeRequestId.current) return;
      const rows = response?.data ?? response ?? [];
      setProductAttributeDefinitions(Array.isArray(rows) ? rows : []);
      setProductAttributesLoading(false);
    } catch (loadError) {
      if (requestId !== productAttributeRequestId.current) return;
      setProductAttributeDefinitions([]);
      setProductAttributeLoadError(
        loadError instanceof Error ? loadError.message : "Could not load branch product fields.",
      );
      setProductAttributesLoading(false);
    }
  }, [organizationId]);

  const globalReorderLevel = useMemo(() => {
    const threshold = systemSettings?.global_low_stock_threshold;
    return threshold != null && threshold !== "" ? Number(threshold) : null;
  }, [systemSettings]);

  return {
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
    systemSettings,
    globalReorderLevel,
    loading,
    error,
    reload: load,
  };
}

async function isProductCodeAvailable(code) {
  try {
    const orgId = getStoredOrganization()?.id;
    // Prefer list/search — never hit GET /products/{code}, which surfaces
    // "Product not found or is not available at this branch" for missing codes.
    const taken = await isProductCodeInCatalogCached(orgId, code);
    return !taken;
  } catch {
    // Availability probe failed — treat as available; save will enforce uniqueness.
    return true;
  }
}

/**
 * Ask the API for the next SKU (GET /products/generate-code).
 * Uses reportIssues:false so a missing/legacy API never opens the system-issue dialog.
 */
async function tryServerGeneratedSku() {
  try {
    const res = await apiRequest("/products/generate-code", {
      loading: false,
      reportIssues: false,
    });
    const code = res?.code ?? res?.data?.code;
    if (!code) return null;
    const normalized = String(code).trim();
    // Server must return a unique 6-digit SKU (legacy PRD#… codes are ignored).
    return /^\d{6}$/.test(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

function randomSixDigitSku() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function generateProductSku() {
  const fromServer = await tryServerGeneratedSku();
  if (fromServer) return fromServer;

  for (let attempt = 0; attempt < 30; attempt++) {
    const candidate = randomSixDigitSku();
    if (await isProductCodeAvailable(candidate)) {
      return candidate;
    }
  }

  // Last resort — still return a code so the user can save / edit.
  return randomSixDigitSku();
}

function RetailPackageFields({ form, onChange, productUom }) {
  return (
    <div className="md:col-span-2 xl:col-span-3 mt-3 rounded-lg border border-[#B5D4F4] bg-[#E6F1FB]/40 p-4">
      <RetailPricingTiersEditor
        tiers={form.retail_pricing_tiers}
        onChange={(retail_pricing_tiers) => onChange("retail_pricing_tiers", retail_pricing_tiers)}
        productUom={productUom}
        unitPrice={form.unit_price}
      />
    </div>
  );
}

export const ProductFormFields = memo(function ProductFormFields({
  form,
  onChange,
  mode = "create",
  categories = [],
  subCategories = [],
  suppliers = [],
  uoms = [],
  vats = [],
  globalReorderLevel = null,
  onOpenSubcategoryModal,
  generatingSku = false,
  onGenerateSku,
  allowDiscounts = true,
  branches = [],
  refsLoading = false,
  serviceComponentProducts = [],
  serviceComponentError = null,
  productAttributeDefinitions = [],
  productAttributeLoadError = null,
  onRetryProductAttributes,
  imageSource = "upload",
  imageUrl = "",
  imagePreview = null,
  imageFileUrl = null,
  onImageSourceChange,
  onImageSelect,
  onImageUrlChange,
  onImageRemove,
}) {
  const { capabilities, organization, user, isOrgWide, isOrgAdmin, hasPermission } = useAuth();
  const { workspaceId } = useTabWorkspace();
  const hotelCatalogue = isHotelCatalogueContext(capabilities, workspaceId);
  const styleSizeCatalogue = !hotelCatalogue && isStyleSizeCatalogue(capabilities, organization);
  const [sizeOptions, setSizeOptions] = useState([]);
  const showProductImages = productImagesEnabled(capabilities, workspaceId);
  const salesSettings = mergeSalesSettings(capabilities?.module_settings);
  const retailPackageSellingEnabled = Boolean(salesSettings.enable_retail_package_selling);
  const retailPricingEnabled = Boolean(
    salesSettings.enable_retail_pricing || retailPackageSellingEnabled,
  );
  const canViewCostPrice =
    Boolean(isOrgAdmin) ||
    Boolean(user?.is_super_admin) ||
    hasPermission(P.catalogue.cost_price.view);
  const salesRepStockEnabled = Boolean(salesSettings.sales_rep_stock_enabled);
  const serviceSalesEnabled = isServiceSalesEnabled(capabilities);
  const [casualLevels, setCasualLevels] = useState([]);
  useEffect(() => {
    if (!serviceSalesEnabled) return undefined;
    let active = true;
    apiRequest("/sales/service-laborer-levels")
      .then((response) => {
        if (active) setCasualLevels(Array.isArray(response?.data) ? response.data : []);
      })
      .catch(() => {
        if (active) setCasualLevels([]);
      });
    return () => {
      active = false;
    };
  }, [serviceSalesEnabled]);
  const sellByAmountEnabled =
    !serviceSalesEnabled &&
    Boolean(
      salesSettings.enable_sell_by_amount ??
        salesSettings.enable_retail_pricing,
    );
  const retailControlVisibility = productRetailControlVisibility({
    retailPricingEnabled,
    retailPackageSellingEnabled,
    sellOnRetail: form.sell_on_retail,
    sellByAmount: form.sell_by_amount,
  });
  const serializedInventoryEnabled = Boolean(
    capabilities?.module_settings?.sales?.serialized_inventory_enabled,
  );
  const receiveBatchTrackingEnabled = isReceiveBatchTrackingEnabled(capabilities);
  const openingStockLocations = availableStockLocations(capabilities);
  const activeBranches = useMemo(() => activeProductBranches(branches), [branches]);
  const showBranchSelection = canSelectProductCatalogScope(Boolean(isOrgAdmin?.()), activeBranches);
  const selectedProductBranch = activeBranches.find(
    (branch) => String(branch.id) === String(form.branch_id),
  );
  const includeShelfLocation = isProductShelfLocationEnabled(capabilities);
  const weightEnabled = isLoadTonnageEnabled(capabilities);
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const activeUoms = useMemo(
    () => uoms.filter((u) => u.is_active !== false && u.is_active !== 0),
    [uoms],
  );
  const productUoms = useMemo(
    () =>
      availableProductUoms(activeUoms, {
        retailPricingEnabled,
        hotelCatalogue,
        existingUomId: mode === "edit" ? form.unit_id : null,
      }),
    [activeUoms, form.unit_id, hotelCatalogue, mode, retailPricingEnabled],
  );

  const selectedUom = useMemo(
    () => activeUoms.find((u) => String(u.id) === String(form.unit_id)) ?? null,
    [activeUoms, form.unit_id],
  );

  const packLabel =
    selectedUom && uomHasFullPack(selectedUom)
      ? fullPackageLabel(selectedUom)
      : selectedUom
        ? smallPackagingLabel(selectedUom)
        : hotelCatalogue
          ? "serving"
          : "unit";
  const smallLabel = selectedUom ? smallPackagingLabel(selectedUom) : hotelCatalogue ? "serving" : "unit";
  const amountSalesAvailable = Boolean(
    selectedUom && (sellByAmountEnabled || form.sell_by_amount),
  );

  useEffect(() => {
    if (!styleSizeCatalogue) return undefined;
    let cancelled = false;
    fetchProductStyleOptionsCached(user?.organization_id)
      .then((optionData) => {
        if (cancelled) return;
        const orgSizes = Array.isArray(optionData?.sizes) ? optionData.sizes : [];
        const defaults = Array.isArray(optionData?.default_sizes) ? optionData.default_sizes : [];
        setSizeOptions(orgSizes.length > 0 ? orgSizes : defaults);
      })
      .catch(() => {
        if (!cancelled) setSizeOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [styleSizeCatalogue, user?.organization_id]);

  const persistCustomSize = useCallback(async (label) => {
    const trimmed = String(label || "").trim();
    if (!trimmed) return;
    await apiRequest("/product-sizes", {
      method: "POST",
      body: { size_label: trimmed, is_active: true },
    });
    invalidateProductStyleOptionsCache(user?.organization_id);
    setSizeOptions((current) => (current.includes(trimmed) ? current : [...current, trimmed]));
  }, [user?.organization_id]);

  const suggestedUom = useMemo(() => {
    if (hotelCatalogue) {
      const preferred = ["plate", "portion", "glass", "bottle", "piece", "cup", "shot"];
      for (const type of preferred) {
        const match = productUoms.find(
          (u) =>
            Number(u.conversion_factor ?? 1) === 1 &&
            String(u.uom_type ?? "").toLowerCase() === type,
        );
        if (match) return match;
      }
    }
    return productUoms.find((u) => Number(u.conversion_factor ?? 1) === 1) ?? productUoms[0] ?? null;
  }, [hotelCatalogue, productUoms]);

  const subcategoryOptions = useMemo(
    () => [
      { value: "", label: "Select sub-category" },
      ...subCategories.map((s) => ({
        value: String(s.id),
        label: subcategoryLabel(s, categoryById),
      })),
    ],
    [subCategories, categoryById],
  );

  const supplierOptions = useMemo(
    () => [
      { value: "", label: "Select supplier" },
      ...suppliers.map((s) => ({
        value: String(s.id),
        label: s.supplier_name ?? `Supplier #${s.id}`,
      })),
    ],
    [suppliers],
  );

  const uomOptions = useMemo(
    () => [
      { value: "", label: "Select unit" },
      ...productUoms.map((u) => ({
        value: String(u.id),
        label: formatUomOption(u),
      })),
    ],
    [productUoms],
  );

  const vatOptions = useMemo(
    () => [
      { value: "", label: "Select VAT rate" },
      ...vats.map((v) => ({
        value: String(v.id),
        label: `${v.vat_name ?? v.vat_code} (${v.vat_percentage}%)`,
      })),
    ],
    [vats],
  );

  const branchOptions = useMemo(
    () => [
      { value: "", label: "Select branch" },
      ...activeBranches.map((branch) => ({
        value: String(branch.id),
        label: `${branch.branch_name} (${branch.branch_code})`,
      })),
    ],
    [activeBranches],
  );

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 md:grid-cols-2 xl:grid-cols-3">
      <Field label="SKU / barcode" required>
        <div className="flex gap-2">
          <input
            type="text"
            value={form.product_code}
            onChange={(e) => onChange("product_code", e.target.value)}
            readOnly={mode === "edit"}
            disabled={mode === "edit"}
            required
            autoFocus={mode === "create"}
            className={`${inputClassName()} min-w-0 flex-1 font-mono`}
            placeholder="Scan or enter barcode"
          />
          {mode === "create" ? (
            <button
              type="button"
              disabled={generatingSku}
              onClick={onGenerateSku}
              className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#185FA5] hover:bg-slate-50 disabled:opacity-50"
            >
              {generatingSku ? "…" : "Generate SKU"}
            </button>
          ) : null}
        </div>
        {mode === "create" ? (
          <p className="mt-1 text-xs text-slate-500">
            Scan a barcode or generate a unique 6-digit SKU.
          </p>
        ) : null}
      </Field>

      <Field label="Product name" required>
        <input
          type="text"
          value={form.product_name}
          onChange={(e) => onChange("product_name", e.target.value)}
          required
          className={inputClassName()}
          placeholder="Mumias Sugar 2KG"
        />
      </Field>

      {styleSizeCatalogue ? (
        <OptionalSingleSizeFields
          sizeLabel={form.size_label}
          onChange={(value) => onChange("size_label", value)}
          sizeOptions={sizeOptions}
          onCustomSizeAdded={persistCustomSize}
          locked={mode === "edit" && Boolean(String(form.style_code ?? "").trim() && String(form.size_label ?? "").trim())}
        />
      ) : null}

      {productAttributeDefinitions.length > 0 ? (
        <div className="md:col-span-2 xl:col-span-3 grid gap-3 border-t border-slate-100 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Additional product information
          </p>
          <div className="grid gap-x-4 gap-y-3.5 md:grid-cols-2 xl:grid-cols-3">
            {productAttributeDefinitions.map((attribute) => (
              <Field key={attribute.attribute_key} label={attribute.label} required={Boolean(attribute.required)}>
                <input
                  type={attribute.value_type === "number" ? "number" : "text"}
                  step={attribute.value_type === "number" ? "any" : undefined}
                  required={Boolean(attribute.required)}
                  value={form.extra_attributes?.[attribute.attribute_key] ?? ""}
                  onChange={(event) =>
                    onChange("extra_attributes", {
                      ...(form.extra_attributes ?? {}),
                      [attribute.attribute_key]: event.target.value,
                    })
                  }
                  className={inputClassName()}
                  maxLength={attribute.value_type === "text" ? 255 : undefined}
                />
              </Field>
            ))}
          </div>
        </div>
      ) : null}
      {productAttributeLoadError ? (
        <div className="md:col-span-2 xl:col-span-3 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span>{productAttributeLoadError}</span>
          {onRetryProductAttributes ? (
            <button type="button" className="font-semibold underline" onClick={onRetryProductAttributes}>
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {showProductImages ? (
        <ProductImageField
          label={hotelCatalogue ? "Menu photo" : "Product photo"}
          source={imageSource}
          imageUrl={imageUrl}
          previewUrl={imagePreview}
          fileUrl={imageFileUrl}
          productCode={form.product_code || null}
          productName={form.product_name || null}
          onSourceChange={onImageSourceChange}
          onFileSelect={onImageSelect}
          onUrlChange={onImageUrlChange}
          onRemove={onImageRemove}
        />
      ) : null}

      <Field label="Sub-category" required>
        <div className="flex w-full items-stretch gap-2">
          <div className="min-w-0 flex-1">
            <PosSearchableSelect
              value={form.subcategory_id}
              onChange={(value) => onChange("subcategory_id", value)}
              options={subcategoryOptions}
              placeholder="Select sub-category"
              searchPlaceholder="Search sub-category…"
              required
              loading={refsLoading && subcategoryOptions.length === 0}
              inputClassName={`${inputClassName()} w-full`}
            />
          </div>
          <button
            type="button"
            onClick={onOpenSubcategoryModal}
            className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-xl font-semibold leading-none text-[#185FA5] hover:bg-slate-50"
            title="Create sub-category"
            aria-label="Create sub-category"
          >
            +
          </button>
        </div>
      </Field>

      {!hotelCatalogue && !form.is_service ? (
        <Field label="Supplier">
          <PosSearchableSelect
            value={form.supplier_id}
            onChange={(value) => onChange("supplier_id", value)}
            options={supplierOptions}
            placeholder="Select supplier"
            searchPlaceholder="Search supplier…"
            loading={refsLoading && supplierOptions.length === 0}
            inputClassName={inputClassName()}
          />
        </Field>
      ) : null}

      <Field label="Unit of measure" required>
        <PosSearchableSelect
          value={form.unit_id}
          onChange={(value) => {
            onChange("unit_id", value);
            const nextUom = activeUoms.find((u) => String(u.id) === String(value)) ?? null;
            if (!nextUom) {
              onChange("sell_by_amount", false);
            }
            if (!uomHasFullPack(nextUom) && !uomHasMiddlePack(nextUom)) {
              onChange("sell_retail_packages_only", false);
            }
            if (retailPricingEnabled && !hotelCatalogue && form.sell_on_retail) {
              if (!form.retail_pricing_tiers?.length) {
                onChange("retail_pricing_tiers", [defaultRetailPricingTier(nextUom)]);
              }
            }
          }}
          options={uomOptions}
          placeholder="Select unit"
          searchPlaceholder="Search unit…"
          required
          loading={refsLoading && uomOptions.length === 0}
          inputClassName={inputClassName()}
        />
        {!retailPricingEnabled && !hotelCatalogue ? (
          <p className="mt-1 text-xs text-slate-500">
            Retail is off. Regular products use full-package units; liquid units remain available
            for sell-by-amount products. Existing products keep their current unit unless changed.
            {mode === "create" && productUoms.length === 0
              ? " Add a full-package-only unit in UOM settings first."
              : ""}
          </p>
        ) : null}
        {suggestedUom && !form.unit_id ? (
          <button
            type="button"
            onClick={() => onChange("unit_id", String(suggestedUom.id))}
            className="mt-1 text-xs text-[#185FA5] hover:underline"
          >
            Suggest: {formatUomOption(suggestedUom)}
          </button>
        ) : null}
      </Field>

      {!hotelCatalogue && !form.is_service && weightEnabled ? (
        <Field label="Product weight (kg)">
          <input
            type="text"
            inputMode="decimal"
            value={form.product_weight}
            onChange={(e) => onChange("product_weight", e.target.value)}
            className={inputClassName()}
            placeholder="Optional"
          />
          <p className="mt-1 text-xs text-slate-500">
            Kilograms per stock unit (the same unit inventory uses — usually kg). Line weight is this
            value × quantity. Example: weight 1 kg on 50 kg of sugar = 50 kg (0.05 t) on the picking
            list. Used to total vehicle tonnage when loading.
          </p>
        </Field>
      ) : null}

      {!hotelCatalogue ? (
        <div className="md:col-span-2 xl:col-span-3 space-y-2">
          {retailControlVisibility.showRetailCard && !form.is_service ? (
            <div className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.sell_on_retail}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    onChange("sell_on_retail", checked);
                    if (!checked) {
                      onChange("sell_retail_packages_only", false);
                    }
                    if (checked) onChange("retail_pricing_tiers", [defaultRetailPricingTiers(selectedUom)]);
                  }}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  <span className="block font-medium">Sell on retail</span>
                  <span className="mt-0.5 block text-xs text-slate-500">Enable retail sales for this product.</span>
                </span>
              </label>
              {retailControlVisibility.showPackageOnlyOption ? (
                <label className="flex cursor-pointer items-start gap-2 pl-6 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(form.sell_retail_packages_only)}
                    disabled={!uomHasFullPack(selectedUom) && !uomHasMiddlePack(selectedUom)}
                    onChange={(e) => onChange("sell_retail_packages_only", e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    <span className="block font-medium">Sell retail by packages only</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      Cashiers choose a package such as carton or dozen. Individual pieces cannot be
                      sold in retail mode; stock is deducted in the product&apos;s smallest unit.
                    </span>
                    {!uomHasFullPack(selectedUom) && !uomHasMiddlePack(selectedUom) ? (
                      <span className="mt-0.5 block text-xs text-amber-700">
                        Choose a unit with package sizes to enable this option.
                      </span>
                    ) : null}
                  </span>
                </label>
              ) : null}
            </div>
          ) : null}
          {!form.is_service &&
          (amountSalesAvailable ||
            (serializedInventoryEnabled && mode === "create" && !form.sell_by_amount) ||
            (mode === "edit" && form.track_imei) ||
            form.sell_by_amount ||
            receiveBatchTrackingEnabled) ? (
            <div className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              {amountSalesAvailable ? (
                <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(form.sell_by_amount)}
                    disabled={Boolean(form.track_imei) || (!sellByAmountEnabled && !form.sell_by_amount)}
                    onChange={(e) => {
                      onChange("sell_by_amount", e.target.checked);
                      if (e.target.checked) onChange("sell_retail_packages_only", false);
                      if (e.target.checked) onChange("track_imei", false);
                    }}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    <span className="block font-medium">Sell by customer-entered amount</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {sellByAmountEnabled
                        ? "Replace wholesale/retail unit pricing with the minimum amount and quantity pair."
                        : "This existing product uses sell-by-amount, which is currently disabled for the organization."}
                    </span>
                  </span>
                </label>
              ) : null}
              {serializedInventoryEnabled && mode === "create" && !form.sell_by_amount ? (
                <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(form.track_imei)}
                    onChange={(e) => onChange("track_imei", e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    <span className="block font-medium">Track each device by IMEI</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      Each phone is one stock unit with a unique primary IMEI and optional second IMEI.
                    </span>
                  </span>
                </label>
              ) : null}
              {receiveBatchTrackingEnabled ? (
                <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.track_batch_expiry !== false}
                    onChange={(e) => onChange("track_batch_expiry", e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    <span className="block font-medium">Track batch number and expiry</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      Turn off for products without batch numbers or expiry dates.
                    </span>
                  </span>
                </label>
              ) : null}
              {mode === "edit" && form.track_imei ? (
                <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                  IMEI tracking is enabled. Device tracking cannot be disabled or changed to amount-based sales.
                </p>
              ) : null}
              {form.sell_by_amount ? (
                <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(form.manage_stock)}
                    onChange={(e) => onChange("manage_stock", e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    <span className="block font-medium">Manage stock for this product</span>
                    <span className="mt-0.5 block text-xs text-slate-500">When off, stock is not shown, received, reconciled, or deducted.</span>
                  </span>
                </label>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {canViewCostPrice && !form.is_service && !form.sell_by_amount ? (
        <div className="md:col-span-2 xl:col-span-3 border-t border-slate-100 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pricing</p>
          <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
            {hotelCatalogue ? (
              <>
                Menu prices are per <strong>{packLabel}</strong>
                {selectedUom && uomHasFullPack(selectedUom) ? (
                  <>
                    {" "}
                    (1 {packLabel} = {selectedUom.conversion_factor} {smallLabel})
                  </>
                ) : (
                  <> (base {smallLabel})</>
                )}
                . Cost and selling price apply to that same unit on Hotel POS.
              </>
            ) : (
              <>
                Wholesale prices are per <strong>{packLabel}</strong>
                {selectedUom && uomHasFullPack(selectedUom) ? (
                  <>
                    {" "}
                    (1 {packLabel} = {selectedUom.conversion_factor} {smallLabel})
                  </>
                ) : (
                  <> (base {smallLabel})</>
                )}
                . Cost, selling price, and discounts all apply to that same wholesale unit — e.g.
                price for one bag of sugar, not per kg.
              </>
            )}
          </p>
        </div>
      ) : null}

      {!form.sell_by_amount ? (
        <Field
          label={form.is_service ? "Minimum service price (KES)" : `Selling price per ${packLabel} (KES)`}
          required
        >
          <input
            type="text"
            inputMode="decimal"
            value={form.unit_price}
            onChange={(e) => onChange("unit_price", e.target.value)}
            required
            className={inputClassName()}
            placeholder={form.is_service ? "Minimum charge per service" : "0.00"}
          />
          <p className="mt-1 text-xs text-slate-500">
            {form.is_service
              ? "The lowest price this service may be sold for. The cashier can enter a higher agreed price at POS."
              : hotelCatalogue
              ? `Menu price charged per ${packLabel} on Hotel POS.`
              : `Wholesale price charged per ${packLabel}.`}
          </p>
        </Field>
      ) : null}

      {canViewCostPrice && !form.is_service && !form.sell_by_amount ? (
        <Field label={`Cost price per ${packLabel} (KES)`}>
          <input
            type="text"
            inputMode="decimal"
            value={form.last_cost_price}
            onChange={(e) => onChange("last_cost_price", e.target.value)}
            className={inputClassName()}
            placeholder="0.00"
          />
          <p className="mt-1 text-xs text-slate-500">
            {hotelCatalogue
              ? `What you pay per ${packLabel} (ingredient or purchase cost).`
              : `What you pay suppliers per ${packLabel}.`}
          </p>
        </Field>
      ) : null}

      {!hotelCatalogue && !form.is_service && salesRepStockEnabled ? (
        <Field label={`Intermediary wholesale price per ${packLabel} (KES)`}>
          <input
            type="text"
            inputMode="decimal"
            value={form.intermediary_wholesale_price}
            onChange={(e) => onChange("intermediary_wholesale_price", e.target.value)}
            className={inputClassName()}
            placeholder="Uses selling price when blank"
          />
          <p className="mt-1 text-xs text-slate-500">
            Transfer value charged to an intermediary for each {packLabel}. Leave blank to use the selling price.
          </p>
        </Field>
      ) : null}

      {!hotelCatalogue && !form.is_service && allowDiscounts && !form.sell_by_amount ? (
        <>
          <Field label="Discount type">
            <SearchableSelect
              value={form.discount_type}
              onChange={(next) => onChange("discount_type", next)}
              options={[
                { value: "percentage", label: "Percentage (%)" },
                { value: "fixed", label: "Fixed amount (KES)" },
              ]}
            />
          </Field>

          {form.discount_type === "fixed" ? (
            <Field label={`Discount amount per ${packLabel} (KES)`}>
              <input
                type="text"
                inputMode="decimal"
                value={form.discount_value}
                onChange={(e) => onChange("discount_value", e.target.value)}
                className={inputClassName()}
                placeholder="0"
              />
            </Field>
          ) : (
            <Field label={`Discount on ${packLabel} (%)`}>
              <input
                type="text"
                inputMode="decimal"
                value={form.discount_percentage}
                onChange={(e) => onChange("discount_percentage", e.target.value)}
                className={inputClassName()}
                placeholder="0"
              />
            </Field>
          )}
        </>
      ) : null}

      {salesSettings.enable_vat !== false ? (
        <Field label="VAT status" required>
          <PosSearchableSelect
            value={form.vat_id}
            onChange={(value) => onChange("vat_id", value)}
            options={vatOptions}
            placeholder="Select VAT rate"
            searchPlaceholder="Search VAT rate…"
            required
            loading={refsLoading && vatOptions.length === 0}
            inputClassName={inputClassName()}
          />
        </Field>
      ) : null}

      {isOrgWide() && activeBranches.length > 0 ? (
        <div className="md:col-span-2 xl:col-span-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Product branch</p>
          <p className="mt-1 text-xs text-slate-600">
            Products are assigned to one branch and are not shared across branches.
          </p>
          {showBranchSelection ? (
            <div className="mt-3 max-w-md">
              <Field label="Branch" required>
                <PosSearchableSelect
                  value={form.branch_id}
                  onChange={(value) => onChange("branch_id", value)}
                  options={branchOptions}
                  placeholder="Select branch"
                  searchPlaceholder="Search branch…"
                  required
                  loading={refsLoading && branchOptions.length === 0}
                  inputClassName={inputClassName()}
                />
              </Field>
            </div>
          ) : (
            <p className="mt-3 text-sm font-medium text-slate-700">
              {selectedProductBranch?.branch_name ??
                (form.branch_id ? `Branch #${form.branch_id}` : "Assigned branch")}
              {activeBranches.length === 1 ? " (only active branch; assigned automatically)" : ""}
            </p>
          )}
        </div>
      ) : null}
      {isOrgWide() && activeBranches.length === 0 ? (
        <p className="md:col-span-2 xl:col-span-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Create an active branch before registering products.
        </p>
      ) : null}

      {!hotelCatalogue ? (
        <div className="md:col-span-2 xl:col-span-3">
          {!form.is_service && retailPricingEnabled && form.sell_on_retail && !form.sell_by_amount ? (
            <RetailPackageFields
              form={form}
              onChange={onChange}
              productUom={selectedUom}
            />
          ) : !form.is_service && form.sell_by_amount ? (
            <div className="mt-2 grid gap-3 md:grid-cols-2">
              <Field label="Minimum sale amount (KES)" required>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.sell_by_amount_price}
                  onChange={(e) => onChange("sell_by_amount_price", e.target.value)}
                  className={inputClassName()}
                  placeholder="e.g. 100"
                  required
                />
              </Field>
              <Field label={`Quantity for minimum amount (${smallLabel})`} required>
                <input
                  type="number"
                  min="0.0001"
                  step="any"
                  value={form.sell_by_amount_quantity}
                  onChange={(e) => onChange("sell_by_amount_quantity", e.target.value)}
                  className={inputClassName()}
                  placeholder={`e.g. 300 ${smallLabel}`}
                  required
                />
              </Field>
              <p className="text-xs text-slate-500 md:col-span-2">
                Example: KES {form.sell_by_amount_price || "100"} ={" "}
                {form.sell_by_amount_quantity || "300"} {smallLabel}. Higher amounts scale the
                quantity proportionally; the entered amount must be at least the minimum.
                Retail price tiers are not used while this mode is enabled.
              </p>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="md:col-span-2 xl:col-span-3 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Hotel POS menu channels
          </p>
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.sell_on_bar}
              onChange={(e) => onChange("sell_on_bar", e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
            />
            <span>Sell on Bar POS — shown to cashiers tied to a Bar outlet</span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.sell_on_hotel}
              onChange={(e) => onChange("sell_on_hotel", e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
            />
            <span>Sell on Restaurant / Hotel POS — cashiers on a Restaurant outlet</span>
          </label>
        </div>
      )}

      {!hotelCatalogue && serviceSalesEnabled ? (
        <div className="md:col-span-2 xl:col-span-3 grid gap-3 rounded-lg border border-slate-200 bg-white p-4">
          <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={Boolean(form.is_service)}
              onChange={(event) => {
                const enabled = event.target.checked;
                onChange("is_service", enabled);
                if (enabled) {
                  onChange("manage_stock", false);
                  onChange("sell_by_amount", false);
                  onChange("track_imei", false);
                  onChange("sell_on_retail", false);
                  onChange("sell_retail_packages_only", false);
                }
              }}
              className="mt-0.5 rounded border-slate-300"
            />
            <span>
              <span className="block font-medium">This is a service</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Services do not hold their own stock. Assign the casuals in POS; configured materials are deducted internally.
              </span>
            </span>
          </label>

          {form.is_service ? (
            <div className="grid gap-3 border-t border-slate-100 pt-3">
              <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(form.uses_expenses)}
                  onChange={(event) => onChange("uses_expenses", event.target.checked)}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  <span className="block font-medium">This service uses expenses</span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    Cashiers can optionally record expenses when selling this service.
                  </span>
                </span>
              </label>
              <div>
                <p className="text-sm font-medium text-slate-800">Casual pay by level</p>
                <p className="mt-1 text-xs text-slate-500">
                  Set what each level earns for this service. If more than one casual of the same level does the job, that level amount is split equally unless the cashier records a different split.
                  Sale-price bands and per-unit pay are managed on Service payments.
                </p>
                <div className="mt-2 grid gap-2">
                  {casualLevels.filter((level) => level.is_active !== false).map((level) => {
                    const current = (form.service_casual_rates || []).find((rate) => Number(rate.level_id) === Number(level.id));
                    return (
                      <label key={level.id} className="grid gap-1 text-sm text-slate-700 sm:grid-cols-[8rem_1fr] sm:items-center">
                        <span>{level.name}</span>
                        <input
                          className={inputClassName}
                          type="number"
                          min="0"
                          step="0.01"
                          value={current?.amount ?? ""}
                          onChange={(event) => {
                            const amount = event.target.value;
                            const existing = Array.isArray(form.service_casual_rates) ? form.service_casual_rates : [];
                            const next = existing.some((rate) => Number(rate.level_id) === Number(level.id))
                              ? existing.map((rate) => Number(rate.level_id) === Number(level.id) ? { ...rate, amount } : rate)
                              : [...existing, { level_id: Number(level.id), amount }];
                            onChange("service_casual_rates", next);
                          }}
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
              <div>
                <p className="text-sm font-medium text-slate-800">Materials used per service</p>
                <p className="mt-1 text-xs text-slate-500">
                  These quantities are deducted from inventory when the service is sold and are not shown as customer invoice lines.
                </p>
              </div>
              {serviceComponentError ? (
                <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
                  Could not load material products: {serviceComponentError}
                </p>
              ) : null}
              {(form.service_components ?? []).map((component, index) => {
                const branchId = form.branch_id ? Number(form.branch_id) : null;
                const choices = serviceComponentProducts.filter((product) => {
                  const sameBranch = branchId
                    ? product.branch_id == null || Number(product.branch_id) === branchId
                    : product.branch_id == null;
                  return product.manage_stock && !product.is_service && sameBranch;
                });
                const currentCode = String(component.product_code ?? "");
                if (currentCode && !choices.some((product) => String(product.product_code) === currentCode)) {
                  const current = serviceComponentProducts.find(
                    (product) => String(product.product_code) === currentCode,
                  );
                  if (current) choices.push(current);
                }
                return (
                  <div key={`${index}-${currentCode}`} className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_150px_auto]">
                    <Field label={`Material ${index + 1}`}>
                      <PosSearchableSelect
                        value={currentCode}
                        onChange={(product_code) => {
                          const next = [...(form.service_components ?? [])];
                          next[index] = { ...next[index], product_code };
                          onChange("service_components", next);
                        }}
                        options={[
                          { value: "", label: "Select a stock product" },
                          ...choices.map((product) => ({
                            value: String(product.product_code),
                            label: `${product.product_name} (${product.product_code})`,
                          })),
                        ]}
                        placeholder="Select material"
                        searchPlaceholder="Search stock products…"
                        inputClassName={inputClassName()}
                      />
                    </Field>
                    <Field label="Quantity per service">
                      <input
                        type="number"
                        min="0.0001"
                        step="any"
                        value={component.quantity ?? ""}
                        onChange={(event) => {
                          const next = [...(form.service_components ?? [])];
                          next[index] = { ...next[index], quantity: event.target.value };
                          onChange("service_components", next);
                        }}
                        className={inputClassName()}
                        placeholder="e.g. 2"
                      />
                    </Field>
                    <button
                      type="button"
                      onClick={() => onChange(
                        "service_components",
                        (form.service_components ?? []).filter((_, rowIndex) => rowIndex !== index),
                      )}
                      className="h-[38px] rounded-md border border-slate-200 px-3 text-sm text-slate-600 hover:bg-slate-50"
                      aria-label={`Remove material ${index + 1}`}
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => onChange("service_components", [
                  ...(form.service_components ?? []),
                  { product_code: "", quantity: "1" },
                ])}
                className="w-fit rounded-md border border-[#185FA5] px-3 py-2 text-sm font-medium text-[#185FA5] hover:bg-blue-50"
              >
                Add material
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {!form.is_service && (!form.sell_by_amount || form.manage_stock) ? (
        <>
          <div className="md:col-span-2 xl:col-span-3 border-t border-slate-100 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Inventory</p>
          </div>
          <ProductInventoryFields
            form={form}
            onChange={onChange}
            productUom={selectedUom}
            globalReorderLevel={globalReorderLevel}
            stockReadOnly={mode !== "create"}
            productCode={mode === "edit" ? form.product_code : null}
            includeShelfLocation={includeShelfLocation}
            hotelCatalogue={hotelCatalogue}
            availableLocations={openingStockLocations}
          />
          {mode === "create" &&
          receiveBatchTrackingEnabled &&
          form.track_batch_expiry !== false ? (
            <div className="md:col-span-2 xl:col-span-3 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              <Field label="Batch number *">
                <input
                  className={inputClassName()}
                  value={form.opening_batch_no ?? ""}
                  onChange={(e) => onChange("opening_batch_no", e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field label="Expiry date *">
                <input
                  className={inputClassName()}
                  type="date"
                  value={form.opening_expiry_date ?? ""}
                  onChange={(e) => onChange("opening_expiry_date", e.target.value)}
                />
              </Field>
              <p className="sm:col-span-2 text-xs text-slate-500">
                Required when you enter opening stock.
              </p>
            </div>
          ) : null}
          {mode === "create" && form.track_imei ? (
            <div className="md:col-span-2 xl:col-span-3 grid gap-3 rounded-lg border border-blue-200 bg-blue-50/50 p-4">
              <p className="text-sm font-medium text-slate-800">Opening device IMEIs</p>
              <p className="text-xs text-slate-600">
                Add one IMEI for each device, or import CSV / Excel with one IMEI per row.
                Opening stock counts update automatically from each location&apos;s IMEI list.
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                <SerializedImeiInput
                  label="Shop device IMEIs"
                  value={form.opening_shop_imeis}
                  onChange={(value) => {
                    onChange("opening_shop_imeis", value);
                    for (const [field, count] of Object.entries(
                      serializedOpeningStockFields(value, "shop", selectedUom),
                    )) {
                      onChange(field, count);
                    }
                  }}
                />
                {openingStockLocations.includes("store") ? (
                  <SerializedImeiInput
                    label="Store / warehouse device IMEIs"
                    value={form.opening_store_imeis}
                    onChange={(value) => {
                      onChange("opening_store_imeis", value);
                      for (const [field, count] of Object.entries(
                        serializedOpeningStockFields(value, "store", selectedUom),
                      )) {
                        onChange(field, count);
                      }
                    }}
                  />
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {mode === "edit" ? (
        <div className="md:col-span-2 xl:col-span-3 border-t border-slate-100 pt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Status</p>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="product_status"
                checked={form.is_active}
                onChange={() => onChange("is_active", true)}
              />
              Active
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="product_status"
                checked={!form.is_active}
                onChange={() => onChange("is_active", false)}
              />
              Inactive
            </label>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Inactive products move to Deleted products and are hidden from POS, backoffice sell, and mobile sales.
          </p>
        </div>
      ) : null}
    </div>
  );
});

export function ProductFormPageShell(props) {
  return <CustomerFormPageShell {...props} />;
}

export function ProductFormCard(props) {
  return <CustomerFormCard {...props} />;
}
