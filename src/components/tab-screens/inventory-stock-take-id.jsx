"use client";

import { notifyError, notifySuccess, notifyWarning } from "@/lib/notify";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiRequest, ApiError } from "@/lib/api";
import { buildPageParams, fetchAllPaginated, parsePaginator } from "@/lib/paginated-api";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useListPageSize } from "@/lib/use-list-page-controls";
import {
  fetchCategoriesCached,
  fetchSubCategoriesCached,
  fetchSuppliersCached,
  fetchUomsCached,
} from "@/lib/reference-data-cache";
import { useQueuedTask } from "@/lib/use-queued-task";
import { useAuth } from "@/contexts/auth-context";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import {
  canApproveStockTakeCompletions,
  canResetStockTakeStocks,
} from "@/lib/approval-permissions";
import { useConfirm } from "@/lib/use-confirm";
import { productDisplayName } from "@/lib/catalog-mode";
import {
  FormModal,
  PrimaryButton,
  Field,
  FilterSelect,
  FilterToolbar,
  FILTER_CONTROL_CLASS,
  PaginationBar,
  inputClassName,
} from "@/components/catalog/catalog-shared";
import {
  InventoryPageShell,
  InventoryTableShell,
  SESSION_STATUS_LABELS,
  stockTakeProductScopeLabel,
} from "@/components/inventory/inventory-shared";
import {
  countKey,
  initStockTakeCounts,
  readStockTakeCounts,
  stockTakeCountsAreValid,
  StockTakeCountInputs,
} from "@/components/inventory/stock-take-count-inputs";
import { SerializedImeiInput } from "@/components/inventory/serialized-imei-input";
import { parseImeiRows } from "@/components/products/product-form";
import {
  uomHierarchyChain,
  uomStockTakeHint,
  uomStockTakeLevels,
} from "@/lib/uom-packaging";
import {
  formatMixedStockDisplay,
  stockTakeCountsToBase,
  uomForAmountStock,
} from "@/lib/stock-uom";
import {
  exportStockTakeExcel,
  printStockTakeSheet,
  stockTakeCurrentQty,
  stockTakeDisplayCurrentQty,
  stockTakePrintRowsFromLines,
  stockTakeVarianceBase,
} from "@/components/inventory/stock-take-print";
import { StockTakeExportModal } from "@/components/inventory/stock-take-export-modal";
import { AppBreadcrumb } from "@/components/layout/app-breadcrumb";
import { availableStockLocations } from "@/lib/inventory-settings";

function varianceClass(value) {
  if (value > 0) return "text-emerald-700";
  if (value < 0) return "text-red-700";
  return "text-slate-500";
}

function uomFromLine(line, uomMap) {
  let uom = null;
  if (line?.unit_id != null && uomMap.has(line.unit_id)) {
    uom = uomMap.get(line.unit_id);
  } else if (line?.conversion_factor != null || line?.uom_name || line?.uom_type) {
    uom = {
      id: line.unit_id,
      full_name: line.uom_name,
      conversion_factor: line.conversion_factor,
      small_packaging_label: line.small_packaging_label,
      middle_packaging_label: line.middle_packaging_label,
      middle_factor: line.middle_factor,
      uses_small_packaging: line.uses_small_packaging,
      uom_type: line.uom_type,
    };
  }
  return line?.sell_by_amount ? uomForAmountStock(uom) : uom;
}

export function InventoryStockTakeIdScreen() {
  const params = useParams();
  const router = useRouter();
  const confirm = useConfirm();
  const { organization, capabilities, hasPermission, user, isOrgWide } = useAuth();
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const sessionId = params.id;
  const canResetStocks = canResetStockTakeStocks({ hasPermission });
  const canApproveStockTake = canApproveStockTakeCompletions({ hasPermission, capabilities });
  const canResolveSerials = canApproveStockTake;

  const [session, setSession] = useState(null);
  const [lines, setLines] = useState([]);
  const [products, setProducts] = useState([]);
  const [uoms, setUoms] = useState([]);
  const [categories, setCategories] = useState([]);
  const [subCategories, setSubCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [counts, setCounts] = useState({});
  const [serialCounts, setSerialCounts] = useState({});
  const [serialVariances, setSerialVariances] = useState([]);
  const [dispositionByUnit, setDispositionByUnit] = useState({});
  const [resolvingSerials, setResolvingSerials] = useState(false);
  const [lineById, setLineById] = useState({});
  const [touchedIds, setTouchedIds] = useState(() => new Set());
  const touchedIdsRef = useRef(touchedIds);
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [completionPendingApproval, setCompletionPendingApproval] = useState(false);
  const [resettingStocks, setResettingStocks] = useState(false);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [subcategoryFilter, setSubcategoryFilter] = useState("all");
  const [page, setPage] = useState(1);
  const { pageSize, setPageSize } = useListPageSize(50);
  const [totalLines, setTotalLines] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const { runQueuedTask, overlayNode } = useQueuedTask("Saving stock take counts…");

  function updateTouchedIds(updater) {
    const next =
      typeof updater === "function" ? updater(touchedIdsRef.current) : updater;
    touchedIdsRef.current = next;
    setTouchedIds(next);
  }

  const loadMeta = useCallback(async () => {
    setLoading(true);
    try {
      const [sess, uomRows, categoryRows, subCategoryRows, supplierRows] = await Promise.all([
        apiRequest(`/stock-take-sessions/${sessionId}`, {
          searchParams:
            !isOrgWide() && user?.branch_id != null
              ? { branch_id: user.branch_id }
              : undefined,
        }),
        fetchUomsCached(organization?.id).catch(() => []),
        fetchCategoriesCached(organization?.id).catch(() => []),
        fetchSubCategoriesCached(organization?.id).catch(() => []),
        fetchSuppliersCached(organization?.id).catch(() => []),
      ]);
      setSession(sess);
      setUoms(uomRows ?? []);
      setCategories(categoryRows ?? []);
      setSubCategories(subCategoryRows ?? []);
      setSuppliers(supplierRows ?? []);
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to load stock take session");
    } finally {
      setLoading(false);
    }
  }, [sessionId, organization?.id, user?.branch_id, isOrgWide]);

  const loadLines = useCallback(async () => {
    if (!session) return;
    setListLoading(true);
    try {
      const sessionLocations =
        session?.stock_location === "shop"
          ? ["shop"]
          : session?.stock_location === "store"
            ? ["store"]
            : ["shop", "store"];
      const allowedLocations = sessionLocations.filter((location) =>
        availableLocations.includes(location),
      );

      const filters = { session_id: sessionId };
      if (session?.branch_id != null) {
        filters.branch_id = session.branch_id;
      }
      if (session?.stock_location === "shop" || session?.stock_location === "store") {
        filters.stock_location = session.stock_location;
      } else if (allowedLocations.length === 1) {
        filters.stock_location = allowedLocations[0];
      }

      const extra = {};
      if (categoryFilter !== "all") extra.category_id = categoryFilter;
      if (subcategoryFilter !== "all") extra.subcategory_id = subcategoryFilter;

      const searchParams = buildPageParams({
        page,
        perPage: pageSize,
        q: debouncedSearch,
        filters,
        extra,
        sort: "product_name",
        sortDir: "asc",
      });

      const res = await apiRequest("/stock-take-lines", {
        searchParams,
        loading: false,
      });
      const parsed = parsePaginator(res);
      const sessionLocation = session?.stock_location;
      const pageRows = parsed.items.filter((line) => {
        if (!allowedLocations.includes(line.stock_location)) return false;
        if (sessionLocation === "shop" || sessionLocation === "store") {
          return line.stock_location === sessionLocation;
        }
        return true;
      });

      const uomMap = new Map((uoms ?? []).map((u) => [u.id, u]));
      const productMap = new Map();
      const pageCounts = {};

      for (const line of pageRows) {
        if (line.product_code && !productMap.has(line.product_code)) {
          productMap.set(line.product_code, {
            product_code: line.product_code,
            product_name: line.product_name,
            style_code: line.style_code,
            size_label: line.size_label,
            unit_id: line.unit_id,
            subcategory_id: line.subcategory_id,
            sell_by_amount: line.sell_by_amount,
            track_imei: Boolean(line.track_imei),
          });
        }
        const uom = uomFromLine(line, uomMap);
        if (!line.track_imei) {
          const levels = uomStockTakeLevels(uom);
          // A saved count stays as entered. An open line starts from live
          // on-hand, so a receipt after reset shows in the store box instead
          // of the reset 0 that complete would otherwise ignore.
          const seed = line.is_counted ? line.counted_quantity : stockTakeCurrentQty(line);
          Object.assign(pageCounts, initStockTakeCounts(line.id, seed, uom, levels));
        }
      }

      setLines(pageRows);
      setProducts([...productMap.values()]);
      setTotalLines(allowedLocations.length === 0 ? 0 : parsed.total);
      setTotalPages(allowedLocations.length === 0 ? 1 : parsed.totalPages);
      setLineById((prev) => {
        const next = { ...prev };
        for (const line of pageRows) {
          next[line.id] = line;
        }
        return next;
      });
      setCounts((prev) => {
        const next = { ...prev };
        const touched = touchedIdsRef.current;
        for (const [key, value] of Object.entries(pageCounts)) {
          const lineId = Number(String(key).split(":")[0]);
          if (next[key] !== undefined && touched.has(lineId)) continue;
          next[key] = value;
        }
        return next;
      });
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to load stock take lines");
    } finally {
      setListLoading(false);
    }
  }, [
    session,
    sessionId,
    page,
    pageSize,
    debouncedSearch,
    categoryFilter,
    subcategoryFilter,
    uoms,
    availableLocations,
  ]);

  useTabAwareDataLoad(loadMeta);

  useTabAwareDataLoad(
    useCallback(() => {
      if (!session) return;
      return loadLines();
    }, [session, loadLines]),
  );

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, categoryFilter, subcategoryFilter, pageSize]);

  const uomById = useMemo(() => new Map(uoms.map((u) => [u.id, u])), [uoms]);
  const productByCode = useMemo(
    () => new Map(products.map((p) => [p.product_code, p])),
    [products],
  );

  const loadSerialVariances = useCallback(async () => {
    if (!session) return;
    try {
      const response = await apiRequest(
        `/inventory/stock-take/${sessionId}/serial-variances`,
        {
          searchParams: session?.branch_id != null ? { branch_id: session.branch_id } : undefined,
          loading: false,
        },
      );
      setSerialVariances(response?.variances ?? []);
      setDispositionByUnit({});
    } catch (error) {
      notifyError(error instanceof ApiError ? error.message : "Failed to check missing IMEI devices");
    }
  }, [session, sessionId]);

  useTabAwareDataLoad(
    useCallback(() => {
      if (!session) return;
      return loadSerialVariances();
    }, [session, loadSerialVariances]),
  );

  const showTaxonomyFilters =
    session &&
    !session.filter_category_id &&
    !session.filter_subcategory_id;

  const filterSubCategoryOptions = useMemo(() => {
    if (categoryFilter === "all") return subCategories;
    return subCategories.filter((sub) => String(sub.category_id) === categoryFilter);
  }, [subCategories, categoryFilter]);

  function productMeta(productCode) {
    const product = productByCode.get(productCode);
    const line = lines.find((entry) => entry.product_code === productCode);
    const uom =
      (product?.unit_id != null ? uomById.get(product.unit_id) : null) ??
      (line
        ? {
            id: line.unit_id,
            full_name: line.uom_name,
            conversion_factor: line.conversion_factor,
            small_packaging_label: line.small_packaging_label,
            middle_packaging_label: line.middle_packaging_label,
            middle_factor: line.middle_factor,
            uses_small_packaging: line.uses_small_packaging,
            uom_type: line.uom_type,
          }
        : null);
    const stockUom =
      product?.sell_by_amount || line?.sell_by_amount
        ? uomForAmountStock(uom)
        : uom;
    return {
      uom: stockUom,
      levels: uomStockTakeLevels(stockUom),
      hierarchy: uomHierarchyChain(stockUom),
      countHint: uomStockTakeHint(stockUom),
    };
  }

  function resolveLineUom(line) {
    return line ? uomFromLine(line, uomById) : null;
  }

  function countedBaseForLine(line) {
    if (line?.track_imei) {
      return serialImeiRowsForLine(line).length;
    }
    const uom = resolveLineUom(line) ?? productMeta(line.product_code).uom;
    const levels = uomStockTakeLevels(uom);
    const byKey = readStockTakeCounts(line.id, levels, counts);
    return stockTakeCountsToBase(byKey, uom);
  }

  function lineCountsInitialized(line) {
    if (line?.track_imei) {
      return Object.prototype.hasOwnProperty.call(serialCounts, String(line.id))
        || Boolean(line.is_counted);
    }
    const uom = resolveLineUom(line) ?? productMeta(line.product_code).uom;
    const levels = uomStockTakeLevels(uom);
    return levels.some((level) => counts[countKey(line.id, level.key)] !== undefined);
  }

  const showShop =
    availableLocations.includes("shop") &&
    (session?.stock_location === "shop" || session?.stock_location === "both");
  const showStore =
    availableLocations.includes("store") &&
    (session?.stock_location === "store" || session?.stock_location === "both");
  const exportSession =
    availableLocations.length === 1 && session?.stock_location === "both"
      ? { ...session, stock_location: availableLocations[0] }
      : session;

  const groupedProducts = useMemo(() => {
    const map = new Map();
    for (const line of lines) {
      let row = map.get(line.product_code);
      if (!row) {
        const product = productByCode.get(line.product_code);
        const meta = productMeta(line.product_code);
        row = {
          product_code: line.product_code,
          product_name: line.product_name ?? product?.product_name ?? line.product_code,
          style_code: line.style_code ?? product?.style_code ?? null,
          size_label: line.size_label ?? product?.size_label ?? null,
          ...meta,
          shop: null,
          store: null,
        };
        map.set(line.product_code, row);
      }
      if (line.stock_location === "shop") row.shop = line;
      if (line.stock_location === "store") row.store = line;
    }
    return [...map.values()].sort((a, b) => a.product_name.localeCompare(b.product_name));
  }, [lines, productByCode, uomById, counts]);

  const dirty = touchedIds.size > 0;

  const sessionCompleted = String(session?.status ?? "").toLowerCase() === "completed";

  const pageVariances = useMemo(() => {
    const items = [];
    for (const line of lines) {
      const willApply = Boolean(line.is_counted) || touchedIds.has(line.id);
      if (!willApply) continue;
      const meta = productMeta(line.product_code);
      const countedBase = countedBaseForLine(line);
      const varianceBase = sessionCompleted
        ? stockTakeVarianceBase(line, { completed: true })
        : countedBase - stockTakeDisplayCurrentQty(line, { completed: false });
      if (Math.abs(varianceBase) >= 0.0001) {
        items.push({
          line,
          ...meta,
          varianceBase,
          location: line.stock_location,
        });
      }
    }
    return items;
  }, [lines, counts, serialCounts, touchedIds, productByCode, uomById, sessionCompleted]);

  function setCount(key, value) {
    const lineId = Number(String(key).split(":")[0]);
    if (Number.isFinite(lineId) && lineId > 0) {
      updateTouchedIds((prev) => {
        if (prev.has(lineId)) return prev;
        const next = new Set(prev);
        next.add(lineId);
        return next;
      });
    }
    setCounts((prev) => ({ ...prev, [key]: value }));
  }

  function serialTextForLine(line) {
    return serialCounts[String(line.id)] ?? (line.counted_serial_imeis ?? []).join("\n");
  }

  function serialImeiRowsForLine(line) {
    try {
      return parseImeiRows(serialTextForLine(line));
    } catch {
      return [];
    }
  }

  function setSerialCount(line, value) {
    updateTouchedIds((prev) => {
      if (prev.has(line.id)) return prev;
      const next = new Set(prev);
      next.add(line.id);
      return next;
    });
    setSerialCounts((prev) => ({ ...prev, [String(line.id)]: value }));
  }

  function handlePageChange(nextPage) {
    setPage(nextPage);
  }

  function handlePageSizeChange(size) {
    setPageSize(size);
    setPage(1);
  }

  function buildSavePayloadLines() {
    const candidateIds = new Set(touchedIds);
    for (const line of lines) {
      if (!lineCountsInitialized(line)) continue;
      if (line.track_imei) continue;
      const currentBase = countedBaseForLine(line);
      const savedBase = Number(line.counted_quantity ?? 0);
      const liveBase = stockTakeDisplayCurrentQty(line, { completed: false });
      // Save the number in the box when it differs from the stored count, or
      // from live on-hand. After a reset the stored count is 0, so a store
      // receipt would otherwise stay in place and the store count would not run.
      if (
        Math.abs(currentBase - savedBase) >= 0.0001 ||
        (!line.is_counted && Math.abs(currentBase - liveBase) >= 0.0001)
      ) {
        candidateIds.add(line.id);
      }
    }

    const payloadLines = [];
    for (const id of candidateIds) {
      const line = lineById[id] ?? lines.find((entry) => entry.id === id);
      if (!line) continue;
      if (line.track_imei) {
        const serialRows = parseImeiRows(serialTextForLine(line));
        if (serialRows.some((row) => row.imei_2)) {
          throw new Error("Stocktake accepts one scanned IMEI per device. Enter either identifier, not both.");
        }
        payloadLines.push({
          id: line.id,
          counted_quantity: serialRows.length,
          counted_imeis: serialRows.map((row) => row.imei),
        });
      } else {
        payloadLines.push({
          id: line.id,
          counted_quantity: countedBaseForLine(line),
        });
      }
    }
    return payloadLines;
  }

  function lineCountsAreValid(line) {
    if (line?.track_imei) {
      try {
        const rows = parseImeiRows(serialTextForLine(line));
        return rows.every((row) => !row.imei_2);
      } catch {
        return false;
      }
    }
    const uom = resolveLineUom(line) ?? productMeta(line.product_code).uom;
    return stockTakeCountsAreValid(
      line.id,
      uomStockTakeLevels(uom),
      counts,
    );
  }

  async function saveCounts() {
    setSaving(true);
    try {
      const payloadLines = buildSavePayloadLines();

      if (!payloadLines.length) {
        return;
      }

      const invalidLine = payloadLines.find((saved) => {
        const line = lineById[saved.id] ?? lines.find((entry) => entry.id === saved.id);
        return line && !lineCountsAreValid(line);
      });
      if (invalidLine) {
        notifyError("Enter a non-negative count in every unit field. Enter 0 for zero stock.");
        return;
      }

      const saveRequest = () =>
        apiRequest(`/inventory/stock-take/${sessionId}/save-counts`, {
          method: "POST",
          searchParams: session?.branch_id != null ? { branch_id: session.branch_id } : undefined,
          body: { lines: payloadLines },
        });

      await runQueuedTask(saveRequest, {
        message:
          payloadLines.length > 25
            ? `Saving ${payloadLines.length} stock take lines…`
            : "Saving stock take counts…",
      });

      // Drop saved keys so reload re-inits from server values.
      const savedIds = new Set(payloadLines.map((line) => line.id));
      setCounts((prev) => {
        const next = { ...prev };
        for (const line of payloadLines) {
          for (const key of Object.keys(next)) {
            if (key.startsWith(`${line.id}:`)) delete next[key];
          }
        }
        return next;
      });
      updateTouchedIds((prev) => {
        const next = new Set(prev);
        for (const id of savedIds) next.delete(id);
        return next;
      });
      setSerialCounts((prev) => {
        const next = { ...prev };
        for (const id of savedIds) delete next[String(id)];
        return next;
      });
      setLineById((prev) => {
        const next = { ...prev };
        for (const saved of payloadLines) {
          if (!next[saved.id]) continue;
          next[saved.id] = {
            ...next[saved.id],
            counted_quantity: saved.counted_quantity,
            counted_serial_imeis: saved.counted_imeis ?? next[saved.id]?.counted_serial_imeis,
            is_counted: true,
          };
        }
        return next;
      });
      await loadLines();
      await loadSerialVariances();
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Failed to save counts");
    } finally {
      setSaving(false);
    }
  }

  async function applySerialDispositions() {
    const missing = serialVariances.flatMap((row) =>
      row.missing_devices.map((device) => ({
        line_id: row.line_id,
        unit_id: device.id,
        disposition: dispositionByUnit[String(device.id)] ?? "",
      })),
    );
    if (serialVariances.some((row) => row.stale_devices.length > 0)) {
      notifyError("Stock changed after the IMEI count. Refresh and recount before resolving devices.");
      return;
    }
    if (!missing.length || missing.some((item) => !item.disposition)) {
      notifyError("Choose Lost or Damaged for every missing device.");
      return;
    }

    setResolvingSerials(true);
    try {
      await apiRequest(`/inventory/stock-take/${sessionId}/resolve-missing-serials`, {
        method: "POST",
        searchParams: session?.branch_id != null ? { branch_id: session.branch_id } : undefined,
        body: { dispositions: missing },
      });
      notifySuccess("Missing device dispositions recorded.");
      await loadSerialVariances();
      await loadLines();
    } catch (error) {
      notifyError(error instanceof ApiError ? error.message : "Failed to resolve missing devices");
    } finally {
      setResolvingSerials(false);
    }
  }

  async function completeSession() {
    if (dirty) {
      notifyError("Save your counts before closing the stock take.");
      setCompleteOpen(false);
      return;
    }
    if (serialVariances.some((row) => row.stale_devices.length > 0)) {
      notifyError("Stock changed after the IMEI count. Refresh and recount before closing.");
      setCompleteOpen(false);
      return;
    }
    if (serialVariances.some((row) => row.missing_devices.length > 0)) {
      notifyError("Choose Lost or Damaged for each registered device missing from the count.");
      setCompleteOpen(false);
      return;
    }
    setCompleting(true);
    try {
      const completeRequest = () =>
        apiRequest(`/inventory/stock-take/${sessionId}/complete`, {
          method: "POST",
          searchParams: session?.branch_id != null ? { branch_id: session.branch_id } : undefined,
        });

      const result = await runQueuedTask(completeRequest, {
        message:
          totalLines > 50
            ? `Completing stock take (${totalLines} products)…`
            : "Completing stock take…",
      });
      if (result?.pending_approval) {
        setCompletionPendingApproval(true);
        setCompleteOpen(false);
        notifyWarning(
          result.message ??
            "Stock take submitted for approval. Stock will update after an approver completes it.",
        );
        return;
      }
      setCompleteOpen(false);
      router.push("/inventory/stock-take");
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Failed to close stock take");
    } finally {
      setCompleting(false);
    }
  }

  const readOnly = session?.status === "completed";

  const hasSavedCounts = useMemo(
    () => lines.some((line) => line.is_counted) || Object.values(lineById).some((line) => line.is_counted),
    [lines, lineById],
  );

  async function handleResetStocks() {
    if (!canResetStocks || readOnly || !totalLines) return;
    if (hasSavedCounts) {
      notifyError("Cannot reset after counts have been saved. Start a new stock take session instead.");
      return;
    }

    const scopeLabel =
      exportSession?.stock_location === "shop"
        ? "shop"
        : exportSession?.stock_location === "store"
          ? "store / warehouse"
          : "shop and store";

    const ok = await confirm({
      title: "Reset all stocks to zero?",
      message: `${
        dirty
          ? "Unsaved counts on this page will be discarded. "
          : ""
      }This zeros ERP stock for every product in this session (${scopeLabel}) before you count. Use this when opening balances are wrong and you want to rebuild from a physical count. This cannot be undone.`,
      confirmLabel: "Reset stocks to 0",
      destructive: true,
    });
    if (!ok) return;

    setResettingStocks(true);
    try {
      const resetRequest = () =>
        apiRequest(`/inventory/stock-take/${sessionId}/reset-stocks`, {
          method: "POST",
          searchParams: session?.branch_id != null ? { branch_id: session.branch_id } : undefined,
        });

      await runQueuedTask(resetRequest, {
        message:
          totalLines > 50
            ? `Resetting stock for ${totalLines} products…`
            : "Resetting stock…",
      });

      setCounts({});
      updateTouchedIds(new Set());
      setLineById({});
      notifySuccess("Stocks reset to zero. Enter your physical counts, then save and close the stock take.");
      await loadLines();
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Failed to reset stocks");
    } finally {
      setResettingStocks(false);
    }
  }

  async function loadExportRows() {
    const extra = {
      "filter[session_id]": sessionId,
      sort: "product_name",
      sort_dir: "asc",
    };
    if (exportSession?.stock_location === "shop" || exportSession?.stock_location === "store") {
      extra["filter[stock_location]"] = exportSession.stock_location;
    } else if (availableLocations.length === 1) {
      extra["filter[stock_location]"] = availableLocations[0];
    }
    if (categoryFilter !== "all") extra.category_id = categoryFilter;
    if (subcategoryFilter !== "all") extra.subcategory_id = subcategoryFilter;
    const q = String(debouncedSearch ?? "").trim();
    if (q) extra.q = q;

    const allLines = await fetchAllPaginated(apiRequest, "/stock-take-lines", {
      perPage: 200,
      extra,
    });

    const printProductByCode = new Map();
    for (const line of allLines) {
      if (line.product_code && !printProductByCode.has(line.product_code)) {
        printProductByCode.set(line.product_code, {
          product_code: line.product_code,
          product_name: line.product_name,
          style_code: line.style_code,
          size_label: line.size_label,
          unit_id: line.unit_id,
          subcategory_id: line.subcategory_id,
          sell_by_amount: line.sell_by_amount,
        });
      }
    }

    return stockTakePrintRowsFromLines(allLines, printProductByCode, uomById);
  }

  function openExportModal() {
    if (dirty) {
      notifyError("Save your counts before printing or exporting.");
      return;
    }
    setExportOpen(true);
  }

  async function runExport(mode, columns) {
    setPrinting(true);
    try {
      const rows = await loadExportRows();
      const isCompleted = String(session?.status ?? "").toLowerCase() === "completed";
      const options = {
        session: exportSession,
        rows,
        organization,
        columns,
        // Open sessions: blank Counted for handwriting on print. Excel always fills counts.
        blankCounted: mode === "print" ? !isCompleted : false,
      };
      if (mode === "excel") {
        await exportStockTakeExcel(options);
        notifySuccess("Excel file downloaded.");
      } else {
        await printStockTakeSheet(options);
      }
      setExportOpen(false);
    } catch (e) {
      notifyError(
        e instanceof Error
          ? e.message
          : mode === "excel"
            ? "Failed to export Excel"
            : "Failed to load lines for print",
      );
    } finally {
      setPrinting(false);
    }
  }

  function locationCells(line, uom) {
    if (!line) {
      return (
        <>
          <td className="px-3 py-2 text-right text-slate-400">—</td>
          <td className="px-3 py-2 text-right text-slate-400">—</td>
          <td className="px-3 py-2 text-right text-slate-400">—</td>
        </>
      );
    }
    const currentBase = stockTakeDisplayCurrentQty(line, { completed: sessionCompleted });
    const systemText = formatMixedStockDisplay(currentBase, uom).text;
    const countedBase = countedBaseForLine(line);
    const willApply = Boolean(line.is_counted) || touchedIds.has(line.id);
    const varianceBase = willApply
      ? sessionCompleted
        ? stockTakeVarianceBase(line, { completed: true })
        : countedBase - currentBase
      : 0;
    const varianceText = formatMixedStockDisplay(Math.abs(varianceBase), uom).text;
    const levels = uomStockTakeLevels(uom);

    return (
      <>
        <td className="px-3 py-2 text-right text-sm text-slate-700">{systemText}</td>
        <td className="px-3 py-2 text-right">
          {readOnly ? (
            <span className="text-sm tabular-nums">
              {formatMixedStockDisplay(countedBase, uom).text}
              {line.is_counted ? (
                <span className="mt-0.5 block text-[10px] font-medium uppercase tracking-wide text-emerald-700">
                  Counted
                </span>
              ) : (
                <span className="mt-0.5 block text-[10px] font-medium uppercase tracking-wide text-slate-400">
                  Not counted
                </span>
              )}
            </span>
          ) : line.track_imei ? (
            <div className="min-w-64 text-left">
              <SerializedImeiInput
                value={serialTextForLine(line)}
                onChange={(value) => setSerialCount(line, value)}
                disabled={saving}
              />
              {willApply ? (
                <span className="mt-1 block text-[10px] font-medium uppercase tracking-wide text-emerald-700">
                  Will reconcile exact devices
                </span>
              ) : (
                <span className="mt-1 block text-[10px] text-slate-400">Scan devices to count</span>
              )}
            </div>
          ) : levels.length === 1 && levels[0].key === "small" ? (
            <div className="flex flex-col items-end gap-0.5">
              <input
                type="number"
                min="0"
                step="any"
                className={`${inputClassName()} w-20 text-right`}
                value={counts[`${line.id}:small`] ?? ""}
                onChange={(e) => setCount(`${line.id}:small`, e.target.value)}
                disabled={saving}
                aria-label={`${levels[0].label} count`}
              />
              {willApply ? (
                <span className="text-[10px] font-medium uppercase tracking-wide text-emerald-700">
                  Will update stock
                </span>
              ) : (
                <span className="text-[10px] text-slate-400">Edit to count</span>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-end gap-0.5">
              <StockTakeCountInputs
                lineId={line.id}
                uom={uom}
                counts={counts}
                onChange={setCount}
                disabled={saving}
              />
              {willApply ? (
                <span className="text-[10px] font-medium uppercase tracking-wide text-emerald-700">
                  Will update stock
                </span>
              ) : (
                <span className="text-[10px] text-slate-400">Edit to count</span>
              )}
            </div>
          )}
        </td>
        <td className={`px-3 py-2 text-right text-sm tabular-nums font-medium ${willApply ? varianceClass(varianceBase) : "text-slate-400"}`}>
          {willApply ? (
            <>
              {varianceBase > 0 ? "+" : varianceBase < 0 ? "−" : ""}
              {varianceText}
            </>
          ) : (
            "—"
          )}
        </td>
      </>
    );
  }

  const safePage = Math.min(page, totalPages);
  const tableBusy = listLoading && lines.length === 0;

  return (
    <InventoryPageShell
      title={session?.session_code ?? "Stock take"}
      subtitle={
        session
          ? `${SESSION_STATUS_LABELS[session.status] ?? session.status} · ${exportSession?.stock_location?.replace("_", " ")} · ${stockTakeProductScopeLabel(session, {
              categories,
              subCategories,
              suppliers,
            })}`
          : "Count products and reconcile variances"
      }
      backHref="/inventory/stock-take"
      backLabel="Back to stock take"
      action={
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openExportModal}
            disabled={loading || printing || !totalLines}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {printing ? "Preparing…" : "Print / export"}
          </button>
          {!readOnly ? (
            <>
              {canResetStocks ? (
                <button
                  type="button"
                  onClick={() => void handleResetStocks()}
                  disabled={resettingStocks || saving || completing || !totalLines || hasSavedCounts}
                  title={
                    hasSavedCounts
                      ? "Cannot reset after counts have been saved"
                      : dirty
                        ? "Discard unsaved counts and zero ERP stock for this session"
                        : "Zero ERP stock for all products in this session before counting"
                  }
                  className="rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  {resettingStocks ? "Resetting…" : "Reset stocks"}
                </button>
              ) : null}
              <PrimaryButton type="button" showIcon={false} onClick={saveCounts} disabled={saving || !dirty}>
                {saving ? "Saving…" : "Save counts"}
              </PrimaryButton>
              <button
                type="button"
                onClick={() => setCompleteOpen(true)}
                disabled={!totalLines || dirty || saving || completionPendingApproval}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {completionPendingApproval
                  ? "Approval requested"
                  : canApproveStockTake
                    ? "Close stock take"
                    : "Request approval"}
              </button>
            </>
          ) : null}
        </div>
      }
    >
      <AppBreadcrumb
        showBack={false}
        items={[
          { label: "Stock take", href: "/inventory/stock-take" },
          { label: session?.session_code ?? "Session" },
        ]}
      />
      <div className="mb-4 space-y-1">
        {completionPendingApproval ? (
          <p
            role="status"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            Stock take completion is awaiting approval. Stock balances have not changed yet.
          </p>
        ) : null}
        {capabilities?.module_settings?.sales?.serialized_inventory_enabled ? (
          <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
            IMEI counting is enabled per product. Turn on <strong>Track each device by IMEI</strong> in product setup before counting that product; other products remain quantity-based.
          </p>
        ) : null}
        {!readOnly ? (
          <p className="text-sm text-slate-500">
            Edit and save only the products you physically count. Closing updates ERP stock for
            those saved counts only — other SKUs keep live POS/receipt balances.
            {canResetStocks ? (
              <>
                {" "}
                Admins can use <strong>Reset stocks</strong> for quantity-based products before
                counting. IMEI-tracked products must be counted by device.
              </>
            ) : null}
            {dirty ? <span className="ml-2 text-amber-700">Unsaved changes.</span> : null}
          </p>
        ) : null}
      </div>

      {!loading && (totalLines > 0 || debouncedSearch || categoryFilter !== "all" || subcategoryFilter !== "all") ? (
        <FilterToolbar className="flex-wrap">
          <Field label="Search">
            <input
              type="search"
              className={`${FILTER_CONTROL_CLASS} w-72 sm:w-96`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Product name or code…"
            />
          </Field>
          {showTaxonomyFilters ? (
            <>
              <Field label="Category">
                <FilterSelect
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setSubcategoryFilter("all");
                  }}
                  options={[
                    { value: "all", label: "All categories" },
                    ...categories.map((category) => ({
                      value: String(category.id),
                      label: category.category_name ?? `Category #${category.id}`,
                    })),
                  ]}
                />
              </Field>
              <Field label="Subcategory">
                <FilterSelect
                  value={subcategoryFilter}
                  onChange={(e) => setSubcategoryFilter(e.target.value)}
                  options={[
                    { value: "all", label: "All subcategories" },
                    ...filterSubCategoryOptions.map((sub) => ({
                      value: String(sub.id),
                      label: sub.subcategory_name ?? `Subcategory #${sub.id}`,
                    })),
                  ]}
                />
              </Field>
            </>
          ) : null}
          <p className="pb-2 text-xs text-slate-500">
            {listLoading ? "Loading…" : `${totalLines} line${totalLines === 1 ? "" : "s"}`}
            {groupedProducts.length ? ` · ${groupedProducts.length} on this page` : ""}
          </p>
        </FilterToolbar>
      ) : null}

      {!readOnly && serialVariances.length > 0 ? (
        <section className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-amber-950">IMEI stocktake differences</h2>
            <p className="mt-1 text-xs text-amber-900">
              Unknown IMEIs must be received normally. Registered devices not scanned need an explicit Lost or Damaged disposition.
            </p>
          </div>
          <div className="space-y-4">
            {serialVariances.map((variance) => (
              <div key={variance.line_id} className="rounded-lg border border-amber-200 bg-white p-3">
                <h3 className="text-sm font-medium text-slate-900">
                  {variance.product_name} · {variance.stock_location}
                </h3>
                {variance.stale_devices.length > 0 ? (
                  <p className="mt-2 text-sm text-red-700">
                    Stock changed after counting. Refresh and recount before resolving this line.
                  </p>
                ) : null}
                {variance.missing_devices.length > 0 ? (
                  <ul className="mt-2 divide-y divide-slate-100">
                    {variance.missing_devices.map((device) => (
                      <li
                        key={device.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-2"
                      >
                        <span className="text-sm text-slate-800">
                          {device.imei}
                          {device.imei_2 ? ` / ${device.imei_2}` : ""}
                          {device.assigned_user_name ? ` · assigned to ${device.assigned_user_name}` : ""}
                        </span>
                        <select
                          className={`${inputClassName()} w-36`}
                          value={dispositionByUnit[String(device.id)] ?? ""}
                          onChange={(event) =>
                            setDispositionByUnit((prev) => ({
                              ...prev,
                              [String(device.id)]: event.target.value,
                            }))
                          }
                          disabled={!canResolveSerials || resolvingSerials}
                          aria-label={`Disposition for device ${device.imei}`}
                        >
                          <option value="">Choose action</option>
                          <option value="lost">Mark lost</option>
                          <option value="damaged">Mark damaged</option>
                        </select>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {variance.stale_devices.map((device) => (
                  <p key={`stale-${device.id}`} className="mt-2 text-sm text-red-700">
                    {device.imei} is now {device.status} at {device.stock_location}; recount this line.
                  </p>
                ))}
              </div>
            ))}
          </div>
          {!canResolveSerials ? (
            <p className="mt-3 text-xs text-amber-900">
              A stock-take approver must record these dispositions.
            </p>
          ) : null}
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() => void applySerialDispositions()}
              disabled={
                !canResolveSerials ||
                resolvingSerials ||
                serialVariances.some((row) => row.stale_devices.length > 0) ||
                serialVariances.flatMap((row) => row.missing_devices).length === 0 ||
                serialVariances.some((row) =>
                  row.missing_devices.some((device) => !dispositionByUnit[String(device.id)]),
                )
              }
              className="rounded-lg bg-amber-900 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50"
            >
              {resolvingSerials ? "Recording…" : "Record Lost / Damaged"}
            </button>
          </div>
        </section>
      ) : null}

      <InventoryTableShell>
        {loading || tableBusy ? (
          <p className="p-8 text-sm text-slate-500">Loading count sheet…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-sm">
              <thead>
                <tr className="theme-table-head-row text-left text-xs uppercase tracking-wide">
                  <th className="px-3 py-2 font-medium" rowSpan={2}>
                    Product / UOM
                  </th>
                  {showShop ? (
                    <th
                      className="border-l border-slate-200 px-3 py-2 text-center font-medium"
                      colSpan={3}
                    >
                      Shop
                    </th>
                  ) : null}
                  {showStore ? (
                    <th
                      className="border-l border-slate-200 px-3 py-2 text-center font-medium"
                      colSpan={3}
                    >
                      Store / warehouse
                    </th>
                  ) : null}
                </tr>
                <tr className="theme-table-head-row text-xs uppercase tracking-wide">
                  {showShop ? (
                    <>
                      <th className="border-l border-slate-200 px-3 py-1.5 text-right font-medium">
                        Current stock
                      </th>
                      <th className="px-3 py-1.5 text-right font-medium">Counted</th>
                      <th className="px-3 py-1.5 text-right font-medium">Variance</th>
                    </>
                  ) : null}
                  {showStore ? (
                    <>
                      <th className="border-l border-slate-200 px-3 py-1.5 text-right font-medium">
                        Current stock
                      </th>
                      <th className="px-3 py-1.5 text-right font-medium">Counted</th>
                      <th className="px-3 py-1.5 text-right font-medium">Variance</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {groupedProducts.length === 0 ? (
                  <tr>
                    <td colSpan={1 + (showShop ? 3 : 0) + (showStore ? 3 : 0)} className="px-4 py-8 text-center text-slate-500">
                      No count lines match this page or filters.
                    </td>
                  </tr>
                ) : (
                  groupedProducts.map((row) => (
                    <tr key={row.product_code} className="border-b border-slate-100">
                      <td className="px-3 py-2.5">
                        <span className="font-medium text-slate-900">
                          {productDisplayName({ product_name: row.product_name, size_label: row.size_label })}
                        </span>
                        <p className="text-xs text-slate-500">{row.hierarchy}</p>
                        {!readOnly ? (
                          <p className="mt-0.5 text-[10px] text-slate-400">{row.countHint}</p>
                        ) : null}
                      </td>
                      {showShop ? locationCells(row.shop, row.uom) : null}
                      {showStore ? locationCells(row.store, row.uom) : null}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
        {!loading && totalLines > 0 ? (
          <PaginationBar
            page={safePage}
            totalPages={totalPages}
            total={totalLines}
            pageSize={pageSize}
            onChange={handlePageChange}
            onPageSizeChange={handlePageSizeChange}
          />
        ) : null}
      </InventoryTableShell>

      <StockTakeExportModal
        open={exportOpen}
        session={session}
        busy={printing}
        onClose={() => !printing && setExportOpen(false)}
        onPrint={(columns) => void runExport("print", columns)}
        onExcel={(columns) => void runExport("excel", columns)}
      />

      <FormModal
        title="Close stock take?"
        open={completeOpen}
        onClose={() => !completing && setCompleteOpen(false)}
        onSubmit={completeSession}
        saving={completing}
        submitLabel={canApproveStockTake ? "Close & update stock" : "Request approval"}
      >
        <p className="text-sm text-slate-600">
          {canApproveStockTake
            ? "Closing updates stock only for products you saved counts for. Uncounted lines are left unchanged so POS sales and receipts stay correct."
            : "Your request will be sent to an approver. Stock balances remain unchanged until the request is approved."}
        </p>
        {pageVariances.length > 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            This page has {pageVariances.length} variance
            {pageVariances.length === 1 ? "" : "s"} among counted lines — other pages may have more.
          </p>
        ) : (
          <p className="mt-2 text-sm text-slate-500">
            Counted lines on this page match live stock (or nothing has been counted yet).
          </p>
        )}
      </FormModal>
      {overlayNode}
    </InventoryPageShell>
  );
}
