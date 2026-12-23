"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAppRouter } from "@/lib/use-app-router";
import { useGlobalBranchId } from "@/hooks/use-global-branch-id";
import { useBranchScope } from "@/hooks/use-branch-scope";
import { apiRequest, ApiError } from "@/lib/api";
import { buildPageParams, parsePaginator } from "@/lib/paginated-api";
import { useListUrlSearch, useListQueryPage } from "@/lib/use-list-url-search";
import { readProductsListState, writeProductsListState } from "@/lib/products-list-state";
import { DeleteProductDialog } from "@/components/products/delete-product-dialog";
import { BulkMoveProductsDialog } from "@/components/products/bulk-move-products-dialog";
import { ProductImportExport } from "@/components/products/product-import-export";
import {
  KraProductUploadToolbar,
  normalizeKraFailedProducts,
  submitKraProductRegistration,
} from "@/components/products/kra-product-upload-bar";
import { useQueuedTask } from "@/lib/use-queued-task";
import { baseToDisplayQty, formatDisplayQty, formatMixedStockDisplay } from "@/lib/stock-uom";
import { formatOrgCurrency } from "@/lib/format";
import {
  FilterSelect,
  FilterToolbar,
  formatShortDate,
  PaginationBar,
  ActiveSortChip,
  SortableColumnHeader,
  PrimaryLink,
  SearchInput,
  SECONDARY_BTN_CLASS,
  StatCard,
  TABLE_BODY_ROW_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_SECTION_ROW_CLASS,
  TABLE_SHELL_CLASS,
  inputClassName,
  FILTER_CONTROL_CLASS,
} from "@/components/catalog/catalog-shared";
import { resolveProductAudit } from "@/lib/product-audit";
import { PermissionGate } from "@/components/permission-gate";
import { P } from "@/lib/permission-codes";
import { isKraDeviceEnabled } from "@/lib/finance-settings";
import {
  activeProductBranches,
  isMultiBranchCatalog,
  defaultProductBranchId,
} from "@/lib/catalog-scope";
import { useAuth } from "@/contexts/auth-context";
import { useTabWorkspace } from "@/contexts/tab-workspace-context";
import {
  hotelCatalogueListCopy,
  catalogueStockColumnLabels,
  isHotelCatalogueContext,
  isStyleSizeCatalogue,
  productImagesEnabled,
  retailCatalogueListCopy,
  groupProductsByStyle,
} from "@/lib/catalog-mode";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { loadReferenceDataPhased } from "@/lib/paginated-fetch";
import {
  fetchBranchesCached,
  fetchCategoriesCached,
  fetchSubCategoriesCached,
  fetchSuppliersByIds,
  fetchUomsCached,
  fetchUsersCached,
  fetchVatsCached,
  fetchRetailPackagesForProductCodes,
} from "@/lib/reference-data-cache";
import { PosSearchableSelect } from "@/components/sales/pos-searchable-select";
import {
  BatchActionBar,
  BatchDeleteButton,
  TableRowSelectCell,
  TableSelectAllHeader,
  runSequentialActions,
  runSequentialDeletes,
  usePageRowSelection,
} from "@/components/catalog/table-row-selection";
import { useConfirm } from "@/lib/use-confirm";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/notify";
import { SEARCH_TOO_LONG_MESSAGE } from "@/lib/search-length";
import { useListPageSize, useTableSort } from "@/lib/use-list-page-controls";
import { productExportColumnsFromVisibleIds } from "@/lib/catalog-list-export-columns";
import { productCatalogColumnsWithAttributes } from "@/lib/product-catalog-columns";
import { availableStockLocations } from "@/lib/inventory-settings";
import { ProductNameCell } from "@/components/products/product-name-cell";
import { productSellByAmountPriceLabel } from "@/lib/sell-by-amount";
import { mergeSalesSettings } from "@/lib/sales-settings";

const COLUMN_STORAGE_KEY = "centrix-erp-products-visible-columns";
const SORT_STORAGE_KEY = "centrix-erp-products-sort";

const PRODUCT_COLUMNS = [
  { id: "product", label: "Product name", defaultVisible: true, required: true, sortKey: "product_name" },
  { id: "branch", label: "Branch", defaultVisible: false },
  { id: "unit_price", label: "Unit price (KES)", defaultVisible: true, align: "right", sortKey: "unit_price" },
  { id: "intermediary_price", label: "Intermediary price (KES)", defaultVisible: true, required: true, align: "right" },
  { id: "cost_price", label: "Cost price (KES)", defaultVisible: true, align: "right", sortKey: "last_cost_price" },
  { id: "discount", label: "Discount", defaultVisible: true },
  { id: "weight", label: "Weight", defaultVisible: false, align: "right", sortKey: "product_weight" },
  { id: "shop", label: "Shop", defaultVisible: true, align: "center" },
  { id: "store", label: "Store", defaultVisible: true, align: "center" },
  { id: "reorder", label: "Reorder level", defaultVisible: false, align: "right", sortKey: "reorder_point" },
  { id: "supplier", label: "Supplier", defaultVisible: false },
  { id: "vat", label: "VAT", defaultVisible: true },
  { id: "pricing", label: "Pricing", defaultVisible: true },
  { id: "updated", label: "Updated by", defaultVisible: true },
  { id: "actions", label: "Actions", defaultVisible: true, required: true, align: "center" },
];

function defaultVisibleColumnIds(columns = PRODUCT_COLUMNS) {
  return columns.filter((c) => c.defaultVisible).map((c) => c.id);
}

function normalizeColumnIds(ids, columns = PRODUCT_COLUMNS) {
  if (!Array.isArray(ids)) {
    return defaultVisibleColumnIds(columns);
  }
  const valid = new Set(columns.map((c) => c.id));
  const selected = new Set(ids.filter((id) => valid.has(id)));
  for (const col of columns) {
    if (col.required) selected.add(col.id);
  }
  const normalized = columns
    .filter((col) => selected.has(col.id))
    .map((col) => col.id);
  return normalized.length ? normalized : defaultVisibleColumnIds(columns);
}

function readStoredColumnIds(columns = PRODUCT_COLUMNS) {
  if (typeof window === "undefined") return defaultVisibleColumnIds(columns);
  try {
    const raw = localStorage.getItem(COLUMN_STORAGE_KEY);
    if (!raw) return defaultVisibleColumnIds(columns);
    return normalizeColumnIds(JSON.parse(raw), columns);
  } catch {
    return defaultVisibleColumnIds(columns);
  }
}

function alignClass(align) {
  if (align === "right") return "text-right";
  if (align === "center") return "text-center";
  return "text-left";
}

function formatMoneyAmount(value) {
  if (value == null || value === "") return "—";
  return formatOrgCurrency(value);
}

function formatQty(value) {
  if (value == null || value === "") return "—";
  return formatDisplayQty(value);
}

function formatDiscount(product) {
  const type = product.discount_type === "fixed" ? "fixed" : "percentage";
  const pct = Number(product.discount_percentage ?? 0);
  const val = Number(product.discount_value ?? 0);
  if (type === "fixed") {
    if (val === 0) return "—";
    return formatMoneyAmount(val);
  }
  if (pct === 0) return "—";
  return `${pct}%`;
}

function effectiveReorderPoint(product, globalThreshold) {
  const rp = Number(product.reorder_point ?? 0);
  return rp > 0 ? rp : Number(globalThreshold ?? 0);
}


function UserDateCell({ name, date }) {
  return (
    <div>
      <p className="font-medium text-[var(--theme-text)]">{name || "—"}</p>
      <p className="theme-subtext text-xs">{formatShortDate(date)}</p>
    </div>
  );
}

function locationStockStatus(qty, reorderPoint) {
  if (qty <= 0) return "out_of_stock";
  if (reorderPoint > 0 && qty <= reorderPoint) return "low_stock";
  return "in_stock";
}

function sameProductValue(products, getValue) {
  const first = getValue(products[0]);
  return products.every((product) => String(getValue(product) ?? "") === String(first ?? ""));
}

function commonProductLabel(products, getValue, formatValue = (value) => String(value ?? "—")) {
  return sameProductValue(products, getValue) ? formatValue(getValue(products[0])) : "Varies";
}

function vatTreatment(vat) {
  if (!vat) return "—";
  const rate = Number(vat.vat_percentage ?? 0);
  if (Number.isFinite(rate) && rate > 0) return "Vatable";
  return "Invatable";
}

function resolveWeight(product, uom, retailPackage) {
  if (product.product_weight != null && product.product_weight !== "") {
    return Number(product.product_weight);
  }
  if (retailPackage?.max_qty_measure != null && retailPackage?.max_uom_measure === "kg") {
    return Number(retailPackage.max_qty_measure);
  }
  if (uom && Number(uom.conversion_factor ?? 1) > 1) {
    return Number(uom.conversion_factor);
  }
  if (retailPackage?.max_qty_measure != null) {
    return Number(retailPackage.max_qty_measure);
  }
  return null;
}

function isChannelEnabled(value) {
  return value === true || value === 1 || value === "1" || value === "true";
}

function enrichProduct(
  product,
  subById,
  catById,
  vatById,
  uomById,
  supplierById,
  retailByCode,
  globalThreshold,
  hotelCatalogue = false,
  availableLocations = ["shop", "store"],
) {
  const sub = subById.get(String(product.subcategory_id ?? ""));
  const cat = sub ? catById.get(String(sub.category_id ?? "")) : null;
  const vat = vatById.get(String(product.vat_id ?? ""));
  const uom = uomById.get(String(product.unit_id ?? ""));
  const supplier = supplierById.get(String(product.supplier_id ?? ""));
  const retailPackage = retailByCode.get(product.product_code);
  const managesStock = product.manage_stock !== false && product.manage_stock !== 0;
  const shop = managesStock
    ? Number(
        product.branch_stock?.shop_available ??
          product.stock_available_shop ??
          product.branch_stock?.shop_quantity ??
          product.stock_on_hand_shop ??
          product.stock_in_shop ??
          0,
      )
    : null;
  const store = managesStock
    ? Number(
        product.branch_stock?.store_available ??
          product.stock_available_store ??
          product.branch_stock?.store_quantity ??
          product.stock_on_hand_store ??
          product.stock_in_store ??
          0,
      )
    : null;
  const reorderPoint = effectiveReorderPoint(product, globalThreshold);
  const isActive = !product.deleted_at;
  const uomLabel = uom?.uom_type || uom?.full_name || "—";

  const totalStock = availableLocations.reduce(
    (total, location) => total + (location === "shop" ? shop : store),
    0,
  );
  let stockStatus = managesStock ? "in_stock" : "not_managed";
  if (managesStock) {
    if (totalStock <= 0) stockStatus = "out_of_stock";
    else if (reorderPoint > 0 && totalStock <= reorderPoint) stockStatus = "low_stock";
  }

  const pricing =
    product.sell_on_retail === 1 || product.sell_on_retail === true ? "Sells W/R" : "Wholesale";
  const menuChannels = [
    isChannelEnabled(product.sell_on_bar) ? "Bar" : null,
    isChannelEnabled(product.sell_on_hotel) ? "Hotel" : null,
  ].filter(Boolean);

  return {
    ...product,
    category_id: cat?.id,
    category_name: cat?.category_name ?? "Uncategorised",
    subcategory_name: sub?.subcategory_name ?? "General",
    vat_rate: vat?.vat_percentage,
    vat_code: vat?.vat_code,
    vat_treatment: vatTreatment(vat),
    uom_label: uom?.full_name ?? "—",
    uom_type: uomLabel,
    uom_factor: Number(uom?.conversion_factor ?? 1),
    product_uom: uom ?? null,
    supplier_name: supplier?.supplier_name ?? "—",
    display_weight: resolveWeight(product, uom, retailPackage),
    is_active: isActive,
    effective_reorder_point: reorderPoint,
    uses_global_reorder: Number(product.reorder_point ?? 0) <= 0,
    stock_status: stockStatus,
    shop_stock_status: managesStock ? locationStockStatus(shop, reorderPoint) : "not_managed",
    store_stock_status: managesStock ? locationStockStatus(store, reorderPoint) : "not_managed",
    pricing,
    menu_channels: menuChannels,
    menu_channels_label: menuChannels.length ? menuChannels.join(", ") : "Not on POS",
    hotel_catalogue: hotelCatalogue,
    shop_qty: shop,
    store_qty: store,
  };
}

function groupProducts(products) {
  const tree = new Map();
  for (const p of products) {
    if (!tree.has(p.category_name)) tree.set(p.category_name, new Map());
    const subs = tree.get(p.category_name);
    if (!subs.has(p.subcategory_name)) subs.set(p.subcategory_name, []);
    subs.get(p.subcategory_name).push(p);
  }
  return tree;
}

export function ProductsScreen({ mode = "catalogue" } = {}) {
  const deletedMode = mode === "deleted";
  const router = useAppRouter();
  const confirm = useConfirm();
  const { capabilities, organization, user, isOrgWide, hasPermission, isOrgAdmin } = useAuth();
  const salesSettings = mergeSalesSettings(capabilities?.module_settings);
  const retailPricingEnabled = Boolean(salesSettings.enable_retail_pricing);
  const intermediaryPriceEnabled = Boolean(salesSettings.sales_rep_stock_enabled);
  const globalBranchId = useGlobalBranchId();
  const { showBranchFilter } = useBranchScope();
  const { workspaceId } = useTabWorkspace();
  const hotelCatalogue = isHotelCatalogueContext(capabilities, workspaceId);
  const canViewCostPrice =
    Boolean(isOrgAdmin) ||
    Boolean(user?.is_super_admin) ||
    hasPermission("catalogue.cost_price.view");
  const styleSizeCatalogue = isStyleSizeCatalogue(capabilities, organization);
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const showProductImages = productImagesEnabled(capabilities, workspaceId);
  const listCopy = deletedMode
    ? {
        title: hotelCatalogue ? "Deleted menu products" : "Deleted products",
        subtitle:
          "Soft-deleted catalogue items. Restore them to the catalogue, or permanently delete.",
        addLabel: null,
      }
    : hotelCatalogue
      ? hotelCatalogueListCopy()
      : styleSizeCatalogue
        ? {
            title: "Products",
            subtitle:
              "Style & size catalogue: one product name with sizes. Each size is a separate stock SKU.",
            addLabel: "Add single product",
          }
        : retailCatalogueListCopy();
  const multiBranch = isMultiBranchCatalog(capabilities);
  const kraDeviceEnabled = !deletedMode && isKraDeviceEnabled(capabilities?.module_settings, capabilities);
  const selectionEnabled = true;
  const [products, setProducts] = useState([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [catalogStats, setCatalogStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [subCategories, setSubCategories] = useState([]);
  const [vats, setVats] = useState([]);
  const [uoms, setUoms] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [retailPackages, setRetailPackages] = useState([]);
  const [globalReorderThreshold, setGlobalReorderThreshold] = useState(null);
  const [branches, setBranches] = useState([]);
  const [stockBranchId, setStockBranchId] = useState("");
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [error, setError] = useState(null);
  const [referenceWarning, setReferenceWarning] = useState(null);
  const [productAttributeDefinitions, setProductAttributeDefinitions] = useState([]);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletingProduct, setDeletingProduct] = useState(null);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  const { search, setSearch, debouncedSearch } = useListUrlSearch();
  const searchParams = useSearchParams();
  const listStateRestored = useRef(false);
  const listStateReady = useRef(false);
  const [pendingRestoredQ, setPendingRestoredQ] = useState(null);
  const loadSeqRef = useRef(0);
  const [subCategoryFilter, setSubCategoryFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");
  const [pricingFilter, setPricingFilter] = useState("all");
  // Catalogue is active-only; deleted products live on /products/deleted.
  const [activeFilter, setActiveFilter] = useState(deletedMode ? "inactive" : "active");
  const [page, setPage] = useState(1);
  const { pageSize, setPageSize } = useListPageSize(10);
  const { sort, sortDir, sortActive, toggleSort, clearSort } = useTableSort(SORT_STORAGE_KEY);
  const {
    selectedIds: selected,
    selectedCount,
    toggleOne,
    toggleAllOnPage,
    clearSelection,
    isAllOnPageSelected,
    isSomeOnPageSelected,
  } = usePageRowSelection();
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchRestoring, setBatchRestoring] = useState(false);
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [bulkMoveOperation, setBulkMoveOperation] = useState("move");
  const [bulkMoveSaving, setBulkMoveSaving] = useState(false);
  const [bulkMoveError, setBulkMoveError] = useState(null);
  const [kraUploadBusy, setKraUploadBusy] = useState(false);
  const [kraUploadMessage, setKraUploadMessage] = useState(null);
  const [kraUploadError, setKraUploadError] = useState(null);
  const [kraFailedProducts, setKraFailedProducts] = useState([]);
  const { runQueuedTask: runKraTask, overlayNode: kraOverlay } = useQueuedTask(
    "Please wait while products are registered on the KRA device…",
  );
  const [collapsed, setCollapsed] = useState(new Set());
  const [visibleColumnIds, setVisibleColumnIds] = useState(() => readStoredColumnIds());
  const [columnsOpen, setColumnsOpen] = useState(false);
  const productColumns = useMemo(
    () => productCatalogColumnsWithAttributes(PRODUCT_COLUMNS, productAttributeDefinitions),
    [productAttributeDefinitions],
  );

  const effectiveStockBranchId = useMemo(() => {
    if (globalBranchId) return Number(globalBranchId);
    if (!isOrgWide() && user?.branch_id) return Number(user.branch_id);
    const parsed = Number(stockBranchId);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [globalBranchId, isOrgWide, stockBranchId, user?.branch_id]);

  useEffect(() => {
    if (globalBranchId) {
      setStockBranchId(globalBranchId);
      return;
    }
    if (multiBranch && isOrgWide()) {
      setStockBranchId("");
      return;
    }
    if (!isOrgWide() && user?.branch_id) {
      setStockBranchId(String(user.branch_id));
      return;
    }
    setStockBranchId(defaultProductBranchId(capabilities, user, branches, globalBranchId));
  }, [globalBranchId, isOrgWide, multiBranch, user?.branch_id, capabilities, user, branches]);

  useEffect(() => {
    if (listStateRestored.current) return;
    listStateRestored.current = true;

    if (deletedMode) {
      listStateReady.current = true;
      return;
    }

    const saved = readProductsListState();
    if (!saved) {
      listStateReady.current = true;
      return;
    }

    setPendingRestoredQ(saved.q ?? "");

    const urlQ = (searchParams.get("q") ?? "").trim();
    if (!urlQ && saved.q) {
      const params = new URLSearchParams(searchParams.toString());
      params.set("q", saved.q);
      router.replace(`/products?${params.toString()}`, { scroll: false });
    } else if (urlQ) {
      setPendingRestoredQ(null);
    }

    if (saved.subCategoryFilter) setSubCategoryFilter(saved.subCategoryFilter);
    if (saved.stockFilter) setStockFilter(saved.stockFilter);
    if (saved.pricingFilter) setPricingFilter(saved.pricingFilter);
    if (saved.stockBranchId && !globalBranchId && !isOrgWide() && !user?.branch_id) {
      setStockBranchId(saved.stockBranchId);
    }
    if (saved.pageSize) setPageSize(saved.pageSize);
    if (saved.page && saved.page > 1) setPage(saved.page);
    listStateReady.current = true;
  }, [deletedMode, globalBranchId, isOrgWide, router, searchParams, setPageSize, user?.branch_id]);

  useEffect(() => {
    setActiveFilter(deletedMode ? "inactive" : "active");
  }, [deletedMode]);

  useEffect(() => {
    if (!listStateReady.current || deletedMode) return;
    writeProductsListState({
      q: debouncedSearch.trim(),
      subCategoryFilter,
      stockFilter,
      pricingFilter,
      activeFilter: "active",
      stockBranchId,
      page,
      pageSize,
    });
  }, [
    deletedMode,
    debouncedSearch,
    subCategoryFilter,
    stockFilter,
    pricingFilter,
    stockBranchId,
    page,
    pageSize,
  ]);

  useEffect(() => {
    setVisibleColumnIds((previous) => normalizeColumnIds(previous, productColumns));
  }, [productColumns]);

  useEffect(() => {
    localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(visibleColumnIds));
  }, [visibleColumnIds]);

  useEffect(() => {
    if (deletedMode || !user?.organization_id) return undefined;
    let cancelled = false;
    void apiRequest("/product-attributes", {
      searchParams: effectiveStockBranchId ? { branch_id: effectiveStockBranchId } : {},
      loading: false,
      reportIssues: false,
    })
      .then((response) => {
        if (cancelled) return;
        const rows = response?.data ?? response ?? [];
        setProductAttributeDefinitions(Array.isArray(rows) ? rows : []);
      })
      .catch((loadError) => {
        if (cancelled) return;
        setProductAttributeDefinitions([]);
        notifyWarning(
          loadError instanceof Error
            ? `Custom product columns could not be loaded: ${loadError.message}`
            : "Custom product columns could not be loaded.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [deletedMode, effectiveStockBranchId, user?.organization_id]);

  const stockLabels = useMemo(() => catalogueStockColumnLabels(hotelCatalogue), [hotelCatalogue]);
  const hasMultipleBranches = activeProductBranches(branches).length > 1;
  const visibleColumns = useMemo(
    () =>
      visibleColumnIds
        .filter((id) => {
          if (id === "branch" && !hasMultipleBranches) return false;
          if (id === "cost_price" && !canViewCostPrice) return false;
          if (id === "intermediary_price" && !intermediaryPriceEnabled) return false;
          if (id === "shop") return availableLocations.includes("shop");
          if (id === "store") return availableLocations.includes("store");
          if (id === "pricing" && !retailPricingEnabled && !hotelCatalogue) return false;
          return true;
        })
        .map((id) => {
          const col = productColumns.find((c) => c.id === id);
          if (!col) return null;
          if (hotelCatalogue && col.id === "pricing") {
            return { ...col, label: "Menu channels" };
          }
          if (hotelCatalogue && col.id === "shop") {
            return { ...col, label: stockLabels.shop };
          }
          if (hotelCatalogue && col.id === "store") {
            return { ...col, label: stockLabels.store };
          }
          return col;
        })
        .filter(Boolean),
    [
      availableLocations,
      visibleColumnIds,
      productColumns,
      hotelCatalogue,
      retailPricingEnabled,
      intermediaryPriceEnabled,
      stockLabels,
      hasMultipleBranches,
      canViewCostPrice,
    ],
  );
  const exportColumns = useMemo(
    () =>
      productExportColumnsFromVisibleIds(
        visibleColumnIds.filter((id) =>
          id === "cost_price" && !canViewCostPrice
            ? false
            : id === "intermediary_price" && !intermediaryPriceEnabled
            ? false
            : id === "branch" && !hasMultipleBranches
            ? false
            : id === "shop" || id === "store"
            ? availableLocations.includes(id)
            : id === "pricing" && !retailPricingEnabled && !hotelCatalogue
              ? false
              : true,
        ),
        { hotelCatalogue, extraAttributeDefinitions: productAttributeDefinitions },
      ),
    [
      availableLocations,
      visibleColumnIds,
      hotelCatalogue,
      retailPricingEnabled,
      intermediaryPriceEnabled,
      hasMultipleBranches,
      canViewCostPrice,
      productAttributeDefinitions,
    ],
  );
  const pickerColumns = useMemo(
    () =>
      productColumns.map((col) => {
        if (col.id === "branch" && !hasMultipleBranches) return null;
        if (col.id === "cost_price" && !canViewCostPrice) return null;
        if (col.id === "intermediary_price" && !intermediaryPriceEnabled) return null;
        if (col.id === "shop" && !availableLocations.includes("shop")) return null;
        if (col.id === "store" && !availableLocations.includes("store")) return null;
        if (col.id === "pricing" && !retailPricingEnabled && !hotelCatalogue) return null;
        if (!hotelCatalogue) return col;
        if (col.id === "pricing") return { ...col, label: "Menu channels" };
        if (col.id === "shop") return { ...col, label: stockLabels.shop };
        if (col.id === "store") return { ...col, label: stockLabels.store };
        return col;
      }).filter(Boolean),
    [
      availableLocations,
      hotelCatalogue,
      intermediaryPriceEnabled,
      retailPricingEnabled,
      stockLabels,
      hasMultipleBranches,
      productColumns,
      canViewCostPrice,
    ],
  );

  const tableColCount = 1 + visibleColumns.length;

  const loadReferenceData = useCallback(async () => {
    setReferenceWarning(null);
    try {
      // Critical filters for the toolbar — do not await VATs/UOMs/users before paint.
      const { criticalResults } = await loadReferenceDataPhased({
        critical: [
          () => fetchCategoriesCached(user?.organization_id).then((data) => ({ data })),
          () => fetchSubCategoriesCached(user?.organization_id).then((data) => ({ data })),
          () =>
            fetchBranchesCached(user?.organization_id)
              .then((data) => ({ data }))
              .catch(() => ({ data: [] })),
        ],
        deferred: [],
        concurrency: 3,
      });

      const [catRes, subRes, branchRes] = criticalResults;
      setCategories(catRes.data ?? []);
      setSubCategories(subRes.data ?? []);
      setBranches(branchRes.data ?? []);
    } catch (e) {
      setReferenceWarning(
        e instanceof Error ? e.message : "Some catalogue filters could not be loaded.",
      );
    } finally {
      setLoading(false);
    }

    // Deferred refs fill columns/forms after first paint.
    void Promise.all([
      fetchUsersCached(user?.organization_id).catch(() => []),
      fetchVatsCached(user?.organization_id).catch(() => []),
      fetchUomsCached(user?.organization_id).catch(() => []),
      apiRequest("/system-settings", { searchParams: { per_page: 1 } }).catch(() => null),
    ]).then(([usersData, vatsData, uomsData, settingsRes]) => {
      setUsers(usersData ?? []);
      setVats(vatsData ?? []);
      setUoms(uomsData ?? []);
      const settingsRows = settingsRes?.data ?? settingsRes ?? [];
      const settings = Array.isArray(settingsRows) ? settingsRows[0] : settingsRows;
      const threshold = settings?.global_low_stock_threshold;
      setGlobalReorderThreshold(
        threshold != null && threshold !== "" ? Number(threshold) : null,
      );
    });
  }, [user?.organization_id]);

  // Resolve supplier names for the current page only (no full org crawl).
  useEffect(() => {
    if (!user?.organization_id) return;
    if (!visibleColumnIds.includes("supplier")) return;
    const ids = products
      .map((p) => p.supplier_id)
      .filter((id) => id != null && id !== "");
    if (ids.length === 0) return;

    let cancelled = false;
    void fetchSuppliersByIds(user.organization_id, ids)
      .then((rows) => {
        if (cancelled) return;
        setSuppliers((prev) => {
          const map = new Map(prev.map((s) => [String(s.id), s]));
          for (const row of rows) {
            map.set(String(row.id), row);
          }
          return [...map.values()];
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.organization_id, visibleColumnIds, products]);

  // Warm catalogue form refs after list paint — exclude full supplier crawl.
  useEffect(() => {
    const orgId = user?.organization_id;
    void Promise.all([
      fetchCategoriesCached(orgId),
      fetchSubCategoriesCached(orgId),
      fetchVatsCached(orgId),
      fetchUomsCached(orgId),
      fetchBranchesCached(orgId),
    ]).catch(() => {});
  }, [user?.organization_id]);

  const loadCatalogStats = useCallback(async () => {
    if (deletedMode) {
      setCatalogStats(null);
      return;
    }
    try {
      const statsRes = await apiRequest("/products/catalog-summary", {
        searchParams: effectiveStockBranchId ? { branch_id: effectiveStockBranchId } : {},
      });
      setCatalogStats(statsRes);
    } catch {
      setCatalogStats(null);
    }
  }, [deletedMode, effectiveStockBranchId]);

  const filterKey = useMemo(
    () =>
      JSON.stringify({
        debouncedSearch,
        subCategoryFilter,
        stockFilter,
        pricingFilter,
        deletedMode,
        effectiveStockBranchId,
        pageSize,
        sort,
        sortDir,
      }),
    [
      debouncedSearch,
      subCategoryFilter,
      stockFilter,
      pricingFilter,
      deletedMode,
      effectiveStockBranchId,
      pageSize,
      sort,
      sortDir,
    ],
  );

  const queryPage = useListQueryPage(page, setPage, filterKey, {
    pause: pendingRestoredQ !== null,
  });

  const loadProducts = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    setListLoading(true);
    setError(null);
    try {
      const searchParams = buildPageParams({
        page: queryPage,
        perPage: pageSize,
        q: debouncedSearch,
        sort,
        sortDir,
        filters: {
          subcategory_id: subCategoryFilter !== "all" ? subCategoryFilter : undefined,
        },
        extra: {
          status: deletedMode ? "inactive" : "active",
          stock_status: stockFilter !== "all" ? stockFilter : undefined,
          pricing: pricingFilter !== "all" ? pricingFilter : undefined,
          branch_id: effectiveStockBranchId ?? undefined,
          fields: "lean",
        },
      });
      const prodRes = await apiRequest("/products", { searchParams, loading: false });
      if (requestId !== loadSeqRef.current) return;
      const parsed = parsePaginator(prodRes);
      // Product API already overlays live branch stock with reservations deducted
      // (stock_available_*). Do not merge stock-on-hand — that report's on-hand
      // quantities were overwriting available and disagreeing with mobile.
      setProducts(parsed.items);
      setTotalProducts(parsed.total);
      setTotalPages(parsed.totalPages);
      setHasLoadedOnce(true);

      const codes = parsed.items.map((p) => p.product_code).filter(Boolean);
      if (codes.length && !hotelCatalogue) {
        void fetchRetailPackagesForProductCodes(codes)
          .then((rows) => {
            if (requestId !== loadSeqRef.current) return;
            setRetailPackages((prev) => {
              const map = new Map(prev.map((r) => [r.product_code, r]));
              for (const row of rows) map.set(row.product_code, row);
              return [...map.values()];
            });
          })
          .catch(() => {});
      } else if (hotelCatalogue) {
        setRetailPackages([]);
      }
    } catch (e) {
      if (requestId !== loadSeqRef.current) return;
      if (e instanceof ApiError && e.body?.code === "search_too_long") {
        notifyWarning(e.message || SEARCH_TOO_LONG_MESSAGE);
        return;
      }
      setError(e instanceof Error ? e.message : "Failed to load products");
    } finally {
      if (requestId === loadSeqRef.current) {
        setListLoading(false);
      }
    }
  }, [
    queryPage,
    pageSize,
    debouncedSearch,
    subCategoryFilter,
    stockFilter,
    pricingFilter,
    deletedMode,
    effectiveStockBranchId,
    sort,
    sortDir,
    hotelCatalogue,
  ]);

  const reloadAll = useCallback(async () => {
    await Promise.all([
      loadReferenceData(),
      loadProducts(),
      loadCatalogStats(),
    ]);
  }, [loadReferenceData, loadProducts, loadCatalogStats]);

  useTabAwareDataLoad(loadReferenceData);

  const productsDepsKey = `${filterKey}|${queryPage}|${pageSize}|${sort}|${sortDir}`;
  useTabAwareDataLoad(loadProducts, {
    depsKey: productsDepsKey,
    hasData: hasLoadedOnce || products.length > 0,
    softEvictMs: 20_000,
  });

  useTabAwareDataLoad(loadCatalogStats, { softEvictMs: 30_000 });

  function openDeleteDialog(product) {
    setDeletingProduct(product);
    setDeleteError(null);
    setDeleteOpen(true);
  }

  async function confirmDelete() {
    if (!deletingProduct) return;
    setDeleteSaving(true);
    setDeleteError(null);
    try {
      await apiRequest(`/products/${encodeURIComponent(deletingProduct.product_code)}`, {
        method: "DELETE",
      });
      setDeleteOpen(false);
      setDeletingProduct(null);
      notifySuccess(
        deletedMode
          ? "Product permanently deleted"
          : "Product moved to Deleted products",
      );
      await reloadAll();
    } catch (e) {
      setDeleteError(e instanceof ApiError ? e.message : "Delete failed");
    } finally {
      setDeleteSaving(false);
    }
  }

  async function restoreProduct(product) {
    if (!product?.product_code) return;
    try {
      await apiRequest(`/products/${encodeURIComponent(product.product_code)}/restore`, {
        method: "POST",
      });
      notifySuccess("Product restored to catalogue");
      await reloadAll();
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Restore failed");
    }
  }

  const subById = useMemo(
    () => new Map(subCategories.map((s) => [String(s.id), s])),
    [subCategories],
  );
  const catById = useMemo(
    () => new Map(categories.map((c) => [String(c.id), c])),
    [categories],
  );
  const vatById = useMemo(() => new Map(vats.map((v) => [String(v.id), v])), [vats]);
  const uomById = useMemo(() => new Map(uoms.map((u) => [String(u.id), u])), [uoms]);
  const supplierById = useMemo(
    () => new Map(suppliers.map((s) => [String(s.id), s])),
    [suppliers],
  );
  const retailByCode = useMemo(
    () => new Map(retailPackages.map((r) => [r.product_code, r])),
    [retailPackages],
  );
  const userById = useMemo(() => new Map(users.map((u) => [String(u.id), u])), [users]);

  const enriched = useMemo(
    () =>
      products.map((p) => {
        const row = enrichProduct(
          p,
          subById,
          catById,
          vatById,
          uomById,
          supplierById,
          retailByCode,
          globalReorderThreshold,
          hotelCatalogue,
          availableLocations,
        );
        const audit = resolveProductAudit(p, userById);
        return {
          ...row,
          audit_name: audit.name,
          audit_date: audit.date,
        };
      }),
    [
      products,
      subById,
      catById,
      vatById,
      uomById,
      supplierById,
      retailByCode,
      globalReorderThreshold,
      hotelCatalogue,
      availableLocations,
      userById,
    ],
  );

  const buildExportSearchParams = useCallback(() => {
    return buildPageParams({
      page: 1,
      perPage: 200,
      q: debouncedSearch,
      filters: {
        subcategory_id: subCategoryFilter !== "all" ? subCategoryFilter : undefined,
      },
      extra: {
        status: deletedMode ? "inactive" : "active",
        stock_status: stockFilter !== "all" ? stockFilter : undefined,
        pricing: pricingFilter !== "all" ? pricingFilter : undefined,
        branch_id: effectiveStockBranchId ?? undefined,
      },
    });
  }, [
    deletedMode,
    debouncedSearch,
    effectiveStockBranchId,
    pricingFilter,
    stockFilter,
    subCategoryFilter,
  ]);

  const stats = useMemo(() => {
    const total = styleSizeCatalogue
      ? catalogStats?.catalogue_products ?? catalogStats?.total ?? 0
      : catalogStats?.total ?? 0;
    const active = styleSizeCatalogue
      ? catalogStats?.catalogue_products ?? catalogStats?.active ?? total
      : catalogStats?.active ?? total;
    return {
      total,
      active,
      activePct: total ? ((active / total) * 100).toFixed(1) : "0",
      lowStock: catalogStats?.low_stock ?? 0,
      outOfStock: catalogStats?.out_of_stock ?? 0,
    };
  }, [catalogStats, styleSizeCatalogue]);

  const safePage = Math.min(page, totalPages);
  const pageSlice = enriched;
  const grouped = useMemo(() => groupProducts(pageSlice), [pageSlice]);
  const showCategoryHeaders = true;
  const kraFailedCodeSet = useMemo(
    () => new Set(kraFailedProducts.map((row) => String(row.product_code || "").trim()).filter(Boolean)),
    [kraFailedProducts],
  );
  const pageRowIds = useMemo(() => pageSlice.map((p) => p.product_code), [pageSlice]);
  const allOnPageSelected = isAllOnPageSelected(pageRowIds);
  const someOnPageSelected = isSomeOnPageSelected(pageRowIds);
  const showInitialLoading = !hasLoadedOnce && listLoading;

  const subcategorySelectOptions = useMemo(() => {
    const options = [{ value: "all", label: "Categories" }];
    const byCat = new Map();
    for (const s of subCategories) {
      const catId = String(s.category_id ?? "");
      if (!byCat.has(catId)) byCat.set(catId, []);
      byCat.get(catId).push(s);
    }
    for (const [catId, subs] of byCat) {
      const cat = categories.find((c) => String(c.id) === catId);
      options.push({
        value: `hdr-${catId}`,
        label: cat?.category_name ?? "Uncategorized",
        isHeader: true,
      });
      for (const s of [...subs].sort((a, b) =>
        String(a.subcategory_name ?? "").localeCompare(String(b.subcategory_name ?? "")),
      )) {
        options.push({ value: String(s.id), label: s.subcategory_name });
      }
    }
    return options;
  }, [subCategories, categories]);

  useEffect(() => {
    if (pendingRestoredQ === null) return;
    if (debouncedSearch.trim() === pendingRestoredQ.trim()) {
      setPendingRestoredQ(null);
    }
  }, [debouncedSearch, pendingRestoredQ]);

  const activeSortLabel = useMemo(() => {
    if (!sort) return null;
    const col = productColumns.find((c) => c.sortKey === sort);
    const dir = sortDir === "desc" ? "high to low" : "low to high";
    return col ? `${col.label} (${dir})` : null;
  }, [productColumns, sort, sortDir]);

  function handleSort(columnId) {
    const col = productColumns.find((c) => c.id === columnId);
    if (!col?.sortKey) return;
    toggleSort(col.sortKey);
    setPage(1);
  }

  function handlePageSizeChange(size) {
    setPageSize(size);
    setPage(1);
  }

  function toggleSection(key) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function isCollapsed(key) {
    return collapsed.has(key);
  }

  function toggleColumn(id) {
    const col = productColumns.find((c) => c.id === id);
    if (!col || col.required) return;
    setVisibleColumnIds((prev) => {
      if (prev.includes(id)) {
        if (prev.filter((x) => x !== id).length < 1) return prev;
        return prev.filter((x) => x !== id);
      }
      const next = [...prev, id];
      return productColumns.filter((c) => next.includes(c.id)).map((c) => c.id);
    });
  }

  function resetColumns() {
    setVisibleColumnIds(defaultVisibleColumnIds(productColumns));
  }

  async function deleteSelectedProducts() {
    const ids = [...selected];
    if (ids.length === 0) return;

    const ok = await confirm({
      title: deletedMode ? "Permanently delete selected products" : "Delete selected products",
      message: deletedMode
        ? `Permanently delete ${ids.length} product${ids.length === 1 ? "" : "s"}? This cannot be undone.`
        : `Move ${ids.length} product${ids.length === 1 ? "" : "s"} to Deleted products? You can restore them later.`,
      confirmLabel: deletedMode ? "Delete permanently" : "Delete",
      destructive: true,
    });
    if (!ok) return;

    setBatchDeleting(true);
    try {
      const byCode = new Map(pageSlice.map((p) => [String(p.product_code), p]));
      const { succeeded, failed } = await runSequentialDeletes({
        ids,
        deleteItem: async (productCode) => {
          await apiRequest(`/products/${encodeURIComponent(productCode)}`, { method: "DELETE" });
        },
      });

      clearSelection();
      await reloadAll();

      if (failed.length === 0) {
        notifySuccess(`Deleted ${succeeded.length} product${succeeded.length === 1 ? "" : "s"}`);
      } else if (succeeded.length === 0) {
        notifyError(failed[0]?.message ?? "Delete failed");
      } else {
        const names = failed
          .slice(0, 3)
          .map((f) => byCode.get(String(f.id))?.product_name ?? f.id)
          .join(", ");
        notifyError(
          `Deleted ${succeeded.length}; ${failed.length} failed${names ? ` (${names})` : ""}`,
        );
      }
    } finally {
      setBatchDeleting(false);
    }
  }

  async function restoreSelectedProducts() {
    const ids = [...selected];
    if (ids.length === 0) return;

    const ok = await confirm({
      title: "Restore selected products",
      message: `Restore ${ids.length} product${ids.length === 1 ? "" : "s"} to the active catalogue?`,
      confirmLabel: "Restore",
    });
    if (!ok) return;

    setBatchRestoring(true);
    try {
      const byCode = new Map(pageSlice.map((p) => [String(p.product_code), p]));
      const { succeeded, failed } = await runSequentialActions({
        items: ids,
        action: (productCode) =>
          apiRequest(`/products/${encodeURIComponent(productCode)}/restore`, {
            method: "POST",
          }),
      });

      clearSelection();
      await reloadAll();

      if (failed.length === 0) {
        notifySuccess(`Restored ${succeeded.length} product${succeeded.length === 1 ? "" : "s"}`);
      } else if (succeeded.length === 0) {
        notifyError(failed[0]?.message ?? "Restore failed");
      } else {
        const names = failed
          .slice(0, 3)
          .map((failure) => byCode.get(String(failure.item))?.product_name ?? failure.item)
          .join(", ");
        notifyError(
          `Restored ${succeeded.length}; ${failed.length} failed${names ? ` (${names})` : ""}`,
        );
      }
    } finally {
      setBatchRestoring(false);
    }
  }

  async function submitSelectedProductsToBranch({ fromBranchId, toBranchId }) {
    const productCodes = [...selected];
    if (productCodes.length === 0) return;

    const assignOnly = bulkMoveOperation === "assign_unassigned";
    const sourceBranch = assignOnly
      ? null
      : branches.find((branch) => Number(branch.id) === fromBranchId);
    const destinationBranch = branches.find((branch) => Number(branch.id) === toBranchId);
    const ok = await confirm({
      title: assignOnly ? "Assign unassigned products?" : "Move selected products and stock?",
      message: assignOnly
        ? `Assign ${productCodes.length} selected product${productCodes.length === 1 ? "" : "s"} to `
          +`${destinationBranch?.branch_name ?? "the destination branch"}? Only products with no `
          +"branch assignment are accepted. Existing stock quantities will not change."
        : `Assign ${productCodes.length} selected product${productCodes.length === 1 ? "" : "s"} to `
          +`${destinationBranch?.branch_name ?? "the destination branch"} and transfer all shop/store `
          +`stock from ${sourceBranch?.branch_name ?? "the source branch"}? Stock in other branches will remain there.`,
      confirmLabel: assignOnly ? "Assign products" : "Move products",
    });
    if (!ok) return;

    setBulkMoveSaving(true);
    setBulkMoveError(null);
    try {
      const result = await apiRequest("/inventory/branch-transfer/products", {
        method: "POST",
        body: {
          operation: bulkMoveOperation,
          ...(assignOnly ? {} : { from_branch_id: fromBranchId }),
          to_branch_id: toBranchId,
          product_codes: productCodes,
        },
      });
      setBulkMoveOpen(false);
      clearSelection();
      await reloadAll();
      if (assignOnly) {
        const assignedCount = Number(result?.assigned_products ?? productCodes.length);
        notifySuccess(
          `Assigned ${assignedCount} product${assignedCount === 1 ? "" : "s"} to `
          +`${destinationBranch?.branch_name ?? "the selected branch"}. Stock quantities were not changed.`,
        );
        return;
      }
      const transferCount = Number(result?.stock_transfers ?? 0);
      notifySuccess(
        `Moved ${Number(result?.moved_products ?? productCodes.length)} product${productCodes.length === 1 ? "" : "s"}`
        +`${transferCount ? ` and transferred ${transferCount} stock balance${transferCount === 1 ? "" : "s"}` : ""}.`,
      );
    } catch (e) {
      setBulkMoveError(e instanceof ApiError ? e.message : "Branch move failed");
    } finally {
      setBulkMoveSaving(false);
    }
  }

  function applyKraUploadResult(res, { fallbackCount = 0 } = {}) {
    const failed = normalizeKraFailedProducts(
      res?.failed_products ?? res?.skipped_products ?? res?.task?.result?.failed_products,
    ).filter((row) => (row.reason ?? "") !== "already_registered");
    setKraFailedProducts(failed);
    setKraUploadMessage(
      res?.message ??
        `Uploaded ${res?.registered_count ?? fallbackCount} item(s) to KRA device.`,
    );
    if (failed.length > 0) {
      setKraUploadError(
        failed.length === 1
          ? "1 product still needs a manual KRA upload (auto-retry finished)."
          : `${failed.length} products still need a manual KRA upload (auto-retry finished).`,
      );
    }
  }

  async function handleKraUploadSelected() {
    if (selected.size === 0) {
      setKraUploadError("Select at least one product.");
      return;
    }
    setKraUploadBusy(true);
    setKraUploadMessage(null);
    setKraUploadError(null);
    setKraFailedProducts([]);
    try {
      const res = await runKraTask(
        () => submitKraProductRegistration({ productCodes: [...selected] }),
        { message: "Please wait while selected products are registered on the KRA device…" },
      );
      applyKraUploadResult(res, { fallbackCount: selected.size });
    } catch (e) {
      const failed = normalizeKraFailedProducts(
        e instanceof ApiError
          ? (e.body?.result?.failed_products ?? e.body?.result?.skipped_products)
          : [],
      );
      setKraFailedProducts(failed);
      setKraUploadError(e instanceof ApiError ? e.message : "KRA upload failed");
    } finally {
      setKraUploadBusy(false);
    }
  }

  async function handleKraUploadAll() {
    setKraUploadBusy(true);
    setKraUploadMessage(null);
    setKraUploadError(null);
    setKraFailedProducts([]);
    try {
      const res = await runKraTask(
        () => submitKraProductRegistration({ all: true }),
        { message: "Please wait while the catalogue is registered on the KRA device…" },
      );
      applyKraUploadResult(res);
    } catch (e) {
      const failed = normalizeKraFailedProducts(
        e instanceof ApiError
          ? (e.body?.result?.failed_products ?? e.body?.result?.skipped_products)
          : [],
      );
      setKraFailedProducts(failed);
      setKraUploadError(e instanceof ApiError ? e.message : "KRA upload failed");
    } finally {
      setKraUploadBusy(false);
    }
  }

  return (
    <div className="theme-workspace min-h-full">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="theme-heading text-2xl font-semibold">{listCopy.title}</h1>
          <p className="theme-subtext mt-1 text-sm">
            {listCopy.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void reloadAll()}
            disabled={loading || listLoading}
            className={SECONDARY_BTN_CLASS}
          >
            {loading || listLoading ? "Refreshing…" : "Refresh"}
          </button>
          {!deletedMode ? (
            <>
              <ProductImportExport
                totalCount={totalProducts}
                exportSearchParams={buildExportSearchParams}
                exportColumns={exportColumns}
                onImported={reloadAll}
                hotelCatalogue={hotelCatalogue}
                branches={branches}
              />
              <PermissionGate permission={P.catalogue.products.create}>
                <PrimaryLink href="/products/new" permission={P.catalogue.products.create}>
                  {listCopy.addLabel}
                </PrimaryLink>
              </PermissionGate>
            </>
          ) : (
            <Link href="/products" className={SECONDARY_BTN_CLASS}>
              Back to catalogue
            </Link>
          )}
        </div>
      </div>

      {kraDeviceEnabled ? (
        <div className="mt-6">
          <KraProductUploadToolbar
            enabled={kraDeviceEnabled}
            filteredCount={totalProducts}
            busy={kraUploadBusy}
            message={kraUploadMessage}
            error={kraUploadError}
            failedProducts={kraFailedProducts}
            onUploadAll={handleKraUploadAll}
            onClearFailed={() => setKraFailedProducts([])}
          />
        </div>
      ) : null}

      {/* Stats */}
      <div className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-4 ${kraDeviceEnabled ? "mt-4" : "mt-6"}`}>
        {deletedMode ? (
          <StatCard
            label="Deleted products"
            value={hasLoadedOnce ? totalProducts : "—"}
            hint="matching deleted products"
          />
        ) : (
          <>
            <StatCard label="Total products" value={stats.total} hint="across all categories" />
            <StatCard
              label="Active"
              value={stats.active}
              hint={`${stats.activePct}% of catalogue`}
            />
            <StatCard label="Low stock" value={stats.lowStock} hint="below reorder point" />
            <StatCard label="Out of stock" value={stats.outOfStock} hint="zero available units" />
          </>
        )}
      </div>
      {multiBranch ? (
        <p className="theme-subtext mt-2 text-xs">
          {stockLabels.filterHint}{" "}
          {user?.branch_id
            ? "your branch"
            : branches.find((b) => String(b.id) === stockBranchId)?.branch_name ?? "the selected branch"}
          {" "}available stock (on-hand minus active reservations).
        </p>
      ) : null}

      {/* Filters */}
      <FilterToolbar className="mt-6 mb-0">
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or code…"
        />
        {showBranchFilter ? (
          <FilterSelect
            value={stockBranchId}
            onChange={(e) => setStockBranchId(e.target.value)}
            options={[
              { value: "", label: "All branches" },
              ...branches.map((b) => ({
                value: String(b.id),
                label: b.branch_name,
              })),
            ]}
          />
        ) : null}
        <div className="min-w-[12rem] shrink-0">
          <PosSearchableSelect
            value={subCategoryFilter}
            onChange={(next) => setSubCategoryFilter(next || "all")}
            options={subcategorySelectOptions}
            placeholder="Categories"
            searchPlaceholder="Search categories…"
            minSearchLength={0}
            idleSearchLabel="Type to search categories"
            inputClassName={FILTER_CONTROL_CLASS}
          />
        </div>
          <FilterSelect
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value)}
            options={[
              { value: "all", label: "All stock status" },
              { value: "in_stock", label: "In stock" },
              { value: "low_stock", label: "Low stock" },
              { value: "out_of_stock", label: "Out of stock" },
            ]}
          />
          {!hotelCatalogue ? (
            <FilterSelect
              value={pricingFilter}
              onChange={(e) => setPricingFilter(e.target.value)}
              options={[
                { value: "all", label: "All pricing" },
                { value: "retail", label: "Sells W/R" },
                { value: "wholesale", label: "Wholesale" },
              ]}
            />
          ) : (
            <FilterSelect
              value={pricingFilter}
              onChange={(e) => setPricingFilter(e.target.value)}
              options={[
                { value: "all", label: "All menu channels" },
                { value: "bar", label: "Bar POS" },
                { value: "hotel", label: "Hotel POS" },
              ]}
            />
          )}
          <ColumnPicker
            open={columnsOpen}
            onToggle={() => setColumnsOpen((v) => !v)}
            onClose={() => setColumnsOpen(false)}
            visibleColumnIds={visibleColumnIds}
            onToggleColumn={toggleColumn}
            onReset={resetColumns}
            columns={pickerColumns}
          />
      </FilterToolbar>

      {referenceWarning ? (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {referenceWarning} Filters and labels may be incomplete until reference data loads.
        </p>
      ) : null}

      {showInitialLoading && !error ? (
        <p className="theme-subtext mt-8 text-sm">Loading products…</p>
      ) : null}
      {error && (
        <p className="mt-8 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {!showInitialLoading && !error && (
        <div className={`mt-6 ${TABLE_SHELL_CLASS} ${listLoading ? "opacity-60" : ""}`}>
          {sortActive ? (
            <div className="px-4 pt-3">
              <ActiveSortChip label={activeSortLabel} onClear={() => { clearSort(); setPage(1); }} />
            </div>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW_CLASS}>
                  <TableSelectAllHeader
                    checked={allOnPageSelected}
                    indeterminate={someOnPageSelected}
                    onChange={(checked) => toggleAllOnPage(checked, pageRowIds)}
                  />
                  {visibleColumns.map((col) => (
                    <th key={col.id} className={`px-3 py-3 ${alignClass(col.align)}`}>
                      {col.sortKey ? (
                        <SortableColumnHeader
                          label={col.label}
                          columnId={col.sortKey}
                          sort={sort}
                          sortDir={sortDir}
                          onSort={() => handleSort(col.id)}
                          align={col.align}
                        />
                      ) : (
                        col.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageSlice.length === 0 ? (
                  <tr>
                    <td colSpan={tableColCount} className="theme-subtext px-4 py-12 text-center">
                      {deletedMode
                        ? "No deleted products match your filters."
                        : "No products match your filters."}
                    </td>
                  </tr>
                ) : (
                  [...grouped.entries()].map(([categoryName, subMap]) => (
                    <CategoryGroup
                      key={categoryName}
                      categoryName={categoryName}
                      subMap={subMap}
                      showCategoryHeader={showCategoryHeaders}
                      selectionEnabled={selectionEnabled}
                      selected={selected}
                      onToggle={toggleOne}
                      isCollapsed={isCollapsed}
                      onToggleSection={toggleSection}
                      visibleColumns={visibleColumns}
                      tableColCount={tableColCount}
                      onView={
                        deletedMode
                          ? undefined
                          : (code) => router.push(`/products/${encodeURIComponent(code)}`)
                      }
                      onEdit={
                        deletedMode
                          ? undefined
                          : (product) =>
                              router.push(
                                `/products/${encodeURIComponent(product.product_code)}/edit`,
                              )
                      }
                      onAddSize={
                        styleSizeCatalogue && !deletedMode
                          ? (styleCode) =>
                              router.push(
                                `/products/styles/${encodeURIComponent(styleCode)}/sizes/new`,
                              )
                          : undefined
                      }
                      onEditStyle={
                        styleSizeCatalogue && !deletedMode
                          ? (styleCode) =>
                              router.push(
                                `/products/styles/${encodeURIComponent(styleCode)}/edit`,
                              )
                          : undefined
                      }
                      onRestore={deletedMode ? restoreProduct : undefined}
                      onDelete={openDeleteDialog}
                      onPriceSaved={deletedMode ? undefined : reloadAll}
                      deletedMode={deletedMode}
                      hotelCatalogue={hotelCatalogue}
                      showProductImages={showProductImages}
                      kraFailedCodes={kraFailedCodeSet}
                      styleSizeCatalogue={styleSizeCatalogue && !deletedMode}
                      catalogueProductsByCategory={catalogStats?.catalogue_products_by_category_id}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            page={safePage}
            totalPages={totalPages}
            total={totalProducts}
            pageSize={pageSize}
            onChange={setPage}
            onPageSizeChange={handlePageSizeChange}
          />
          {listLoading ? (
            <p className="theme-subtext border-t border-[var(--theme-border)] px-4 pb-3 text-center text-xs">
              Updating catalogue…
            </p>
          ) : null}
        </div>
      )}

      <DeleteProductDialog
        open={deleteOpen}
        product={deletingProduct}
        saving={deleteSaving}
        error={deleteError}
        onClose={() => {
          if (!deleteSaving) {
            setDeleteOpen(false);
            setDeleteError(null);
          }
        }}
        onConfirm={confirmDelete}
      />
      <BulkMoveProductsDialog
        open={bulkMoveOpen}
        count={selectedCount}
        branches={branches}
        initialSourceBranchId={stockBranchId || globalBranchId}
        operation={bulkMoveOperation}
        saving={bulkMoveSaving}
        error={bulkMoveError}
        onClose={() => {
          if (!bulkMoveSaving) {
            setBulkMoveOpen(false);
            setBulkMoveError(null);
          }
        }}
        onSubmit={submitSelectedProductsToBranch}
      />
      {kraOverlay}

      <BatchActionBar count={selectedCount} onClear={clearSelection}>
        {deletedMode ? (
          <button
            type="button"
            disabled={batchRestoring || batchDeleting || selectedCount === 0}
            onClick={() => void restoreSelectedProducts()}
            className="theme-primary-btn rounded-lg px-4 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
          >
            {batchRestoring ? "Restoring…" : `Restore${selectedCount > 1 ? ` (${selectedCount})` : ""}`}
          </button>
        ) : null}
        {!deletedMode && multiBranch && isOrgWide() ? (
          <>
            <PermissionGate permission={P.catalogue.products.edit}>
              <PermissionGate permission={P.inventory.transfers.create}>
                <button
                  type="button"
                  disabled={batchDeleting || bulkMoveSaving || selectedCount === 0}
                  onClick={() => {
                    setBulkMoveOperation("assign_unassigned");
                    setBulkMoveError(null);
                    setBulkMoveOpen(true);
                  }}
                  className="theme-secondary-btn rounded-lg px-4 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Assign unassigned
                </button>
                <button
                  type="button"
                  disabled={batchDeleting || bulkMoveSaving || selectedCount === 0}
                  onClick={() => {
                    setBulkMoveOperation("move");
                    setBulkMoveError(null);
                    setBulkMoveOpen(true);
                  }}
                  className="theme-secondary-btn rounded-lg px-4 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Move to branch
                </button>
              </PermissionGate>
            </PermissionGate>
          </>
        ) : null}
        <BatchDeleteButton
          count={selectedCount}
          busy={batchDeleting || batchRestoring}
          onClick={() => void deleteSelectedProducts()}
        />
        {kraDeviceEnabled ? (
          <button
            type="button"
            disabled={kraUploadBusy || selectedCount === 0}
            onClick={() => void handleKraUploadSelected()}
            className="theme-primary-btn rounded-lg px-4 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
          >
            {kraUploadBusy ? "Uploading…" : "Upload to KRA"}
          </button>
        ) : null}
      </BatchActionBar>
    </div>
  );
}

function CategoryGroup({
  categoryName,
  subMap,
  showCategoryHeader,
  selectionEnabled,
  selected,
  onToggle,
  isCollapsed,
  onToggleSection,
  visibleColumns,
  tableColCount,
  onView,
  onEdit,
  onAddSize,
  onEditStyle,
  onRestore,
  onDelete,
  onPriceSaved,
  deletedMode = false,
  hotelCatalogue = false,
  showProductImages = false,
  kraFailedCodes = null,
  styleSizeCatalogue = false,
  catalogueProductsByCategory = null,
}) {
  const categoryKey = `category:${categoryName}`;
  const categoryCollapsed = isCollapsed(categoryKey);
  const groupSizes = styleSizeCatalogue;
  const visibleProductCount = [...subMap.values()].reduce(
    (n, items) => n + (groupSizes ? groupProductsByStyle(items).length : items.length),
    0,
  );
  const firstProduct = [...subMap.values()][0]?.[0];
  const productCount = groupSizes && firstProduct?.category_id != null
    ? Number(catalogueProductsByCategory?.[String(firstProduct.category_id)] ?? visibleProductCount)
    : visibleProductCount;

  return (
    <>
      {showCategoryHeader && (
        <tr className={TABLE_SECTION_ROW_CLASS}>
          <td colSpan={tableColCount} className="px-4 py-2.5">
            <button
              type="button"
              onClick={() => onToggleSection(categoryKey)}
              className="theme-heading flex w-full items-center gap-2 text-left text-xs font-semibold uppercase tracking-wide"
            >
              <ChevronToggle expanded={!categoryCollapsed} />
              {categoryName}
              <span className="theme-subtext font-normal normal-case">
                ({productCount} products)
              </span>
            </button>
          </td>
        </tr>
      )}
      {!categoryCollapsed &&
        [...subMap.entries()].flatMap(([subName, items]) => {
          const renderRow = (p, styleSizeChild = false) => (
            <ProductRow
              key={p.product_code}
              product={p}
              selectionEnabled={selectionEnabled}
              checked={selected.has(String(p.product_code))}
              onToggle={() => onToggle(p.product_code)}
              visibleColumns={visibleColumns}
              onView={onView}
              onEdit={onEdit}
              onRestore={onRestore}
              onDelete={onDelete}
              onPriceSaved={onPriceSaved}
              deletedMode={deletedMode}
              hotelCatalogue={hotelCatalogue}
              showProductImages={showProductImages}
              styleSizeChild={styleSizeChild}
              kraUploadFailed={Boolean(kraFailedCodes?.has(String(p.product_code)))}
            />
          );
          if (!groupSizes) return items.map((p) => renderRow(p));

          return groupProductsByStyle(items).flatMap(({ key: styleKey, products: sizes }) => {
            if (!sizes.every((p) => p.style_code && p.size_label)) {
              return sizes.map((p) => renderRow(p));
            }
            const groupKey = `style:${categoryName}:${subName}:${styleKey}`;
            const expanded = !isCollapsed(groupKey);
            const orderedSizes = [...sizes].sort((a, b) =>
              String(a.size_label).localeCompare(String(b.size_label), undefined, {
                numeric: true,
                sensitivity: "base",
              }),
            );
            const shopQty = sizes.reduce((n, p) => n + Number(p.shop_qty ?? 0), 0);
            const storeQty = sizes.reduce((n, p) => n + Number(p.store_qty ?? 0), 0);
            const managed = sizes.some((p) => p.manage_stock !== false && p.manage_stock !== 0);
            const summaryProduct = {
              ...sizes[0],
              shop_qty: managed ? shopQty : null,
              store_qty: managed ? storeQty : null,
              shop_stock_status: locationStockStatus(shopQty, sizes[0].effective_reorder_point),
              store_stock_status: locationStockStatus(storeQty, sizes[0].effective_reorder_point),
            };
            const latestProduct = sizes.reduce((latest, product) =>
              new Date(product.audit_date ?? 0) > new Date(latest.audit_date ?? 0) ? product : latest,
            );
            return [
              <tr key={groupKey} className={`${TABLE_BODY_ROW_CLASS} bg-[var(--theme-surface-muted)]`}>
                {selectionEnabled ? <td className="w-10 px-3 py-3" /> : null}
                {visibleColumns.map((col) => (
                  <td key={col.id} className={`px-3 py-3 ${alignClass(col.align)}`}>
                    {col.id === "product" ? (
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => onToggleSection(groupKey)}
                            className="theme-heading inline-flex items-center gap-2 text-left text-sm font-semibold"
                          >
                            <ChevronToggle expanded={expanded} />
                            {sizes[0].product_name}
                            <span className="theme-subtext text-xs font-normal">
                              ({sizes.length} sizes)
                            </span>
                          </button>
                          {onEditStyle ? (
                            <PermissionGate permission={P.catalogue.products.edit}>
                              <ActionButton
                                label={`Edit ${sizes[0].product_name}`}
                                className="theme-subtext hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text)]"
                                onClick={() => onEditStyle(sizes[0].style_code)}
                              >
                                <PencilIcon />
                              </ActionButton>
                            </PermissionGate>
                          ) : null}
                          {onAddSize ? (
                            <PermissionGate permission={P.catalogue.products.create}>
                              <button
                                type="button"
                                aria-label={`Add size to ${sizes[0].product_name}`}
                                onClick={() => onAddSize(sizes[0].style_code)}
                                className="inline-flex items-center gap-1 rounded-md bg-[#185FA5] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#154f89]"
                              >
                                <span aria-hidden>+</span>
                                Add Size
                              </button>
                            </PermissionGate>
                          ) : null}
                        </div>
                        <p className="theme-subtext ml-6 mt-0.5 text-xs">
                          {formatQty(shopQty + storeQty)} total available across sizes
                        </p>
                      </div>
                    ) : col.id === "unit_price" ? (
                      <span className="theme-text-muted">
                        {commonProductLabel(
                          sizes,
                          (product) =>
                            productSellByAmountPriceLabel(product) ||
                            formatMoneyAmount(product.unit_price),
                        )}
                      </span>
                    ) : col.id === "cost_price" ? (
                      <span className="theme-text-muted">
                        {commonProductLabel(sizes, (product) =>
                          formatMoneyAmount(product.last_cost_price),
                        )}
                      </span>
                    ) : col.id === "intermediary_price" ? (
                      <span className="theme-text-muted">
                        {commonProductLabel(sizes, (product) =>
                          formatMoneyAmount(product.intermediary_wholesale_price),
                        )}
                      </span>
                    ) : col.id === "discount" ? (
                      <span className="theme-text-muted">
                        {commonProductLabel(sizes, formatDiscount)}
                      </span>
                    ) : col.id === "shop" || col.id === "store" ? (
                      renderProductCell(
                        summaryProduct,
                        col.id,
                        undefined,
                        hotelCatalogue,
                        false,
                        showProductImages,
                      )
                    ) : col.id === "actions" ? (
                      onEditStyle ? (
                        <div className="flex items-center justify-center gap-1">
                          <PermissionGate permission={P.catalogue.products.edit}>
                            <ActionButton
                              label={`Edit ${sizes[0].product_name}`}
                              className="theme-subtext hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text)]"
                              onClick={() => onEditStyle(sizes[0].style_code)}
                            >
                              <PencilIcon />
                            </ActionButton>
                          </PermissionGate>
                        </div>
                      ) : null
                    ) : col.id === "branch" ? (
                      commonProductLabel(sizes, (product) =>
                        product.branch_id ? product.branch_name || "—" : "Unassigned",
                      )
                    ) : col.id === "weight" ? (
                      commonProductLabel(sizes, (product) =>
                        product.display_weight == null
                          ? "—"
                          : `${formatQty(product.display_weight)} kg`,
                      )
                    ) : col.id === "reorder" ? (
                      sameProductValue(sizes, (product) => product.effective_reorder_point) ? (
                        renderProductCell(summaryProduct, col.id)
                      ) : (
                        "Varies"
                      )
                    ) : col.id === "supplier" ? (
                      commonProductLabel(sizes, (product) => product.supplier_name)
                    ) : col.id === "vat" ? (
                      sameProductValue(sizes, (product) => product.vat_treatment) ? (
                        renderProductCell(summaryProduct, col.id)
                      ) : (
                        "Varies"
                      )
                    ) : col.id === "pricing" ? (
                      sameProductValue(sizes, (product) =>
                        `${product.pricing}:${product.menu_channels_label}`,
                      ) ? (
                        renderProductCell(summaryProduct, col.id)
                      ) : (
                        "Varies"
                      )
                    ) : col.attributeKey ? (
                      commonProductLabel(
                        sizes,
                        (product) => product.extra_attributes?.[col.attributeKey],
                        (value) => value == null || value === "" ? "—" : String(value),
                      )
                    ) : col.id === "updated" ? (
                      renderProductCell(latestProduct, col.id)
                    ) : (
                      "—"
                    )}
                  </td>
                ))}
              </tr>,
              ...(expanded
                ? orderedSizes.map((p) => renderRow(p, true))
                : []),
            ];
          });
        })}
    </>
  );
}

function ProductRow({
  product,
  selectionEnabled,
  checked,
  onToggle,
  visibleColumns,
  onView,
  onEdit,
  onRestore,
  onDelete,
  onPriceSaved,
  deletedMode = false,
  hotelCatalogue = false,
  showProductImages = false,
  kraUploadFailed = false,
  styleSizeChild = false,
}) {
  return (
    <tr className={`${TABLE_BODY_ROW_CLASS} bg-[var(--theme-surface)]`}>
      {selectionEnabled ? (
        <TableRowSelectCell
          checked={checked}
          onChange={onToggle}
          label={`Select ${product.product_name}`}
        />
      ) : null}
      {visibleColumns.map((col) => (
        <td key={col.id} className={`px-3 py-3 ${alignClass(col.align)}`}>
          {col.id === "actions" ? (
            <div className="flex items-center justify-center gap-1">
              {deletedMode ? (
                <>
                  <ActionButton
                    label="Restore product"
                    className="theme-subtext hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text)]"
                    onClick={() => onRestore?.(product)}
                  >
                    <RestoreIcon />
                  </ActionButton>
                  <ActionButton
                    label="Permanently delete product"
                    className="text-red-500 hover:bg-red-50 hover:text-red-600"
                    onClick={() => onDelete?.(product)}
                  >
                    <TrashIcon />
                  </ActionButton>
                </>
              ) : (
                <>
                  <ActionButton
                    label="View product"
                    className="theme-subtext hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text)]"
                    onClick={() => onView?.(product.product_code)}
                  >
                    <EyeIcon />
                  </ActionButton>
                  <ActionButton
                    label="Edit product"
                    className="theme-subtext hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text)]"
                    onClick={() => onEdit?.(product)}
                  >
                    <PencilIcon />
                  </ActionButton>
                  <ActionButton
                    label="Delete product"
                    className="text-red-500 hover:bg-red-50 hover:text-red-600"
                    onClick={() => onDelete?.(product)}
                  >
                    <TrashIcon />
                  </ActionButton>
                </>
              )}
            </div>
          ) : (
            renderProductCell(
              product,
              col.id,
              deletedMode ? undefined : onPriceSaved,
              hotelCatalogue,
              kraUploadFailed,
              showProductImages,
              styleSizeChild,
            )
          )}
        </td>
      ))}
    </tr>
  );
}

function renderProductCell(
  product,
  columnId,
  onPriceSaved,
  hotelCatalogue = false,
  kraUploadFailed = false,
  showProductImages = false,
  styleSizeChild = false,
) {
  if (columnId.startsWith("extra:")) {
    const value = product.extra_attributes?.[columnId.slice("extra:".length)];
    return value == null || value === "" ? "—" : String(value);
  }

  switch (columnId) {
    case "product":
      if (styleSizeChild) {
        return (
          <div className="pl-6">
            <Link
              href={`/products/${encodeURIComponent(product.product_code)}`}
              className="theme-link text-sm font-medium"
            >
              Size {product.size_label}
            </Link>
          </div>
        );
      }
      return (
        <div className={`flex flex-wrap items-center gap-2 ${styleSizeChild ? "pl-6" : ""}`}>
          <ProductNameCell
            product={product}
            showPhoto={showProductImages}
            deleted={Boolean(product.deleted_at)}
          />
          {kraUploadFailed ? (
            <span
              className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900"
              title="KRA auto-retry finished — select this product and upload manually"
            >
              KRA failed
            </span>
          ) : null}
        </div>
      );
    case "unit_price": {
      const sellByAmountPriceLabel = productSellByAmountPriceLabel(product);
      if (sellByAmountPriceLabel) {
        return (
          <InlineProductPriceCell
            productCode={product.product_code}
            price={product.sell_by_amount_price}
            field="sell_by_amount_price"
            displayValue={sellByAmountPriceLabel}
            onSaved={onPriceSaved}
            title="Click to update sell-by-amount price"
          />
        );
      }
      return (
        <InlineProductPriceCell
          productCode={product.product_code}
          price={product.unit_price}
          field="unit_price"
          onSaved={onPriceSaved}
          title="Click to update selling price"
        />
      );
    }
    case "cost_price":
      return (
        <InlineProductPriceCell
          productCode={product.product_code}
          price={product.last_cost_price}
          field="last_cost_price"
          onSaved={onPriceSaved}
          title="Click to update cost price"
        />
      );
    case "intermediary_price":
      return (
        <span className="theme-text-muted">
          {formatMoneyAmount(product.intermediary_wholesale_price)}
        </span>
      );
    case "discount":
      return <span className="theme-text-muted">{formatDiscount(product)}</span>;
    case "branch":
      return (
        <span className="theme-text-muted">
          {product.branch_id ? product.branch_name || "—" : "Unassigned"}
        </span>
      );
    case "weight":
      return (
        <span className="theme-text-muted">
          {product.display_weight != null ? `${formatQty(product.display_weight)} kg` : "—"}
        </span>
      );
    case "shop":
      return (
        <StockCell
          qty={product.shop_qty}
          uom={product.product_uom}
          unit={product.uom_label}
          factor={product.uom_factor}
          status={product.shop_stock_status}
        />
      );
    case "store":
      return (
        <StockCell
          qty={product.store_qty}
          uom={product.product_uom}
          unit={product.uom_label}
          factor={product.uom_factor}
          status={product.store_stock_status}
        />
      );
    case "reorder":
      return product.manage_stock !== false && product.manage_stock !== 0 && product.effective_reorder_point != null ? (
        <div className="theme-text-muted text-sm">
          <span>
            {formatQty(baseToDisplayQty(product.effective_reorder_point, product.uom_factor))}{" "}
            <span className="theme-subtext text-xs">{product.uom_label}</span>
          </span>
          <span className="theme-subtext mt-0.5 block text-xs">
            {product.uses_global_reorder ? "Global default" : "Custom threshold"}
          </span>
        </div>
      ) : (
        "-"
      );
    case "supplier":
      return <span className="theme-text-muted">{product.supplier_name}</span>;
    case "vat":
      return <VatBadge treatment={product.vat_treatment} />;
    case "pricing":
      return product.hotel_catalogue ? (
        <MenuChannelBadges channels={product.menu_channels} />
      ) : (
        <PricingBadge type={product.pricing} />
      );
    case "updated":
      return <UserDateCell name={product.audit_name} date={product.audit_date} />;
    default:
      return "—";
  }
}

function ColumnPicker({
  open,
  onToggle,
  onClose,
  visibleColumnIds,
  onToggleColumn,
  onReset,
  columns = PRODUCT_COLUMNS,
}) {
  const buttonRef = useRef(null);
  const [menuStyle, setMenuStyle] = useState(null);

  useEffect(() => {
    if (!open || !buttonRef.current) {
      setMenuStyle(null);
      return;
    }
    const rect = buttonRef.current.getBoundingClientRect();
    setMenuStyle({
      position: "fixed",
      top: rect.bottom + 8,
      right: Math.max(8, window.innerWidth - rect.right),
      zIndex: 80,
    });
  }, [open]);

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={onToggle}
        className={`${SECONDARY_BTN_CLASS} gap-2 px-3 py-2.5`}
      >
        <ColumnsIcon />
        Columns
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <>
              <button
                type="button"
                className="fixed inset-0 z-[70] cursor-default"
                aria-label="Close column picker"
                onClick={onClose}
              />
              <div
                style={menuStyle ?? undefined}
                className="theme-panel fixed z-[80] w-56 rounded-xl border p-3 shadow-lg"
              >
                <div className="mb-2 flex items-center justify-between">
                  <p className="theme-subtext text-xs font-semibold uppercase tracking-wide">
                    Show columns
                  </p>
                  <button
                    type="button"
                    onClick={onReset}
                    className="text-xs font-medium text-blue-600 hover:text-blue-500"
                  >
                    Reset
                  </button>
                </div>
                <ul className="max-h-72 space-y-1 overflow-y-auto">
                  {columns.map((col) => {
                    const checked = visibleColumnIds.includes(col.id);
                    return (
                      <li key={col.id}>
                        <label
                          className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${
                            col.required
                              ? "theme-subtext cursor-not-allowed opacity-60"
                              : "cursor-pointer text-[var(--theme-text-muted)] hover:bg-[var(--theme-hover)]"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={col.required}
                            onChange={() => onToggleColumn(col.id)}
                            className="rounded border-slate-300"
                          />
                          {col.label}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>,
            document.body,
          )
        : null}
    </div>
  );
}

function VatBadge({ treatment }) {
  if (treatment === "—") return <span className="theme-subtext">—</span>;
  const vatable = treatment === "Vatable";
  return (
    <span
      className={`inline-flex rounded-full px-1.5 py-px text-[11px] font-medium leading-4 ring-1 ${
        vatable
          ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
          : "bg-[var(--theme-surface-muted)] text-[var(--theme-text-muted)] ring-[var(--theme-border)]"
      }`}
    >
      {treatment}
    </span>
  );
}

function InlineProductPriceCell({
  productCode,
  price,
  field,
  displayValue = formatMoneyAmount(price),
  onSaved,
  title,
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(price ?? ""));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!editing) setValue(String(price ?? ""));
  }, [price, editing]);

  async function save() {
    const next = Number(value);
    if (!Number.isFinite(next) || next < 0) {
      setError("Enter a valid price");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const body =
        field === "unit_price"
          ? { unit_price: next, last_selling_price: next }
          : { [field]: next };
      await apiRequest(`/products/${encodeURIComponent(productCode)}`, {
        method: "PUT",
        body,
      });
      setEditing(false);
      onSaved?.();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (!onSaved) {
    return <span className="theme-text-muted">{displayValue}</span>;
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="theme-text-muted rounded px-1 hover:bg-[var(--theme-hover)] hover:text-[var(--theme-link)]"
        title={title}
      >
        {displayValue}
      </button>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <input
        type="number"
        min="0"
        step="any"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className={`${inputClassName()} w-28 text-right`}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setEditing(false);
        }}
      />
      <div className="flex gap-1">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="rounded bg-blue-600 px-2 py-0.5 text-xs text-white hover:bg-blue-500 disabled:opacity-50"
        >
          {saving ? "…" : "Save"}
        </button>
        <button
          type="button"
          onClick={() => {
            setEditing(false);
            setError(null);
          }}
          className="theme-secondary-btn rounded px-2 py-0.5 text-xs"
        >
          Cancel
        </button>
      </div>
      {error ? <p className="text-[10px] text-red-600">{error}</p> : null}
    </div>
  );
}

function StockCell({ qty, uom, unit, factor, status }) {
  if (qty == null || status === "not_managed") {
    return <div className="text-center theme-text-muted text-sm">-</div>;
  }
  const stockText = formatMixedStockDisplay(qty, uom ?? factor ?? 1, unit).text;
  const styles = {
    in_stock: {
      label: "In stock",
      number: "text-emerald-600",
      text: "text-emerald-600",
    },
    low_stock: {
      label: "Low stock",
      number: "text-amber-600",
      text: "text-amber-600",
    },
    out_of_stock: {
      label: "Out of stock",
      number: "text-red-600",
      text: "text-red-600",
    },
  };
  const s = styles[status] ?? styles.in_stock;
  const showStatusLabel = status === "low_stock";

  return (
    <div className="text-center" title={s.label} aria-label={`${stockText}, ${s.label}`}>
      <p className={`text-sm font-semibold leading-tight ${s.number}`}>{stockText}</p>
      {showStatusLabel ? <p className={`text-xs ${s.text}`}>{s.label}</p> : null}
    </div>
  );
}

function ActionButton({ label, className, children, onClick }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`rounded-lg p-1.5 transition ${className}`}
    >
      {children}
    </button>
  );
}

function ChevronToggle({ expanded }) {
  return (
    <span className="theme-subtext inline-flex h-5 w-5 shrink-0 items-center justify-center rounded">
      {expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
    </span>
  );
}

function MenuChannelBadges({ channels }) {
  if (!channels?.length) {
    return <span className="theme-subtext text-xs">Not on POS</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {channels.map((ch) => (
        <span
          key={ch}
          className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-600/20"
        >
          {ch}
        </span>
      ))}
    </div>
  );
}

function PricingBadge({ type }) {
  const styles = {
    "Sells W/R": "bg-violet-50 text-violet-700 ring-violet-600/20",
    Wholesale: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
  };
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${styles[type] ?? "bg-[var(--theme-surface-muted)] text-[var(--theme-text-muted)] ring-[var(--theme-border)]"}`}
      title={type === "Sells W/R" ? "Sells wholesale and retail" : "Wholesale only"}
    >
      {type}
    </span>
  );
}

function ColumnsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="7" height="18" rx="1" />
      <rect x="14" y="3" width="7" height="18" rx="1" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  );
}

function RestoreIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}
