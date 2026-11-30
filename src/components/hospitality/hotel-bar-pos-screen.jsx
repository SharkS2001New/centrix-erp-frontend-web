"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, memo } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { SearchableSelect } from "@/components/catalog/searchable-select";
import { useAuth } from "@/contexts/auth-context";
import { useBranchScope } from "@/hooks/use-branch-scope";
import { useHotelPosOfflineSupport } from "@/hooks/use-hotel-pos-offline-support";
import { apiRequest, ApiError } from "@/lib/api";
import {
  addHotelCheckLine,
  addHotelCheckRoomStay,
  assignHotelCheckGuest,
  assignHotelCheckTable,
  clearHotelCheck,
  fetchHotelPosCatalog,
  fetchHotelPosSellableRooms,
  fetchHotelPosSettings,
  holdHotelCheck,
  listCollectibleHotelChecks,
  listHotelFloorTables,
  listOpenHotelFolios,
  openHotelCheck,
  removeHotelCheckLine,
  resumeHotelCheck,
  saveHotelCheck,
  settleHotelCheck,
  updateHotelCheckLineQty,
  voidHotelCheck,
} from "@/lib/hospitality-pos-api";
import {
  addProductToHotelCheckInMemory,
  mergeHotelCheckFromServer,
  clearLocalHotelCheckLines,
  completeOfflineHotelCashCheck,
  discardPendingHotelOfflineCheck,
  HOTEL_VOID_ORDER_NAME,
  shouldUseHotelLocalFirstCheckout,
  isLocalHotelCheckId,
  resolveHotelPosVoidTarget,
  loadPersistedLocalHotelCheck,
  patchLocalHotelCheck,
  removeLocalHotelCheckLine,
  searchHotelPosOfflineCatalog,
  updateLocalHotelCheckLineQty,
  warmHotelPosOfflineCatalog,
} from "@/lib/hotel-pos-offline";
import { idbClearLocalCheck, idbGetAllCatalog, idbPutCatalogProducts, idbSaveLocalCheck } from "@/lib/hotel-pos-offline-db";
import {
  formatHotelMoney,
  normalizeHotelPosGridColumns,
  resolveHotelPosPaymentConfig,
  resolveHotelPosSettings,
} from "@/lib/hotel-pos-settings";
import {
  hotelPosThemeCssVars,
  normalizeHotelPosThemeTemplate,
} from "@/lib/hotel-pos-theme-templates";
import { resolveHospitalityPaymentWorkflow } from "@/lib/hospitality-payment-workflow";
import { isHospitalityServiceEnabled } from "@/lib/hospitality-services";
import { listActiveOrgPaymentMethods } from "@/lib/org-payment-methods";
import { fetchPaymentMethodsCached } from "@/lib/reference-data-cache";
import { notifyError, notifyPriceUpdate, notifySuccess } from "@/lib/notify";
import { useConfirm } from "@/lib/use-confirm";
import { P } from "@/lib/permission-codes";
import { PRODUCT_NAME } from "@/lib/branding";
import { CentrixLogoHeader } from "@/components/branding/centrix-logo";
import { PosActionButton } from "@/components/sales/pos-action-button";
import { HotelPosProductImage } from "@/components/hospitality/hotel-pos-product-image";
import { HotelPosStatusFooter } from "@/components/hospitality/hotel-pos-status-footer";
import {
  createNotificationEcho,
  isRealtimeConfigured,
} from "@/lib/realtime/notification-echo";

const HotelPosPaymentPanel = dynamic(
  () =>
    import("@/components/hospitality/hotel-pos-payment-panel").then((m) => ({
      default: m.HotelPosPaymentPanel,
    })),
  { ssr: false },
);
const HotelPosProductsPopup = dynamic(
  () =>
    import("@/components/hospitality/hotel-pos-products-popup").then((m) => ({
      default: m.HotelPosProductsPopup,
    })),
  { ssr: false },
);
import { printHospitalityCheckReceipt } from "@/components/hospitality/hospitality-check-receipt-print";
import {
  buildHospitalityCheckPrintOptions,
  normalizeHospitalityCheckPrintSettings,
} from "@/lib/hospitality-check-print-options";
import { WorkspaceSwitcher } from "@/components/layout/workspace-switcher";
import { primeHotelPosImageCacheFromIndexedDb } from "@/lib/hotel-pos-image-cache";
import { UserAccountMenu } from "@/components/layout/user-account-menu";
import { isPosTouchSearchKeypadEnabled } from "@/lib/pos-touch-search-keypad";
import { TouchSearchField } from "@/components/pos/touch-search-keypad";
import { disposePrintWindow } from "@/lib/open-print-window";
import {
  isSaleOrderBrowserPrintWindowRequired,
  openSaleOrderPrintWindow,
} from "@/lib/print-dispatch";
import {
  isPrintAgentEnabled,
  warmPrintAgentHealth,
} from "@/lib/print-agent";

import { filterHotelPosCatalogItems, hotelPosMenuChipsForChannel } from "@/lib/hotel-pos-menu";

function pad2(n) {
  return String(n).padStart(2, "0");
}

function defaultCheckoutLocalValue(nights) {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(1, Number(nights) || 1));
  d.setHours(10, 0, 0, 0);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function localDatetimeToIso(localValue) {
  if (!localValue) return null;
  const d = new Date(localValue);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}
/**
 * Pre-open a browser print window only when Centrix Print Agent will not handle the job.
 * Passing a window into dispatchPrintJob forces browser mode and skips the agent.
 */
function openHotelReceiptPrintWindow() {
  const printWindow = openSaleOrderPrintWindow("receipt");
  if (isSaleOrderBrowserPrintWindowRequired("receipt") && !printWindow) {
    return null;
  }
  return printWindow;
}

async function printCheckReceiptSafe(
      check,
  { title, organization, capabilities, user, checkPrintSettings, printWindow = null } = {},
) {
  try {
    if (!check) {
      disposePrintWindow(printWindow);
      notifyError("Receipt could not be printed — order data was missing after payment.");
      return { ok: false };
    }
    const result = await printHospitalityCheckReceipt(check, {
      ...buildHospitalityCheckPrintOptions({
        checkPrintSettings,
        organization,
        capabilities,
        user,
        title,
      }),
      printWindow,
    });
    // Unused pre-opened window when agent handled the job.
    if (printWindow && result?.mode === "agent") {
      disposePrintWindow(printWindow);
    }
    if (!result || result.ok === false) {
      disposePrintWindow(printWindow);
      notifyError(
        result?.error ||
          "Receipt could not be printed. Start Centrix Print Agent (or allow the browser print dialog), then use Reprint.",
      );
    } else if (result.kitchen?.ok === false) {
      notifyError(
        result.kitchen.error ||
          "Guest receipt printed, but the kitchen printer failed. Check Centrix Print Agent and Reprint if needed.",
      );
    }
    return result;
  } catch (e) {
    disposePrintWindow(printWindow);
    notifyError(
      dedupeError(e) ||
        "Receipt print failed. Start Centrix Print Agent (or allow the browser print dialog), then use Reprint.",
    );
    return { ok: false };
  }
}

function dedupeError(e) {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}

const HotelPosCatalogTile = memo(function HotelPosCatalogTile({
  product,
  isRoom,
  disabled,
  addBlocked = false,
  offlineMode,
  onTap,
}) {
  const hasImage = Boolean(product.has_image || product.image_url);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onTap(product)}
      className="hotel-pos-tile group relative flex min-h-[7.5rem] flex-col overflow-hidden text-left transition duration-150 hover:-translate-y-0.5 active:scale-[0.98] disabled:opacity-50"
    >
      <div className="hotel-pos-tile-shine pointer-events-none absolute inset-x-0 top-0 h-1 opacity-0 transition group-hover:opacity-100" />
      {hasImage ? (
        <div className="hotel-pos-tile-media relative aspect-[4/3] w-full overflow-hidden bg-[var(--theme-surface-muted)]">
          <HotelPosProductImage
            productCode={product.product_code}
            imageUrl={product.image_url}
            imageVersion={product.image_version}
            offlineMode={offlineMode}
            alt={product.product_name}
            className="h-full w-full object-cover"
            placeholderClassName="flex h-full items-center justify-center px-1 text-center text-[9px] text-slate-400"
          />
          {product.is_popular ? (
            <span className="hotel-pos-top-badge absolute left-2 top-2 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide">
              Top
            </span>
          ) : null}
        </div>
      ) : isRoom ? (
        <div className="hotel-pos-tile-media relative flex aspect-[4/3] w-full items-center justify-center bg-[var(--theme-surface-muted)]">
          <span className="theme-heading text-3xl font-bold tabular-nums">
            {product.room_number}
          </span>
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col justify-between gap-2 p-3.5">
        <div className="flex items-start justify-between gap-2">
          <span className="theme-heading line-clamp-2 text-[15px] font-semibold leading-snug">
            {isRoom ? `Room ${product.room_number}` : product.product_name}
          </span>
          {!hasImage && !isRoom && product.is_popular ? (
            <span className="hotel-pos-top-badge shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide">
              Top
            </span>
          ) : null}
        </div>
        {isRoom && product.room_type?.name ? (
          <p className="theme-subtext text-[11px]">{product.room_type.name}</p>
        ) : null}
        <div className="flex items-end justify-between gap-2">
          <p className="text-base font-bold tabular-nums text-[var(--theme-accent-text)]">
            {formatHotelMoney(product.unit_price ?? product.nightly_rate)}
            {isRoom ? (
              <span className="theme-subtext ml-1 text-[10px] font-semibold uppercase">
                / night
              </span>
            ) : null}
          </p>
          <span className="hotel-pos-add-chip rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide opacity-80 group-hover:opacity-100">
            {isRoom ? "Book" : addBlocked ? "IMEI POS only" : "Add"}
          </span>
        </div>
      </div>
    </button>
  );
});

export function HotelBarPosScreen() {
  const { capabilities, user, organization, hasPermission } = useAuth();
  const serializedInventoryEnabled = Boolean(
    capabilities?.module_settings?.sales?.serialized_inventory_enabled,
  );
  const {
    branches: branchScopeBranches,
    showBranchFilter,
    effectiveBranchId,
    globalBranchId,
    branchLoadError,
  } = useBranchScope();
  const [selectedBranchId, setSelectedBranchId] = useState("");
  const orderBranchId = showBranchFilter
    ? selectedBranchId
    : effectiveBranchId;
  const confirm = useConfirm();
  const assignedOutletId =
    user?.hospitality_outlet_id ?? capabilities?.hospitality_outlet_id ?? null;
  const [menuOutlet, setMenuOutlet] = useState(null);
  const {
    status: connectionStatus,
    sellingLocked,
    offlineMode,
    pendingSync,
    failedSyncChecks,
    checkNumbersLeft,
    syncing: offlineSyncing,
    flushOutboxAfterSale,
    syncOfflineChecks,
    refreshCounts,
  } = useHotelPosOfflineSupport({
    enabled: true,
    outletId: menuOutlet?.id ?? assignedOutletId ?? null,
  });
  const hotelSettings = resolveHotelPosSettings(capabilities);
  const touchSearchKeypad = isPosTouchSearchKeypadEnabled(capabilities);
  const paymentWorkflow = resolveHospitalityPaymentWorkflow(capabilities);
  const [gridColumns, setGridColumns] = useState(hotelSettings.gridColumns);
  const [collectPayment, setCollectPayment] = useState(hotelSettings.collectPayment);
  const [catalogLimit, setCatalogLimit] = useState(hotelSettings.catalogLimit);
  const [stockDeductOnSettle, setStockDeductOnSettle] = useState(hotelSettings.stockDeductOnSettle);
  const [themeTemplate, setThemeTemplate] = useState(hotelSettings.themeTemplate);
  const [checkPrintSettings, setCheckPrintSettings] = useState(null);
  const [guestNameEnabled, setGuestNameEnabled] = useState(false);
  const [guestNameDraft, setGuestNameDraft] = useState("");
  const [tablePosEnabled, setTablePosEnabled] = useState(
    isHospitalityServiceEnabled(capabilities, "table_pos"),
  );
  const [unpaidEnabled, setUnpaidEnabled] = useState(paymentWorkflow.unpaid);
  const [menuGroup, setMenuGroup] = useState("");
  const [chargeToRoom, setChargeToRoom] = useState(false);
  const [selectedFolioId, setSelectedFolioId] = useState("");
  const [heldCount, setHeldCount] = useState(0);
  const [lastReceiptCheck, setLastReceiptCheck] = useState(null);
  const [partialEnabled, setPartialEnabled] = useState(paymentWorkflow.partially_paid);
  const [floorTables, setFloorTables] = useState([]);
  const [selectedTableId, setSelectedTableId] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [products, setProducts] = useState([]);
  const catalogMapRef = useRef(new Map());
  const [catalogCacheList, setCatalogCacheList] = useState([]);

  const replaceCatalogMap = useCallback((nextMap) => {
    catalogMapRef.current = nextMap;
    setCatalogCacheList(Array.from(nextMap.values()));
  }, []);

  const upsertCatalogMapItems = useCallback((items) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const m = new Map(catalogMapRef.current);
    for (const p of items) {
      if (p?.product_code) m.set(String(p.product_code), p);
    }
    replaceCatalogMap(m);
  }, [replaceCatalogMap]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogLoadingMore, setCatalogLoadingMore] = useState(false);
  const [catalogHasMore, setCatalogHasMore] = useState(false);
  const [catalogNextOffset, setCatalogNextOffset] = useState(null);
  const [catalogRefreshing, setCatalogRefreshing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [check, setCheckState] = useState(null);
  useEffect(() => {
    if (showBranchFilter && check?.branch_id != null) {
      setSelectedBranchId(String(check.branch_id));
    } else {
      setSelectedBranchId(globalBranchId);
    }
  }, [check?.branch_id, globalBranchId, showBranchFilter]);
  const [selectedLineId, setSelectedLineId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [productsPopupOpen, setProductsPopupOpen] = useState(false);
  const [queueChecks, setQueueChecks] = useState([]);
  const [payOpen, setPayOpen] = useState(false);
  const [payError, setPayError] = useState(null);
  const [orderComplete, setOrderComplete] = useState(null);
  const [roomChargeEnabled, setRoomChargeEnabled] = useState(
    isHospitalityServiceEnabled(capabilities, "room_charge") &&
      isHospitalityServiceEnabled(capabilities, "folios"),
  );
  const [openFolios, setOpenFolios] = useState([]);
  const [activePaymentMethods, setActivePaymentMethods] = useState([]);
  const [roomStayDraft, setRoomStayDraft] = useState(null);
  const searchRef = useRef(null);
  const tableSelectRef = useRef(null);
  const catalogScrollRef = useRef(null);
  const loadMoreSentinelRef = useRef(null);
  const catalogRequestIdRef = useRef(0);
  const checkRef = useRef(null);
  const lineAddQueueRef = useRef([]);
  const lineAddFlushingRef = useRef(false);
  const handleTapProductRef = useRef(null);

  function commitCheck(next) {
    checkRef.current = next;
    setCheckState(next);
  }

  const showGuestField = guestNameEnabled;
  const showTableField = tablePosEnabled;
  const roomsServiceEnabled = isHospitalityServiceEnabled(capabilities, "rooms");
  const menuChannel = menuOutlet?.menu_channel ?? null;
  const visibleMenuChips = useMemo(
    () => hotelPosMenuChipsForChannel(menuChannel, { roomsEnabled: roomsServiceEnabled }),
    [menuChannel, roomsServiceEnabled],
  );

  useEffect(() => {
    const allowed = new Set(visibleMenuChips.map((chip) => chip.id));
    if (!allowed.has(menuGroup)) setMenuGroup("");
  }, [visibleMenuChips, menuGroup]);

  const paymentConfig = useMemo(
    () =>
      resolveHotelPosPaymentConfig(capabilities?.module_settings, {
        capabilities,
        activePaymentMethods,
      }),
    [capabilities, activePaymentMethods],
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        // Warm local catalog (non-blocking) then load local cache into memory map.
        void warmHotelPosOfflineCatalog({ force: false, outletId: menuOutlet?.id ?? assignedOutletId ?? undefined });
        const all = await idbGetAllCatalog();
        if (!mounted) return;
        const m = new Map();
        for (const p of all) {
          if (p?.product_code) m.set(String(p.product_code), p);
        }
        replaceCatalogMap(m);
        // Memory-prime any photos already in IndexedDB; do not re-download all images.
        void primeHotelPosImageCacheFromIndexedDb([...m.values()]);
      } catch (e) {
        // ignore
      }
    })();
    return () => {
      mounted = false;
    };
  }, [assignedOutletId, menuOutlet?.id, replaceCatalogMap]);

  useEffect(() => {
    let cancelled = false;
    fetchPaymentMethodsCached(organization?.id)
      .then((rows) => {
        if (!cancelled) setActivePaymentMethods(listActiveOrgPaymentMethods(rows));
      })
      .catch(() => {
        if (!cancelled) setActivePaymentMethods([]);
      });
    return () => {
      cancelled = true;
    };
  }, [organization?.id]);

  useEffect(() => {
    setGridColumns(hotelSettings.gridColumns);
    setCollectPayment(hotelSettings.collectPayment);
    setCatalogLimit(hotelSettings.catalogLimit);
    setStockDeductOnSettle(hotelSettings.stockDeductOnSettle);
    setThemeTemplate(hotelSettings.themeTemplate);
    setTablePosEnabled(isHospitalityServiceEnabled(capabilities, "table_pos"));
    setRoomChargeEnabled(
      isHospitalityServiceEnabled(capabilities, "room_charge") &&
        isHospitalityServiceEnabled(capabilities, "folios"),
    );
    setUnpaidEnabled(paymentWorkflow.unpaid);
    setPartialEnabled(paymentWorkflow.partially_paid);
  }, [
    hotelSettings.gridColumns,
    hotelSettings.collectPayment,
    hotelSettings.catalogLimit,
    hotelSettings.stockDeductOnSettle,
    hotelSettings.themeTemplate,
    capabilities,
    paymentWorkflow.unpaid,
    paymentWorkflow.partially_paid,
  ]);

  useEffect(() => {
    if (!roomChargeEnabled) {
      setChargeToRoom(false);
      setSelectedFolioId("");
    }
  }, [roomChargeEnabled]);

  useEffect(() => {
    if (!sellingLocked) return;
    setPayOpen(false);
    setOrderComplete(null);
    setRoomStayDraft(null);
    setBusy(false);
  }, [sellingLocked]);

  useEffect(() => {
    // Defer open-folio fetch until room-charge UI is actually used.
    if (!roomChargeEnabled || offlineMode || (!chargeToRoom && !payOpen)) {
      if (!roomChargeEnabled || offlineMode) setOpenFolios([]);
      return;
    }
    let cancelled = false;
    listOpenHotelFolios()
      .then((foliosRes) => {
        if (!cancelled) setOpenFolios(foliosRes?.data ?? []);
      })
      .catch(() => {
        if (!cancelled) setOpenFolios([]);
      });
    return () => {
      cancelled = true;
    };
  }, [roomChargeEnabled, offlineMode, chargeToRoom, payOpen]);

  function applySelectedFolio(folioId) {
    const id = String(folioId ?? "");
    setSelectedFolioId(id);
    if (!id) return;
    setChargeToRoom(true);
    const folio = openFolios.find((f) => String(f.id) === id);
    if (folio?.guest_name) {
      setGuestNameDraft(String(folio.guest_name));
    } else if (folio?.room_number) {
      setGuestNameDraft(`Rm ${folio.room_number}`);
    }
  }

  function resetRoomChargeSelection({ keepChargePreference = false } = {}) {
    setSelectedFolioId("");
    if (!keepChargePreference) {
      setChargeToRoom(false);
    }
  }

  function syncFolioFromCheck(nextCheck) {
    const folioId = nextCheck?.folio_id ?? nextCheck?.folio?.id;
    if (folioId) {
      setSelectedFolioId(String(folioId));
      setChargeToRoom(true);
      if (nextCheck?.folio?.guest_name) {
        setGuestNameDraft(String(nextCheck.folio.guest_name));
      } else if (nextCheck?.guest_name) {
        setGuestNameDraft(String(nextCheck.guest_name));
      }
      return;
    }
    setSelectedFolioId("");
  }

  const resumeFromUrlRef = useRef(false);
  useEffect(() => {
    if (resumeFromUrlRef.current || sellingLocked) return;
    if (typeof window === "undefined") return;
    const raw = new URLSearchParams(window.location.search).get("resume");
    const id = Number(raw);
    if (!Number.isFinite(id) || id <= 0) return;
    resumeFromUrlRef.current = true;
    let cancelled = false;
    (async () => {
      setBusy(true);
      try {
        const res = await resumeHotelCheck(id);
        if (cancelled) return;
        const next = res?.check ?? null;
        if (next) {
          commitCheck(next);
          if (next.floor_table_id) setSelectedTableId(String(next.floor_table_id));
          setGuestNameDraft(next.guest_name ? String(next.guest_name) : "");
          syncFolioFromCheck(next);
          setSelectedLineId(null);
          notifySuccess(`Opened ${next.check_number ?? "order"}`);
        }
        window.history.replaceState({}, "", "/hotel-bar-pos");
      } catch (e) {
        if (!cancelled) {
          resumeFromUrlRef.current = false;
          notifyError(dedupeError(e));
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sellingLocked]);

  useEffect(() => {
    if (!isPrintAgentEnabled()) return;
    void warmPrintAgentHealth();
  }, [capabilities?.organization_id, capabilities?.module_settings?.local_printing?.provider]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const tablesLikely =
          isHospitalityServiceEnabled(capabilities, "table_pos") ||
          isHospitalityServiceEnabled(capabilities, "floor_tables");
        const [settings, tablesRes] = await Promise.all([
          fetchHotelPosSettings(),
          tablesLikely ? listHotelFloorTables().catch(() => null) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        if (settings?.hotel_pos_collect_payment != null) {
          setCollectPayment(Boolean(settings.hotel_pos_collect_payment));
        }
        if (settings?.hotel_pos_theme_template) {
          setThemeTemplate(normalizeHotelPosThemeTemplate(settings.hotel_pos_theme_template));
        }
        if (settings) {
          setCheckPrintSettings(normalizeHospitalityCheckPrintSettings(settings));
          setGuestNameEnabled(Boolean(settings.enable_check_guest_name));
        }
        if (settings?.table_pos_enabled != null) {
          setTablePosEnabled(Boolean(settings.table_pos_enabled));
        }
        if (settings?.payment_workflow) {
          const wf = resolveHospitalityPaymentWorkflow({
            hospitality_payment_workflow: settings.payment_workflow,
          });
          setUnpaidEnabled(wf.unpaid);
          setPartialEnabled(wf.partially_paid);
        }
        if (settings?.outlet) {
          setMenuOutlet(settings.outlet);
        }
        const wantTables = Boolean(
          settings?.table_pos_enabled || settings?.floor_tables_enabled || tablesLikely,
        );
        if (wantTables && tablesRes) {
          setFloorTables(Array.isArray(tablesRes?.data) ? tablesRes.data : []);
        } else if (wantTables && !tablesRes) {
          const retry = await listHotelFloorTables().catch(() => null);
          if (!cancelled) {
            setFloorTables(Array.isArray(retry?.data) ? retry.data : []);
          }
        } else {
          setFloorTables([]);
        }
      } catch {
        /* capabilities fallback already applied */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [capabilities]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 220);
    return () => clearTimeout(t);
  }, [search]);

  const applyCatalogMeta = useCallback((res) => {
    setSearching(Boolean(res?.searching));
    if (res?.grid_columns != null) setGridColumns(normalizeHotelPosGridColumns(res.grid_columns));
    if (res?.collect_payment != null) setCollectPayment(Boolean(res.collect_payment));
    if (res?.catalog_limit != null) setCatalogLimit(Number(res.catalog_limit) || 30);
    if (res?.stock_deduct_on_settle != null) setStockDeductOnSettle(Boolean(res.stock_deduct_on_settle));
    if (res?.outlet) setMenuOutlet(res.outlet);
    setCatalogHasMore(Boolean(res?.has_more));
    setCatalogNextOffset(res?.next_offset ?? null);
  }, []);

  const loadCatalog = useCallback(
    async (q, { offset = 0, append = false, forceRefresh = false } = {}) => {
      const requestId = ++catalogRequestIdRef.current;
      if (append) setCatalogLoadingMore(true);
      else setCatalogLoading(true);
      try {
        if (menuGroup === "rooms") {
          if (offlineMode) {
            if (requestId !== catalogRequestIdRef.current) return;
            setProducts([]);
            setCatalogHasMore(false);
            setCatalogNextOffset(null);
            setSearching(Boolean(String(q ?? "").trim()));
            notifyError("Room sales need a connection. Reconnect to sell rooms.");
            return;
          }
          const res = await fetchHotelPosSellableRooms({ q });
          if (requestId !== catalogRequestIdRef.current) return;
          setProducts(Array.isArray(res?.data) ? res.data : []);
          setSearching(Boolean(String(q ?? "").trim()));
          setCatalogHasMore(false);
          setCatalogNextOffset(null);
          return;
        }
        if (offlineMode) {
          const batch = await searchHotelPosOfflineCatalog(q, {
            limit: catalogLimit + offset,
            menuGroup,
            channel: menuOutlet?.menu_channel ?? null,
          });
          if (requestId !== catalogRequestIdRef.current) return;
          const page = batch.slice(offset, offset + catalogLimit);
          setProducts((prev) => {
            if (!append) return page;
            const seen = new Set(prev.map((p) => p.product_code));
            const merged = [...prev];
            for (const item of page) {
              if (!seen.has(item.product_code)) {
                seen.add(item.product_code);
                merged.push(item);
              }
            }
            return merged;
          });
          setSearching(Boolean(String(q ?? "").trim()));
          setCatalogHasMore(offset + page.length < batch.length);
          setCatalogNextOffset(offset + page.length < batch.length ? offset + page.length : null);
          return;
        }
            // If we have a warmed local catalog, show it immediately for snappy UI.
            if (
              !forceRefresh &&
              catalogMapRef.current &&
              catalogMapRef.current.size > 0 &&
              !String(q ?? "").trim()
            ) {
              const group = String(menuGroup ?? "").trim().toLowerCase();
              const all = filterHotelPosCatalogItems(
                Array.from(catalogMapRef.current.values()),
                { channel: menuOutlet?.menu_channel ?? null, menuGroup: group },
              );
              const page = all.slice(offset, offset + catalogLimit);
              setProducts((prev) => {
                if (!append) return page;
                const seen = new Set(prev.map((p) => p.product_code));
                const merged = [...prev];
                for (const item of page) {
                  if (!seen.has(item.product_code)) {
                    seen.add(item.product_code);
                    merged.push(item);
                  }
                }
                return merged;
              });
              setSearching(Boolean(String(q ?? "").trim()));
              setCatalogHasMore(offset + page.length < all.length);
              setCatalogNextOffset(offset + page.length < all.length ? offset + page.length : null);
              // Still fetch a fresh page in background to update IDB and UI when ready.
              (async () => {
                try {
                  const fresh = await fetchHotelPosCatalog({
                    q,
                    perPage: catalogLimit,
                    popularDays: 5,
                    offset,
                    menuGroup,
                    outletId: menuOutlet?.id ?? assignedOutletId ?? undefined,
                  });
                  const batch = filterHotelPosCatalogItems(
                    Array.isArray(fresh?.items) ? fresh.items : [],
                    { channel: fresh?.outlet?.menu_channel ?? menuOutlet?.menu_channel ?? null, menuGroup },
                  );
                  // persist to IDB
                  try {
                    await idbPutCatalogProducts(batch);
                    upsertCatalogMapItems(batch);
                    void primeHotelPosImageCacheFromIndexedDb(batch);
                  } catch {
                    /* ignore */
                  }
                  if (requestId !== catalogRequestIdRef.current) return;
                  setProducts((prev) => {
                    if (!append) return batch;
                    const seen = new Set(prev.map((p) => p.product_code));
                    const merged = [...prev];
                    for (const item of batch) {
                      if (!seen.has(item.product_code)) {
                        seen.add(item.product_code);
                        merged.push(item);
                      }
                    }
                    return merged;
                  });
                  applyCatalogMeta(fresh);
                } catch {
                  /* ignore */
                }
              })();
          return;
        }
        const res = await fetchHotelPosCatalog({
          q,
          perPage: catalogLimit,
          popularDays: 5,
          offset,
          menuGroup,
          outletId: menuOutlet?.id ?? assignedOutletId ?? undefined,
        });
        if (requestId !== catalogRequestIdRef.current) return;
        const batch = filterHotelPosCatalogItems(
          Array.isArray(res?.items) ? res.items : [],
          { channel: res?.outlet?.menu_channel ?? menuOutlet?.menu_channel ?? null, menuGroup },
        );
            // Persist fetched page into IndexedDB for offline use and faster subsequent loads.
            try {
              await idbPutCatalogProducts(batch);
              upsertCatalogMapItems(batch);
              void primeHotelPosImageCacheFromIndexedDb(batch);
            } catch {
              /* ignore */
            }
        setProducts((prev) => {
          if (!append) return batch;
          const seen = new Set(prev.map((p) => p.product_code));
          const merged = [...prev];
          for (const item of batch) {
            if (!seen.has(item.product_code)) {
              seen.add(item.product_code);
              merged.push(item);
            }
          }
          return merged;
        });
        applyCatalogMeta(res);
      } catch (e) {
        if (requestId !== catalogRequestIdRef.current) return;
        if (offlineMode && menuGroup !== "rooms") {
          try {
            const batch = await searchHotelPosOfflineCatalog(q, {
              limit: catalogLimit,
              menuGroup,
              channel: menuOutlet?.menu_channel ?? null,
            });
            setProducts(batch);
            setCatalogHasMore(false);
            setCatalogNextOffset(null);
            return;
          } catch {
            /* fall through */
          }
        }
        notifyError(dedupeError(e));
        if (!append) {
          setProducts([]);
          setCatalogHasMore(false);
          setCatalogNextOffset(null);
        }
      } finally {
        if (requestId === catalogRequestIdRef.current) {
          setCatalogLoading(false);
          setCatalogLoadingMore(false);
        }
      }
    },
    [catalogLimit, applyCatalogMeta, menuGroup, offlineMode, menuOutlet?.id, menuOutlet?.menu_channel, assignedOutletId, upsertCatalogMapItems],
  );

  useEffect(() => {
    if (!offlineMode) return;
    void (async () => {
      const local = await loadPersistedLocalHotelCheck();
      if (local?.lines?.length) {
        commitCheck(local);
      }
    })();
  }, [offlineMode]);

  useEffect(() => {
    void loadCatalog(debouncedSearch, { offset: 0, append: false });
  }, [debouncedSearch, loadCatalog, menuGroup]);

  const refreshHeldCount = useCallback(async () => {
    try {
      const outletId = menuOutlet?.id ?? assignedOutletId ?? null;
      const res = await listCollectibleHotelChecks(outletId);
      const checks = Array.isArray(res?.checks) ? res.checks : [];
      setHeldCount(checks.length);
    } catch {
      /* ignore background count errors */
    }
  }, [menuOutlet?.id, assignedOutletId]);

  useEffect(() => {
    void refreshHeldCount();
  }, [refreshHeldCount]);

  // Live toast + menu refresh when ERP updates product prices (same pattern as External POS).
  // No header notification bell on Hotel POS — price changes surface as snackbars only.
  const organizationId = user?.organization_id ?? capabilities?.organization_id ?? null;
  const loadCatalogRef = useRef(loadCatalog);
  const replaceCatalogMapRef = useRef(replaceCatalogMap);
  const debouncedSearchRef = useRef(debouncedSearch);
  const menuOutletIdRef = useRef(menuOutlet?.id ?? assignedOutletId ?? null);
  const offlineModeRef = useRef(offlineMode);

  useEffect(() => {
    loadCatalogRef.current = loadCatalog;
    replaceCatalogMapRef.current = replaceCatalogMap;
    debouncedSearchRef.current = debouncedSearch;
    menuOutletIdRef.current = menuOutlet?.id ?? assignedOutletId ?? null;
    offlineModeRef.current = offlineMode;
  }, [
    loadCatalog,
    replaceCatalogMap,
    debouncedSearch,
    menuOutlet?.id,
    assignedOutletId,
    offlineMode,
  ]);

  useEffect(() => {
    if (!organizationId) return undefined;

    let cancelled = false;
    /** @type {import('laravel-echo').default | null} */
    let echo = null;
    let channel = null;
    const channelName = `organization.${organizationId}`;
    let lastToastAt = 0;
    let refreshInFlight = null;
    let pricingNoticePollTimer = null;
    let lastPricingRevision = 0;
    let pricingPollFallbackActive = false;

    function flashPricingToast(message) {
      if (!message) return;
      const now = Date.now();
      if (now - lastToastAt < 1200) return;
      lastToastAt = now;
      notifyPriceUpdate(message);
    }

    async function applyPricingUpdate(payload = {}, { announce = true } = {}) {
      if (cancelled) return;
      const message =
        typeof payload?.message === "string" && payload.message.trim()
          ? payload.message.trim()
          : "Product prices or markups were updated.";

      try {
        if (refreshInFlight) await refreshInFlight;
        refreshInFlight = (async () => {
          const outletId = menuOutletIdRef.current ?? undefined;
          await warmHotelPosOfflineCatalog({
            force: true,
            outletId,
            warmImages: false,
          });
          const all = await idbGetAllCatalog();
          const nextMap = new Map();
          for (const row of all) {
            if (row?.product_code) nextMap.set(String(row.product_code), row);
          }
          if (!cancelled) {
            replaceCatalogMapRef.current(nextMap);
            await loadCatalogRef.current(debouncedSearchRef.current, {
              offset: 0,
              append: false,
              forceRefresh: true,
            });
          }
        })().finally(() => {
          refreshInFlight = null;
        });
        await refreshInFlight;
      } catch (e) {
        console.warn("[hotel-pos] catalog pricing refresh failed", e);
      }

      if (cancelled || !announce) return;
      flashPricingToast(message);
    }

    async function seedPricingRevisionWatermark() {
      try {
        const res = await apiRequest("/pos/catalog-pricing-revision", {
          loading: false,
          reportIssues: false,
          searchParams: { since: 0 },
        });
        lastPricingRevision = Number(res?.revision ?? 0);
      } catch {
        /* non-blocking */
      }
    }

    async function pollPricingRevision() {
      if (cancelled || offlineModeRef.current) return;
      try {
        const res = await apiRequest("/pos/catalog-pricing-revision", {
          loading: false,
          reportIssues: false,
          searchParams: { since: lastPricingRevision },
        });
        const revision = Number(res?.revision ?? 0);
        if (!Number.isFinite(revision) || revision <= lastPricingRevision) return;
        lastPricingRevision = revision;
        if (!res?.changed) return;
        await applyPricingUpdate(
          {
            message:
              String(res.message ?? "").trim() || "Product prices or markups were updated.",
            product_code: res.product_code ?? null,
            reason: res.reason ?? "pricing",
          },
          { announce: true },
        );
      } catch {
        /* non-blocking */
      }
    }

    function schedulePricingNoticePoll() {
      if (pricingNoticePollTimer) {
        window.clearInterval(pricingNoticePollTimer);
        pricingNoticePollTimer = null;
      }
      if (!pricingPollFallbackActive || cancelled) return;
      const intervalMs = document.visibilityState === "visible" ? 12_000 : 24_000;
      pricingNoticePollTimer = window.setInterval(() => {
        void pollPricingRevision();
      }, intervalMs);
    }

    function startPricingNoticePollFallback() {
      if (pricingPollFallbackActive) return;
      pricingPollFallbackActive = true;
      void seedPricingRevisionWatermark().finally(() => {
        schedulePricingNoticePoll();
        void pollPricingRevision();
      });
    }

    function onPricingPollVisibility() {
      if (!pricingPollFallbackActive) return;
      schedulePricingNoticePoll();
      if (document.visibilityState === "visible") {
        void pollPricingRevision();
      }
    }

    function onWindowFocus() {
      if (document.visibilityState && document.visibilityState !== "visible") return;
      if (offlineModeRef.current) return;
      void applyPricingUpdate({ forceFull: true }, { announce: false });
    }

    startPricingNoticePollFallback();
    window.addEventListener("focus", onWindowFocus);
    document.addEventListener("visibilitychange", onWindowFocus);
    document.addEventListener("visibilitychange", onPricingPollVisibility);

    if (isRealtimeConfigured()) {
      (async () => {
        try {
          echo = await createNotificationEcho();
          if (cancelled || !echo) return;
          channel = echo.private(channelName);
          channel.listen(".catalog.pricing.updated", (payload) => {
            void applyPricingUpdate(payload ?? {});
          });
          channel.error(() => {
            if (process.env.NODE_ENV === "development") {
              console.warn("[hotel-pos] organization pricing channel error — notification poll continues");
            }
          });
        } catch (error) {
          if (process.env.NODE_ENV === "development") {
            console.warn("[hotel-pos] pricing realtime unavailable", error);
          }
        }
      })();
    }

    return () => {
      cancelled = true;
      try {
        channel?.stopListening(".catalog.pricing.updated");
        echo?.leave(channelName);
      } catch {
        /* ignore */
      }
      if (pricingNoticePollTimer) window.clearInterval(pricingNoticePollTimer);
      window.removeEventListener("focus", onWindowFocus);
      document.removeEventListener("visibilitychange", onWindowFocus);
      document.removeEventListener("visibilitychange", onPricingPollVisibility);
    };
  }, [organizationId]);

  async function handleRefreshCatalog() {
    if (busy || catalogRefreshing || sellingLocked) return;
    setCatalogRefreshing(true);
    try {
      const outletId = menuOutlet?.id ?? assignedOutletId ?? undefined;
      await warmHotelPosOfflineCatalog({ force: true, outletId, warmImages: false });
      const all = await idbGetAllCatalog();
      const m = new Map();
      for (const p of all) {
        if (p?.product_code) m.set(String(p.product_code), p);
      }
      replaceCatalogMap(m);
      setSearch("");
      await loadCatalog("", { offset: 0, append: false, forceRefresh: true });
      void refreshHeldCount();
      notifySuccess("Menu refreshed");
    } catch (e) {
      notifyError(dedupeError(e) || "Could not refresh menu");
    } finally {
      setCatalogRefreshing(false);
    }
  }

  const loadMoreCatalog = useCallback(() => {
    if (catalogLoading || catalogLoadingMore || !catalogHasMore) return;
    if (catalogNextOffset == null) return;
    void loadCatalog(debouncedSearch, { offset: catalogNextOffset, append: true });
  }, [
    catalogLoading,
    catalogLoadingMore,
    catalogHasMore,
    catalogNextOffset,
    debouncedSearch,
    loadCatalog,
  ]);

  useEffect(() => {
    const root = catalogScrollRef.current;
    const sentinel = loadMoreSentinelRef.current;
    if (!root || !sentinel) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreCatalog();
        }
      },
      { root, rootMargin: "160px", threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMoreCatalog, products.length, catalogHasMore]);

  const onCatalogTap = useCallback((product) => {
    void handleTapProductRef.current?.(product);
  }, []);

  function applyOptimisticProduct(product) {
    const catalog = catalogMapRef.current.get(String(product.product_code)) ?? product;
    const current = checkRef.current;
    const next = addProductToHotelCheckInMemory(current, catalog, 1);
    commitCheck(next);
    return next;
  }

  async function flushServerLineAdds() {
    if (lineAddFlushingRef.current) return;
    lineAddFlushingRef.current = true;
    let failed = false;

    function applyServerCheck(serverCheck) {
      const merged = mergeHotelCheckFromServer(
        serverCheck,
        checkRef.current,
        lineAddQueueRef.current,
      );
      checkRef.current = merged;
      commitCheck(merged);
      return merged;
    }

    try {
      while (lineAddQueueRef.current.length) {
        let active = checkRef.current;
        const needsNew =
          !active?.id ||
          active.id === "pending-open" ||
          active.status === "paid" ||
          active.status === "settled" ||
          active.status === "void";
        if (needsNew && !isLocalHotelCheckId(active?.id) && !active?.offline) {
          const product = lineAddQueueRef.current.shift();
          if (!product?.product_code) continue;
          const opened = await startFreshCheck({
            apply: false,
            productCode: product.product_code,
            qty: 1,
          });
          if (!opened?.id) throw new Error("Could not open order.");
          active = applyServerCheck(opened);
          continue;
        }
        const product = lineAddQueueRef.current.shift();
        if (!product?.product_code) continue;
        if (isLocalHotelCheckId(active?.id) || active?.offline) {
          await idbSaveLocalCheck({ ...active, id: "active" });
          continue;
        }
        if (!active?.id) throw new Error("Could not open order.");
        try {
          const res = await addHotelCheckLine(active.id, product.product_code, 1);
          const next = res?.check ?? null;
          if (next) {
            active = applyServerCheck(next);
          }
        } catch (err) {
          lineAddQueueRef.current.unshift(product);
          throw err;
        }
      }
    } catch (err) {
      failed = true;
      notifyError(dedupeError(err));
    } finally {
      lineAddFlushingRef.current = false;
      if (!failed && lineAddQueueRef.current.length) void flushServerLineAdds();
    }
  }

  async function waitForPendingLineAdds() {
    let spins = 0;
    while ((lineAddFlushingRef.current || lineAddQueueRef.current.length) && spins < 200) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      spins += 1;
    }
  }

  async function startFreshCheck({ apply = true, productCode = null, qty = 1, roomStay = null } = {}) {
    if (sellingLocked) {
      throw new Error("Please check your internet connection");
    }
    if (!orderBranchId) {
      throw new Error("Select a branch before creating an order.");
    }
    const body = { branch_id: Number(orderBranchId) };
    if (menuOutlet?.id) {
      body.outlet_id = Number(menuOutlet.id);
    }
    if (showTableField && selectedTableId) {
      body.floor_table_id = Number(selectedTableId);
    }
    if (productCode) {
      body.product_code = productCode;
      body.qty = qty;
    }
    if (roomStay) {
      body.room_id = Number(roomStay.room_id);
      body.nights = Number(roomStay.nights);
      body.checkout_at = roomStay.checkout_at;
      if (roomStay.guest_name) body.guest_name = roomStay.guest_name;
    }
    const opened = await openHotelCheck(body);
    const next = opened?.check ?? null;
    if (apply) {
      commitCheck(next);
    setSelectedLineId(null);
      setGuestNameDraft(next?.guest_name ? String(next.guest_name) : "");
    resetRoomChargeSelection();
    }
    return next;
  }

  async function ensureTableAssigned(activeCheck) {
    if (!showTableField) return activeCheck;
    const lines = activeCheck?.lines ?? [];
    const hasFnB = lines.some(
      (line) =>
        !(line?.is_room_stay || line?.modifiers?.type === "room_stay") &&
        (line?.product_code || line?.product_id),
    );
    if (lines.length > 0 && !hasFnB) {
      // Room-only ticket — table not required.
      return activeCheck;
    }
    const tableId = selectedTableId || activeCheck?.floor_table_id;
    if (!tableId) {
      tableSelectRef.current?.focus();
      throw new Error("Select a table before saving or collecting payment.");
    }
    if (Number(activeCheck?.floor_table_id) === Number(tableId)) {
      return activeCheck;
    }
    if (isLocalHotelCheckId(activeCheck?.id) || activeCheck?.offline) {
      const table = floorTables.find((t) => Number(t.id) === Number(tableId));
      const next = await patchLocalHotelCheck(activeCheck, {
        floor_table_id: Number(tableId),
        floor_table: table
          ? { id: table.id, code: table.code, label: table.label }
          : activeCheck.floor_table,
        service_mode: "table",
      });
      commitCheck(next);
      return next;
    }
    const res = await assignHotelCheckTable(activeCheck.id, Number(tableId));
    const next = res?.check ?? activeCheck;
    commitCheck(next);
    return next;
  }

  async function ensureGuestAssigned(activeCheck) {
    if (!showGuestField || !activeCheck?.id) return activeCheck;
    const name = String(guestNameDraft ?? "").trim();
    const current = String(activeCheck.guest_name ?? "").trim();
    if (name === current) return activeCheck;
    if (isLocalHotelCheckId(activeCheck?.id) || activeCheck?.offline) {
      const next = await patchLocalHotelCheck(activeCheck, {
        guest_name: name || null,
      });
      commitCheck(next);
      return next;
    }
    const res = await assignHotelCheckGuest(activeCheck.id, name || null);
    const next = res?.check ?? activeCheck;
    commitCheck(next);
    return next;
  }

  async function handleTapProduct(product) {
    if (!product?.product_code || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
        return;
      }

    if (product.is_room || menuGroup === "rooms") {
      if (!(Number(product.nightly_rate ?? product.unit_price) > 0)) {
        notifyError("This room has no nightly rate. Set a base rate on the room type.");
        return;
      }
      setRoomStayDraft({
        room: product,
        nights: 1,
        checkout_local: defaultCheckoutLocalValue(1),
        guest_name: guestNameDraft || "",
      });
      return;
    }
    if (serializedInventoryEnabled) {
      notifyError("IMEI-only selling is handled in the standard POS.");
      return;
    }

    if (showTableField) {
      const tableId = selectedTableId || check?.floor_table_id;
      if (!tableId) {
        notifyError("Select a table before adding items to the ticket.");
        tableSelectRef.current?.focus();
        return;
      }
    }

    const catalog = catalogMapRef.current.get(String(product.product_code)) ?? product;
    const next = applyOptimisticProduct(catalog);

    if (isLocalHotelCheckId(next?.id) || next?.offline) {
      void idbSaveLocalCheck({ ...next, id: "active" }).catch((err) =>
        notifyError(dedupeError(err)),
      );
        if (showGuestField && String(guestNameDraft ?? "").trim()) {
        void patchLocalHotelCheck(next, { guest_name: guestNameDraft.trim() })
          .then((saved) => {
            checkRef.current = saved;
            commitCheck(saved);
          })
          .catch(() => {});
      }
        return;
      }

    lineAddQueueRef.current.push(catalog);
    void flushServerLineAdds();
  }

  useLayoutEffect(() => {
    handleTapProductRef.current = handleTapProduct;
  });

  async function confirmRoomStay(nowMs) {
    if (!roomStayDraft?.room || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
      return;
    }
    const nights = Math.max(1, Math.min(90, Number(roomStayDraft.nights) || 1));
    const checkoutIso = localDatetimeToIso(roomStayDraft.checkout_local);
    if (!checkoutIso) {
      notifyError("Choose a valid checkout date and time.");
      return;
    }
    if (new Date(checkoutIso).getTime() <= nowMs) {
      notifyError("Checkout time must be in the future.");
      return;
    }

    setBusy(true);
    try {
      await waitForPendingLineAdds();
      let active = checkRef.current;
      const needsNew =
        !active?.id ||
        active.status === "paid" ||
        active.status === "settled" ||
        active.status === "void";

      if (needsNew) {
        const guest = String(roomStayDraft.guest_name ?? "").trim();
        const roomNumber = roomStayDraft.room.room_number;
        active = await startFreshCheck({
          roomStay: {
            room_id: Number(roomStayDraft.room.id),
            nights,
            checkout_at: checkoutIso,
            guest_name: guest || null,
          },
        });
        if (!active?.id) throw new Error("Could not open order.");
        commitCheck(active);
        if (guest) setGuestNameDraft(guest);
        setRoomStayDraft(null);
        notifySuccess(
          `Room ${roomNumber} · ${nights} night${nights === 1 ? "" : "s"} added — collect payment to print`,
        );
        void loadCatalog(debouncedSearch, { offset: 0, append: false });
        return;
      }
      if (!active?.id) throw new Error("Could not open order.");

      const guest = String(roomStayDraft.guest_name ?? "").trim();
      const roomNumber = roomStayDraft.room.room_number;
      const res = await addHotelCheckRoomStay(active.id, {
        room_id: Number(roomStayDraft.room.id),
        nights,
        checkout_at: checkoutIso,
        guest_name: guest || null,
      });
      const next = res?.check ?? null;
      commitCheck(next);
      if (guest) setGuestNameDraft(guest);
      setRoomStayDraft(null);
      notifySuccess(
        `Room ${roomNumber} · ${nights} night${nights === 1 ? "" : "s"} added — collect payment to print`,
      );
        void loadCatalog(debouncedSearch, { offset: 0, append: false });
    } catch (e) {
      notifyError(dedupeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveSelected() {
    await waitForPendingLineAdds();
    const ticket = checkRef.current;
    if (!ticket?.id || !selectedLineId || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
      return;
    }
    setBusy(true);
    try {
      if (isLocalHotelCheckId(ticket.id) || ticket.offline) {
        const next = await removeLocalHotelCheckLine(ticket, selectedLineId);
        commitCheck(next);
        setSelectedLineId(null);
        void loadCatalog(debouncedSearch, { offset: 0, append: false });
        return;
      }
      const res = await removeHotelCheckLine(ticket.id, selectedLineId);
      commitCheck(res?.check ?? null);
      setSelectedLineId(null);
      void loadCatalog(debouncedSearch, { offset: 0, append: false });
    } catch (e) {
      notifyError(dedupeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleClear() {
    await waitForPendingLineAdds();
    const check = checkRef.current;
    if (!check?.id || !check.lines?.length || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
      return;
    }
    if (
      !(await confirm({
        title: "Clear order",
        message: "Clear all items from this order?",
        confirmLabel: "Clear",
        destructive: true,
      }))
    ) {
      return;
    }
    setBusy(true);
    try {
      if (isLocalHotelCheckId(check.id) || check.offline) {
        const next = await clearLocalHotelCheckLines(check);
        commitCheck(next);
        setSelectedLineId(null);
        void loadCatalog(debouncedSearch, { offset: 0, append: false });
        return;
      }
      const res = await clearHotelCheck(check.id);
      commitCheck(res?.check ?? null);
      setSelectedLineId(null);
      void loadCatalog(debouncedSearch, { offset: 0, append: false });
    } catch (e) {
      notifyError(dedupeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleVoid() {
    await waitForPendingLineAdds();
    if (busy) return;

    const ticket = checkRef.current;
    const target = resolveHotelPosVoidTarget(ticket, lastReceiptCheck);
    if (!target?.id) return;

    const targetingCurrent =
      Boolean(ticket?.id) && String(ticket.id) === String(target.id);
    const unsoldLocal =
      targetingCurrent &&
      (isLocalHotelCheckId(target.id) || Boolean(target.offline)) &&
      !target.offline_pending_sync;

    if (unsoldLocal) {
      if (
        !(await confirm({
          title: "Discard order",
          message: `Discard this local order${target.check_number ? ` ${target.check_number}` : ""}?`,
          confirmLabel: "Discard",
          destructive: true,
        }))
      ) {
        return;
      }
      await idbClearLocalCheck().catch(() => {});
      commitCheck(null);
      setSelectedLineId(null);
      notifySuccess("Local order discarded.");
      void loadCatalog(debouncedSearch, { offset: 0, append: false });
      return;
    }

    const status = String(target.status ?? "").toLowerCase();
    const sold = status === "paid" || status === "settled" || Number(target.amount_paid) > 0;
    const label = target.check_number || "this order";
    const confirmed = await confirm({
      title: sold ? "Void sold order" : "Void order",
      message: sold
        ? `Void sold order ${label}? This cancels the sale and names it ${HOTEL_VOID_ORDER_NAME}.`
        : `Void order ${label}? This cannot be undone.`,
      confirmLabel: "Void",
      destructive: true,
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const serverId = Number(target.id);
      const canVoidOnServer =
        Number.isFinite(serverId) && serverId > 0 && !isLocalHotelCheckId(target.id);

      if (canVoidOnServer) {
        if (sellingLocked) {
          throw new Error("Please check your internet connection");
        }
        const res = await voidHotelCheck(serverId);
        const voided = res?.check ?? {
          ...target,
          status: "void",
          guest_name: HOTEL_VOID_ORDER_NAME,
        };
        notifySuccess(
          `${voided.check_number ?? label} voided — renamed to ${HOTEL_VOID_ORDER_NAME}.`,
        );
        if (lastReceiptCheck?.id && String(lastReceiptCheck.id) === String(target.id)) {
          setLastReceiptCheck(voided);
        }
      } else {
        notifySuccess(`${label} removed from the sync queue.`);
        if (lastReceiptCheck?.id && String(lastReceiptCheck.id) === String(target.id)) {
          setLastReceiptCheck(null);
        }
      }

      const pendingUuid = String(target.client_check_uuid ?? "").trim();
      if (target.offline_pending_sync && pendingUuid) {
        await discardPendingHotelOfflineCheck(pendingUuid);
        await refreshCounts().catch(() => {});
      }

      if (targetingCurrent) {
        commitCheck(null);
        setSelectedLineId(null);
        resetRoomChargeSelection();
      }
      void loadCatalog(debouncedSearch, { offset: 0, append: false });
    } catch (e) {
      notifyError(dedupeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleHold() {
    await waitForPendingLineAdds();
    const check = checkRef.current;
    if (!check?.id || !check.lines?.length || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
      return;
    }
    if (isLocalHotelCheckId(check.id) || check.offline) {
      notifyError("Hold needs the ticket on the server. Wait a moment and try again.");
      return;
    }
    if (Number(check.amount_paid) > 0) {
      notifyError("This order already has payments — collect the balance instead of holding.");
      return;
    }
    setBusy(true);
    try {
      let active = await ensureGuestAssigned(check);
      const res = await holdHotelCheck(active.id);
      const held = res?.check ?? active;
      notifySuccess(`Held ${held?.check_number ?? check.check_number} — open Held to resume.`);
      commitCheck(null);
      setSelectedLineId(null);
      resetRoomChargeSelection();
      void refreshHeldCount();
    } catch (e) {
      notifyError(dedupeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveOrder() {
    await waitForPendingLineAdds();
    const check = checkRef.current;
    if (!check?.id || !check.lines?.length || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
      return;
    }
    if (isLocalHotelCheckId(check.id) || check.offline) {
      notifyError("Save unpaid requires a server order. Pay now, or reopen after reconnect.");
      return;
    }
    if (!unpaidEnabled) {
      notifyError("Unpaid orders are not enabled. Use Collect payment.");
      return;
    }
    setBusy(true);
    const printWindow = openHotelReceiptPrintWindow();
    try {
      await ensureTableAssigned(check);
      let active = await ensureGuestAssigned(check);
      const res = await saveHotelCheck(active.id, {
        floor_table_id: selectedTableId ? Number(selectedTableId) : undefined,
      });
      const printed = res?.check ?? active;
      await printCheckReceiptSafe(printed, {
        title: "Unpaid order",
        organization,
        capabilities,
        user,
        checkPrintSettings,
        printWindow,
      });
      if (printed) setLastReceiptCheck(printed);
      notifySuccess(`Order ${check.check_number} saved unpaid — receipt printed.`);
      commitCheck(null);
      setSelectedLineId(null);
      resetRoomChargeSelection();
      void refreshHeldCount();
    } catch (e) {
      disposePrintWindow(printWindow);
      notifyError(dedupeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function openCollectibleList() {
    if (sellingLocked || offlineMode) {
      notifyError("Please check your internet connection");
      return;
    }
    setQueueOpen(true);
    try {
      const outletId = menuOutlet?.id ?? assignedOutletId ?? null;
      const res = await listCollectibleHotelChecks(outletId);
      const checks = Array.isArray(res?.checks) ? res.checks : [];
      setQueueChecks(checks);
      setHeldCount(checks.length);
    } catch (e) {
      notifyError(dedupeError(e));
      setQueueChecks([]);
    }
  }

  async function handleResumeHeld(row) {
    if (!row?.id || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
      return;
    }
    setBusy(true);
    try {
      const res = await resumeHotelCheck(row.id);
      const next = res?.check ?? row;
      commitCheck(next);
      if (next?.floor_table_id) setSelectedTableId(String(next.floor_table_id));
      setGuestNameDraft(next?.guest_name ? String(next.guest_name) : "");
      syncFolioFromCheck(next);
      setSelectedLineId(null);
      setQueueOpen(false);
      notifySuccess(`Opened ${row.check_number}`);
    } catch (e) {
      notifyError(dedupeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleCollectFromQueue(row) {
    if (!row?.id || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
      return;
    }
    setBusy(true);
    try {
      const res = await resumeHotelCheck(row.id);
      const next = res?.check ?? row;
      commitCheck(next);
      if (next?.floor_table_id) setSelectedTableId(String(next.floor_table_id));
      setGuestNameDraft(next?.guest_name ? String(next.guest_name) : "");
      syncFolioFromCheck(next);
      setSelectedLineId(null);
      setQueueOpen(false);
      setPayError(null);
      setPayOpen(true);
    } catch (e) {
      notifyError(dedupeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handlePrimaryComplete() {
    if (!check?.id || !check.lines?.length || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
      return;
    }
    if (collectPayment) {
      setPayError(null);
      if (isLocalHotelCheckId(check.id) || check.offline) {
        setOpenFolios([]);
        setPayOpen(true);
        return;
      }

      // Room assigned on the ticket → collect via room charge and print (no extra popup).
      if (chargeToRoom && roomChargeEnabled && selectedFolioId) {
        const balance = Number(check.balance_due ?? check.total ?? 0);
        if (!(balance > 0)) {
          notifyError("Nothing to charge — balance is zero.");
          return;
        }
        await handlePaymentComplete({
          payments: [{ method_code: "ROOM", amount: balance }],
          folio_id: Number(selectedFolioId),
        });
        return;
      }

      if (roomChargeEnabled) {
        try {
          const foliosRes = await listOpenHotelFolios();
          setOpenFolios(foliosRes?.data ?? []);
        } catch {
          setOpenFolios([]);
        }
      }
      if (chargeToRoom && roomChargeEnabled && !selectedFolioId) {
        notifyError("Select a room / folio before charging to room.");
      }
      setPayOpen(true);
      return;
    }
    void handleSaveOrder();
  }

  async function handlePaymentComplete({ payments, folio_id }) {
    await waitForPendingLineAdds();
    const ticket = checkRef.current;
    if (!ticket?.id) return;
    if (sellingLocked) {
      setPayError("Please check your internet connection");
      throw new Error("Please check your internet connection");
    }
    setBusy(true);
    setPayError(null);
    // Open while still in the Complete payment click — after await settle, popups are often blocked.
    const printWindow = openHotelReceiptPrintWindow();
    try {
      const useLocalFirst = shouldUseHotelLocalFirstCheckout({
        check: ticket,
        sellingLocked,
      });

      if (useLocalFirst) {
        await ensureTableAssigned(ticket);
        let active = await ensureGuestAssigned(ticket);
        const cashAmount = (payments ?? []).reduce(
          (sum, p) => sum + Number(p.amount ?? 0),
          0,
        );
        const { check: paid } = await completeOfflineHotelCashCheck({
          check: active,
          user,
          organization,
          cashAmount: cashAmount || active.balance_due || active.total,
          payments,
        });
        await printCheckReceiptSafe(paid, {
          title: "Paid receipt",
          organization,
          capabilities,
          user,
          checkPrintSettings,
          printWindow,
        });
        if (paid) setLastReceiptCheck(paid);
        setPayOpen(false);
        commitCheck(null);
        setSelectedLineId(null);
        setOrderComplete({
          checkNumber: paid?.check_number ?? "",
          total: paid?.total,
          message: `Paid ${paid?.check_number ?? ""} — ${formatHotelMoney(paid?.total)}`,
        });
        void flushOutboxAfterSale();
        return;
      }

      await ensureTableAssigned(ticket);
      let active = await ensureGuestAssigned(ticket);
      const res = await settleHotelCheck(active.id, {
        payments,
        floor_table_id: selectedTableId ? Number(selectedTableId) : undefined,
        folio_id,
      });
      const next = res?.check;
      const status = next?.status;
      if (status === "paid" || status === "settled") {
        await printCheckReceiptSafe(next, {
          title: "Paid receipt",
          organization,
          capabilities,
          user,
          checkPrintSettings,
          printWindow,
        });
        if (next) setLastReceiptCheck(next);
        const roomLabel = next?.folio?.room_number
          ? `Rm ${next.folio.room_number}`
          : next?.folio?.folio_number
            ? `Folio ${next.folio.folio_number}`
            : null;
        const roomPaid = (payments ?? []).some(
          (p) => String(p.method_code ?? "").toUpperCase() === "ROOM",
        );
        setPayOpen(false);
        commitCheck(null);
        setSelectedLineId(null);
        resetRoomChargeSelection();
        setOrderComplete({
          checkNumber: next?.check_number ?? "",
          total: next?.total,
          message:
          roomPaid && roomLabel
              ? `Charged to ${roomLabel} · ${next?.check_number ?? ""} — ${formatHotelMoney(next?.total)}`
            : `Paid ${next?.check_number ?? ""} — ${formatHotelMoney(next?.total)}`,
        });
        if (menuGroup === "rooms") {
          void loadCatalog(debouncedSearch, { offset: 0, append: false });
        }
      } else {
        await printCheckReceiptSafe(next, {
          title: "Partial payment",
          organization,
          capabilities,
          user,
          checkPrintSettings,
          printWindow,
        });
        if (next) setLastReceiptCheck(next);
        notifySuccess(
          `Partial payment on ${next?.check_number ?? ""} — balance ${formatHotelMoney(next?.balance_due)}`,
        );
        commitCheck(next);
        setPayOpen(false);
      }
      void loadCatalog(debouncedSearch, { offset: 0, append: false });
    } catch (e) {
      disposePrintWindow(printWindow);
      const message = dedupeError(e);
      setPayError(message);
      if (/stock|recipe|ingredient|inventory/i.test(message)) {
        notifyError(`${message} Configure recipes under Hospitality → Settings.`);
      }
      throw e;
    } finally {
      setBusy(false);
    }
  }

  async function handleOrderCompleteOk() {
    setOrderComplete(null);
    commitCheck(null);
    setSelectedLineId(null);
    resetRoomChargeSelection();
  }

  async function handleReprintLast() {
    if (!lastReceiptCheck || busy) return;
    const status = String(lastReceiptCheck.status ?? "").toLowerCase();
    const title =
      status === "void"
        ? "VOID ORDER"
        : status === "paid" || status === "settled"
        ? "Paid receipt"
        : status === "partial" || status === "partially_paid"
          ? "Partial payment"
          : "Unpaid order";
    await printCheckReceiptSafe(lastReceiptCheck, {
      title,
      organization,
      capabilities,
      user,
      checkPrintSettings,
    });
  }

  async function handleReprintFailed() {
    const failed = failedSyncChecks?.[0];
    const checkToPrint = failed?.check ?? failed;
    if (!checkToPrint) {
      notifyError("No failed offline receipt to reprint.");
      return;
    }
    setLastReceiptCheck(checkToPrint);
    await printCheckReceiptSafe(checkToPrint, {
      title: "Paid receipt",
      organization,
      capabilities,
      user,
      checkPrintSettings,
    });
  }

  async function bumpQty(line, delta) {
    await waitForPendingLineAdds();
    const check = checkRef.current;
    const currentLine =
      check?.lines?.find((item) => String(item.id) === String(line.id)) ??
      check?.lines?.find((item) => String(item.product_code) === String(line.product_code));
    if (!check?.id || !currentLine?.id || busy) return;
    if (sellingLocked) {
      notifyError("Please check your internet connection");
      return;
    }
    const nextQty = Number(currentLine.qty) + delta;
    setBusy(true);
    try {
      if (isLocalHotelCheckId(check.id) || check.offline) {
        const next =
          nextQty <= 0
            ? await removeLocalHotelCheckLine(check, currentLine.id)
            : await updateLocalHotelCheckLineQty(check, currentLine.id, nextQty);
        commitCheck(next);
        if (nextQty <= 0) setSelectedLineId(null);
        return;
      }
      const res =
        nextQty <= 0
          ? await removeHotelCheckLine(check.id, currentLine.id)
          : await updateHotelCheckLineQty(check.id, currentLine.id, nextQty);
      commitCheck(res?.check ?? null);
      if (nextQty <= 0) setSelectedLineId(null);
    } catch (e) {
      notifyError(dedupeError(e));
    } finally {
      setBusy(false);
    }
  }

  const lines = check?.lines ?? [];
  const hasLines = lines.length > 0;
  const posTitle = menuChannel === "bar" ? "Bar POS" : "Restaurant POS";
  const outletAssigned = Boolean(assignedOutletId);
  const canEditMenuPrices =
    Boolean(hasPermission?.(P.hotel_bar_pos.checks.edit)) ||
    Boolean(hasPermission?.(P.catalogue.products.edit));
  const cachedMenuProducts = useMemo(
    () =>
      filterHotelPosCatalogItems(catalogCacheList.length > 0 ? catalogCacheList : products, {
        channel: menuChannel,
        menuGroup: "",
      }),
    [catalogCacheList, products, menuChannel],
  );

  function applyLocalProductPrice(productCode, unitPrice) {
    const code = String(productCode ?? "");
    const price = Number(unitPrice);
    if (!code || !Number.isFinite(price)) return;
    setProducts((prev) =>
      prev.map((row) => (row.product_code === code ? { ...row, unit_price: price } : row)),
    );
    const existing = catalogMapRef.current.get(code);
    if (existing) {
      const next = { ...existing, unit_price: price };
      upsertCatalogMapItems([next]);
      void idbPutCatalogProducts([next]).catch(() => {});
    }
  }
  const gridStyle = useMemo(
    () => ({
      "--hotel-pos-cols": String(gridColumns),
    }),
    [gridColumns],
  );
  const themeVars = useMemo(() => hotelPosThemeCssVars(themeTemplate), [themeTemplate]);
  const primaryCtaLabel = collectPayment
    ? chargeToRoom && roomChargeEnabled
      ? "Charge to room"
      : "Pay"
    : "Save";
  const emptyTicketHint = chargeToRoom && roomChargeEnabled
    ? selectedFolioId
      ? "Tap a menu item — Charge to room will collect payment and print"
      : "Assign a room / folio, then tap a menu item"
    : showTableField
      ? "Choose a table, then tap a menu item to add it here"
      : "Tap a menu item to add it here";

  return (
    <div
      className="hotel-pos-root relative flex min-h-0 flex-1 flex-col overflow-hidden"
      data-hotel-pos-theme={themeTemplate}
      style={themeVars}
    >
      <div className="hotel-pos-atmosphere pointer-events-none absolute inset-0" aria-hidden />

      {sellingLocked ? (
        <div
          className="absolute inset-0 z-[80] flex items-center justify-center bg-slate-950/55 px-6 backdrop-blur-[2px]"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="hotel-pos-offline-lock-title"
        >
          <div className="max-w-md rounded-2xl bg-white px-6 py-8 text-center shadow-xl">
            <p
              id="hotel-pos-offline-lock-title"
              className="text-lg font-semibold text-slate-900"
            >
              Please check your internet connection
            </p>
            <p className="mt-2 text-sm text-slate-600">
              Hotel POS cannot sell while offline. Reconnect to continue — pending receipts will sync
              automatically.
            </p>
            {pendingSync > 0 ? (
              <p className="mt-3 text-xs font-medium text-amber-700">
                {pendingSync} order(s) waiting to sync
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="pos-header hotel-pos-header relative z-50 shrink-0 shadow-sm">
        <div className="pos-header-bar grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 lg:px-5">
          <div className="pos-header-brand-wrap justify-self-start">
            <CentrixLogoHeader
              markSize={28}
              title={PRODUCT_NAME}
              orgSubtitle={organization?.org_name ?? ""}
            />
          </div>
          <div className="hotel-pos-header-context min-w-0 justify-self-center px-2 text-center">
            <p className="theme-heading text-[11px] font-semibold uppercase tracking-[0.08em] sm:text-xs">
              {posTitle}
            </p>
            {(menuOutlet?.name || menuOutlet?.menu_channel_label) ? (
              <p className="theme-subtext mt-0.5 truncate text-[11px] sm:text-xs">
                {[menuOutlet?.name, menuOutlet?.menu_channel_label ? `${menuOutlet.menu_channel_label} menu` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}
            {!outletAssigned ? (
              <p className="mt-0.5 text-[10px] font-medium text-amber-700">
                Assign this cashier to Bar or Restaurant under Users
              </p>
            ) : null}
          </div>
          <div className="hotel-pos-header-tools relative z-[60] flex shrink-0 items-center justify-end gap-1.5 justify-self-end sm:gap-2">
            <WorkspaceSwitcher />
            <UserAccountMenu
              showName={false}
              triggerClassName="pos-header-action-btn inline-flex items-center rounded-md p-1"
            />
          </div>
        </div>
      </div>

      {showBranchFilter ? (
        <div className="relative z-10 flex shrink-0 flex-wrap items-end gap-3 border-b border-[var(--theme-border)] px-3 py-2 sm:px-4">
          <label htmlFor="hotel-pos-order-branch" className="flex min-w-56 flex-col gap-1 text-xs font-medium">
            Branch for this order
            <select
              id="hotel-pos-order-branch"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              value={selectedBranchId}
              onChange={(event) => setSelectedBranchId(event.target.value)}
              disabled={busy || Boolean(check?.lines?.length) || Boolean(check?.id && check?.branch_id != null)}
            >
              <option value="">Select a branch</option>
              {branchScopeBranches.map((branch) => (
                <option key={branch.id} value={String(branch.id)}>
                  {branch.branch_name ?? `Branch #${branch.id}`}
                </option>
              ))}
            </select>
          </label>
          {!selectedBranchId ? (
            <p role="status" className="pb-2 text-xs text-amber-800">
              Select a branch before creating an order.
            </p>
          ) : null}
          {branchLoadError ? (
            <p role="alert" className="pb-2 text-xs text-red-700">
              Could not load branches: {branchLoadError instanceof Error ? branchLoadError.message : "Please try again."}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="relative z-0 flex min-h-0 flex-1 flex-col lg:flex-row overflow-hidden">
        <div className="hotel-pos-menu-pane flex min-h-0 min-w-0 flex-1 flex-col border-b border-[var(--theme-border)]/80 lg:border-b-0 lg:border-r">
          <div className="shrink-0 space-y-3 px-3 pb-2 pt-3 sm:px-4 lg:px-5">
            <div
              className="hotel-pos-chip-scroll flex items-center gap-2 overflow-x-auto pb-1"
              role="toolbar"
              aria-label="Menu filter and orders"
            >
              {visibleMenuChips.map((chip) => (
                <button
                  key={chip.id || "all"}
                  type="button"
                  aria-pressed={menuGroup === chip.id}
                  title={`Show ${chip.label.toLowerCase()} menu`}
                  onClick={() => setMenuGroup(chip.id)}
                  className={`hotel-pos-chip shrink-0${
                    menuGroup === chip.id ? " hotel-pos-chip-active" : ""
                  }`}
                >
                  {chip.label}
                </button>
              ))}
              <span className="mx-0.5 hidden h-5 w-px bg-[var(--theme-border)] sm:inline-block" aria-hidden />
              <button
                type="button"
                title={
                  lastReceiptCheck
                    ? `Reprint ${lastReceiptCheck.check_number ?? "last receipt"}`
                    : "No receipt to reprint yet"
                }
                disabled={busy || !lastReceiptCheck}
                onClick={() => void handleReprintLast()}
                className="hotel-pos-chip hotel-pos-chip-action shrink-0 disabled:opacity-40"
              >
                Reprint
              </button>
              <button
                type="button"
                title="View held and unpaid orders"
                disabled={busy || sellingLocked}
                onClick={() => void openCollectibleList()}
                className="hotel-pos-chip hotel-pos-chip-action shrink-0 disabled:opacity-40"
              >
                Held
                {heldCount > 0 ? (
                  <span className="hotel-pos-chip-badge ml-1.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[10px] font-bold tabular-nums">
                    {heldCount}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                title={
                  menuOutlet?.menu_channel_label
                    ? `Update ${menuOutlet.menu_channel_label} menu prices`
                    : "Update menu prices"
                }
                disabled={busy}
                onClick={() => setProductsPopupOpen(true)}
                className="hotel-pos-chip hotel-pos-chip-action shrink-0 disabled:opacity-40"
              >
                Products
              </button>
              <button
                type="button"
                title="Reload this outlet’s menu and prices"
                disabled={busy || catalogRefreshing || sellingLocked}
                onClick={() => void handleRefreshCatalog()}
                className="hotel-pos-chip hotel-pos-chip-action shrink-0 disabled:opacity-40"
              >
                {catalogRefreshing ? "Refreshing…" : "Refresh"}
              </button>
            </div>

            <label className="sr-only" htmlFor="hotel-pos-search-item">
              Search item
            </label>
            <TouchSearchField
              id="hotel-pos-search-item"
              inputRef={searchRef}
              enabled={touchSearchKeypad}
              title={menuGroup === "rooms" ? "Search room" : "Search item"}
              value={search}
              onChange={setSearch}
              placeholder={menuGroup === "rooms" ? "Search room…" : "Search item…"}
              className="theme-input hotel-pos-field w-full rounded-xl px-4 py-2.5 text-sm"
            />
            {showTableField && !floorTables.length ? (
              <p className="theme-subtext text-[11px]">
                No tables yet — enable Floor tables and add them under Admin → Operations → Outlets.
              </p>
            ) : null}
            {stockDeductOnSettle ? (
              <p className="theme-subtext text-[11px] leading-relaxed">
                Stock deduct on settle is on.{" "}
                <Link href="/admin/hotel-settings" className="font-semibold underline">
                  Hotel F&amp;B settings
                </Link>
              </p>
            ) : null}
          </div>

          <div ref={catalogScrollRef} className="hotel-pos-touch-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-5">
            {catalogLoading && !products.length ? (
              <p className="theme-subtext py-20 text-center text-sm">
                {menuGroup === "rooms" ? "Loading rooms…" : "Loading menu…"}
              </p>
            ) : !products.length ? (
              <p className="theme-subtext py-20 text-center text-sm">
                {menuGroup === "rooms"
                  ? debouncedSearch
                    ? "No available rooms match your search."
                    : "No vacant rooms right now."
                  : debouncedSearch
                    ? "No products match your search."
                    : "No products in catalogue yet."}
              </p>
            ) : (
              <>
                {serializedInventoryEnabled ? (
                  <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    Menu products are view-only when IMEI tracking is enabled. Add devices in the standard POS by IMEI.
                  </p>
                ) : null}
                <div className="hotel-pos-catalog-grid grid gap-2 sm:gap-3" style={gridStyle}>
                  {products.map((product) => (
                    <HotelPosCatalogTile
                      key={product.product_code || product.id}
                      product={product}
                      isRoom={Boolean(product.is_room || menuGroup === "rooms")}
                      disabled={busy || (serializedInventoryEnabled && !product.is_room)}
                      addBlocked={serializedInventoryEnabled && !product.is_room}
                      offlineMode={offlineMode}
                      onTap={onCatalogTap}
                    />
                  ))}
                </div>
                <div ref={loadMoreSentinelRef} className="h-8 w-full" aria-hidden />
                {catalogLoadingMore ? (
                  <p className="theme-subtext py-3 text-center text-xs">Loading more…</p>
                ) : null}
                {!catalogHasMore && products.length > 0 ? (
                  <p className="theme-subtext py-3 text-center text-[11px]">
                    {searching ? "End of search results" : "All menu items loaded"}
                  </p>
                ) : null}
              </>
            )}
          </div>

          <HotelPosStatusFooter
            user={user}
            heldCount={heldCount}
            version={capabilities?.centrix_version_label || "—"}
            connectionStatus={connectionStatus}
            pendingSync={pendingSync}
            failedSyncCount={failedSyncChecks?.length ?? 0}
            checkNumbersLeft={checkNumbersLeft}
            syncing={offlineSyncing}
            offlineMode={offlineMode}
            onSync={syncOfflineChecks}
            onReprintFailed={handleReprintFailed}
          />
        </div>

        <div className="hotel-pos-check-pane flex min-h-0 w-full flex-col lg:w-[min(100%,26rem)] xl:w-[30rem] shrink-0">
          <div className="shrink-0 space-y-2 border-b border-[var(--theme-border)] px-3 py-2 sm:px-4 sm:py-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 leading-none">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--theme-accent-text)]">
                  Order no
                </p>
                <p className="theme-heading mt-0.5 font-mono text-lg font-bold tracking-tight leading-none sm:text-xl">
                  {check?.check_number ?? "New"}
                </p>
              </div>
              <span className="hotel-pos-status-pill rounded-full px-3 py-1 text-[11px] font-semibold capitalize">
                {check?.status ?? "ready"}
              </span>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {showTableField ? (
                <div className={showGuestField || roomChargeEnabled ? undefined : "sm:col-span-2"}>
                  <label className="sr-only" htmlFor="hotel-pos-table-select">
                    Choose table
                  </label>
                  <SearchableSelect
                    ref={tableSelectRef}
                    className="theme-input hotel-pos-field w-full rounded-xl px-3 py-2.5 text-sm"
                    value={selectedTableId}
                    onChange={setSelectedTableId}
                    placeholder="Choose table…"
                    options={[
                      { value: "", label: "Choose table…" },
                      ...floorTables.map((table) => ({
                        value: String(table.id),
                        label: `${table.label || table.code}${table.zone ? ` · ${table.zone}` : ""}`,
                      })),
                    ]}
                  />
                </div>
              ) : null}
              {showGuestField ? (
                <div className={showTableField || roomChargeEnabled ? undefined : "sm:col-span-2"}>
                  <label className="sr-only" htmlFor="hotel-pos-guest-name">
                    Guest name
                  </label>
                  <input
                    id="hotel-pos-guest-name"
                    type="text"
                    value={guestNameDraft}
                    onChange={(e) => setGuestNameDraft(e.target.value)}
                    placeholder="Guest name (optional)"
                    className="theme-input hotel-pos-field w-full rounded-xl px-3 py-2.5 text-sm"
                    autoComplete="off"
                    maxLength={160}
                  />
                </div>
              ) : null}
              {roomChargeEnabled ? (
                <div className="sm:col-span-2">
                  <label className="sr-only" htmlFor="hotel-pos-room-folio">
                    Assign room / folio
                  </label>
                  <SearchableSelect
                    className="theme-input hotel-pos-field w-full rounded-xl px-3 py-2.5 text-sm"
                    value={selectedFolioId}
                    onChange={applySelectedFolio}
                    disabled={!collectPayment || offlineMode}
                    placeholder={
                      offlineMode
                        ? "Reconnect to use room charge"
                        : openFolios.length
                          ? "Assign room / folio…"
                          : "No open guest folios"
                    }
                    options={[
                      {
                        value: "",
                        label: offlineMode
                          ? "Reconnect to use room charge"
                          : openFolios.length
                            ? "Assign room / folio…"
                            : "No open guest folios",
                      },
                      ...openFolios.map((folio) => ({
                        value: String(folio.id),
                        label: `${folio.room_number ? `Rm ${folio.room_number}` : "No room"}${folio.guest_name ? ` · ${folio.guest_name}` : ""}${folio.folio_number ? ` · ${folio.folio_number}` : ""}`,
                      })),
                    ]}
                  />
                </div>
              ) : null}
              {roomChargeEnabled ? (
                <div className={showTableField || showGuestField ? undefined : "sm:col-span-2"}>
                  <label className="sr-only" htmlFor="hotel-pos-order-type">
                    Order type
                  </label>
                  <SearchableSelect
                    className="theme-input hotel-pos-field w-full rounded-xl px-3 py-2.5 text-sm"
                    value={chargeToRoom ? "room" : "pay"}
                    onChange={(v) => {
                      const toRoom = v === "room";
                      setChargeToRoom(toRoom);
                      if (!toRoom) setSelectedFolioId("");
                    }}
                    disabled={!collectPayment}
                    options={[
                      { value: "pay", label: "Collect payment" },
                      { value: "room", label: "Charge to room" },
                    ]}
                  />
                </div>
              ) : null}
            </div>
          </div>

          <div className="hotel-pos-touch-scroll min-h-0 flex-1 overflow-y-auto px-2">
            {!hasLines ? (
              <div className="hotel-pos-empty-ticket mx-2 mt-2 rounded-2xl px-4 py-8 text-center sm:mt-3 sm:py-14">
                <p className="theme-heading text-sm font-semibold">Ticket is empty</p>
                <p className="theme-subtext mt-1 text-xs">{emptyTicketHint}</p>
              </div>
            ) : (
              <ul className="space-y-2 px-2 py-3">
                {lines.map((line) => {
                  const selected = selectedLineId === line.id;
                  const lineKey =
                    line.client_key ||
                    (line.product_code
                      ? `${line.is_room_stay || line.modifiers?.type === "room_stay" ? "room" : "p"}:${line.product_code}`
                      : String(line.id));
                  return (
                    <li key={lineKey}>
                      <button
                        type="button"
                        onClick={() => setSelectedLineId(line.id)}
                        className={`hotel-pos-line flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left transition ${
                          selected ? "hotel-pos-line-selected" : ""
                        }`}
                      >
                        {line.product_code || line.image_url ? (
                          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--theme-surface-muted)] ring-1 ring-[var(--theme-border)]">
                            <HotelPosProductImage
                              productCode={line.product_code}
                              imageUrl={line.image_url}
                              imageVersion={line.image_version}
                              offlineMode={offlineMode}
                              alt={line.description}
                              className="h-full w-full object-cover"
                              placeholderClassName="flex h-full items-center justify-center text-[9px] text-slate-400"
                            />
                          </div>
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <p className="theme-heading text-sm font-semibold">{line.description}</p>
                          <p className="theme-subtext mt-0.5 text-xs">
                            {line.is_room_stay || line.modifiers?.type === "room_stay"
                              ? `${formatHotelMoney(line.unit_price)} / night`
                              : `${formatHotelMoney(line.unit_price)} each`}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <span className="text-sm font-bold tabular-nums">
                            {formatHotelMoney(line.line_total)}
                          </span>
                          {line.is_room_stay || line.modifiers?.type === "room_stay" ? (
                            <span className="theme-subtext text-[11px] font-semibold tabular-nums">
                              {Number(line.qty)} night{Number(line.qty) === 1 ? "" : "s"}
                            </span>
                          ) : (
                            <div
                              className="flex items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="theme-secondary-btn flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold"
                                disabled={busy}
                                onClick={() => void bumpQty(line, -1)}
                                aria-label="Decrease quantity"
                              >
                                −
                              </button>
                              <span className="min-w-[1.75rem] text-center text-sm font-semibold tabular-nums">
                                {line.qty}
                              </span>
                              <button
                                type="button"
                                className="theme-secondary-btn flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold"
                                disabled={busy}
                                onClick={() => void bumpQty(line, 1)}
                                aria-label="Increase quantity"
                              >
                                +
                              </button>
                            </div>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="hotel-pos-totals shrink-0 border-t border-[var(--theme-border)] px-3 py-2.5 sm:px-4 sm:py-3">
            <div className="mb-2 flex items-end justify-between gap-2">
              <div>
                <p className="theme-subtext text-[10px] uppercase tracking-wide">
                  {Number(check?.amount_paid) > 0 ? "Balance" : "Total"}
                </p>
                <p className="text-xl font-bold tabular-nums leading-tight text-[var(--theme-accent-text)] sm:text-2xl">
                  {formatHotelMoney(
                    Number(check?.balance_due ?? Math.max(0, Number(check?.total ?? 0) - Number(check?.amount_paid ?? 0))),
                  )}
                </p>
              </div>
              <div className="text-right">
                <p className="theme-subtext text-xs">VAT incl. {formatHotelMoney(check?.vat_total ?? 0)}</p>
                {Number(check?.amount_paid) > 0 ? (
                  <p className="theme-subtext text-xs">
                    Paid {formatHotelMoney(check.amount_paid)} / {formatHotelMoney(check.total)}
                  </p>
                ) : null}
                {check?.floor_table ? (
                  <p className="theme-subtext text-xs">
                    Table {check.floor_table.label || check.floor_table.code}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="mb-2 grid grid-cols-2 gap-2">
              <PosActionButton
                label="Remove"
                title="Remove selected line"
                icon="−"
                disabled={busy || !selectedLineId}
                onClick={() => void handleRemoveSelected()}
              />
              <PosActionButton
                label="Clear"
                title="Clear all lines"
                icon="⌫"
                iconClass="pos-cart-action-icon--warn"
                disabled={busy || !hasLines || Number(check?.amount_paid) > 0}
                onClick={() => void handleClear()}
              />
            </div>

            {collectPayment ? (
              <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                <button
                  type="button"
                  disabled={busy || !hasLines || Number(check?.amount_paid) > 0}
                  onClick={() => void handleHold()}
                  className="hotel-pos-secondary-cta rounded-xl py-2.5 text-xs font-bold uppercase tracking-wide disabled:opacity-40 sm:py-3.5 sm:text-sm"
                  title={
                    Number(check?.amount_paid) > 0
                      ? "Collect the remaining balance instead of holding"
                      : "Hold this order and clear the ticket"
                  }
                >
                  Hold
                </button>
              <button
                type="button"
                disabled={busy || !hasLines}
                onClick={() => void handlePrimaryComplete()}
                  className="hotel-pos-primary-cta rounded-xl py-2.5 text-xs font-bold uppercase tracking-wide disabled:opacity-40 sm:py-3.5 sm:text-sm"
              >
                {primaryCtaLabel}
              </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                <button
                  type="button"
                  disabled={busy || !hasLines || Number(check?.amount_paid) > 0}
                  onClick={() => void handleHold()}
                  className="hotel-pos-secondary-cta rounded-xl py-2.5 text-xs font-bold uppercase tracking-wide disabled:opacity-40 sm:py-3.5 sm:text-sm"
                >
                  Hold
                </button>
                <button
                  type="button"
                  disabled={busy || !hasLines || !unpaidEnabled}
                  onClick={() => void handleSaveOrder()}
                  className="hotel-pos-primary-cta rounded-xl py-2.5 text-xs font-bold uppercase tracking-wide disabled:opacity-40 sm:py-3.5 sm:text-sm"
                >
                  Save
                </button>
              </div>
            )}
            {collectPayment ? null : (
              <p className="theme-subtext mt-2 text-center text-xs">
                Save unpaid mode — collect payment later from Held.
              </p>
            )}
          </div>
        </div>
      </div>

      {queueOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="max-h-[80vh] w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--theme-border)] px-4 py-3">
              <h2 className="theme-heading text-base font-semibold">Held orders</h2>
              <button
                type="button"
                className="theme-secondary-btn rounded-lg px-3 py-1 text-xs font-semibold"
                onClick={() => setQueueOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-2">
              {!queueChecks.length ? (
                <p className="theme-subtext px-3 py-8 text-center text-sm">No held orders</p>
              ) : (
                queueChecks.map((row) => (
                  <div
                    key={row.id}
                    className="mb-1 flex items-center gap-2 rounded-xl px-3 py-3 hover:bg-[var(--theme-hover)]"
                  >
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleResumeHeld(row)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="theme-heading block text-sm font-semibold">{row.check_number}</span>
                      <span className="theme-subtext text-xs capitalize">
                        {String(row.status ?? "").replace(/_/g, " ")}
                        {row.floor_table?.label || row.floor_table?.code
                          ? ` · ${row.floor_table.label || row.floor_table.code}`
                          : ""}
                        {` · bal ${formatHotelMoney(row.balance_due ?? row.total)}`}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCollectFromQueue(row)}
                      className="theme-secondary-btn shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    >
                      Collect
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      <HotelPosProductsPopup
        open={productsPopupOpen}
        onClose={() => setProductsPopupOpen(false)}
        outletId={menuOutlet?.id ?? assignedOutletId ?? null}
        channelLabel={menuOutlet?.menu_channel_label ?? (menuChannel === "bar" ? "Bar" : "Restaurant")}
        canEdit={canEditMenuPrices}
        offlineMode={offlineMode}
        cachedProducts={cachedMenuProducts}
        onPriceUpdated={applyLocalProductPrice}
      />

      {roomStayDraft ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/45 p-4 sm:items-center">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="hotel-pos-room-stay-title"
            className="w-full max-w-md rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4 shadow-xl"
          >
            <h2 id="hotel-pos-room-stay-title" className="theme-heading text-lg font-semibold">
              Room {roomStayDraft.room.room_number}
            </h2>
            <p className="theme-subtext mt-1 text-sm">
              {formatHotelMoney(roomStayDraft.room.nightly_rate ?? roomStayDraft.room.unit_price)} / night
              {roomStayDraft.room.room_type?.name ? ` · ${roomStayDraft.room.room_type.name}` : ""}
            </p>
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="theme-subtext mb-1 block text-[11px] font-semibold uppercase tracking-wide">
                  Nights
                </span>
                <SearchableSelect
                  className="theme-input hotel-pos-field w-full rounded-xl px-3 py-2.5 text-sm"
                  value={String(roomStayDraft.nights)}
                  onChange={(v) => {
                    const nights = Number(v) || 1;
                    setRoomStayDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            nights,
                            checkout_local: defaultCheckoutLocalValue(nights),
                          }
                        : prev,
                    );
                  }}
                  options={Array.from({ length: 14 }, (_, i) => i + 1).map((n) => ({
                    value: String(n),
                    label: `${n} night${n === 1 ? "" : "s"}`,
                  }))}
                />
              </label>
              <label className="block">
                <span className="theme-subtext mb-1 block text-[11px] font-semibold uppercase tracking-wide">
                  Checkout date &amp; time
                </span>
                <input
                  type="datetime-local"
                  className="theme-input hotel-pos-field w-full rounded-xl px-3 py-2.5 text-sm"
                  value={roomStayDraft.checkout_local}
                  onChange={(e) =>
                    setRoomStayDraft((prev) =>
                      prev ? { ...prev, checkout_local: e.target.value } : prev,
                    )
                  }
                />
              </label>
              <label className="block">
                <span className="theme-subtext mb-1 block text-[11px] font-semibold uppercase tracking-wide">
                  Guest name
                </span>
                <input
                  type="text"
                  className="theme-input hotel-pos-field w-full rounded-xl px-3 py-2.5 text-sm"
                  value={roomStayDraft.guest_name}
                  onChange={(e) =>
                    setRoomStayDraft((prev) =>
                      prev ? { ...prev, guest_name: e.target.value } : prev,
                    )
                  }
                  placeholder="Guest name"
                  maxLength={160}
                />
              </label>
              <p className="theme-subtext text-xs">
                Total{" "}
                <strong className="theme-heading">
                  {formatHotelMoney(
                    Number(roomStayDraft.room.nightly_rate ?? roomStayDraft.room.unit_price) *
                      Math.max(1, Number(roomStayDraft.nights) || 1),
                  )}
                </strong>
                . Room stays occupied until checkout time, then go to housekeeping (dirty). Do not sell a room that already has an open PMS folio stay — use Front desk for folio guests.
              </p>
            </div>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setRoomStayDraft(null)}
                className="theme-secondary-btn flex-1 rounded-xl py-3 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void confirmRoomStay(Date.now())}
                className="hotel-pos-primary-cta flex-1 rounded-xl py-3 text-sm font-bold uppercase tracking-wide disabled:opacity-40"
              >
                Add to ticket
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <HotelPosPaymentPanel
        open={payOpen}
        completeOrder={orderComplete}
        onCompleteOrderOk={() => void handleOrderCompleteOk()}
        onClose={() => {
          if (!busy) setPayOpen(false);
        }}
        billTotal={Number(
          check?.balance_due ??
            Math.max(0, Number(check?.total ?? 0) - Number(check?.amount_paid ?? 0)),
        )}
        paymentConfig={paymentConfig}
        saving={busy}
        error={payError}
        allowPartial={partialEnabled}
        roomChargeEnabled={roomChargeEnabled && !offlineMode}
        openFolios={openFolios}
        preferRoomCharge={chargeToRoom && roomChargeEnabled && !offlineMode}
        initialFolioId={selectedFolioId}
        onComplete={handlePaymentComplete}
      />
    </div>
  );
}
