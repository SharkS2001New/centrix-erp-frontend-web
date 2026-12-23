"use client";

import { notifyError, notifySuccess } from "@/lib/notify";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiRequest } from "@/lib/api";
import { buildPageParams, parsePaginator } from "@/lib/paginated-api";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useListPageSize } from "@/lib/use-list-page-controls";
import { useAuth } from "@/contexts/auth-context";
import { useGlobalBranchId } from "@/hooks/use-global-branch-id";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import {
  Field,
  FilterSelect,
  FILTER_CONTROL_CLASS,
  PaginationBar,
  SearchInput,
  SECONDARY_BTN_CLASS,
  StatCard,
} from "@/components/catalog/catalog-shared";
import { PosSearchableSelect } from "@/components/sales/pos-searchable-select";
import { defaultProductBranchId } from "@/lib/catalog-scope";
import { useBranchScope } from "@/hooks/use-branch-scope";
import {
  catalogueStockColumnLabels,
  isHotelCatalogueContext,
  isStyleSizeCatalogue,
  productDisplayName,
} from "@/lib/catalog-mode";
import { enrichReportProductRows } from "@/lib/reports/product-metadata";
import { StyleSizePickerModal } from "@/components/products/style-size-picker-modal";
import {
  availableStockLocations,
  isSerializedInventoryEnabled,
  stockLocationOptionsFor,
} from "@/lib/inventory-settings";
import { useTabWorkspace } from "@/contexts/tab-workspace-context";
import {
  fetchBranchesCached,
  fetchCategoriesCached,
  fetchRetailPackagesForProductCodes,
  fetchSubCategoriesCached,
} from "@/lib/reference-data-cache";
import { fetchAllPaginatedRowsSmart } from "@/lib/paginated-fetch";
import { P } from "@/lib/permission-codes";
import {
  baseToDisplayQty,
  formatInventoryKes,
  formatQty,
  InventoryPageShell,
  InventoryTableShell,
  LOCATION_OPTIONS,
  StockHealthBadge,
} from "@/components/inventory/inventory-shared";
import { CatalogListExport } from "@/components/catalog/catalog-list-export";
import {
  priceListRowsForProduct,
  priceListToCsv,
} from "@/lib/retail-pricing";
import { formatMixedStockDisplay } from "@/lib/stock-uom";
import {
  formatStockAmountSummary,
  formatStockQuantitySummary,
  stockQuantityForDisplay,
} from "@/lib/inventory-stock-display";
import {
  ITEMS_CURRENTLY_IN_STOCK_HREF,
  ITEMS_CURRENTLY_IN_STOCK_LABEL,
} from "@/lib/inventory-routes";
import {
  BatchActionBar,
  TableRowSelectCell,
  TableSelectAllHeader,
  usePageRowSelection,
} from "@/components/catalog/table-row-selection";
import { useListRefreshUi } from "@/lib/list-refresh-ui";
import { stockLocationValue } from "@/lib/inventory-stock-display";
import { SalesRepStockAllocationDialog } from "@/components/inventory/sales-rep-stock-allocation-dialog";
import { SerializedStockImeiExpansion } from "@/components/inventory/serialized-stock-imei-expansion";

const COLUMN_STORAGE_KEY = "centrix-erp-inventory-stock-columns";

const EMPTY_STOCK_TOTALS = {
  shop: 0,
  store: 0,
  all: 0,
  shopCost: 0,
  storeCost: 0,
  costAll: 0,
  stockShop: 0,
  stockStore: 0,
  allocatedShop: 0,
  allocatedStore: 0,
  availableShop: 0,
  availableStore: 0,
};

const STOCK_COLUMNS = [
  { id: "product", label: "Product", defaultVisible: true, required: true },
  { id: "sku", label: "SKU", defaultVisible: false },
  { id: "shop", label: "Shop avail.", defaultVisible: true, align: "right" },
  { id: "store", label: "Store avail.", defaultVisible: true, align: "right" },
  { id: "shop_value", label: "Shop value", defaultVisible: true, align: "right" },
  { id: "store_value", label: "Store value", defaultVisible: true, align: "right" },
  { id: "profit_margin", label: "Profit margin", defaultVisible: false, align: "right" },
  { id: "reorder", label: "Reorder", defaultVisible: false, align: "right" },
  { id: "status", label: "Status", defaultVisible: true },
];

const STOCK_EXPORT_COLUMN_DEFS = {
  product: { key: "product_name", label: "Product" },
  sku: { key: "product_code", label: "SKU" },
  shop: { key: "shop", label: "Shop available", align: "right" },
  store: { key: "store", label: "Store available", align: "right" },
  shop_value: { key: "shop_value", label: "Shop value", align: "right" },
  store_value: { key: "store_value", label: "Store value", align: "right" },
  profit_margin: { key: "profit_margin", label: "Profit margin", align: "right" },
  reorder: { key: "reorder", label: "Reorder", align: "right" },
  status: { key: "status", label: "Status" },
};

function enrichStockRow(row) {
  const factor = Number(row.conversion_factor ?? 1);
  const safeFactor = factor > 0 ? factor : 1;
  const uomName = row.uom_name ?? "units";
  const uomObj = {
    full_name: uomName,
    conversion_factor: safeFactor,
    small_packaging_label: row.small_packaging_label,
    middle_packaging_label: row.middle_packaging_label,
    middle_factor: row.middle_factor,
    uom_type: row.uom_type,
    uses_small_packaging: row.uses_small_packaging,
  };
  const cost = Number(row.effective_unit_cost ?? row.last_cost_price ?? 0);
  const sell = Number(row.wholesale_price ?? 0);
  const shopOnHand = Number(row.shop_quantity ?? 0);
  const storeOnHand = Number(row.store_quantity ?? 0);
  // Sellable qty after reservations (matches products catalogue / mobile).
  const shopQty = Number(row.available_shop_quantity ?? shopOnHand);
  const storeQty = Number(row.available_store_quantity ?? storeOnHand);
  const totalBase = shopQty + storeQty;
  // Stock value must match the qty columns (available): pack qty × unit price.
  // Never trust on-hand value when available is lower (reserved stock).
  const shopValue = stockLocationValue(shopQty, safeFactor, sell);
  const storeValue = stockLocationValue(storeQty, safeFactor, sell);
  const profitMargin = sell > 0 ? Math.round(((sell - cost) / sell) * 100) : null;
  const reorderPoint = Number(row.reorder_point ?? 0);

  return {
    product_code: row.product_code,
    product_name: row.product_name,
    style_code: row.style_code ?? null,
    size_label: row.size_label ?? null,
    track_imei: row.track_imei === true || row.track_imei === 1 || row.track_imei === "1",
    shop_quantity: shopQty,
    store_quantity: storeQty,
    rep_allocated_shop: Number(row.rep_allocated_shop ?? 0),
    rep_allocated_store: Number(row.rep_allocated_store ?? 0),
    shop_on_hand: shopOnHand,
    store_on_hand: storeOnHand,
    total_base_units: totalBase,
    reorder_point: reorderPoint,
    product_alert: row.product_alert ?? (reorderPoint > 0 && totalBase <= reorderPoint ? "REORDER" : "OK"),
    shopDisplay: baseToDisplayQty(shopQty, safeFactor),
    storeDisplay: baseToDisplayQty(storeQty, safeFactor),
    reorderDisplay: baseToDisplayQty(reorderPoint, safeFactor),
    uomName,
    factor: safeFactor,
    uom: uomObj,
    cost,
    shopValue,
    storeValue,
    profitMargin,
  };
}

function stockRowToExport(row, includeRepStock = false) {
  return {
    product_name: productDisplayName(row),
    product_code: row.product_code,
    shop: formatMixedStockDisplay(
      stockQuantityForDisplay(row, "shop", includeRepStock),
      row.uom ?? row.factor,
      row.uomName,
    ).text,
    store: formatMixedStockDisplay(
      stockQuantityForDisplay(row, "store", includeRepStock),
      row.uom ?? row.factor,
      row.uomName,
    ).text,
    shop_value: formatInventoryKes(row.shopValue),
    store_value: formatInventoryKes(row.storeValue),
    profit_margin: row.profitMargin != null ? `${row.profitMargin}%` : "—",
    reorder:
      row.reorder_point > 0 ? `${formatQty(row.reorderDisplay)} ${row.uomName}` : "—",
    status: row.product_alert ?? "OK",
  };
}

function defaultVisibleColumnIds() {
  return STOCK_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.id);
}

function readStoredColumnIds() {
  if (typeof window === "undefined") return defaultVisibleColumnIds();
  try {
    const raw = localStorage.getItem(COLUMN_STORAGE_KEY);
    if (!raw) return defaultVisibleColumnIds();
    const valid = new Set(STOCK_COLUMNS.map((c) => c.id));
    const ids = JSON.parse(raw).filter((id) => valid.has(id));
    for (const col of STOCK_COLUMNS) {
      if (col.required && !ids.includes(col.id)) ids.push(col.id);
    }
    return ids.length ? ids : defaultVisibleColumnIds();
  } catch {
    return defaultVisibleColumnIds();
  }
}

export function InventoryStockScreen() {
  const { user, capabilities, organization, hasPermission } = useAuth();
  const canViewCostPrice =
    Boolean(user?.is_admin) ||
    Boolean(user?.is_super_admin) ||
    hasPermission("catalogue.cost_price.view");
  const canViewStockValuation = hasPermission(P.reports.stock_valuation.view);
  const globalBranchId = useGlobalBranchId();
  const { showBranchFilter } = useBranchScope();
  const { workspaceId } = useTabWorkspace();
  const hotelCatalogue = isHotelCatalogueContext(capabilities, workspaceId);
  const styleSizeCatalogue = isStyleSizeCatalogue(capabilities, organization);
  const stockLabels = catalogueStockColumnLabels(hotelCatalogue);
  const [styleSizePicker, setStyleSizePicker] = useState(null);
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const availableLocationSet = useMemo(() => new Set(availableLocations), [availableLocations]);
  const singleLocation = availableLocations.length === 1 ? availableLocations[0] : null;
  const repStockEnabled = Boolean(capabilities?.module_settings?.sales?.sales_rep_stock_enabled);
  const serializedInventoryEnabled = isSerializedInventoryEnabled(capabilities);
  const isOrgAdmin = Boolean(user?.is_admin);
  const canManageRepStock =
    repStockEnabled && hasPermission("inventory.manage");
  const locationOptions = hotelCatalogue
    ? stockLocationOptionsFor(capabilities, [
        { value: "all", label: "All locations" },
        { value: "shop", label: stockLabels.shopLong },
        { value: "store", label: stockLabels.storeLong },
      ])
    : stockLocationOptionsFor(capabilities, LOCATION_OPTIONS);

  const [stockRows, setStockRows] = useState([]);
  const [subcategories, setSubcategories] = useState([]);
  const [categories, setCategories] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState("");
  const [retailPackages, setRetailPackages] = useState([]);
  const [totalStockRows, setTotalStockRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [costTotals, setCostTotals] = useState(EMPTY_STOCK_TOTALS);
  const [repAllocationsByProduct, setRepAllocationsByProduct] = useState({});
  const [repTotalsByUser, setRepTotalsByUser] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(true);
  const [buildingAllPriceList, setBuildingAllPriceList] = useState(false);
  const [visibleColumnIds, setVisibleColumnIds] = useState(defaultVisibleColumnIds);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [allocationProduct, setAllocationProduct] = useState(null);
  const [expandedImeiProductCode, setExpandedImeiProductCode] = useState(null);

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const [subcategoryFilter, setSubcategoryFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const serializedStockLocations = useMemo(() => {
    const locations = locationFilter === "all" ? availableLocations : [locationFilter];
    return [...new Set(locations)].filter((location) => availableLocationSet.has(location));
  }, [availableLocationSet, availableLocations, locationFilter]);
  const [page, setPage] = useState(1);
  const { pageSize, setPageSize } = useListPageSize(15);
  const {
    selectedIds,
    selectedCount,
    toggleOne,
    toggleAllOnPage,
    clearSelection,
    isAllOnPageSelected,
    isSomeOnPageSelected,
  } = usePageRowSelection();

  useEffect(() => {
    setVisibleColumnIds(readStoredColumnIds());
  }, []);

  useEffect(() => {
    if (locationFilter !== "all" && !availableLocationSet.has(locationFilter)) {
      setLocationFilter("all");
    }
  }, [availableLocationSet, locationFilter]);

  const loadReferenceData = useCallback(async () => {
    const settled = await Promise.allSettled([
      fetchSubCategoriesCached(user?.organization_id),
      fetchCategoriesCached(user?.organization_id),
      fetchBranchesCached(user?.organization_id),
    ]);

    const [subsResult, catsResult, branchResult] = settled;
    const failed = settled.find((r) => r.status === "rejected");
    if (failed?.status === "rejected") {
      notifyError(failed.reason instanceof Error ? failed.reason.message : "Failed to load stock filters");
    }

    const subsData = subsResult.status === "fulfilled" ? subsResult.value : [];
    const catsData = catsResult.status === "fulfilled" ? catsResult.value : [];
    const branchRows = branchResult.status === "fulfilled" ? (branchResult.value ?? []) : [];

    setSubcategories(subsData ?? []);
    setCategories(catsData ?? []);
    setBranches(branchRows ?? []);

    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (globalBranchId) {
      setBranchId(globalBranchId);
    } else if (showBranchFilter && branches.length > 1) {
      setBranchId("");
    } else if (branches.length === 1) {
      setBranchId(String(branches[0].id));
    } else if (user?.branch_id != null) {
      setBranchId(String(user.branch_id));
    } else {
      setBranchId(defaultProductBranchId(capabilities, user, branches, globalBranchId));
    }
  }, [branches, capabilities, globalBranchId, showBranchFilter, user]);

  const loadStock = useCallback(async () => {
    if (!branchId) return;
    setListLoading(true);
    try {
      const listExtra = {
        branch_id: branchId,
        in_stock_only: 1,
        include_rep_allocated: repStockEnabled ? 1 : undefined,
        subcategory_id: subcategoryFilter !== "all" ? subcategoryFilter : undefined,
        location: locationFilter !== "all" ? locationFilter : singleLocation ?? undefined,
        include_summary: 0,
      };
      const searchParams = buildPageParams({
        page,
        perPage: pageSize,
        q: debouncedSearch,
        extra: listExtra,
      });
      const stockRes = await apiRequest("/reports/stock-on-hand", { searchParams, loading: false });
      const parsed = parsePaginator(stockRes);
      const enrichedItems = await enrichReportProductRows(
        parsed.items,
        user?.organization_id,
      );
      setStockRows(enrichedItems);
      setTotalStockRows(parsed.total);
      setTotalPages(parsed.totalPages);

      const codes = enrichedItems.map((row) => row.product_code).filter(Boolean);
      if (repStockEnabled && codes.length) {
        try {
          const allocations = await fetchAllPaginatedRowsSmart(
            "/sales/rep-stock-allocations",
            { branch_id: branchId, product_codes: codes.join(",") },
            { perPage: 200 },
          );
          const byProduct = {};
          const byUser = new Map();
          for (const allocation of allocations ?? []) {
            const productCode = String(allocation.product_code ?? "");
            const userId = String(allocation.user_id ?? "");
            if (!productCode || !userId) continue;

            const repName = allocation.user?.name || allocation.user?.username || `User ${userId}`;
            const productReps = (byProduct[productCode] ??= {});
            const rep = (productReps[userId] ??= {
              user_id: userId,
              name: repName,
              shop: 0,
              store: 0,
            });
            const quantity = Number(allocation.remaining_quantity ?? 0);
            if (allocation.stock_location === "shop") rep.shop += quantity;
            if (allocation.stock_location === "store") rep.store += quantity;

            const userTotal = byUser.get(userId) ?? { user_id: userId, name: repName, shop: 0, store: 0 };
            if (allocation.stock_location === "shop") userTotal.shop += quantity;
            if (allocation.stock_location === "store") userTotal.store += quantity;
            byUser.set(userId, userTotal);
          }
          const normalizedByProduct = Object.fromEntries(
            Object.entries(byProduct).map(([code, reps]) => [
              code,
              Object.values(reps).sort((a, b) => a.name.localeCompare(b.name)),
            ]),
          );
          setRepAllocationsByProduct(normalizedByProduct);
          setRepTotalsByUser([...byUser.values()].sort((a, b) => a.name.localeCompare(b.name)));
        } catch (error) {
          setRepAllocationsByProduct({});
          setRepTotalsByUser([]);
          notifyError(error instanceof Error ? error.message : "Could not load sales rep stock totals");
        }
      } else {
        setRepAllocationsByProduct({});
        setRepTotalsByUser([]);
      }

      if (codes.length) {
        void fetchRetailPackagesForProductCodes(codes)
          .then((rows) => {
            setRetailPackages((prev) => {
              const map = new Map(prev.map((r) => [r.product_code, r]));
              for (const row of rows) map.set(row.product_code, row);
              return [...map.values()];
            });
          })
          .catch(() => {});
      }

      // Retail totals are expensive — load after first paint, same filters.
      void apiRequest("/reports/stock-on-hand", {
        searchParams: buildPageParams({
          page: 1,
          perPage: 1,
          q: debouncedSearch,
          extra: {
            ...listExtra,
            include_summary: 0,
            summary_only: 1,
          },
        }),
        loading: false,
      })
        .then((summaryRes) => {
          const summary = summaryRes?.summary;
          if (!summary) {
            setCostTotals(EMPTY_STOCK_TOTALS);
            return;
          }
          const shop = Number(summary.shop_retail_value) || 0;
          const store = Number(summary.store_retail_value) || 0;
          const shopCost = Number(summary.shop_cost_value) || 0;
          const storeCost = Number(summary.store_cost_value) || 0;
          setCostTotals({
            shop,
            store,
            all: Number(summary.total_retail_value ?? summary.retail_value) || shop + store,
            shopCost,
            storeCost,
            costAll: Number(summary.total_cost_value ?? summary.cost_value) || shopCost + storeCost,
            stockShop: Number(summary.shop_quantity ?? 0),
            stockStore: Number(summary.store_quantity ?? 0),
            allocatedShop: Number(summary.rep_allocated_shop ?? 0),
            allocatedStore: Number(summary.rep_allocated_store ?? 0),
            availableShop: Number(summary.available_shop_quantity ?? 0),
            availableStore: Number(summary.available_store_quantity ?? 0),
          });
        })
        .catch(() => {
          notifyError("Could not load stock totals.");
        });
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to load current stock");
      setCostTotals(EMPTY_STOCK_TOTALS);
    } finally {
      setListLoading(false);
    }
  }, [
    branchId,
    page,
    pageSize,
    debouncedSearch,
    subcategoryFilter,
    locationFilter,
    singleLocation,
    repStockEnabled,
    user?.organization_id,
  ]);

  useTabAwareDataLoad(loadReferenceData);

  // Start stock as soon as branch is known — do not wait for category/branch refs.
  useTabAwareDataLoad(
    useCallback(() => {
      if (!branchId) return;
      return loadStock();
    }, [branchId, loadStock]),
  );

  useEffect(() => {
    setPage(1);
    setExpandedImeiProductCode(null);
  }, [debouncedSearch, subcategoryFilter, locationFilter, branchId]);

  function toggleImeiExpansion(productCode) {
    setExpandedImeiProductCode((current) => (current === productCode ? null : productCode));
  }

  function handlePageSizeChange(size) {
    setPageSize(size);
    setPage(1);
  }

  const retailByCode = useMemo(
    () => new Map(retailPackages.map((r) => [r.product_code, r])),
    [retailPackages],
  );

  const enriched = useMemo(() => {
    return stockRows.map((row) => {
      const base = enrichStockRow(row);
      return {
        ...base,
        sell: Number(row.wholesale_price ?? 0),
        sellOnRetail: false,
        retailPackage: retailByCode.get(row.product_code) ?? null,
        product: {
          product_code: row.product_code,
          product_name: row.product_name,
          unit_price: Number(row.wholesale_price ?? 0),
          sell_on_retail: false,
        },
        hasStockRecord: true,
      };
    });
  }, [stockRows, retailByCode]);

  const safePage = Math.min(page, totalPages);
  const pageSlice = enriched;
  const labeledColumns = useMemo(
    () =>
      STOCK_COLUMNS.filter((col) => {
        if (!canViewCostPrice && col.id === "profit_margin") {
          return false;
        }
        if (col.id === "shop" || col.id === "shop_value") return availableLocationSet.has("shop");
        if (col.id === "store" || col.id === "store_value") return availableLocationSet.has("store");
        return true;
      }).map((col) => {
        if (col.id === "shop") {
          return {
            ...col,
            label: repStockEnabled
              ? hotelCatalogue
                ? "Outlet total"
                : "Shop total"
              : stockLabels.shop,
          };
        }
        if (col.id === "store") {
          return {
            ...col,
            label: repStockEnabled
              ? hotelCatalogue
                ? "Storeroom total"
                : "Store total"
              : stockLabels.store,
          };
        }
        if (col.id === "shop_value") return { ...col, label: stockLabels.shopValue };
        if (col.id === "store_value") return { ...col, label: stockLabels.storeValue };
        return col;
      }),
    [availableLocationSet, hotelCatalogue, repStockEnabled, stockLabels, canViewCostPrice],
  );
  const visibleColumns = labeledColumns.filter((c) => visibleColumnIds.includes(c.id));
  const exportColumns = useMemo(
    () =>
      visibleColumns
        .map((col) => {
          const def = STOCK_EXPORT_COLUMN_DEFS[col.id];
          if (!def) return null;
          if (col.id === "shop") {
            return {
              ...def,
              label: repStockEnabled
                ? hotelCatalogue
                  ? "Outlet total"
                  : "Shop total"
                : hotelCatalogue
                  ? "Outlet available"
                  : def.label,
            };
          }
          if (col.id === "store") {
            return {
              ...def,
              label: repStockEnabled
                ? hotelCatalogue
                  ? "Storeroom total"
                  : "Store total"
                : hotelCatalogue
                  ? "Storeroom available"
                  : def.label,
            };
          }
          if (col.id === "shop_value") return { ...def, label: stockLabels.shopValue };
          if (col.id === "store_value") return { ...def, label: stockLabels.storeValue };
          return def;
        })
        .filter(Boolean),
    [visibleColumns, hotelCatalogue, repStockEnabled, stockLabels],
  );

  const fetchStockExportRows = useCallback(async () => {
    const baseParams = {
      branch_id: branchId,
      in_stock_only: 1,
      include_rep_allocated: repStockEnabled ? 1 : undefined,
      q: debouncedSearch || undefined,
      subcategory_id: subcategoryFilter !== "all" ? subcategoryFilter : undefined,
      location: locationFilter !== "all" ? locationFilter : singleLocation ?? undefined,
    };
    const allRows = await fetchAllPaginatedRowsSmart("/reports/stock-on-hand", baseParams, {
      perPage: 200,
      message: "Loading stock for export…",
    });
    const enrichedRows = await enrichReportProductRows(allRows ?? [], user?.organization_id);
    return enrichedRows.map((row) =>
      stockRowToExport(enrichStockRow(row), repStockEnabled),
    );
  }, [
    branchId,
    debouncedSearch,
    subcategoryFilter,
    locationFilter,
    singleLocation,
    repStockEnabled,
    user?.organization_id,
  ]);
  const pageRowIds = useMemo(() => pageSlice.map((row) => row.product_code), [pageSlice]);
  const allOnPageSelected = isAllOnPageSelected(pageRowIds);
  const someOnPageSelected = isSomeOnPageSelected(pageRowIds);
  const listRefresh = useListRefreshUi({
    loading: false,
    listLoading: listLoading || (!branchId && loading),
    hasRows: pageSlice.length > 0,
  });
  const tableLoading = listRefresh.showInitialLoading || (!branchId && loading);

  function toggleColumn(id) {
    const col = STOCK_COLUMNS.find((c) => c.id === id);
    if (col?.required) return;
    setVisibleColumnIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  function renderCell(row, colId) {
    switch (colId) {
      case "product":
        {
          const reps = repAllocationsByProduct[String(row.product_code)] ?? [];
          const allocatedShop = reps.reduce((total, rep) => total + rep.shop, 0);
          const allocatedStore = reps.reduce((total, rep) => total + rep.store, 0);
          const productUom = row.uom ?? row.factor;
        return (
          <div className="flex flex-col items-start gap-1">
            <Link
              href={`/products/${encodeURIComponent(row.product_code)}`}
              className="font-medium text-slate-900 hover:text-[#185FA5]"
            >
              {productDisplayName(row)}
            </Link>
            {styleSizeCatalogue && row.style_code ? (
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="font-mono text-slate-500">{row.product_code}</span>
                <button
                  type="button"
                  className="font-medium text-[#185FA5] hover:underline"
                  onClick={() =>
                    setStyleSizePicker({
                      styleCode: row.style_code,
                      styleName: row.product_name,
                    })
                  }
                >
                  Other sizes
                </button>
                <Link
                  href={`/inventory/adjustments/new?product=${encodeURIComponent(row.product_code)}`}
                  className="font-medium text-slate-600 hover:underline"
                >
                  Adjust this size
                </Link>
              </div>
            ) : null}
            {repStockEnabled ? (
              <div className="mt-1 w-full min-w-[16rem] rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-700">
                  <span>Sales rep stock</span>
                  <span>
                    Total allocated:{" "}
                    {formatMixedStockDisplay(allocatedShop + allocatedStore, productUom, row.uomName).text}
                  </span>
                </div>
                {reps.length ? (
                  <div className="space-y-1">
                    {reps.map((rep) => (
                      <div key={rep.user_id} className="flex flex-wrap justify-between gap-x-3 text-slate-600">
                        <span className="font-medium">{rep.name}</span>
                        <span className="font-semibold text-slate-800">
                          {formatMixedStockDisplay(rep.shop + rep.store, productUom, row.uomName).text} in stock
                        </span>
                        <span className="w-full text-right text-slate-500">
                          {availableLocationSet.has("shop")
                            ? `${stockLabels.shop} ${formatMixedStockDisplay(rep.shop, productUom, row.uomName).text}`
                            : null}
                          {availableLocationSet.has("shop") && availableLocationSet.has("store") ? " · " : null}
                          {availableLocationSet.has("store")
                            ? `${stockLabels.store} ${formatMixedStockDisplay(rep.store, productUom, row.uomName).text}`
                            : null}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-500">No stock allocated to reps.</p>
                )}
                <div className="mt-1 border-t border-slate-200 pt-1 text-slate-500">
                  Unallocated branch stock:{" "}
                  {formatStockQuantitySummary(
                    { shop: row.shop_quantity, store: row.store_quantity },
                    availableLocations,
                    (value) => formatMixedStockDisplay(value, productUom, row.uomName).text,
                    stockLabels,
                  )}
                </div>
              </div>
            ) : null}
            {((serializedInventoryEnabled || repStockEnabled) && row.track_imei) || canManageRepStock ? (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {(serializedInventoryEnabled || repStockEnabled) && row.track_imei ? (
                  <button
                    type="button"
                    aria-expanded={expandedImeiProductCode === row.product_code}
                    aria-label={`${expandedImeiProductCode === row.product_code ? "Hide" : "Show"} IMEIs for ${row.product_name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleImeiExpansion(row.product_code);
                    }}
                    className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-[#185FA5] hover:bg-blue-50"
                  >
                    {expandedImeiProductCode === row.product_code
                      ? "Hide IMEIs"
                      : repStockEnabled
                        ? "Show allocated IMEIs"
                        : "Show IMEIs"}
                  </button>
                ) : null}
                {canManageRepStock ? (
                  <button
                    type="button"
                    onClick={() => setAllocationProduct(row)}
                    className="rounded-md border border-[#185FA5] px-2 py-1 text-xs font-medium text-[#185FA5] hover:bg-blue-50"
                  >
                    Allocate stock to sales rep
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
        }
      case "sku":
        return (
          <span className="block max-w-[10rem] break-all font-mono text-xs text-slate-500">
            {row.product_code}
          </span>
        );
      case "shop":
        return (
          <span title={`${stockQuantityForDisplay(row, "shop", repStockEnabled)} base pieces`}>
            {formatMixedStockDisplay(
              stockQuantityForDisplay(row, "shop", repStockEnabled),
              row.uom ?? row.factor,
              row.uomName,
            ).text}
          </span>
        );
      case "store":
        return (
          <span title={`${stockQuantityForDisplay(row, "store", repStockEnabled)} base pieces`}>
            {formatMixedStockDisplay(
              stockQuantityForDisplay(row, "store", repStockEnabled),
              row.uom ?? row.factor,
              row.uomName,
            ).text}
          </span>
        );
      case "shop_value":
        return formatInventoryKes(row.shopValue);
      case "store_value":
        return formatInventoryKes(row.storeValue);
      case "profit_margin":
        return row.profitMargin != null ? `${row.profitMargin}%` : "—";
      case "reorder":
        return row.reorder_point > 0 ? (
          <>
            {formatQty(row.reorderDisplay)}{" "}
            <span className="text-xs text-slate-400">{row.uomName}</span>
          </>
        ) : (
          "—"
        );
      case "status":
        return (
          <StockHealthBadge
            totalQty={row.total_base_units}
            productAlert={row.product_alert}
          />
        );
      default:
        return "—";
    }
  }

  function generatePriceList(sourceRows = pageSlice) {
    const rows = Array.isArray(sourceRows) ? sourceRows : pageSlice;
    const inStock = rows.filter(
      (row) => Number(row.shop_quantity ?? 0) > 0 || Number(row.store_quantity ?? 0) > 0,
    );
    if (inStock.length === 0) {
      notifyError("No in-stock items in the selection.");
      return;
    }
    const priceListRows = inStock.map((row) =>
      priceListRowsForProduct({
        product: row.product,
        uom: row.uom,
        retailPackage: row.retailPackage,
        shopQty: row.shop_quantity,
        storeQty: row.store_quantity,
      }),
    );
    const csv = priceListToCsv(priceListRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `price-list-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function generateSelectedPriceList() {
    const selected = pageSlice.filter((row) => selectedIds.has(String(row.product_code)));
    if (selected.length === 0) return;
    generatePriceList(selected);
  }

  async function generateAllInStockPriceList() {
    if (!branchId) return;
    setBuildingAllPriceList(true);
    try {
      const baseParams = {
        branch_id: branchId,
        in_stock_only: 1,
        include_rep_allocated: repStockEnabled ? 1 : undefined,
        q: debouncedSearch || undefined,
        subcategory_id: subcategoryFilter !== "all" ? subcategoryFilter : undefined,
        location: locationFilter !== "all" ? locationFilter : singleLocation ?? undefined,
      };
      const allRows = await fetchAllPaginatedRowsSmart("/reports/stock-on-hand", baseParams, {
        perPage: 200,
      });
      const rowsWithProductMetadata = await enrichReportProductRows(
        allRows ?? [],
        user?.organization_id,
      );
      const enrichedRows = rowsWithProductMetadata.map((row) => {
        const base = enrichStockRow(row);
        return {
          ...base,
          retailPackage: retailByCode.get(row.product_code) ?? null,
          product: {
            product_code: row.product_code,
            product_name: row.product_name,
            unit_price: Number(row.wholesale_price ?? 0),
            sell_on_retail: false,
          },
        };
      });
      generatePriceList(enrichedRows);
      notifySuccess(`Price list ready for ${enrichedRows.length} in-stock item(s).`);
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to build full price list");
    } finally {
      setBuildingAllPriceList(false);
    }
  }

  const subcategoryOptions = useMemo(() => {
    const options = [{ value: "all", label: "All subcategories" }];
    const byCat = new Map();
    for (const sub of subcategories) {
      const catId = String(sub.category_id ?? "");
      if (!byCat.has(catId)) byCat.set(catId, []);
      byCat.get(catId).push(sub);
    }
    for (const [catId, subs] of byCat) {
      const cat = categories.find((c) => String(c.id) === catId);
      options.push({
        value: `hdr-${catId}`,
        label: cat?.category_name ?? "Uncategorized",
        isHeader: true,
      });
      for (const sub of [...subs].sort((a, b) =>
        String(a.subcategory_name ?? "").localeCompare(String(b.subcategory_name ?? "")),
      )) {
        options.push({
          value: String(sub.id),
          label: sub.subcategory_name ?? `Subcategory #${sub.id}`,
        });
      }
    }
    return options;
  }, [subcategories, categories]);

  const totals = costTotals;
  const stockAmountLabels = { shop: stockLabels.shop, store: stockLabels.store };
  const showBothStockLocations = availableLocationSet.has("shop") && availableLocationSet.has("store");
  const visibleStockAmount = (shop, store) => {
    if (showBothStockLocations) return (Number(shop) || 0) + (Number(store) || 0);
    if (availableLocationSet.has("store") && !availableLocationSet.has("shop")) return Number(store) || 0;
    return Number(shop) || 0;
  };

  return (
    <InventoryPageShell
      title={ITEMS_CURRENTLY_IN_STOCK_LABEL}
      subtitle="Quantities in packaging hierarchy — purchasing cost uses cost price; selling price uses unit price"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadStock()}
            disabled={loading || listLoading || !branchId}
            className={SECONDARY_BTN_CLASS}
          >
            {loading || listLoading ? "Refreshing…" : "Refresh"}
          </button>
          <CatalogListExport
            title={ITEMS_CURRENTLY_IN_STOCK_LABEL}
            filename="stock-on-hand"
            columns={exportColumns}
            totalCount={totalStockRows}
            getInlineRows={fetchStockExportRows}
            disabled={loading || listLoading || !branchId || exportColumns.length === 0}
          />
        </div>
      }
    >
      {repStockEnabled ? (
        <p className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          To allocate stock, select <strong>Allocate stock to sales rep</strong> beside the
          product&apos;s IMEI list (or beneath its stock summary). Allocations use the selected
          branch; if your organization has one
          branch, it is selected automatically. Organization admins with Inventory Manage
          permission can allocate stock.
        </p>
      ) : null}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search product…"
        />
        {showBranchFilter ? (
          <Field label="Branch">
            <FilterSelect
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              options={[
                { value: "", label: "Select a branch" },
                ...branches.map((b) => ({
                  value: String(b.id),
                  label: b.branch_name ?? `Branch #${b.id}`,
                })),
              ]}
            />
          </Field>
        ) : null}
        <Field label="Subcategory">
          <div className="min-w-[14rem]">
            <PosSearchableSelect
              value={subcategoryFilter}
              onChange={(value) => setSubcategoryFilter(value || "all")}
              options={subcategoryOptions}
              placeholder="All subcategories"
              searchPlaceholder="Search subcategory…"
              minSearchLength={0}
              idleSearchLabel="Type to search subcategory"
              emptyLabel="No subcategories found"
              inputClassName={FILTER_CONTROL_CLASS}
            />
          </div>
        </Field>
        {singleLocation ? null : (
          <FilterSelect
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            options={locationOptions}
          />
        )}
        <button
          type="button"
          onClick={() => generatePriceList()}
          disabled={loading || pageSlice.length === 0}
          className="rounded-lg border border-[#185FA5] bg-[#185FA5] px-3 py-2 text-sm font-medium text-white hover:bg-[#0C447C] disabled:opacity-50"
        >
          Price list (this page)
        </button>
        <button
          type="button"
          onClick={() => void generateAllInStockPriceList()}
          disabled={loading || listLoading || buildingAllPriceList || !branchId}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {buildingAllPriceList ? "Building…" : "Price list (all in stock)"}
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => setColumnsOpen((o) => !o)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Columns
          </button>
          {columnsOpen ? (
            <div className="absolute right-0 z-20 mt-2 w-48 theme-panel rounded-xl border p-3 shadow-lg">
              <ul className="space-y-1">
                {labeledColumns.map((col) => (
                  <li key={col.id}>
                    <label className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={visibleColumnIds.includes(col.id)}
                        disabled={col.required}
                        onChange={() => toggleColumn(col.id)}
                      />
                      {col.label}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      {!tableLoading && pageSlice.length > 0 ? (
        <>
          {canViewStockValuation ? (
            <div className="mb-3 grid gap-3 sm:grid-cols-2">
              {canViewCostPrice ? (
                <StatCard
                  label="Total purchasing cost of goods"
                  value={formatInventoryKes(visibleStockAmount(totals.shopCost, totals.storeCost))}
                  hint={
                    showBothStockLocations
                      ? formatStockAmountSummary(
                          { shop: totals.shopCost, store: totals.storeCost },
                          availableLocations,
                          formatInventoryKes,
                          stockAmountLabels,
                        )
                      : listLoading
                        ? "Updating…"
                        : "Cost price"
                  }
                />
              ) : null}
              <StatCard
                label="Total selling price of goods"
                value={formatInventoryKes(visibleStockAmount(totals.shop, totals.store))}
                hint={
                  showBothStockLocations
                    ? formatStockAmountSummary(
                        { shop: totals.shop, store: totals.store },
                        availableLocations,
                        formatInventoryKes,
                        stockAmountLabels,
                      )
                    : listLoading
                      ? "Updating…"
                      : "Unit price"
                }
              />
            </div>
          ) : null}
          {repStockEnabled ? (
            <p className="mb-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
              Of total stocks, allocated to reps:{" "}
              {formatStockQuantitySummary(
                { shop: totals.allocatedShop, store: totals.allocatedStore },
                availableLocations,
                formatQty,
                stockAmountLabels,
              )}{" "}
              base units · Unallocated available:{" "}
              {formatStockQuantitySummary(
                { shop: totals.availableShop, store: totals.availableStore },
                availableLocations,
                formatQty,
                stockAmountLabels,
              )}{" "}
              base units.
            </p>
          ) : null}
          {repStockEnabled && repTotalsByUser.length ? (
            <p className="mb-3 text-xs text-slate-500">
              Sales rep totals on this page:{" "}
              {repTotalsByUser.map((rep) => (
                <span key={rep.user_id} className="mr-3 inline-block">
                  {rep.name}:{" "}
                  {formatStockQuantitySummary(
                    { shop: rep.shop, store: rep.store },
                    availableLocations,
                    formatQty,
                    stockAmountLabels,
                  )}
                </span>
              ))}
            </p>
          ) : null}
        </>
      ) : null}

      <InventoryTableShell>
        {tableLoading || !branchId ? (
          <p className="p-8 text-sm text-slate-500">
            {!branchId && !loading ? "Select a branch to view stock." : "Loading stock…"}
          </p>
        ) : (
          <>
            <div className={`overflow-x-auto ${listRefresh.contentClassName}`}>
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="theme-table-head-row text-left text-xs uppercase tracking-wide">
                    <TableSelectAllHeader
                      checked={allOnPageSelected}
                      indeterminate={someOnPageSelected}
                      onChange={(checked) => toggleAllOnPage(checked, pageRowIds)}
                    />
                    {visibleColumns.map((col) => (
                      <th
                        key={col.id}
                        className={`px-4 py-3 font-medium ${col.align === "right" ? "text-right" : ""}`}
                      >
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageSlice.length === 0 ? (
                    <tr>
                      <td colSpan={visibleColumns.length + 1} className="px-4 py-8 text-center text-slate-500">
                        No stock records found.
                      </td>
                    </tr>
                  ) : (
                    pageSlice.map((row) => {
                      const canExpandImei =
                        (serializedInventoryEnabled || repStockEnabled) && row.track_imei;
                      const isExpanded = expandedImeiProductCode === row.product_code;
                      return (
                        <Fragment key={row.product_code}>
                          <tr
                            onClick={(event) => {
                              if (!canExpandImei) return;
                              if (event.target?.closest?.("a, button, input, select, textarea, label")) return;
                              toggleImeiExpansion(row.product_code);
                            }}
                            className={`border-b border-slate-100 ${canExpandImei ? "cursor-pointer hover:bg-blue-50/50" : ""}`}
                          >
                            <TableRowSelectCell
                              checked={selectedIds.has(String(row.product_code))}
                              onChange={() => toggleOne(row.product_code)}
                              label={`Select ${row.product_name}`}
                            />
                            {visibleColumns.map((col) => (
                              <td
                                key={col.id}
                                className={`px-4 py-3 tabular-nums ${col.align === "right" ? "text-right" : ""}`}
                              >
                                {renderCell(row, col.id)}
                              </td>
                            ))}
                          </tr>
                          {isExpanded && canExpandImei ? (
                            <tr>
                              <td
                                colSpan={visibleColumns.length + 1}
                                className="border-b border-slate-200 bg-slate-50 px-6 py-4"
                              >
                                <SerializedStockImeiExpansion
                                  productCode={row.product_code}
                                  productName={row.product_name}
                                  branchId={branchId}
                                  stockLocations={serializedStockLocations}
                                  isAdmin={isOrgAdmin}
                                  canManage={canManageRepStock}
                                />
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={safePage}
              totalPages={totalPages}
              total={totalStockRows}
              pageSize={pageSize}
              onChange={setPage}
              onPageSizeChange={handlePageSizeChange}
            />
          </>
        )}
      </InventoryTableShell>

      <BatchActionBar count={selectedCount} onClear={clearSelection}>
        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={generateSelectedPriceList}
          className="rounded-lg bg-[#185FA5] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#0C447C] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Price list (selected)
        </button>
      </BatchActionBar>
      {allocationProduct && branchId ? (
        <SalesRepStockAllocationDialog
          branchId={branchId}
          organizationId={user?.organization_id}
          product={allocationProduct}
          locations={availableLocations}
          onClose={() => setAllocationProduct(null)}
          onChanged={() => void loadStock()}
        />
      ) : null}
      <StyleSizePickerModal
        open={Boolean(styleSizePicker)}
        styleCode={styleSizePicker?.styleCode}
        branchId={branchId || null}
        styleName={styleSizePicker?.styleName}
        onClose={() => setStyleSizePicker(null)}
        onSelect={(sizeSku) => {
          setStyleSizePicker(null);
          if (typeof window !== "undefined" && sizeSku?.product_code) {
            window.location.assign(
              `/inventory/adjustments/new?product=${encodeURIComponent(sizeSku.product_code)}`,
            );
          }
        }}
      />
    </InventoryPageShell>
  );
}
