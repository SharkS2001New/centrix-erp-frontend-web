"use client";

import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, MapPin } from "lucide-react";
import { apiRequest, ApiError, isAbortError } from "@/lib/api";
import { mapWithConcurrency } from "@/lib/api-concurrency";
import { buildPageParams } from "@/lib/paginated-api";
import { CentrixLogoHeader } from "@/components/branding/centrix-logo";
import { PRODUCT_NAME } from "@/lib/branding";
import { useConfirm } from "@/lib/use-confirm";
import { notifyError, notifyPriceUpdate, notifySuccess } from "@/lib/notify";
import { toast } from "@/lib/toast";
import {
  createNotificationEcho,
  disconnectNotificationEcho,
  isRealtimeConfigured,
} from "@/lib/realtime/notification-echo";
import { useAuth } from "@/contexts/auth-context";
import { useBranchScope } from "@/hooks/use-branch-scope";
import { usePosSession } from "@/contexts/pos-session-context";
import { isStyleSizeCatalogue } from "@/lib/catalog-mode";
import { StyleSizePickerModal } from "@/components/products/style-size-picker-modal";
import {
  parseDecimalInput,
  INPUT_CLASS,
  SELECT_CLASS,
  INPUT_READONLY_CLASS,
  COMPACT_INPUT_CLASS,
  SearchableSelect,
} from "@/components/catalog/catalog-shared";
import { todayCalendarDate } from "@/lib/datetime";
import { enrichProductForLpo } from "@/components/lpo/lpo-product-utils";
import {
  cartLineEnteredDiscountPerUnit,
  cartLinePackQtyForDiscount,
  saleLineProductLabel,
  saleLineProductName,
  snapshotUomForPrint,
} from "@/lib/sale-line-items";
import { uomCompactPackageLabel } from "@/lib/uom-packaging";
import {
  applyCatalogPricesToCart,
  cartLineDisplayUnitPrice,
  cartLineLockedUnitOverride,
  computePosLine,
  defaultRetailPackageQuantityUnit,
  defaultPosEntryQty,
  isPosRetailSession,
  lineDiscountPerUnit,
  lineDiscountTotal,
  posCartLineTypeLabel,
  posEntryQtyFromCartLine,
  posEntryQtyFromBaseQty,
  posRetailQuantityUnitFromCartLine,
  posCartLineEntryUnitLabel,
  posQuantityFieldMeta,
  productSellsByAmount,
  shouldUseMixtureForBelowMinimumAmount,
  retailPackageQuantityOptions,
  resolvePosQuantity,
  posStockDeductionHint,
  posUnitPriceFieldLabel,
  posLineWholesaleRetailFlag,
  productSellsRetail,
  productSellsRetailPackagesOnly,
  retailPackageOnlyMeasureOptions,
  usesPosRetailPricing,
} from "@/lib/pos-line";
import { formatMixedStockDisplay, formatSaleLineQtyDisplay } from "@/lib/stock-uom";
import { formatOrgNumber } from "@/lib/format";
import {
  hydrateProductLiveStock,
  mergeProductStockFields,
  productStockFieldsMissing,
  productStockOverlaySame,
} from "@/lib/stock-cache";
import {
  computeProductLineDiscount,
  formatProductDiscountLabel,
  productHasConfiguredDiscount,
} from "@/lib/product-discount";
import { configureSalesVat, lineProductVat, vatRateFromProduct } from "@/lib/sales-vat";
import { isServiceSalesEnabled, isVatEnabled } from "@/lib/sales-settings";
import {
  formatCashSalesNumber,
  formatPosBrowseLabel,
  formatSaleKes,
  resolveFreshWorkspacePosNum,
  resolvePosBrowseNumber,
  resolvePosNextBrowseNumber,
  resolvePosSessionTicketNumber,
  saleCustomerLabel,
} from "@/lib/sales";
import { annotateSaleWithReceiptTenders } from "@/lib/checkout-payment-splits";
import {
  getChannelWorkflow,
  workflowPipelineSteps,
  checkoutCompleteStatuses,
  isCheckoutCompleteStatus,
  saleNeedsPaymentCollection,
  resolveCheckoutStatus,
  resolveSaveOrderStatus,
  resolveSaveOrderStatusLabel,
} from "@/lib/order-workflow";
import {
  getPosSalesConfig,
  areSalesDiscountFeaturesEnabled,
  isDiscountApprovalEnabledForChannel,
  lineDiscountInputLabel,
  isWorkspaceTillFloatRequired,
  salesCartChannelForWorkspace,
  existingOrderDiscountApprovalReason,
  cartNeedsDiscountApprovalAtCheckout,
  canGiveDiscountDirectly,
  showPosLineDiscountField,
  showPosOrderDiscountInput,
  resolveOrderPrintDocumentType,
  resolveBackofficeProductSearchMode,
} from "@/lib/sales-settings";
import {
  buildAdvisedDiscountMap,
  draftLinesMatchAdvisedDiscounts,
} from "@/lib/advised-discount-lines";
import { PosAdvisedDiscountPanel } from "./pos-advised-discount-panel";
import {
  DiscountApprovalReasonDialog,
} from "@/components/sales/discount-approval-reason-dialog";
import { PosSearchableSelect } from "@/components/sales/pos-searchable-select";
import {
  isKraDeviceConfigured,
  isStkPushEnabled,
  shouldSubmitKraOnCheckout,
} from "@/lib/finance-settings";
import { isPosMpesaPaymentsEnabled } from "@/lib/platform-org-features";
import {
  resolveSellingPriceAdjustmentPolicy,
  sellingPriceAdjustmentBounds,
  sellingPriceAdjustmentError,
  sellingPriceAdjustmentMultiplier,
} from "@/lib/price-adjustment";
import { useBlockingWait } from "@/lib/use-blocking-wait";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { usePageNavigationReady } from "@/lib/use-page-navigation-ready";
import {
  fetchBranchesCached,
  fetchRetailPackagesForProductCodes,
  fetchRoutesCached,
  fetchUomsCached,
  fetchVatsCached,
} from "@/lib/reference-data-cache";
import { printSaleOrder } from "@/components/sales/sale-order-print-lazy";
import { LOCAL_PRINTING_ADMIN_LABEL } from "@/lib/local-printing";
import { isPrintAgentEnabled, warmPrintAgentHealth } from "@/lib/print-agent";
import dynamic from "next/dynamic";
import {
  canAdjustCartLineQuantity,
  cartLineEntryQtyForBaseQty,
  cartLineNextBaseQty,
  cartLineRetailStockFlag,
  applySalesRepPosBalances,
  isSalesRepProductAllocated,
  posCartHasInsufficientStock,
  posLineRetailStockFlag,
  posLineStockLocation,
  posStockAvailability,
  posStockDisplayMode,
  posStockInsufficientMessage,
  posStockLocationLabel,
  productCartStockDisplayMode,
  productCartStockLabel,
  productStockAtLocation,
} from "@/lib/pos-stock";
import {
  mergePosSearchResults,
  productMatchesPosSearch,
} from "@/lib/pos-product-search-rank";
import {
  sameSearchResultList,
  upsertPosSearchProducts,
  posSearchCatalogHasCode,
  getPosSearchProduct,
} from "@/lib/pos-product-search-index";
import {
  applyCartMutationResponse,
  applyInPlaceLineSwap,
  applyOptimisticCartMutation,
  buildOptimisticCartLine,
  cartHasOptimisticLines,
  cartLineIdentityKeys,
  cartLineMatchesRef,
  cartLineRef,
  cartLinesShareIdentity,
  dedupeSkuLinesAfterInPlaceEdit,
  filterCartLinesExcludedRefs,
  filterCartLinesExcludedProductCodes,
  finalizeCartLineList,
  findCartLineForEdit,
  lineDeleteExclusionKey,
  preserveClientLineSkuAfterMutation,
  findCartLineIndexByRef,
  findMergeableCartLine,
  isOptimisticAddAlreadyPainted,
  looksLikeProductCodeQuery,
  mergePreservedOptimisticLines,
  normalizeCartResponse,
  preserveUntouchedCartLines,
  raisePosNextTicketNumber,
  revertOptimisticCartMutation,
} from "@/lib/pos-cart-merge";
import { validatePosDirectCheckoutPayment } from "@/lib/pos-checkout-credit-sale";
import { customerPhoneFromRecord, isValidCustomerPhone } from "@/lib/customer-phone";
import { PosPaymentPanel } from "./pos-payment-panel";
import { PosProductSearch } from "./pos-product-search";
import { ImeiOnlyPosSearch } from "./imei-only-pos-search";
import { SerializedUnitPickerDialog } from "./serialized-unit-picker-dialog";
import { ClassicPosStatusFooter } from "./classic-pos-status-footer";
import { ClassicPosCartTable } from "./classic-pos-cart-table";
import {
  BatchActionBar,
  BatchDeleteButton,
  usePageRowSelection,
} from "@/components/catalog/table-row-selection";
import { ClassicPosAutoHeldDialog } from "./classic-pos-auto-held-dialog";
import { PosCartPaymentOptions, posCartPaymentPromptsEnabled } from "./pos-cart-payment-options";
import { OfflineSellingDurationLabel, syncProgressPercent } from "./pos-offline-sync-controls";
import { PosOrderEditBar } from "./pos-order-edit-bar";
import { PosActionButton } from "./pos-action-button";
import { dedupeErrorMessage, buildExpensesHref } from "@/lib/expenses-link";
import Link from "next/link";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { WorkspaceSwitcher } from "@/components/layout/workspace-switcher";
import { UserAccountMenu } from "@/components/layout/user-account-menu";
import { PosStatusFooter } from "./pos-status-footer";
import {
  isYearlyLicence,
  licenseAccessMode,
  rememberLicenceReturn,
  usesPackageOne,
  yearlyRenewalOpen,
} from "@/lib/organization-license";
import {
  applyClassicPosDocumentTheme,
  applyOrgErpSidebarTheme,
  classicPosThemeBridgeVars,
  classicPosThemeCssVars,
  isDarkClassicPosTheme,
  resolveErpThemeColors,
  resolveErpThemeTemplate,
  resolveExternalPosThemeColors,
  resolveExternalPosThemeTemplate,
} from "@/lib/classic-pos-theme-templates";
import { isClassicExternalPosLayout } from "@/lib/external-pos-layout";
import { usePosOfflineSupport } from "@/hooks/use-pos-offline-support";
import { usePosUserThemePreference } from "@/hooks/use-pos-user-theme-preference";
import { resolveEffectivePosThemeTemplate, resolveEffectivePosThemeColors } from "@/lib/pos-user-theme-preference";
import {
  abandonOfflineSaleEdit,
  cartHasStaleFailedOutboxAttachment,
  continueOpenCartThroughOutage,
  beginOfflineSaleEdit,
  buildPreviousOrderEditPrintSale,
  clearLocalPosCart,
  clearPreviousOrderEditDraft,
  clearPosSessionLocalCache,
  completeOfflineCashSale,
  assertOutboxSalePersisted,
  detachPreviousOrderEditCartId,
  resolvePreviousOrderEditServerCartId,
  isLocalFirstCashCheckout,
  isMissingTemporaryCartError,
  isServerPosCartId,
  wipeTemporaryCartLines,
  ensureServerCartAbandonedForNewSale,
  isBackgroundPreviousOrderEditSyncActive,
  getBackgroundPreviousOrderEditSyncCartId,
  findInFlightPreviousOrderEditOutbox,
  formatPreviousOrderEditUploadBlockMessage,
  setLiveTemporaryCartOccupancy,
  clearLiveTemporaryCartOccupancy,
  armPosFreshWorkspaceSyncHold,
  clearPosFreshWorkspaceSyncHold,
  isPosOfflineCheckoutInFlight,
  setPosPaymentDialogOpen,
  isFreshOfflinePosNewSale,
  cartMatchesFailedOutboxResidue,
  listOfflinePendingSalesForEdit,
  listLocalSyncedSalesForBrowse,
  findLocalSyncedSaleForOfflineEdit,
  isHiddenFromPosOrderBrowse,
  isRestorablePosSaleForEdit,
  resolveLivePosSaleIdForEdit,
  cacheServerSaleForOfflineEdit,
  claimNextLocalPosTicketForSale,
  prefetchServerSalesForOfflineEdit,
  loadOrCreateLocalPosCart,
  loadPreviousOrderEditDraft,
  parseOfflineSaleUuid,
  posTicketFieldsFromCart,
  peekNextPosOfflineOrderSlot,
  peekNextPosTicketNumber,
  peekIssuedPosTicketMax,
  peekOutboxPosTicketMax,
  peekLocalPosTicketNext,
  ensurePosOfflineOrderNumbers,
  detectPosTicketOnlineAheadOfLocal,
  syncLocalPosTicketSeqFromOnline,
  getPosOfflineProduct,
  getPosOfflineProducts,
  getPosOfflinePendingCount,
  purgeReservedPosTicketsUpTo,
  seedLocalPosTicketSeq,
  seedLocalPosTicketSeqFromSale,
  resolvePosTicketForCheckout,
  saveLocalPosCart,
  emptyLocalPosCart,
  invalidateStaleLocalCartWrites,
  awaitLocalCartWrites,
  withLocalCartMutation,
  nextLocalCartMutationSeq,
  savePreviousOrderEditDraft,
  summarizeLocalPosCart,
  upsertLocalPosCartLine,
  upsertPreviousOrderEditOutbox,
  finalizeQueuedOfflineSaleEdit,
  withPosReceiptTicket,
  warmPosOfflineCatalog,
  refreshPosOfflineCatalogPricing,
  refreshPosOfflineCatalogStock,
  subscribePosOfflineCatalogStock,
  POS_OFFLINE_STOCK_TTL_MS,
} from "@/lib/pos-offline";
import { isSellableCatalogProduct } from "@/lib/catalog-cache";
import {
  claimPosFunctionKeyEvent,
  clearPosAltLatch,
  installPosDevToolsLockdown,
  installPosOfflineReloadGuard,
  isPosAltKeyEvent,
  isPosFunctionKeyEvent,
  isPosFunctionShortcutKey,
  isPosRealAltActive,
  notePosAltKeyEvent,
  resolvePosAltShortcutLetter,
  resolvePosShortcutKey,
} from "@/lib/pos-keyboard-shortcuts";
import {
  idbDeleteOutboxSale,
  idbFindSyncedServerSaleIdByPosTicket,
  idbGetOutboxSale,
  newClientSaleUuid,
  todayPosOrderDate,
} from "@/lib/pos-offline-db";
import { mergeGeneralSettings } from "@/lib/general-settings";
import { isKraProductNotRegisteredError } from "@/lib/kra-device-errors";
import {
  productCodesFromCartLines,
  registerProductsOnKraDevice,
} from "@/lib/kra-product-registration";
import { applyTheme, getTheme } from "@/lib/theme";
import { filterByOrganization, orgListParams } from "@/lib/admin";
import { P } from "@/lib/permission-codes";
import { formDraftKey } from "@/stores/form-drafts";
import { useFormDraft } from "@/hooks/use-form-draft";
import {
  getPosDeviceIdentifier,
  posDeviceIdForRestoreRequest,
} from "@/lib/pos-device";
import {
  createBranchTill,
  indexOpenSessionsByTill,
  pickBranchTillForCashier,
  resolveTillReportNo,
  tillDisplayName,
} from "@/lib/pos-till";
import {
  extractSaleCustomerMemory,
  getPosOrderCustomer,
  getPosOrderCustomerName,
  rememberPosOrderCustomer,
  rememberPosOrderCustomerName,
} from "@/lib/pos-customer-name-memory";
import { readPosLastReceipt, rememberPosLastReceipt, clearPosLastReceipt } from "@/lib/pos-last-receipt";
import { ensureSaleForPrint } from "@/lib/print-module-settings";
import {
  posCashLineAmount,
  posDisplayCartLineAmount,
  roundLightStoresAmount,
} from "@/lib/pos-cash-round";
import {
  clearAutoHeldOrder,
  peekAutoHeldOrder,
  rememberAutoHeldOrder,
} from "@/lib/pos-auto-held";
import {
  clearAllLocalHeldOrders,
  countLocalHeldOrders,
  deleteLocalHeldOrder,
  forgetLocalHeldOrder,
  getLocalHeldOrder,
  isLocalHeldId,
  overlayFrozenHeldCartLines,
  parkCartLocally,
  restoreLocalHeldOrder,
} from "@/lib/pos-local-held";
import {
  buildPaymentAdjustmentsFromCheckoutBody,
  computePreviousOrderEditPaymentDelta,
  computePreviousOrderEditSignedDelta,
  previousOrderAdjustmentsMatchDelta,
  resolvePreviousOrderEditPriorTotal,
} from "@/lib/pos-edit-payment-adjustment";

/** Rare overlays/modals — deferred so classic + modern cart paint first. Behavior unchanged. */
const PosEditPaymentAdjustmentDialog = dynamic(
  () => import("./pos-edit-payment-adjustment-dialog").then((m) => m.PosEditPaymentAdjustmentDialog),
  { ssr: false },
);
const PosHeldOrdersOverlay = dynamic(
  () => import("./pos-held-orders-overlay").then((m) => m.PosHeldOrdersOverlay),
  { ssr: false },
);
const PosPendingSyncOverlay = dynamic(
  () => import("./pos-pending-sync-overlay").then((m) => m.PosPendingSyncOverlay),
  { ssr: false },
);
const PosSaveOrderDialog = dynamic(
  () => import("./pos-save-order-dialog").then((m) => m.PosSaveOrderDialog),
  { ssr: false },
);
const PosLeaveGuardDialog = dynamic(
  () => import("./pos-leave-guard-dialog").then((m) => m.PosLeaveGuardDialog),
  { ssr: false },
);
const PosKraProductUploadDialog = dynamic(
  () =>
    import("@/components/pos/pos-kra-product-upload-dialog").then(
      (m) => m.PosKraProductUploadDialog,
    ),
  { ssr: false },
);
const CloseSessionModal = dynamic(
  () => import("@/components/pos/pos-session-modals").then((m) => m.CloseSessionModal),
  { ssr: false },
);
const XReportModal = dynamic(
  () => import("@/components/pos/pos-session-modals").then((m) => m.XReportModal),
  { ssr: false },
);
const ZReportModal = dynamic(
  () => import("@/components/pos/pos-session-modals").then((m) => m.ZReportModal),
  { ssr: false },
);
const FloatBreakdownModal = dynamic(
  () => import("@/components/pos/till-session-ui").then((m) => m.FloatBreakdownModal),
  { ssr: false },
);
const OpenSessionModal = dynamic(
  () => import("@/components/pos/till-session-ui").then((m) => m.OpenSessionModal),
  { ssr: false },
);
const RecordSessionExpenseModal = dynamic(
  () => import("@/components/pos/till-session-ui").then((m) => m.RecordSessionExpenseModal),
  { ssr: false },
);
const PosUserThemeDialog = dynamic(
  () => import("./pos-user-theme-dialog").then((m) => m.PosUserThemeDialog),
  { ssr: false },
);
const PosPriceCheckerModal = dynamic(
  () => import("./pos-utility-modals").then((m) => m.PosPriceCheckerModal),
  { ssr: false },
);
const PosPreviousOrderLoadingOverlay = dynamic(
  () => import("./pos-utility-modals").then((m) => m.PosPreviousOrderLoadingOverlay),
  { ssr: false },
);
const PosPrepareNextOrderOverlay = dynamic(
  () => import("./pos-utility-modals").then((m) => m.PosPrepareNextOrderOverlay),
  { ssr: false },
);
const PosTicketSyncConflictOverlay = dynamic(
  () => import("./pos-utility-modals").then((m) => m.PosTicketSyncConflictOverlay),
  { ssr: false },
);

const cartToolbarBtnClassName =
  "theme-secondary-btn inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold uppercase tracking-wide shadow-sm disabled:opacity-50";

const posHeaderBtnClassName = "pos-header-action-btn";

const fieldInput = INPUT_CLASS;

const compactAmountInput = `${COMPACT_INPUT_CLASS} w-[4.5rem] shrink-0 text-right text-xs`;

function PosLabel({ children }) {
  return (
    <span className="theme-accent-label mb-1 block text-xs font-bold uppercase tracking-wide">
      {children}
    </span>
  );
}

const EMPTY_LINE = {
  product_code: "",
  description: "",
  package: "",
  quantity: "1",
  discount: "0",
  unit_price: "",
  retail_measure_level: "full",
  retail_quantity_unit: null,
  service_laborer_id: "",
  service_casuals: [],
  service_components_used: null,
  service_expenses: [],
};

function serviceCasualLinePayload(source) {
  const rows = Array.isArray(source?.service_casuals) && source.service_casuals.length
    ? source.service_casuals
    : Array.isArray(source?.service_casual_assignments) && source.service_casual_assignments.length
      ? source.service_casual_assignments
      : [];
  if (!rows.length) return {};
  return {
    service_casuals: rows.map((row) => ({
      service_laborer_id: Number(row.service_laborer_id),
      ...(row.amount !== "" && row.amount != null ? { amount: Number(row.amount) } : {}),
    })),
  };
}

function isEmptyPosLineForm(lineForm) {
  if (!lineForm) return true;
  return (
    !lineForm.product_code &&
    !lineForm.description &&
    !lineForm.package &&
    String(lineForm.quantity ?? "1") === "1" &&
    String(lineForm.discount ?? "0") === "0" &&
    !lineForm.unit_price
  );
}

function productIsService(product) {
  return product?.is_service === true || product?.is_service === 1 || product?.is_service === "1";
}

function productUsesExpenses(product) {
  if (product?.uses_expenses == null) return productIsService(product);
  return product.uses_expenses === true || product.uses_expenses === 1 || product.uses_expenses === "1";
}

function serviceComponentRecipe(product) {
  return Array.isArray(product?.service_components)
    ? product.service_components.filter((component) => component?.product_code)
    : [];
}

function serviceUsageForForm(product, usage = null) {
  const recipe = serviceComponentRecipe(product);
  if (!recipe.length) return [];
  const usageByCode = new Map(
    (Array.isArray(usage) ? usage : recipe).map((component) => [
      String(component.product_code).toLowerCase(),
      component.quantity,
    ]),
  );
  return recipe.map((component) => {
    const code = String(component.product_code);
    const value = usageByCode.get(code.toLowerCase());
    return {
      product_code: code,
      quantity:
        value == null && !Array.isArray(usage)
          ? String(component.quantity ?? 0)
          : String(value ?? 0),
    };
  });
}

function serializeServiceUsage(product, usage) {
  if (!serviceComponentRecipe(product).length) return null;
  const usageByCode = new Map(
    (Array.isArray(usage) ? usage : []).map((component) => [
      String(component.product_code).toLowerCase(),
      component.quantity,
    ]),
  );
  return serviceComponentRecipe(product)
    .map((component) => {
      const code = String(component.product_code);
      const quantity = Number(usageByCode.get(code.toLowerCase()) ?? 0);
      return Number.isFinite(quantity) && quantity > 0
        ? { product_code: code, quantity }
        : null;
    })
    .filter(Boolean);
}

function serviceExpensesForForm(expenses) {
  return (Array.isArray(expenses) ? expenses : []).map((expense) => ({
    description: String(expense?.description ?? ""),
    amount: expense?.amount == null ? "" : String(expense.amount),
    quantity: expense?.quantity == null || expense?.quantity === "" ? "1" : String(expense.quantity),
    is_paid: expense?.is_paid !== false && expense?.is_paid !== 0 && expense?.is_paid !== "0",
    supplier_id: expense?.supplier_id == null ? "" : String(expense.supplier_id),
    taken_by_casuals: expense?.taken_by_casuals === true || expense?.taken_by_casuals === 1 || expense?.taken_by_casuals === "1",
    taken_by_name: String(expense?.taken_by_name ?? ""),
  }));
}

function serviceExpensesForSubmission(product, expenses) {
  if (!productIsService(product) || !productUsesExpenses(product)) {
    return { expenses: null, error: null };
  }
  const rows = Array.isArray(expenses) ? expenses : [];
  if (rows.length > 50) {
    return { expenses: null, error: "A service can have at most 50 expenses." };
  }
  const normalized = [];
  for (const row of rows) {
    const description = String(row?.description ?? "").trim();
    const amountText = String(row?.amount ?? "").trim();
    if (!description && !amountText) continue;
    const amount = Number(amountText);
    const quantity = Number(row?.quantity ?? 1);
    const isPaid = row?.is_paid !== false && row?.is_paid !== 0 && row?.is_paid !== "0";
    const supplierId = Number(row?.supplier_id || 0);
    const takenByCasuals = row?.taken_by_casuals === true || row?.taken_by_casuals === 1 || row?.taken_by_casuals === "1";
    const takenByName = String(row?.taken_by_name ?? "").trim();
    if (
      !description ||
      description.length > 200 ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 1_000_000_000 ||
      !Number.isFinite(quantity) ||
      quantity <= 0
    ) {
      return {
        expenses: null,
        error: "Each item needs a name, how many were taken, and a valid amount.",
      };
    }
    if (!isPaid && !(supplierId > 0)) {
      return {
        expenses: null,
        error: "Choose the supplier an unpaid item was taken from.",
      };
    }
    if (!takenByCasuals && !takenByName) {
      return {
        expenses: null,
        error: "Record who took each item, or mark it as taken by casuals.",
      };
    }
    normalized.push({
      description,
      amount,
      quantity,
      is_paid: isPaid,
      ...(supplierId > 0 ? { supplier_id: supplierId } : {}),
      taken_by_casuals: takenByCasuals,
      taken_by_name: takenByCasuals ? "Taken by casuals" : takenByName,
    });
  }
  return { expenses: normalized, error: null };
}

function scaleComputedPosPrice(computed, multiplier, cashRound = false) {
  const factor = Number(multiplier);
  if (!computed || !Number.isFinite(factor) || factor <= 0 || factor === 1) {
    return computed;
  }

  const gross = Number(computed.lineAmountBeforeDiscount ?? 0) * factor;
  const discount = Number(computed.discountApplied ?? 0);
  const net = Math.max(0, gross - discount);
  const lineAmount = cashRound
    ? roundLightStoresAmount(net)
    : Math.round(net * 100) / 100;
  const baseQty = Number(computed.baseQty ?? 0);

  return {
    ...computed,
    lineAmountBeforeDiscount: Math.round(gross * 100) / 100,
    lineAmount,
    displayUnitPrice:
      Math.round(Number(computed.displayUnitPrice ?? 0) * factor * 10000) / 10000,
    unitPricePerBase:
      baseQty > 0
        ? Math.round((net / baseQty) * 10000) / 10000
        : Math.round(Number(computed.unitPricePerBase ?? 0) * factor * 10000) /
          10000,
  };
}

function isLocalCartLineId(id) {
  const s = String(id ?? "");
  return s.startsWith("pending-") || s.startsWith("opt-");
}

/**
 * TemporaryCart PATCH/DELETE identity — prefer CLU- / numeric id over client_line_id.
 * cartLineRef() prefers client_line_id when update_code is blank, which made qty Enter
 * (e.g. 2 → 12.7) fail with "Could not sync the line change".
 */
function serverPersistedCartLineRef(line) {
  if (!line) return null;
  for (const candidate of [line.update_code, line.id]) {
    if (candidate == null || String(candidate).trim() === "") continue;
    if (isLocalCartLineId(candidate)) continue;
    const s = String(candidate);
    if (/^\d+$/.test(s) || /^CLU-/i.test(s)) return s;
  }
  return null;
}

/** True when the TemporaryCart already owns this line on the server (safe to PATCH/DELETE). */
function isServerPersistedCartLine(line) {
  return serverPersistedCartLineRef(line) != null;
}


/** Previous-order edits with real cashier changes (qty / swap / add / remove) — not F12-only touch. */
function editedOrderHasLocalDraftChanges(cart) {
  if (!cart?.held_order_num) return false;
  return Boolean(cart._editDraftDirty);
}

function previousOrderEditLineSignatureFromCart(cart) {
  const lines = Array.isArray(cart?.lines) ? cart.lines : [];
  return lines
    .map((line) => ({
      product_code: String(line?.product_code ?? ""),
      quantity: Number(line?.quantity ?? 0),
      unit_price: Math.round(Number(line?.unit_price ?? 0) * 100) / 100,
      discount_given: Math.round(Number(line?.discount_given ?? 0) * 100) / 100,
      on_wholesale_retail: Number(line?.on_wholesale_retail ?? 0),
    }))
    .filter((line) => line.product_code !== "" && line.quantity > 0)
    .sort((a, b) => {
      if (a.product_code !== b.product_code) return a.product_code.localeCompare(b.product_code);
      if (a.unit_price !== b.unit_price) return a.unit_price - b.unit_price;
      return a.quantity - b.quantity;
    });
}

function previousOrderEditLineSignatureFromSale(sourceSale) {
  const items = Array.isArray(sourceSale?.items) ? sourceSale.items : [];
  return items
    .map((item) => ({
      product_code: String(item?.product_code ?? ""),
      quantity: Number(item?.quantity ?? 0),
      unit_price: Math.round(Number(item?.selling_price ?? item?.unit_price ?? 0) * 100) / 100,
      discount_given: Math.round(Number(item?.discount_given ?? 0) * 100) / 100,
      on_wholesale_retail: Number(item?.on_wholesale_retail ?? 0),
    }))
    .filter((item) => item.product_code !== "" && item.quantity > 0)
    .sort((a, b) => {
      if (a.product_code !== b.product_code) return a.product_code.localeCompare(b.product_code);
      if (a.unit_price !== b.unit_price) return a.unit_price - b.unit_price;
      return a.quantity - b.quantity;
    });
}

/** Compact content fingerprint — detects cashier edits before `_editDraftDirty` is set. */
function previousOrderEditContentSignatureFromCart(cart) {
  return (Array.isArray(cart?.lines) ? cart.lines : [])
    .map(
      (line) =>
        `${String(line?.product_code ?? "")}|${Number(line?.quantity ?? 0)}|${Number(line?.on_wholesale_retail ?? 0)}|${Math.round(Number(line?.unit_price ?? 0) * 100)}`,
    )
    .filter((row) => !row.startsWith("|"))
    .sort()
    .join(";");
}

function cartHasStalePreviousOrderMarkers(cart, sourceSale) {
  if (!cart?.held_order_num) return false;
  if (!cart?.superseded_sale_id && !cart?.offline_client_sale_uuid) return false;
  if (editedOrderHasLocalDraftChanges(cart)) return false;
  if (!sourceSale?.id && !sourceSale?.items?.length) return false;
  const cartLines = previousOrderEditLineSignatureFromCart(cart);
  const saleLines = previousOrderEditLineSignatureFromSale(sourceSale);
  if (!cartLines.length || !saleLines.length) return false;
  return JSON.stringify(cartLines) !== JSON.stringify(saleLines);
}

/**
 * True when Alt+P / F10 must collect top-up or return method / queue sync.
 * F8 / double-click clear the workspace without this prompt.
 * Recovers when `_editDraftDirty` was lost but totals or lines still differ.
 */
function previousOrderEditNeedsPaymentBreakdown(cart, sourceSale, { cashRound = false } = {}) {
  if (!isPreviousOrderEditSession(cart)) return false;
  if (editedOrderHasLocalDraftChanges(cart)) return true;
  const delta = computePreviousOrderEditPaymentDelta(sourceSale, cart, { cashRound });
  if (delta.type && Number(delta.amount) > 0) return true;
  // Dirty flag lost (remount / race) but lines still differ from the original receipt.
  return cartHasStalePreviousOrderMarkers(cart, sourceSale);
}

function withEditDraftDirty(cart) {
  if (!cart?.held_order_num) return cart;
  return { ...cart, _editDraftDirty: true };
}

function stripPreviousOrderDraftMarkers(cart) {
  if (!cart) return cart;
  const { _editDraftDirty: _omitDirty, ...rest } = cart;
  return {
    ...rest,
    lines: (rest.lines ?? []).map((line) => {
      const { _draftEdit: _omitDraft, _optimistic: _omitOpt, ...lineRest } = line;
      return lineRest;
    }),
  };
}

/** Drop previous-order edit markers so F8 can stay on a blank new-order cart. */
function stripPreviousOrderEditSession(cart) {
  if (!cart) return cart;
  const {
    held_order_num: _held,
    superseded_sale_id: _superseded,
    server_sale_id: _serverSale,
    server_cart_id: _serverCart,
    _editDraftDirty: _dirty,
    previous_order_edit: _prevEdit,
    payment_adjustments: _adjustments,
    original_order_total: _originalTotal,
    ...rest
  } = cart;
  return rest;
}

/** New-order workspace: never keep leftover revise markers from the sticky TemporaryCart. */
function stripLeakedPreviousOrderEditForNewSale(cart) {
  if (!cart) return cart;
  return stripPreviousOrderEditSession(cart);
}

function stripOfflineSaleMarkers(cart) {
  if (!cart) return cart;
  const {
    offline: _offline,
    offline_client_sale_uuid: _uuid,
    offline_edit_snapshot: _snapshot,
    ...rest
  } = cart;
  return rest;
}

/** After queued offline edit checkout — keep receipt lines, drop edit identity. */
function detachCompletedOfflineEditCart(cart) {
  if (!cart?.offline_client_sale_uuid) return cart;
  const {
    offline: _offline,
    offline_client_sale_uuid: _uuid,
    offline_edit_snapshot: _snapshot,
    held_order_num: _held,
    superseded_sale_id: _superseded,
    ...rest
  } = cart;
  return { ...rest, offline: false };
}

function isFreshWorkspacePlaceholder(cart) {
  return String(cart?.id ?? "") === "pending-fresh";
}

/** True when the cashier is actively editing a queued offline sale or previous-order session.
 * A completed sale that failed sync must NOT count — that outbox stays in Pending sync only.
 */
function isActiveOfflineEditSession(cart) {
  if (!cart) return false;
  if (cart.held_order_num && cart.superseded_sale_id) return true;
  // Explicit reopen from Pending sync / offline edit overlay.
  if (cart.offline_client_sale_uuid && cart.offline_edit_snapshot) return true;
  // Mid-sale offline draft (not yet checked out to outbox).
  if (cart.offline && (cart.lines?.length ?? 0) > 0 && !cart.offline_client_sale_uuid) {
    return true;
  }
  return false;
}

/** Revising a booked/completed receipt — or a Cash Sales # still waiting in Pending sync. */
function isPreviousOrderEditSession(cart) {
  if (!cart?.held_order_num) return false;
  if (cart.superseded_sale_id) return true;
  // Queued offline sale reopened from Pending sync (no server sale id yet).
  return Boolean(cart.offline_client_sale_uuid);
}

/** Line edits stay local-only for previous-order revisions and offline carts — not restored held parks. */
function usesPosLocalDraftLineEdits(cart) {
  return Boolean(
    isPreviousOrderEditSession(cart) ||
      cart?.offline ||
      usesLocalPosCartWorkspace(cart) ||
      (cart?.id != null && !isServerPosCartId(cart.id)),
  );
}

/**
 * Open sale is continuing in IndexedDB (outage, reconnect mid-sale, or queued offline edit).
 * Line adds / removes / checkout must stay local — TemporaryCart "active" is not a real server id.
 */
function usesLocalPosCartWorkspace(cart) {
  return Boolean(cart?.offline || cart?.offline_client_sale_uuid);
}

/** Workspace still shows the sale that just completed (bootstrap did not clear held restore). */
function isStalePostCheckoutWorkspace(cart, completedSale) {
  if (!cart || !completedSale) return false;
  if (isFreshWorkspacePlaceholder(cart)) return false;
  if (!(cart.lines?.length > 0)) return false;
  const completedNums = new Set(
    [
      completedSale.order_num,
      completedSale.pos_order_num,
      completedSale.held_order_num,
    ]
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0),
  );
  if (completedNums.size === 0) return false;
  const cartNums = [
    cart.held_order_num,
    cart.pos_order_num,
    resolvePosBrowseNumber(cart),
  ]
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n > 0);
  return cartNums.some((n) => completedNums.has(n));
}

/** Ensure restored edit carts carry displayable lines (API cart or sale snapshot). */
function presentRestoredEditCart(restoredCart, sourceSale) {
  const cart = normalizeCartResponse(restoredCart) ?? restoredCart ?? {};
  const fromRestore =
    restoredCart?.restored_from_sale && typeof restoredCart.restored_from_sale === "object"
      ? restoredCart.restored_from_sale
      : null;
  const mergedSource = {
    ...(fromRestore ?? {}),
    ...(sourceSale ?? {}),
    // Prefer explicit snapshot fields; fill gaps from restore payload.
    id: sourceSale?.id ?? fromRestore?.id ?? null,
    customer_num: sourceSale?.customer_num ?? fromRestore?.customer_num ?? null,
    customer_name_override:
      sourceSale?.customer_name_override ?? fromRestore?.customer_name_override ?? null,
    customer_phone: sourceSale?.customer_phone ?? fromRestore?.customer_phone ?? null,
    customer_display_name:
      sourceSale?.customer_display_name ?? fromRestore?.customer_display_name ?? null,
    customer: sourceSale?.customer ?? fromRestore?.customer ?? null,
    pos_order_num: sourceSale?.pos_order_num ?? fromRestore?.pos_order_num ?? null,
    pos_order_date: sourceSale?.pos_order_date ?? fromRestore?.pos_order_date ?? null,
    payment_method_code:
      sourceSale?.payment_method_code ?? fromRestore?.payment_method_code ?? null,
    order_num: sourceSale?.order_num ?? fromRestore?.order_num ?? null,
  };

  const supersededSaleId =
    cart.superseded_sale_id ??
    mergedSource?.id ??
    sourceSale?.id ??
    sourceSale?.superseded_sale_id ??
    null;
  const base =
    supersededSaleId != null
      ? { ...cart, superseded_sale_id: Number(supersededSaleId) }
      : cart;

  const sourceCustomerNum =
    mergedSource?.customer_num ?? mergedSource?.customer?.customer_num ?? null;
  const sourceCustomerName =
    mergedSource?.customer_name_override ??
    mergedSource?.customer?.customer_name ??
    mergedSource?.customer_display_name ??
    null;
  const sourceCustomerPhone = mergedSource?.customer_phone ?? null;

  const withPosTicket = {
    ...base,
    ...(mergedSource?.pos_order_num != null
      ? { pos_order_num: Number(mergedSource.pos_order_num) }
      : {}),
    ...(mergedSource?.pos_order_date
      ? {
          pos_order_date: String(mergedSource.pos_order_date).slice(0, 10),
        }
      : {}),
    // TemporaryCart has no customer columns — keep the sale's buyer on the edit session
    // so local-first / outbox sync does not rewrite the order as Walk-in.
    ...(base.customer_num == null && sourceCustomerNum != null
      ? { customer_num: Number(sourceCustomerNum) }
      : {}),
    ...(!(String(base.customer_name_override ?? "").trim()) &&
    sourceCustomerName &&
    String(sourceCustomerName).trim()
      ? { customer_name_override: String(sourceCustomerName).trim() }
      : {}),
    ...(!String(base.customer_phone ?? "").trim() && String(sourceCustomerPhone ?? "").trim()
      ? { customer_phone: String(sourceCustomerPhone).trim() }
      : {}),
    // Keep original tender method across edit sync (outbox used to hardcode CASH).
    ...(!base.payment_method_code && mergedSource?.payment_method_code
      ? { payment_method_code: String(mergedSource.payment_method_code).toUpperCase() }
      : {}),
    // Lock prior bill total for top-up/return math (browse rows often omit order_total).
    // Prefer the sale total / tenders; if missing, use the cart line summary so an
    // untouched load never looks like a full-bill top-up.
    ...(Number(base.original_order_total) > 0.009
      ? {}
      : (() => {
          const fromPrior = resolvePreviousOrderEditPriorTotal(mergedSource, base);
          if (fromPrior > 0.009) {
            return { original_order_total: fromPrior };
          }
          const fromCart =
            Math.round(Number(summarizeLocalPosCart(base).amountDue ?? 0) * 100) / 100;
          return fromCart > 0.009 ? { original_order_total: fromCart } : {};
        })()),
    // Keep original tender mix for receipt rebuild (never use rebuilt outbox payload).
    ...(mergedSource?.id
      ? { offline_edit_snapshot: base.offline_edit_snapshot ?? mergedSource }
      : {}),
  };

  if ((withPosTicket.lines?.length ?? 0) > 0) {
    const { _editDraftDirty: _omit, ...rest } = withPosTicket;
    return rest;
  }

  const items = Array.isArray(sourceSale?.items) ? sourceSale.items : [];
  if (
    !items.length ||
    (withPosTicket.held_order_num == null && withPosTicket.superseded_sale_id == null)
  ) {
    return withPosTicket;
  }

  const lines = items.map((item, index) => {
    const unit =
      snapshotUomForPrint(item.unit) ??
      snapshotUomForPrint(item.product?.unit ?? item.product?.uom) ??
      null;
    const unitId =
      item.unit_id ?? item.product?.unit_id ?? unit?.id ?? null;
    return {
      id: item.id ?? item.line_id ?? `restore-${index}`,
      update_code: item.id ?? item.line_id ?? `restore-${index}`,
      product_code: item.product_code,
      product_name: item.product_name ?? item.description ?? item.product_code,
      quantity: Number(item.quantity ?? 0),
      unit_price: Number(item.selling_price ?? item.unit_price ?? 0),
      display_unit_price:
        item.display_unit_price != null ? Number(item.display_unit_price) : undefined,
      uom: item.uom ?? undefined,
      unit,
      unit_id: unitId,
      amount: Number(item.amount ?? 0),
      discount_given: Number(item.discount_given ?? 0),
      on_wholesale_retail: Number(item.on_wholesale_retail ?? 0),
      product_vat: item.product_vat != null ? Number(item.product_vat) : undefined,
      mixture_group_id: item.mixture_group_id ?? null,
      mixture_group_label: item.mixture_group_label ?? null,
      ...(unit || unitId != null
        ? {
            product: {
              product_code: item.product_code,
              product_name: item.product_name ?? item.product_code,
              unit,
              unit_id: unitId,
            },
          }
        : {}),
    };
  });

  return { ...withPosTicket, lines };
}

function resolveRestoredSourceSale(restoredRaw, saleSnapshot, saleId) {
  const fromRestore =
    restoredRaw?.restored_from_sale && typeof restoredRaw.restored_from_sale === "object"
      ? restoredRaw.restored_from_sale
      : null;
  if (saleSnapshot?.id) {
    // Browse snapshots are thin — prefer restore/API tenders & totals over missing zeros.
    const preferNum = (a, b) => {
      const av = Number(a);
      const bv = Number(b);
      if (Number.isFinite(av) && av > 0) return av;
      if (Number.isFinite(bv) && bv > 0) return bv;
      return a ?? b ?? null;
    };
    return {
      ...saleSnapshot,
      ...fromRestore,
      id: saleSnapshot.id ?? fromRestore?.id ?? saleId,
      order_num: saleSnapshot.order_num ?? fromRestore?.order_num ?? null,
      order_total: preferNum(fromRestore?.order_total, saleSnapshot.order_total),
      amount_paid: preferNum(fromRestore?.amount_paid, saleSnapshot.amount_paid),
      cash: preferNum(fromRestore?.cash, saleSnapshot.cash) ?? fromRestore?.cash ?? saleSnapshot.cash,
      mpesa_amount:
        preferNum(fromRestore?.mpesa_amount, saleSnapshot.mpesa_amount) ??
        fromRestore?.mpesa_amount ??
        saleSnapshot.mpesa_amount,
      equity_amount:
        preferNum(fromRestore?.equity_amount, saleSnapshot.equity_amount) ??
        fromRestore?.equity_amount ??
        saleSnapshot.equity_amount,
      kcb_amount:
        preferNum(fromRestore?.kcb_amount, saleSnapshot.kcb_amount) ??
        fromRestore?.kcb_amount ??
        saleSnapshot.kcb_amount,
      payments: Array.isArray(fromRestore?.payments) && fromRestore.payments.length
        ? fromRestore.payments
        : saleSnapshot.payments,
      customer_num: saleSnapshot.customer_num ?? fromRestore?.customer_num ?? null,
      customer_name_override:
        saleSnapshot.customer_name_override ?? fromRestore?.customer_name_override ?? null,
      customer_phone: saleSnapshot.customer_phone ?? fromRestore?.customer_phone ?? null,
      customer_display_name:
        saleSnapshot.customer_display_name ?? fromRestore?.customer_display_name ?? null,
      pos_order_num: saleSnapshot.pos_order_num ?? fromRestore?.pos_order_num ?? null,
      pos_order_date: saleSnapshot.pos_order_date ?? fromRestore?.pos_order_date ?? null,
      payment_method_code:
        fromRestore?.payment_method_code ?? saleSnapshot.payment_method_code ?? null,
    };
  }
  if (fromRestore?.id) return fromRestore;
  return { id: saleId, order_num: restoredRaw?.held_order_num ?? null };
}

/** Paint sale lines immediately while restore-to-cart finishes in the background. */
function buildOptimisticPreviousOrderCart(saleId, sourceSale, existingCart) {
  const items = Array.isArray(sourceSale?.items) ? sourceSale.items : [];
  if (!items.length) return null;

  const skeleton = {
    id: existingCart?.id ?? `optimistic-${saleId}`,
    channel: existingCart?.channel ?? "pos",
    order_source: existingCart?.order_source ?? "pos",
    branch_id: existingCart?.branch_id ?? sourceSale?.branch_id ?? null,
    held_order_num: sourceSale?.order_num ?? null,
    superseded_sale_id: Number(saleId),
    pos_order_num: sourceSale?.pos_order_num ?? null,
    pos_order_date: sourceSale?.pos_order_date ?? null,
    customer_num: sourceSale?.customer_num ?? sourceSale?.customer?.customer_num ?? null,
    customer_name_override:
      sourceSale?.customer_name_override ?? sourceSale?.customer_display_name ?? null,
    customer_phone: sourceSale?.customer_phone ?? null,
    order_discount: Number(sourceSale?.order_discount ?? 0),
    lines: [],
    _optimistic_restore: true,
  };

  return presentRestoredEditCart(skeleton, sourceSale);
}

function sameLineId(a, b) {
  if (a == null || b == null) return false;
  return String(a) === String(b);
}

function posProductDisplayName(record) {
  if (!record) return "item";
  return record.product_name ?? record.description ?? record.product_code ?? "item";
}

/** Compact qty+unit for toasts, e.g. "5kg" or "2 Bags(50)". */
function formatPosEntryQtyLabel(qty, unit) {
  const q = String(qty ?? "").trim();
  if (!q) return "";
  const u = String(unit ?? "").trim();
  if (!u) return q;
  return /\s/.test(u) ? `${q} ${u}` : `${q}${u}`;
}

function formatQuantityUpdatedSuccess(fromLabel, toLabel) {
  if (fromLabel && toLabel) {
    return `Quantity updated from ${fromLabel} to ${toLabel}`;
  }
  return "Quantity updated successfully";
}

function formatItemChangedSuccess(fromName, toName) {
  if (fromName && toName) {
    return `Item changed successfully, ${fromName} with ${toName}`;
  }
  return "Item changed successfully";
}

const POS_CART_REQUEST = { loading: false, reportIssues: false };
/** Slightly above server KRA soft-skip budget (~22s) so the UI never hangs forever. */
const POS_CHECKOUT_TIMEOUT_MS = 35_000;
/** Wait after the last previous-order edit before uploading (batch qty/line changes). */
const PREVIOUS_ORDER_EDIT_SYNC_DEBOUNCE_MS = 30_000;

function presentLocalOfflineCart(local) {
  if (!local) return null;
  return {
    ...local,
    id: local.id || "active",
    offline: true,
    channel: "pos",
    held_order_num: local.held_order_num ?? null,
    superseded_sale_id: local.superseded_sale_id ?? null,
    offline_client_sale_uuid: local.offline_client_sale_uuid ?? null,
    offline_edit_snapshot: local.offline_edit_snapshot ?? null,
    lines: (local.lines ?? []).map((line) => {
      const qty = Number(line.quantity ?? 0);
      const price = Number(line.unit_price ?? 0);
      const storedAmount = Number(line.amount);
      const amount =
        Number.isFinite(storedAmount) && storedAmount > 0
          ? Math.round(storedAmount * 100) / 100
          : Math.round(qty * price * 100) / 100;
      return {
        ...line,
        id: line.client_line_id,
        update_code: line.client_line_id,
        amount,
      };
    }),
  };
}

/** True when a TemporaryCart line save failed because the link dropped. */
function isPosNetworkDropError(error) {
  if (!error) return false;
  if (error instanceof TypeError && /fetch|network|failed/i.test(String(error.message ?? ""))) {
    return true;
  }
  if (error instanceof ApiError) {
    const status = Number(error.status ?? 0);
    if (!status || status === 408 || status === 502 || status === 503 || status === 504) {
      return true;
    }
    const msg = String(error.message ?? "");
    if (/network|offline|failed to fetch|timeout|temporar/i.test(msg)) return true;
  }
  return false;
}

function isOfflinePendingSaleId(saleId) {
  return String(saleId ?? "").startsWith("offline:");
}

/** Newest POS ticket # first — used for classic ← / → sequential browse. */
function posBrowseSortKey(row) {
  return Number(resolvePosSessionTicketNumber(row) ?? 0);
}

function sortPosOrdersByNumberDesc(orders) {
  return [...(orders ?? [])].sort((a, b) => posBrowseSortKey(b) - posBrowseSortKey(a));
}

/** Immediate older completed order (next lower POS ticket #). */
function findOlderPosOrder(orders, currentBrowseNum) {
  const current = Number(currentBrowseNum);
  if (!Number.isFinite(current)) return null;
  return (
    sortPosOrdersByNumberDesc(orders).find((row) => posBrowseSortKey(row) < current) ?? null
  );
}

/** Immediate newer completed order (next higher POS ticket #). */
function findNewerPosOrder(orders, currentBrowseNum) {
  const current = Number(currentBrowseNum);
  if (!Number.isFinite(current)) return null;
  const ascending = [...(orders ?? [])].sort(
    (a, b) => posBrowseSortKey(a) - posBrowseSortKey(b),
  );
  return ascending.find((row) => posBrowseSortKey(row) > current) ?? null;
}

function sessionOrderMatchesBrowseNum(row, trimmed) {
  const ticket = resolvePosSessionTicketNumber(row);
  if (ticket != null && String(ticket) === String(trimmed)) return true;
  const browse = resolvePosBrowseNumber(row);
  if (browse != null && String(browse) === String(trimmed)) return true;
  return false;
}

function fetchPosSaleForEditRequest(saleId) {
  return apiRequest(`/sales/${saleId}`, {
    searchParams: { with_items: 1 },
    loading: false,
    reportIssues: false,
  });
}

function previousOrderLoadErrorMessage(error) {
  if (error instanceof ApiError && error.message) {
    return dedupeErrorMessage(error.message);
  }
  if (error instanceof Error && error.message && error.name !== "AbortError") {
    return dedupeErrorMessage(error.message);
  }
  return "Could not load order for editing";
}

/** Digits / S0168-style tokens → order # lookup; otherwise treat as customer name search. */
function looksLikePosOrderNumberLookup(value) {
  const compact = String(value ?? "").trim().replace(/[\s#\-]+/g, "");
  if (!compact) return false;
  if (/^\d+$/.test(compact)) return true;
  return /^S0*\d+$/i.test(compact);
}

function formatPosOrderNameWhen(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-KE", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function mapPosOrderNameResult(row) {
  // Always show Cash Sales # (pos_order_num) — never org S# / order_num.
  const ticket = resolvePosSessionTicketNumber(row);
  return {
    ...row,
    ticket_label: ticket != null ? String(ticket) : "—",
    customer_label: saleCustomerLabel(row),
    amount_label: formatSaleKes(row.order_total ?? row.amount_paid),
    when_label: formatPosOrderNameWhen(row.completed_at ?? row.created_at),
  };
}

function mergeFreshWorkspaceCart(next, preservedPosNum) {
  if (!next) return next;
  // Prefer the on-device reserved Cash Sales # (starts at 1 after reserve).
  // Server peek is watermark+1 and must not jump the UI past unused reserved tickets.
  const preserved =
    preservedPosNum != null && Number(preservedPosNum) > 0 ? Number(preservedPosNum) : null;
  if (preserved == null) return next;
  if (Number(next.next_pos_order_num) === preserved) return next;
  return {
    ...next,
    next_pos_order_num: preserved,
    next_pos_order_date: next.next_pos_order_date ?? todayPosOrderDate(),
  };
}

/** Sync next Cash Sales # — raises with local/outbox hints so pending uploads never rewind the till. */
function resolveImmediateNextPosTicket(
  activeCart,
  sessionOrders,
  pendingSale,
  { localNextHint = null, editOrderNoHint = null, floatSessionId: sessionId = null } = {},
) {
  const sessionNext = resolveFreshWorkspacePosNum(
    activeCart,
    sessionOrders,
    pendingSale,
    null,
    sessionId,
  );
  const pendingTicket = pendingSale
    ? Number(resolvePosSessionTicketNumber(pendingSale) ?? 0)
    : 0;
  const candidates = [
    sessionNext,
    localNextHint,
    editOrderNoHint,
    resolvePosNextBrowseNumber(activeCart),
    pendingTicket > 0 ? pendingTicket + 1 : null,
  ]
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!candidates.length) return sessionNext ?? 1;
  return Math.max(...candidates);
}

/** Prefer local Cash Sales seq (source of truth) over session browse / server peek. */
async function resolveNextPosTicketForWorkspace(
  activeCart,
  sessionOrders,
  pendingSale = null,
  { skipServerReseed = false, floatSessionId = null } = {},
) {
  // Server may raise the floor (cancelled tickets). It must not rewind local issues.
  // Pass floatSessionId so a new till session after Z starts at receipt 1.
  if (skipServerReseed) {
    void ensurePosOfflineOrderNumbers({ force: false, floatSessionId }).catch(() => {});
  } else {
    try {
      await ensurePosOfflineOrderNumbers({ force: false, floatSessionId });
    } catch {
      /* offline — use local seq / session */
    }
  }

  // Outbox = real on-device issues. Meta alone can be a phantom server watermark (#1
  // "issued" with no sale) that must not skip unused Cash Sales #1.
  const outboxMax = await peekOutboxPosTicketMax(null, floatSessionId).catch(() => null);
  const issuedPosMax = await peekIssuedPosTicketMax(null, floatSessionId).catch(() => null);
  const sessionNext = resolveFreshWorkspacePosNum(
    activeCart,
    sessionOrders,
    pendingSale,
    outboxMax,
    floatSessionId,
  );
  const emptyFresh =
    !(activeCart?.lines?.length > 0) &&
    !(activeCart?.held_order_num && activeCart?.superseded_sale_id) &&
    !activeCart?.offline_client_sale_uuid;
  const alreadyShowing = resolvePosNextBrowseNumber(activeCart);

  const localNext = await peekLocalPosTicketNext(null, floatSessionId).catch(() => null);
  // Floor from real issues only (outbox / session). Do not use meta-only phantoms.
  const localFloorNext =
    outboxMax != null && Number(outboxMax) > 0
      ? Number(outboxMax) + 1
      : sessionNext != null && Number(sessionNext) > 1
        ? localNext
        : null;

  // Fresh blank till with no session receipts and no pending outbox: Cash Sales #1.
  // Heal poisoned meta so offline allocate also starts at #1 (not #2).
  if (emptyFresh && Number(sessionNext) === 1 && !(outboxMax > 0)) {
    if (localNext != null && Number(localNext) > 1) {
      void seedLocalPosTicketSeq(0, null, floatSessionId, { force: true }).catch(() => {});
    }
    return 1;
  }

  if (
    emptyFresh &&
    alreadyShowing != null &&
    localFloorNext != null &&
    Number(alreadyShowing) === Number(localFloorNext)
  ) {
    return Number(alreadyShowing);
  }

  if (
    emptyFresh &&
    alreadyShowing != null &&
    sessionNext != null &&
    Number(alreadyShowing) === Number(sessionNext) &&
    (localFloorNext == null || Number(alreadyShowing) >= Number(localFloorNext))
  ) {
    return Number(alreadyShowing);
  }

  // Systematic next-ticket order (must stay consecutive — no jumping):
  // Prefer session-derived next; raise with outbox / local floor when tickets exist.
  if (sessionNext != null && Number(sessionNext) > 1) {
    const raised = [sessionNext, localFloorNext, localNext, issuedPosMax != null ? Number(issuedPosMax) + 1 : null]
      .filter((n) => n != null && Number(n) > 0)
      .map((n) => Number(n));
    return raised.length ? Math.max(...raised) : Number(sessionNext);
  }
  if (outboxMax != null && Number(outboxMax) > 0) {
    return Number(outboxMax) + 1;
  }
  return 1;
}

function offlinePrintOptions(sale, base = {}) {
  const offline =
    Boolean(sale?.offline_pending_sync) || isOfflinePendingSaleId(sale?.id);
  if (!offline) return base;
  return {
    ...base,
    skipSaleRefresh: true,
    skipSettingsRefresh: true,
    skipOrganizationRefresh: true,
    skipLogoFetch: true,
    skipNetworkLookups: true,
  };
}

/** POS ticket # from active cart (and previous-order source sale when editing). */
function posCheckoutCartFields(activeCart, sourceSale = null, extras = {}) {
  const ticket = resolvePosTicketForCheckout(activeCart, {
    editOrderNo: extras.editOrderNo ?? "",
    sourceSale,
    pendingSlot: extras.pendingSlot ?? null,
  });
  const merged = {
    ...activeCart,
    pos_order_num:
      ticket.pos_order_num ??
      activeCart?.pos_order_num ??
      sourceSale?.pos_order_num ??
      null,
    pos_order_date:
      ticket.pos_order_date ??
      activeCart?.pos_order_date ??
      sourceSale?.pos_order_date ??
      null,
    next_pos_order_num:
      activeCart?.next_pos_order_num ?? ticket.pos_order_num ?? null,
    next_pos_order_date:
      activeCart?.next_pos_order_date ?? ticket.pos_order_date ?? null,
  };
  return {
    ...posTicketFieldsFromCart(merged),
    next_pos_order_num: merged.next_pos_order_num,
    next_pos_order_date: merged.next_pos_order_date,
    pos_order_num: merged.pos_order_num,
    pos_order_date: merged.pos_order_date,
  };
}

function mergeSaleWithCheckoutPosTicket(sale, cartSource, checkoutCartFields) {
  return withPosReceiptTicket(sale, {
    ...(cartSource ?? {}),
    ...checkoutCartFields,
    channel: cartSource?.channel ?? sale?.channel ?? "pos",
    order_source: cartSource?.order_source ?? sale?.order_source ?? "pos",
  });
}

function previousOrderEditWorkspaceHint({ kraFiscalize = false, offline = false } = {}) {
  if (offline) {
    return "Alt+P reprint; F10 to complete (even if unchanged).";
  }
  if (kraFiscalize) {
    return "Edits sync in the background (KRA credit note when online). Alt+P reprints without waiting for the fiscal QR — or leave with F8 / next order; updates still sync.";
  }
  return "Edits apply instantly — online sync runs 30 seconds after you stop changing lines. Alt+P to reprint, or F8 / next order — updates still sync.";
}

/** Standalone toast / banner copy for previous-order edit modes. */
function previousOrderEditModeMessages(orderNum, { kraFiscalize = false, offline = false } = {}) {
  // orderNum must be Cash Sales # / pos_order_num — never org S# / order_num.
  const label =
    orderNum != null && orderNum !== "" && String(orderNum) !== "—"
      ? `Cash Sales #${orderNum}`
      : "this order";
  if (offline) {
    return {
      loaded: `${label} loaded. Alt+P reprint; F10 to complete.`,
      f10: "F10 completes this offline order.",
      synced: null,
      leaveConfirm:
        "Clear this order and start a new one? Unsaved offline changes may be lost.",
    };
  }
  if (kraFiscalize) {
    return {
      loaded: `${label} loaded. Edit lines — sync and KRA run in the background. Finish with Alt+P or F10: payment methods → reprint → new order.`,
      f10: "Enter payment methods for the top-up/return, then the revised receipt prints and a new order opens. KRA syncs in the background.",
      synced: `${label} saved. Print again with Alt+P if needed.`,
      leaveConfirm:
        "Start a new order? Edits keep syncing in the background (including KRA). You do not need Alt+P first.",
    };
  }
  return {
    loaded: `${label} loaded. Each change applies instantly. Finish with Alt+P or F10: payment methods → reprint → new order.`,
    f10: "Enter payment methods for any top-up/return, then the revised receipt prints and focus moves to a new order.",
    synced: `${label} saved on server. Print the revised receipt (Alt+P or Reprint).`,
    leaveConfirm:
      "Start a new order? Edits stay queued and sync in the background — Alt+P is not required.",
  };
}

/** Prefer the revised cart while editing; never fall back to the pre-edit source sale. */
function resolvePosReprintSale({
  isCartEditSession,
  editSourceSale,
  completedSale,
  sessionPosOrders,
  lastReceiptFallback,
  editCartSnapshot = null,
}) {
  if (isCartEditSession && editCartSnapshot?.items?.length) return editCartSnapshot;
  // editSourceSale still has the original lines — printing it after a swap/qty change
  // is exactly the "screen shows new, receipt shows old" bug. Prefer nothing over that.
  if (isCartEditSession) return editCartSnapshot?.items?.length ? editCartSnapshot : null;
  if (completedSale?.id) return completedSale;
  if (sessionPosOrders?.[0]?.id) return sessionPosOrders[0];
  if (lastReceiptFallback?.id) return lastReceiptFallback;
  return null;
}

function saleHasPrintableItems(sale) {
  return (
    Array.isArray(sale?.items) &&
    sale.items.length > 0 &&
    !sale.items.some(
      (line) => line?.product_code && !saleLineProductName(line) && !line?.name,
    )
  );
}

/** Fast POS reprint skips optional detail lookups; receipt settings and organization branding refresh. */
function fastPosPrintOptions(sale, base = {}) {
  const offline = offlinePrintOptions(sale, base);
  if (offline !== base) return offline;
  // Session / last-receipt stubs only have id + ticket # — must fetch the full sale.
  const hasItems = saleHasPrintableItems(sale);
  return {
    ...base,
    skipSaleRefresh: hasItems,
    skipSettingsRefresh: true,
    skipOrganizationRefresh: Boolean(
      base.organization?.name || base.organizationName || base.capabilities?.profile_label,
    ),
    // Only skip WAN when the sale already has printable lines in memory.
    skipNetworkLookups: hasItems,
    skipLogoFetch: true,
    // Just-completed checkout — don't block thermal print on stock-gate races.
    skipStockPrintGate: true,
    // Checkout may still be waiting on eTIMS QR; list reprints opt out explicitly.
    kraWaitForDevice: base.kraWaitForDevice ?? base.allowKraNetwork !== false,
  };
}

function withPosCheckoutTimeout(promise, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      window.setTimeout(() => reject(new Error(message)), POS_CHECKOUT_TIMEOUT_MS);
    }),
  ]);
}

function checkoutApiRequest(path, body) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer =
    controller && typeof window !== "undefined"
      ? window.setTimeout(() => {
          try {
            controller.abort();
          } catch {
            /* ignore */
          }
        }, POS_CHECKOUT_TIMEOUT_MS)
      : null;
  const request = apiRequest(path, {
    method: "POST",
    body,
    signal: controller?.signal,
    loading: false,
    reportIssues: false,
  });
  return withPosCheckoutTimeout(
    request.finally(() => {
      if (timer) window.clearTimeout(timer);
    }),
    "Checkout took too long. If the sale was saved, reopen it from Cash Sales / Held orders.",
  );
}

function sellableSearchResults(products) {
  return (products ?? []).filter(isSellableCatalogProduct);
}

function posSearchAvailableQty(product, sellFromShop, posSalesConfig, sellWholesale) {
  const mode = productCartStockDisplayMode(product, posSalesConfig, sellWholesale);
  const shop = productStockAtLocation(product, "shop");
  const store = productStockAtLocation(product, "store");
  if (mode === "shop") return shop;
  if (mode === "store") return store;
  return sellFromShop ? shop : store;
}

export function PosScreen({ standalone = false }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { user, capabilities, organization, organizationLicense, hasPermission, isOrgAdmin, logout, refreshCapabilities } = useAuth();
  const serviceSalesEnabled = isServiceSalesEnabled(capabilities);
  const isConfiguredService = (product) => serviceSalesEnabled && productIsService(product);
  const vatEnabled = isVatEnabled(capabilities?.module_settings);
  useEffect(() => {
    configureSalesVat({ enabled: vatEnabled });
  }, [vatEnabled]);
  const serializedInventoryEnabled = Boolean(
    capabilities?.module_settings?.sales?.serialized_inventory_enabled,
  );
  const styleSizeCatalogue = isStyleSizeCatalogue(capabilities, organization);
  const [styleSizePicker, setStyleSizePicker] = useState(null);
  const {
    branches: branchScopeBranches,
    showBranchFilter,
    effectiveBranchId,
    globalBranchId,
    branchLoadError,
  } = useBranchScope();
  const [selectedOrderBranchId, setSelectedOrderBranchId] = useState("");
  const canPay = Boolean(isOrgAdmin?.());
  const licenseMode = licenseAccessMode(organizationLicense);
  const yearly = isYearlyLicence(organizationLicense);
  const expired = licenseMode === "expired";
  const trial = licenseMode === "trial";
  const renew = !expired && yearlyRenewalOpen(organizationLicense);
  const onPackageOne = usesPackageOne(organizationLicense);
  const classicLayout = standalone && isClassicExternalPosLayout(capabilities);
  const orgPosThemeTemplate = useMemo(
    () => resolveExternalPosThemeTemplate(capabilities),
    [
      capabilities?.module_settings?.sales?.external_pos_theme_template,
      capabilities?.module_settings?.sales?.classic_pos_theme_template,
    ],
  );
  const orgPosThemeColorsKey = JSON.stringify({
    external: capabilities?.module_settings?.sales?.external_pos_theme_colors ?? null,
    legacy: capabilities?.module_settings?.sales?.classic_pos_theme_colors ?? {},
  });
  const orgPosThemeColors = useMemo(
    () => resolveExternalPosThemeColors(capabilities),
    [orgPosThemeColorsKey],
  );
  const { preference: posUserThemePreference, savePreference: savePosUserThemePreference } =
    usePosUserThemePreference(user?.id, organization?.id ?? user?.organization_id);
  const posThemeTemplate = useMemo(
    () => resolveEffectivePosThemeTemplate(orgPosThemeTemplate, posUserThemePreference),
    [orgPosThemeTemplate, posUserThemePreference],
  );
  const posThemeColors = useMemo(
    () => resolveEffectivePosThemeColors(orgPosThemeColors, posUserThemePreference),
    [orgPosThemeColors, posUserThemePreference],
  );
  const erpThemeTemplate = useMemo(
    () => resolveErpThemeTemplate(capabilities),
    [
      capabilities?.module_settings?.sales?.erp_theme_template,
      capabilities?.module_settings?.sales?.classic_pos_theme_template,
    ],
  );
  const erpThemeColorsKey = JSON.stringify({
    erp: capabilities?.module_settings?.sales?.erp_theme_colors ?? null,
    legacy: capabilities?.module_settings?.sales?.classic_pos_theme_colors ?? {},
  });
  const erpThemeColors = useMemo(
    () => resolveErpThemeColors(capabilities),
    [erpThemeColorsKey],
  );
  const posThemeVars = useMemo(
    () =>
      classicLayout
        ? classicPosThemeCssVars(posThemeTemplate, posThemeColors)
        : standalone
          ? classicPosThemeBridgeVars(posThemeTemplate, posThemeColors)
          : null,
    [classicLayout, standalone, posThemeTemplate, posThemeColors],
  );
  const classicThemeBridgeVars = useMemo(
    () =>
      classicLayout
        ? classicPosThemeBridgeVars(posThemeTemplate, posThemeColors)
        : null,
    [classicLayout, posThemeTemplate, posThemeColors],
  );
  const {
    activeSession,
    tillId,
    floatSessionId,
    openSession,
    addFloat,
    recordCashMovement,
    recordSessionExpense,
    suspendSession,
    resumeSession,
    closeSession,
    sessionReport,
    refreshReport,
    suspendedSession,
    busy: sessionBusy,
    error: sessionError,
    setError: setSessionError,
    loading: sessionLoading,
    hasPosTill,
  } = usePosSession();
  const {
    offlineMode,
    networkStatus,
    canFlushOutbox,
    pendingSync,
    orderNumbersLeft: _orderNumbersLeft,
    nextPosOrderNum: offlineNextPosOrderNum,
    syncing: offlineSyncing,
    lastSyncMessage,
    syncProgress,
    failedSyncOrders,
    offlineSellingSinceMs,
    searchOffline,
    refreshCounts: refreshOfflineCounts,
    applyPendingOutboxCount,
    flushOutboxNow,
    flushOutboxAfterSale,
    syncOfflineOrders,
    syncSingleOfflineOrder,
  } = usePosOfflineSupport({
    enabled: true,
    catalogOnly: !standalone,
    floatSessionId,
    organizationId: organization?.id ?? user?.organization_id,
    userId: user?.id,
  });

  /** Push queued outbox sales to the server (await when caller must block).
   * `posTicketNum` is Cash Sales # / pos_order_num only — never org order_num. */
  async function pushOutboxAfterSale(posTicketNum, { syncingLabel = "syncing", background = false } = {}) {
    if (!standalone) return true;
    const ticketLabel =
      posTicketNum != null && posTicketNum !== "" && String(posTicketNum) !== "—"
        ? `Cash Sales #${posTicketNum}`
        : null;

    const run = async () => {
      if (!background) {
        setStatusMessage(
          ticketLabel
            ? `${ticketLabel} saved — pushing to server…`
            : "Pushing sale to server…",
        );
      }
      const { ok, results, pending } = await flushOutboxAfterSale();
      await refreshOfflineCounts();
      // Keep Previous Orders on the server sale id — outbox is marked synced, not deleted.
      for (const row of results ?? []) {
        if (row?.ok && row?.sale && typeof row.sale === "object") {
          rememberCompletedPosOrder(row.sale);
          markSaleForReprint(row.sale);
        }
      }
      if ((results ?? []).some((row) => row?.ok && row?.sale?.id)) {
        void loadCompletedPosOrders();
      }
      if (ok) {
        if (ticketLabel && !background) {
          setStatusMessage(`${ticketLabel} completed and synced.`);
        }
        return true;
      }
      // Deferred till-busy edits are not sync failures for the sale that just completed.
      const failed = (results ?? []).filter((row) => !row.ok && !row.deferred);
      if (!failed.length) {
        if (ticketLabel && !background) {
          setStatusMessage(
            `${ticketLabel} completed — previous-order sync waiting until the till is free.`,
          );
        }
        return true;
      }
      const detail =
        failed[0]?.error ??
        (pending > 0 ? `${pending} sale(s) still waiting to sync` : "Could not reach the server");
      notifyError(
        ticketLabel
          ? `${ticketLabel} saved locally — sync failed: ${detail}`
          : `Sale saved locally — sync failed: ${detail}`,
      );
      setStatusMessage(
        ticketLabel
          ? `${ticketLabel} saved locally — ${syncingLabel}.`
          : `Sale saved locally — ${syncingLabel}.`,
      );
      return false;
    };

    if (background) {
      void run();
      return true;
    }
    return run();
  }

  /** Fire-and-forget outbox sync after checkout — receipt prints without waiting.
   * While offline/slow, only queue the sale; reconnect flushes 1, 2, 3… when online.
   * `posTicketNum` is Cash Sales # / pos_order_num only — never org order_num. */
  function queueOutboxAfterSale(posTicketNum) {
    // Always bump the pending badge first so a reconnect sale joins the queue
    // in the UI immediately. Flush in the background when the API is reachable.
    void (async () => {
      applyPendingOutboxCount(Math.max(0, Number(pendingSync ?? 0)) + 1);
      await refreshOfflineCounts();
      let pending = 0;
      try {
        pending = await getPosOfflinePendingCount();
      } catch {
        pending = Number(pendingSync ?? 0);
      }
      const waiting =
        pending > 0
          ? `${pending} order${pending === 1 ? "" : "s"} waiting to sync`
          : "will sync when online";
      const ticketLabel =
        posTicketNum != null && posTicketNum !== "" && String(posTicketNum) !== "—"
          ? `Cash Sales #${posTicketNum}`
          : null;
      if (offlineMode || !canFlushOutbox) {
        setStatusMessage(
          ticketLabel
            ? `${ticketLabel} saved — ${waiting}.`
            : `Sale saved — ${waiting}.`,
        );
        return;
      }
      void pushOutboxAfterSale(posTicketNum, { background: true });
    })();
  }

  const handlePendingSyncCountChange = useCallback(
    (count) => {
      applyPendingOutboxCount(count);
    },
    [applyPendingOutboxCount],
  );

  /** External POS: transient snackbar only — no header notification bell. */
  function posSnackbar(message, { error = false } = {}) {
    if (!standalone || !message) return;
    if (error) notifyError(message);
    else notifySuccess(message);
  }

  /** Live price update toast (classic + modern External POS). */
  function posPriceUpdateToast(message) {
    if (!standalone || !message) return;
    notifyPriceUpdate(message);
  }

  const classicCurrencySettings = useMemo(
    () => mergeGeneralSettings(capabilities?.module_settings),
    [capabilities?.module_settings],
  );
  const {
    runBlockingTask,
    overlayNode: checkoutWaitOverlay,
    busy: cartLineSaveWaitBusy,
  } = useBlockingWait(
    "Completing sale…",
  );
  const organizationId = user?.organization_id ?? capabilities?.organization_id;
  const orderBranchId = showBranchFilter
    ? selectedOrderBranchId
    : effectiveBranchId;
  const orderBranchIdValue = orderBranchId ? Number(orderBranchId) : null;

  useEffect(() => {
    setSelectedOrderBranchId("");
  }, [organizationId]);

  const productBranchParams = useMemo(
    () => (orderBranchIdValue ? { branch_id: orderBranchIdValue } : {}),
    [orderBranchIdValue],
  );
  const posSalesConfig = useMemo(
    () =>
      getPosSalesConfig(capabilities?.module_settings, {
        allowNegativeStock: capabilities?.allow_negative_stock,
        capabilities,
        standalone,
        canAutoApprove: canGiveDiscountDirectly({ hasPermission }),
      }),
    [capabilities?.module_settings, capabilities?.allow_negative_stock, capabilities, standalone, hasPermission, user],
  );
  const allowDiscounts = posSalesConfig.allowDiscounts;
  const allowEditLineDiscount = posSalesConfig.allowEditLineDiscount;
  const retailPackageSellingEnabled = posSalesConfig.enableRetailPackageSelling;
  const showCartLineType = posSalesConfig.enableRetailPricing;
  const salesRepStockEnabled = Boolean(
    capabilities?.module_settings?.sales?.sales_rep_stock_enabled,
  );
  const salesRepStockIsOrgAdmin = Boolean(isOrgAdmin?.() || user?.is_super_admin);
  const productMixturesEnabled = Boolean(
    capabilities?.module_settings?.sales?.enable_product_mixtures,
  );
  const enableOrderDiscount = posSalesConfig.enableOrderDiscount;
  const discountApprovalActive = isDiscountApprovalEnabledForChannel(
    capabilities?.module_settings,
    "backoffice",
  );
  const discountFeaturesEnabled = areSalesDiscountFeaturesEnabled(capabilities?.module_settings);
  const canAutoApproveDiscount = canGiveDiscountDirectly({ hasPermission });
  const showLineDiscountField = showPosLineDiscountField(capabilities?.module_settings, {
    standalone,
  });
  const showOrderDiscountInput = showPosOrderDiscountInput(capabilities?.module_settings, {
    canAutoApprove: canAutoApproveDiscount,
  });
  const cartTableColSpan =
    6 + (showCartLineType ? 1 : 0) + (showLineDiscountField ? 1 : 0);
  const enableVouchers = posSalesConfig.enableVouchers;
  const enableRedeemablePoints = posSalesConfig.enableRedeemablePoints;
  const mpesaStkPlatformEnabled = isPosMpesaPaymentsEnabled(capabilities);
  const enableStkPushOnPos = isStkPushEnabled(capabilities?.module_settings, capabilities);
  const checkoutPaymentConfig = useMemo(() => {
    if (mpesaStkPlatformEnabled) return posSalesConfig.payment;
    return {
      ...posSalesConfig.payment,
      enableMpesaAmount: false,
      enableMpesaCode: false,
    };
  }, [mpesaStkPlatformEnabled, posSalesConfig.payment]);
  const enableMpesaOnPos =
    mpesaStkPlatformEnabled && Boolean(checkoutPaymentConfig?.enableMpesaAmount);
  const sellingPriceAdjustmentPolicy = useMemo(
    () => resolveSellingPriceAdjustmentPolicy(capabilities),
    [capabilities],
  );
  const canUpdateSellingPrice = Boolean(
    user?.is_admin ||
      user?.is_super_admin ||
      isOrgAdmin?.() ||
      hasPermission?.("centrix_as_mobile.sales_price.update"),
  );
  const sellingPriceAdjustmentMode = Boolean(
    !standalone &&
      posSalesConfig.allowEditUnitPrice &&
      sellingPriceAdjustmentPolicy.enabled &&
      canUpdateSellingPrice,
  );
  const allowEditUnitPrice = Boolean(
    posSalesConfig.allowEditUnitPrice &&
      (standalone ||
        !sellingPriceAdjustmentPolicy.enabled ||
        canUpdateSellingPrice),
  );
  const enableBarcodeScanner = posSalesConfig.enableBarcodeScanner;
  const allowNegativeStock = posSalesConfig.allowNegativeStock;
  const addRouteMarkupPrices = posSalesConfig.addRouteMarkupPrices;
  const pricingFormulas = posSalesConfig.pricingFormulas;
  const posOrderTypeMode = posSalesConfig.posOrderTypeMode;
  // External POS (/pos) → require_pos_till_float (platform). Backoffice create order → require_backoffice_till_float (org admin).
  const requireTillFloat = isWorkspaceTillFloatRequired(capabilities?.module_settings, { standalone });
  const canManageTillSession = hasPosTill || (standalone && requireTillFloat);
  const salesWorkspace = standalone ? "pos" : "backoffice";
  const enablePosOrderEdit = standalone && posSalesConfig.enablePosOrderEdit;
  // Cash rounding (Light Stores last-digit) — external POS and backoffice Create order.
  const enablePosCashRounding = posSalesConfig.enablePosCashRounding;
  const blindTillClose = posSalesConfig.blindTillClose;
  const canChooseOrderType = addRouteMarkupPrices && posOrderTypeMode === "toggle";
  const lockedToRouteOrder = addRouteMarkupPrices && posOrderTypeMode === "route";
  const showRouteOrderUi = addRouteMarkupPrices && posOrderTypeMode !== "normal";
  const qtyInputRef = useRef(null);
  const discountInputRef = useRef(null);
  const unitPriceRef = useRef(null);
  /** Live qty from the input on Enter — avoids stale lineForm when the last digit has not re-rendered. */
  const lineFormQtyCommitRef = useRef(null);
  const searchInputRef = useRef(null);
  const productSearchRef = useRef(null);
  const cartLinesScrollRef = useRef(null);
  const classicCartTableScrollRef = useRef(null);
  const prevCartLineCountRef = useRef(0);
  const focusSearchAfterAdd = useRef(false);
  /** True while hold/payment/etc. own the keyboard — Scan must not steal focus. */
  const posOverlayBlocksScanRef = useRef(false);
  /**
   * Focus Scan code. Select-all is for barcode overwrite after a completed action.
   * Never select-all when the field is already focused — that wipes in-progress typing
   * (next keystroke replaces the whole query).
   */
  function focusPosScanInput({ selectAll = false, forceSelectAll = false } = {}) {
    if (posOverlayBlocksScanRef.current) return;
    const el = searchInputRef.current;
    if (!el) {
      productSearchRef.current?.focusInput?.({ selectAll: forceSelectAll || selectAll });
      return;
    }
    const alreadyFocused =
      typeof document !== "undefined" && document.activeElement === el;
    const activeQuery = String(el.value ?? "").trim();
    el.focus({ preventScroll: true });
    if (!selectAll && !forceSelectAll) return;
    if (alreadyFocused && !forceSelectAll) return;
    // Never select-all over an in-progress search — next keystroke would replace it.
    if (activeQuery && !forceSelectAll) return;
    el.select?.();
  }
  const appliedRouteMarkupRef = useRef(0);
  const [sellFromShop, setSellFromShop] = useState(true);
  const [sellWholesale, setSellWholesale] = useState(false);
  const [isRouteOrder, setIsRouteOrder] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState("");
  const [routes, setRoutes] = useState([]);
  const [posTills, setPosTills] = useState([]);
  const [posBranches, setPosBranches] = useState([]);
  const [posOpenSessions, setPosOpenSessions] = useState([]);
  const [floatModalOpen, setFloatModalOpen] = useState(false);
  const [floatDetailsOpen, setFloatDetailsOpen] = useState(false);
  const [recordExpenseOpen, setRecordExpenseOpen] = useState(false);
  const [xReportOpen, setXReportOpen] = useState(false);
  const [xReportLoading, setXReportLoading] = useState(false);
  const [closeSessionOpen, setCloseSessionOpen] = useState(false);
  const [zReportOpen, setZReportOpen] = useState(false);
  const [zReportPayload, setZReportPayload] = useState(null);
  const [zReportTillName, setZReportTillName] = useState(null);
  /** Server Cash Sales # ahead of this device — sell locked until Z / sync; logout still allowed. */
  const [ticketSyncConflict, setTicketSyncConflict] = useState(null);
  const [ticketSyncBusy, setTicketSyncBusy] = useState(false);
  const ticketSyncCheckSessionRef = useRef(null);
  const [preferredTillId, setPreferredTillId] = useState(null);
  const [pendingTillSuggestion, setPendingTillSuggestion] = useState(null);
  const [posTillMetaLoading, setPosTillMetaLoading] = useState(false);
  const orgTodayKey = todayCalendarDate(capabilities?.general?.timezone ?? "Africa/Nairobi");
  const [discountReasonDialogOpen, setDiscountReasonDialogOpen] = useState(false);
  const discountReasonResolverRef = useRef(null);

  const requestDiscountApprovalReason = useCallback(async (cart) => {
    const existing = existingOrderDiscountApprovalReason(cart);
    if (existing) return existing;
    return new Promise((resolve) => {
      discountReasonResolverRef.current = resolve;
      setDiscountReasonDialogOpen(true);
    });
  }, []);

  const closeDiscountReasonDialog = useCallback((result = null) => {
    setDiscountReasonDialogOpen(false);
    const resolve = discountReasonResolverRef.current;
    discountReasonResolverRef.current = null;
    resolve?.(result);
  }, []);

  const loadPosTillMeta = useCallback(async (branchIdOverride = null) => {
    if (!organizationId || !requireTillFloat) return;
    setPosTillMetaLoading(true);
    try {
      const [tillRes, branchRes, sessionRes] = await Promise.allSettled([
        apiRequest("/tills", { searchParams: { per_page: 200 }, loading: false }),
        fetchBranchesCached(organizationId),
        apiRequest("/till-float-sessions", {
          searchParams: {
            per_page: 200,
            "filter[status]": "open",
            "filter[session_date]": orgTodayKey,
          },
          loading: false,
        }),
      ]);
      const tills =
        tillRes.status === "fulfilled"
          ? (tillRes.value?.data ?? [])
          : [];
      const sessions =
        sessionRes.status === "fulfilled"
          ? (sessionRes.value?.data ?? [])
          : [];
      const branchesFromApi =
        branchRes.status === "fulfilled"
          ? filterByOrganization(branchRes.value ?? [], organizationId)
          : [];
      const branches = branchesFromApi.length > 0
        ? branchesFromApi
        : Array.from(
            new Map(
              (tills ?? [])
                .map((t) => [t.branch_id, t.branch_id ? { id: t.branch_id, branch_name: `Branch #${t.branch_id}` } : null])
                .filter((row) => row[1] != null),
            ).values(),
          );

      const assignedTillForUser = (tills ?? []).find(
        (t) => user?.id != null && Number(t.cashier_id) === Number(user.id),
      );
      const branchId =
        branchIdOverride ??
        orderBranchIdValue ??
        user?.branch_id ??
        assignedTillForUser?.branch_id ??
        branches[0]?.id ??
        null;

      if (branchId) {
        const picked = pickBranchTillForCashier({
          branchId,
          tills,
          openSessions: sessions,
          userId: user?.id,
          deviceIdentifier: getPosDeviceIdentifier(),
        });
        setPreferredTillId(picked.till?.id ?? null);
        setPendingTillSuggestion(picked.suggested);
      } else {
        setPreferredTillId(tills[0]?.id ?? null);
        setPendingTillSuggestion(null);
      }

      setPosTills(tills);
      setPosBranches(branches);
      setPosOpenSessions(sessions);
    } catch {
      setPosTills([]);
      setPosBranches([]);
      setPosOpenSessions([]);
      setPreferredTillId(null);
      setPendingTillSuggestion(null);
    } finally {
      setPosTillMetaLoading(false);
    }
  }, [organizationId, orderBranchIdValue, requireTillFloat, user?.branch_id, user?.id, orgTodayKey]);

  const openByTill = useMemo(
    () => indexOpenSessionsByTill(posOpenSessions),
    [posOpenSessions],
  );

  const activeTill = useMemo(
    () => posTills.find((t) => String(t.id) === String(tillId ?? activeSession?.till_id)) ?? null,
    [posTills, tillId, activeSession?.till_id],
  );

  const reportTillNo = useMemo(
    () => resolveTillReportNo({ till: activeTill, session: activeSession, report: sessionReport }),
    [activeTill, activeSession, sessionReport],
  );

  useEffect(() => {
    // Only auto-prompt on standalone POS — backoffice users can declare float from the banner.
    if (!standalone) return;
    if (!requireTillFloat || activeSession || suspendedSession || sessionLoading || zReportOpen || floatModalDismissedRef.current) {
      return;
    }
    setFloatModalOpen(true);
    loadPosTillMeta();
  }, [standalone, requireTillFloat, activeSession, suspendedSession, sessionLoading, zReportOpen, loadPosTillMeta]);

  // Keep the flag in sync with what OpenSessionModal actually shows. Otherwise
  // floatModalOpen can stay true after a session opens and Alt+H falsely says
  // "Close the till float dialog first" when no dialog is on screen.
  const floatDeclareDialogOpen = Boolean(
    canManageTillSession &&
      !activeSession &&
      !suspendedSession &&
      !sessionLoading &&
      !zReportOpen &&
      floatModalOpen &&
      (requireTillFloat || standalone),
  );

  useEffect(() => {
    if (!floatModalOpen) return;
    if (floatDeclareDialogOpen) return;
    setFloatModalOpen(false);
  }, [floatModalOpen, floatDeclareDialogOpen]);

  useEffect(() => {
    // Warm local print agent so the first receipt can skip the health ping.
    // Backoffice Create order uses the same thermal path as External POS.
    if (!isPrintAgentEnabled()) return;
    void warmPrintAgentHealth();
  }, [standalone, capabilities?.module_settings?.local_printing]);

  async function handlePosOpenSession(payload) {
    try {
      let tillId = payload.till_id;
      const branchId = orderBranchIdValue ?? payload.branch_id ?? user?.branch_id;

      if (!tillId && branchId) {
        const created = await createBranchTill({
          branchId,
          existingTills: posTills,
          suggested: pendingTillSuggestion,
          cashierId: user?.id,
        });
        tillId = created.id;
        setPosTills((rows) => [...rows, created]);
        setPreferredTillId(created.id);
        setPendingTillSuggestion(null);
      }

      if (!tillId) {
        throw new Error("No till is available for this branch.");
      }

      const opened = await openSession({
        ...payload,
        till_id: tillId,
        branch_id: branchId,
        device_identifier: getPosDeviceIdentifier(),
      });
      setFloatModalOpen(false);
      ticketSyncCheckSessionRef.current = null;
      setTicketSyncConflict(null);
      // New session must not inherit prior-session Cash Sales # from browse list.
      setSessionPosOrders([]);
      setCompletedSale(null);
      completedSaleRef.current = null;
      // After Z/close + reopen, Cash Sales # must restart at 1 for the new session.
      try {
        const sessionId = opened?.id ?? null;
        const { seedLocalPosTicketSeq } = await import("@/lib/pos-offline");
        // Force local counter to 0 before server peek so UI cannot flash old day max.
        if (sessionId) {
          await seedLocalPosTicketSeq(0, null, sessionId, { force: true });
        }
        const refreshed = await ensurePosOfflineOrderNumbers({
          force: true,
          floatSessionId: sessionId,
        });
        const nextNum = Number(refreshed?.next_pos_order_num ?? 1);
        const startAt =
          Number.isFinite(nextNum) && nextNum > 0 ? nextNum : 1;
        applyFreshWorkspacePlaceholder(cartRef.current, startAt);
        setEditOrderNo(String(startAt));
      } catch {
        applyFreshWorkspacePlaceholder(cartRef.current, 1);
        setEditOrderNo("1");
      }
      defaultScanFocusDoneRef.current = false;
      window.requestAnimationFrame(() => {
        focusPosScanInput({ selectAll: true });
      });
    } catch {
      /* sessionError set in context */
    }
  }

  async function handlePosAddFloat(payload) {
    await addFloat(payload);
    setSessionError(null);
  }

  async function handleOpenXReport() {
    if (!activeSession?.id) return;
    setSessionError(null);
    setXReportOpen(true);
    setXReportLoading(true);
    try {
      await refreshReport(activeSession.id);
    } catch {
      /* sessionError from context */
    } finally {
      setXReportLoading(false);
    }
  }

  function promptStandaloneSessionForReports() {
    setSessionError(null);
    setFloatModalOpen(true);
    loadPosTillMeta();
  }

  function handleStandaloneXReport() {
    if (!activeSession?.id) {
      promptStandaloneSessionForReports();
      return;
    }
    void handleOpenXReport();
  }

  function handleStandaloneZReport() {
    if (!activeSession?.id) {
      promptStandaloneSessionForReports();
      return;
    }
    void handleOpenCloseSession();
  }

  async function handleOpenCloseSession() {
    if (!activeSession?.id) return;
    setSessionError(null);
    setCloseSessionOpen(true);
    try {
      await refreshReport(activeSession.id);
    } catch {
      /* sessionError from context */
    }
  }

  /** Adopt online Cash Sales # into this device IndexedDB and unlock selling. */
  async function handleSyncTicketSeqFromOnline() {
    if (!activeSession?.id || ticketSyncBusy) return;
    setTicketSyncBusy(true);
    setSessionError(null);
    try {
      const aligned = await syncLocalPosTicketSeqFromOnline({
        floatSessionId: activeSession.id,
      });
      const nextNum = Number(aligned?.next_pos_order_num ?? 0);
      const startAt = Number.isFinite(nextNum) && nextNum > 0 ? nextNum : 1;
      await clearLocalPosCart().catch(() => {});
      applyFreshWorkspacePlaceholder(cartRef.current, startAt);
      setEditOrderNo(String(startAt));
      ticketSyncCheckSessionRef.current = String(activeSession.id);
      setTicketSyncConflict(null);
      void refreshOfflineCounts();
      setStatusMessage(
        `Cash Sales numbers synced — next receipt is #${startAt}. You can continue selling on this computer.`,
      );
      notifySuccess(`Synced to Cash Sales #${startAt}`);
      defaultScanFocusDoneRef.current = false;
      window.requestAnimationFrame(() => {
        focusPosScanInput({ selectAll: true });
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not sync Cash Sales numbers from online.";
      setStatusMessage(message);
      notifyError(message);
    } finally {
      setTicketSyncBusy(false);
    }
  }

  /** Online Cash Sales # ahead of local — lock selling on this device until Z, sync, or leave. */
  useEffect(() => {
    if (!standalone || !requireTillFloat || !activeSession?.id || sessionLoading) return undefined;
    if (!canFlushOutbox || zReportOpen) return undefined;

    const sessionKey = String(activeSession.id);
    if (ticketSyncCheckSessionRef.current === sessionKey && ticketSyncConflict) {
      return undefined;
    }

    let cancelled = false;
    void (async () => {
      try {
        const result = await detectPosTicketOnlineAheadOfLocal({
          floatSessionId: activeSession.id,
        });
        if (cancelled) return;
        ticketSyncCheckSessionRef.current = sessionKey;

        if (result.conflict) {
          setTicketSyncConflict(result);
          setStatusMessage(
            `This session’s Cash Sales numbers belong to another POS computer (online #${result.serverLastIssued}, this device #${result.localHighWater}). ` +
              "Sync sales to adopt the online number here, or print Z to start a new session.",
          );
          await clearLocalPosCart().catch(() => {});
          cartRef.current = null;
          setCart(null);
          return;
        }

        setTicketSyncConflict(null);
      } catch (err) {
        console.warn("POS ticket sync check failed", err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    standalone,
    requireTillFloat,
    activeSession?.id,
    sessionLoading,
    canFlushOutbox,
    zReportOpen,
    ticketSyncConflict,
  ]);

  function handleSessionClosed(res) {
    setTicketSyncConflict(null);
    const closedTillId = res?.session?.till_id;
    const closedTill = closedTillId
      ? posTills.find((t) => String(t.id) === String(closedTillId))
      : activeTill;
    setZReportTillName(
      resolveTillReportNo({
        till: closedTill,
        session: res?.session,
        report: res?.report ?? res,
      }),
    );
    setCloseSessionOpen(false);
    setZReportPayload(res);
    setZReportOpen(true);
  }

  async function resetPosLocalStateAfterZPrint() {
    // Do not await outbox sync here. Sync holds the IndexedDB exclusive lock and an
    // open connection; racing it left wipe blocked, froze the till after Z print, and
    // kept Cash Sales seq / carts for the next session. Wipe must win — then sign out.
    try {
      await Promise.race([
        clearPosSessionLocalCache(),
        new Promise((resolve) => window.setTimeout(resolve, 6_000)),
      ]);
    } catch (e) {
      console.warn("Could not wipe POS IndexedDB after Z print", e);
      try {
        await clearAllLocalHeldOrders();
        await clearLocalPosCart();
        await clearPreviousOrderEditDraft();
      } catch {
        /* non-fatal — still sign out */
      }
    }
    clearAutoHeldOrder();
    clearPosLastReceipt(user?.id, user?.branch_id);
    clearPosUiDraft();
    cartRef.current = null;
    setCart(null);
    setSelectedLineId(null);
    setHeldOrdersCount(0);
    setCompletedSale(null);
    completedSaleRef.current = null;
    setSessionPosOrders([]);
    setEditSourceSale(null);
    setEditOrderNo("");
    setReceiptPrintStatus(null);
    receiptPrintStatusRef.current = null;
    setStatusMessage(null);
  }

  /** Ask before wiping local POS data when unsynced offline sales still exist. */
  async function confirmWipeLocalPosDataIfNeeded() {
    let pending = Number(pendingSync ?? 0);
    try {
      pending = await getPosOfflinePendingCount();
    } catch {
      /* use state count */
    }
    const failed = Array.isArray(failedSyncOrders) ? failedSyncOrders.length : 0;
    const total = Math.max(pending, failed);
    if (total <= 0) return true;
    return confirm({
      title: "Wipe local POS data?",
      message:
        `There ${total === 1 ? "is 1 pending offline order" : `are ${total} pending offline orders`} ` +
        "that have not synced to the server. Printing Z will wipe them from this device. " +
        "Cancel to keep them, then open Pending sync to upload or delete first.",
      confirmLabel: "Wipe and sign out",
      cancelLabel: "Cancel",
      destructive: true,
    });
  }

  function leavePosAfterZ() {
    ticketSyncCheckSessionRef.current = null;
    setTicketSyncConflict(null);
    floatModalDismissedRef.current = true;
    setFloatModalOpen(false);
    setZReportPayload(null);
    setZReportOpen(false);
    setZReportTillName(null);
    void logout();
  }

  async function handleZReportPrinted() {
    if (!(await confirmWipeLocalPosDataIfNeeded())) {
      return;
    }
    try {
      await Promise.race([
        resetPosLocalStateAfterZPrint(),
        new Promise((resolve) => window.setTimeout(resolve, 8_000)),
      ]);
    } finally {
      leavePosAfterZ();
    }
  }

  async function handleZReportSignOut() {
    // Close session / Sign out on the Z dialog must print, wipe IndexedDB, then leave
    // so the next float starts at Cash Sales #1. The modal Close button already prints.
    await handleZReportPrinted();
  }

  async function handleSuspendSession() {
    if (
      !(await confirm({
        title: "Suspend session",
        message: "Suspend this session? You can resume the same shift later — no new float is needed.",
        confirmLabel: "Suspend",
      }))
    ) {
      return;
    }
    setSessionError(null);
    try {
      await suspendSession();
      setFloatModalOpen(false);
    } catch {
      /* sessionError from context */
    }
  }

  async function handleResumeSession() {
    setSessionError(null);
    try {
      await resumeSession();
      setFloatModalOpen(false);
    } catch {
      /* sessionError from context */
    }
  }

  const organizationName = capabilities?.profile_label ?? DEFAULT_PRINT_ORG_NAME;
  const posCashierName = user?.full_name ?? user?.username ?? null;
  const channel = salesCartChannelForWorkspace({
    standalone,
    sellFromShop,
    config: posSalesConfig,
  });
  const channelWorkflow = useMemo(
    () => getChannelWorkflow(capabilities, channel),
    [capabilities, channel],
  );

  useEffect(() => {
    if (posSalesConfig.perLineStockRouting) return;
    setSellFromShop(posSalesConfig.defaultSellFromShop);
  }, [
    posSalesConfig.defaultSellFromShop,
    posSalesConfig.allowShop,
    posSalesConfig.allowStore,
    posSalesConfig.perLineStockRouting,
  ]);

  useEffect(() => {
    if (!posSalesConfig.enableRetailPricing) setSellWholesaleMode(true);
  }, [posSalesConfig.enableRetailPricing]);

  useEffect(() => {
    if (!addRouteMarkupPrices) {
      setIsRouteOrder(false);
      setSelectedRouteId("");
      return;
    }
    if (posOrderTypeMode === "normal") {
      setIsRouteOrder(false);
      setSelectedRouteId("");
    } else if (posOrderTypeMode === "route") {
      setIsRouteOrder(true);
    }
  }, [addRouteMarkupPrices, posOrderTypeMode]);

  useEffect(() => {
    if (!showRouteOrderUi) {
      return;
    }
    let cancelled = false;
    fetchRoutesCached(organizationId)
      .then((rows) => {
        if (!cancelled) setRoutes(rows ?? []);
      })
      .catch(() => {
        if (!cancelled) setRoutes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [showRouteOrderUi, organizationId]);

  const usesRouteMarkup =
    showRouteOrderUi && isRouteOrder && Boolean(selectedRouteId);

  const routeMarkupPerUnit = useMemo(() => {
    if (!usesRouteMarkup) return 0;
    const route = routes.find((r) => String(r.id) === String(selectedRouteId));
    return Number(route?.route_markup_price ?? 0);
  }, [usesRouteMarkup, selectedRouteId, routes]);

  const [uomById, setUomById] = useState(new Map());
  const [vatById, setVatById] = useState(new Map());
  const [retailByCode, setRetailByCode] = useState({});
  const [productByCode, setProductByCode] = useState({});

  const [searchQuery, setSearchQuery] = useState("");
  const searchQueryRef = useRef("");
  const updateSearchQuery = useCallback((next) => {
    const value = String(next ?? "");
    searchQueryRef.current = value;
    setSearchQuery(value);
  }, []);
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [serializedSearchResults, setSerializedSearchResults] = useState([]);
  const [serializedSearching, setSerializedSearching] = useState(false);
  const [serializedSearchError, setSerializedSearchError] = useState("");
  const serializedSearchAddIdsRef = useRef(new Set());
  const [selectedProductCode, setSelectedProductCode] = useState(null);
  const [serializedUnitPicker, setSerializedUnitPicker] = useState(null);
  const serializedUnitPickerResolveRef = useRef(null);
  const searchSeq = useRef(0);
  const searchAbortRef = useRef(null);
  /** Last query that painted non-empty hits — used to avoid wiping on refine misses. */
  const lastHitsQueryRef = useRef("");

  const [selectedProduct, setSelectedProduct] = useState(null);
  const [serviceLaborers, setServiceLaborers] = useState([]);
  const [serviceLaborersLoading, setServiceLaborersLoading] = useState(false);
  const [serviceLaborersError, setServiceLaborersError] = useState("");
  const [mixtureDraft, setMixtureDraft] = useState([]);
  const [mixtureDraftId, setMixtureDraftId] = useState(null);
  const [mixtureBusy, setMixtureBusy] = useState(false);
  function requestSerializedUnitPicker(request) {
    return new Promise((resolve) => {
      serializedUnitPickerResolveRef.current?.(null);
      serializedUnitPickerResolveRef.current = resolve;
      setSerializedUnitPicker(request);
    });
  }
  function resolveSerializedUnitPicker(unit = null) {
    const resolve = serializedUnitPickerResolveRef.current;
    serializedUnitPickerResolveRef.current = null;
    setSerializedUnitPicker(null);
    resolve?.(unit);
  }
  useEffect(() => {
    if (productMixturesEnabled) return;
    setMixtureDraft((current) => (current.length === 0 ? current : []));
    setMixtureDraftId((current) => (current === null ? current : null));
  }, [productMixturesEnabled]);
  const selectedProductRef = useRef(null);
  useEffect(() => {
    selectedProductRef.current = selectedProduct;
  }, [selectedProduct]);
  const [lineForm, setLineForm] = useState(EMPTY_LINE);
  const [unitPriceTouched, setUnitPriceTouched] = useState(false);
  const [serviceSuppliers, setServiceSuppliers] = useState([]);

  useEffect(() => {
    if (!serviceSalesEnabled) return undefined;
    let active = true;
    apiRequest("/reference/suppliers", { searchParams: { per_page: 200 }, loading: false, reportIssues: false })
      .then((response) => {
        if (!active) return;
        const rows = Array.isArray(response?.data) ? response.data : Array.isArray(response) ? response : [];
        setServiceSuppliers(rows);
      })
      .catch(() => {
        if (active) setServiceSuppliers([]);
      });
    return () => {
      active = false;
    };
  }, [serviceSalesEnabled]);

  useEffect(() => {
    if (!serviceSalesEnabled || !productIsService(selectedProduct)) return undefined;
    let active = true;
    setServiceLaborersLoading(true);
    setServiceLaborersError("");
    apiRequest("/sales/service-laborers", {
      searchParams: orderBranchIdValue ? { branch_id: orderBranchIdValue } : {},
      loading: false,
      reportIssues: false,
    })
      .then((payload) => {
        if (!active) return;
        const rows = Array.isArray(payload?.data) ? payload.data : [];
        setServiceLaborers(rows);
      })
      .catch((error) => {
        if (!active) return;
        setServiceLaborers([]);
        setServiceLaborersError(
          error instanceof Error ? error.message : "Could not load active labourers.",
        );
      })
      .finally(() => {
        if (active) setServiceLaborersLoading(false);
      });

    return () => {
      active = false;
    };
  }, [orderBranchIdValue, selectedProduct, serviceSalesEnabled]);

  const serviceLaborerOptions = useMemo(
    () =>
      serviceLaborers.map((laborer) => {
        const name = String(laborer.full_name || "Labourer");
        const phone = String(laborer.phone || "");
        return {
          value: String(laborer.id),
          label: phone ? `${name} (${phone})` : name,
          searchText: `${name} ${phone}`,
        };
      }),
    [serviceLaborers],
  );

  const posUiDraftValue = useMemo(
    () => ({
      lineForm,
      sellFromShop,
      sellWholesale,
      isRouteOrder,
      selectedRouteId,
    }),
    [lineForm, sellFromShop, sellWholesale, isRouteOrder, selectedRouteId],
  );
  const posUiDraftValueRef = useRef(posUiDraftValue);
  useEffect(() => {
    posUiDraftValueRef.current = posUiDraftValue;
  }, [posUiDraftValue]);

  const applyPosUiDraft = useCallback((next) => {
    const value = typeof next === "function" ? next(posUiDraftValueRef.current) : next;
    if (!value || typeof value !== "object") return;
    if (value.lineForm && typeof value.lineForm === "object") {
      setLineForm({ ...EMPTY_LINE, ...value.lineForm });
      const code = value.lineForm.product_code?.trim?.() || value.lineForm.product_code;
      if (code) {
        setSelectedProductCode(code);
        setSelectedProduct((prev) => (prev?.product_code === code ? prev : null));
      }
    }
    if (typeof value.sellFromShop === "boolean") setSellFromShop(value.sellFromShop);
    if (typeof value.sellWholesale === "boolean") setSellWholesaleMode(value.sellWholesale);
    if (typeof value.isRouteOrder === "boolean") setIsRouteOrder(value.isRouteOrder);
    if (value.selectedRouteId != null) setSelectedRouteId(String(value.selectedRouteId));
  }, []);

  const isPosUiDraftBaseline = useCallback(
    (value) => {
      if (!value) return true;
      return (
        isEmptyPosLineForm(value.lineForm) &&
        value.sellFromShop === true &&
        value.sellWholesale === false &&
        Boolean(value.isRouteOrder) === Boolean(lockedToRouteOrder) &&
        !value.selectedRouteId
      );
    },
    [lockedToRouteOrder],
  );

  const { clearDraft: clearPosUiDraft } = useFormDraft({
    draftKey: formDraftKey("pos-order", standalone ? "pos" : "backoffice"),
    value: posUiDraftValue,
    setValue: applyPosUiDraft,
    isBaseline: isPosUiDraftBaseline,
  });

  const [cart, setCart] = useState(null);
  const cartDisplayGroups = useMemo(() => {
    const groups = [];
    const mixtureGroups = new Map();
    for (const line of cart?.lines ?? []) {
      const groupId = String(line.mixture_group_id ?? "").trim();
      if (!groupId) {
        groups.push([line]);
        continue;
      }
      let group = mixtureGroups.get(groupId);
      if (!group) {
        group = [];
        mixtureGroups.set(groupId, group);
        groups.push(group);
      }
      group.push(line);
    }
    return groups;
  }, [cart?.lines]);
  useEffect(() => {
    if (showBranchFilter && cart?.branch_id != null) {
      setSelectedOrderBranchId(String(cart.branch_id));
    } else {
      setSelectedOrderBranchId(globalBranchId);
    }
  }, [cart?.branch_id, globalBranchId, showBranchFilter]);

  /** Local-first workspace (offline/slow or mid-sale outage cart): no network payments / STK. */
  const posNetworkPaymentsBlocked =
    standalone && (offlineMode || Boolean(cart?.offline) || Boolean(cart?.offline_client_sale_uuid));
  const showCartPaymentPrompts =
    !posNetworkPaymentsBlocked &&
    posCartPaymentPromptsEnabled({
      enableVouchers,
      enablePoints: enableRedeemablePoints,
      enableMpesa: enableMpesaOnPos,
    });
  const [selectedLineId, setSelectedLineId] = useState(null);
  /** Classic qty cell focus — F12 unit preview applies only to this line. */
  const focusedCartQtyLineIdRef = useRef(null);
  const [focusedCartQtyLineId, setFocusedCartQtyLineId] = useState(null);
  const {
    selectedIds: selectedLineIds,
    selectedCount: selectedLineCount,
    toggleOne: toggleCartLineSelect,
    toggleAllOnPage: toggleAllCartLinesOnPage,
    clearSelection: clearCartLineSelection,
    isAllOnPageSelected: allCartLinesSelected,
    isSomeOnPageSelected: someCartLinesSelected,
    setSelectedIds: setSelectedLineIds,
  } = usePageRowSelection();
  const [editingLineId, setEditingLineId] = useState(null);
  const [editingLineRef, setEditingLineRef] = useState(null);
  const [busy, setBusy] = useState(false);
  const [previousOrderLoading, setPreviousOrderLoading] = useState(false);
  const [previousOrderLoadingMessage, setPreviousOrderLoadingMessage] = useState(
    "Loading previous order…",
  );
  const [previousOrderLoadingDetail, setPreviousOrderLoadingDetail] = useState(
    "Restoring lines and payment details…",
  );
  const [previousOrderLoadingSoft, setPreviousOrderLoadingSoft] = useState(false);
  const previousOrderLoadingDepthRef = useRef(0);
  const [preparingNextOpen, setPreparingNextOpen] = useState(false);
  const [preparingNextProgress, setPreparingNextProgress] = useState(0);
  const [lineBusy, setLineBusy] = useState(false);
  const [cartLineSaveFailed, setCartLineSaveFailed] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [salesRepPosBalances, setSalesRepPosBalances] = useState(() => new Map());
  const [salesRepPosBalancesReady, setSalesRepPosBalancesReady] = useState(false);
  const [salesRepStockRefreshKey, setSalesRepStockRefreshKey] = useState(0);
  const salesRepPosStockErrorRef = useRef("");
  const salesRepPosStock = useMemo(
    () => ({
      enabled: salesRepStockEnabled,
      isOrgAdmin: salesRepStockIsOrgAdmin,
      ready: salesRepPosBalancesReady,
      balances: salesRepPosBalances,
    }),
    [
      salesRepStockEnabled,
      salesRepStockIsOrgAdmin,
      salesRepPosBalancesReady,
      salesRepPosBalances,
    ],
  );

  useEffect(() => {
    if (!salesRepStockEnabled) {
      setSalesRepPosBalances(new Map());
      setSalesRepPosBalancesReady(true);
      salesRepPosStockErrorRef.current = "";
      return undefined;
    }

    const branchId = orderBranchIdValue ?? user?.branch_id ?? null;
    if (!branchId) {
      setSalesRepPosBalances(new Map());
      setSalesRepPosBalancesReady(false);
      setSearchResults([]);
      setSelectedProduct(null);
      salesRepPosStockErrorRef.current =
        "Select a branch to verify distributed stock before selling.";
      setStatusMessage(salesRepPosStockErrorRef.current);
      return undefined;
    }

    const controller = new AbortController();
    let active = true;
    setSalesRepPosBalances(new Map());
    setSalesRepPosBalancesReady(false);
    setSearchResults([]);
    setSelectedProduct(null);

    async function loadSalesRepPosBalances() {
      try {
        const balances = new Map();
        let page = 1;
        let lastPage = 1;
        do {
          const response = await apiRequest("/sales/rep-stock-allocations/pos-balances", {
            searchParams: { branch_id: branchId, page, per_page: 200 },
            signal: controller.signal,
            loading: false,
            reportIssues: false,
          });
          if (!Array.isArray(response?.data)) {
            throw new Error("The distributed stock response was invalid.");
          }
          for (const row of response.data) {
            const code = String(row?.product_code ?? "").trim().toLowerCase();
            const location = String(row?.stock_location ?? "").trim().toLowerCase();
            const quantity = Number(row?.remaining_quantity);
            if (
              !code ||
              !["shop", "store"].includes(location) ||
              !Number.isFinite(quantity) ||
              quantity < 0
            ) {
              throw new Error("The distributed stock response contained invalid balances.");
            }
            const key = `${code}|${location}`;
            balances.set(key, (balances.get(key) ?? 0) + quantity);
          }
          const responseLastPage = Number(response.last_page ?? 1);
          if (!Number.isInteger(responseLastPage) || responseLastPage < 1) {
            throw new Error("The distributed stock pagination response was invalid.");
          }
          lastPage = responseLastPage;
          page += 1;
        } while (page <= lastPage && active);

        if (!active) return;
        setSalesRepPosBalances(balances);
        setSalesRepPosBalancesReady(true);
        const previousError = salesRepPosStockErrorRef.current;
        salesRepPosStockErrorRef.current = "";
        if (previousError) {
          setStatusMessage((current) => current === previousError ? null : current);
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return;
        const message = error instanceof Error
          ? error.message
          : "Could not verify distributed stock.";
        salesRepPosStockErrorRef.current = message;
        setStatusMessage(message);
      }
    }

    void loadSalesRepPosBalances();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    salesRepStockEnabled,
    orderBranchIdValue,
    user?.branch_id,
    salesRepStockRefreshKey,
  ]);

  const scopeSalesRepPosProducts = useCallback(
    (products) => {
      if (!salesRepStockEnabled) return sellableSearchResults(products);
      if (!salesRepPosBalancesReady) return [];
      const configuredLocations = ["shop", "store"].filter((location) =>
        location === "shop" ? posSalesConfig.allowShop : posSalesConfig.allowStore,
      );
      const locations = configuredLocations.length
        ? configuredLocations
        : [posLineStockLocation(sellFromShop, posSalesConfig, false)];
      const sellable = sellableSearchResults(products).filter(
        (product) =>
          salesRepStockIsOrgAdmin ||
          isSalesRepProductAllocated(product, salesRepPosBalances, locations),
      );
      return sellable.map((product) =>
        applySalesRepPosBalances(product, salesRepPosBalances, {
          isOrgAdmin: salesRepStockIsOrgAdmin,
        }),
      );
    },
    [
      salesRepStockEnabled,
      salesRepPosBalancesReady,
      salesRepStockIsOrgAdmin,
      salesRepPosBalances,
      posSalesConfig,
      sellFromShop,
    ],
  );
  /** Shown while copying cart between online server ↔ local offline storage. */
  const [cartBridgeStatus, setCartBridgeStatus] = useState(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [posUserThemeOpen, setPosUserThemeOpen] = useState(false);
  /** Sync lock — React state lags one frame, so F10 keyup must not re-enter open. */
  const paymentOpenRef = useRef(false);
  /** Ignore Esc for a beat after open (same F10 keystroke race). */
  const paymentOpenedAtRef = useRef(0);
  /** Remount checkout on each F10 so a leftover "complete" step cannot auto-close. */
  const [paymentDialogSession, setPaymentDialogSession] = useState(0);
  const [saveOrderOpen, setSaveOrderOpen] = useState(false);
  const [heldOrdersOpen, setHeldOrdersOpen] = useState(false);
  const [heldOrdersCount, setHeldOrdersCount] = useState(0);
  const [pendingSyncOpen, setPendingSyncOpen] = useState(false);
  const [priceCheckerOpen, setPriceCheckerOpen] = useState(false);
  const pendingSyncAlertRef = useRef(false);
  /** Prevents repeat workspace clears while syncProgress stays on the same failed complete. */
  const failedSyncDetachKeyRef = useRef(null);
  const [autoHeldPrompt, setAutoHeldPrompt] = useState(null);
  const [autoHeldBusy, setAutoHeldBusy] = useState(false);
  const [orderDialogMode, setOrderDialogMode] = useState("save");
  const [saveOrderError, setSaveOrderError] = useState(null);
  const [paymentError, setPaymentError] = useState(null);
  const [kraUploadPrompt, setKraUploadPrompt] = useState(null);
  const [kraUploadBusy, setKraUploadBusy] = useState(false);
  const [kraUploadError, setKraUploadError] = useState(null);
  const kraCheckoutRetryRef = useRef(null);
  const [completedSale, setCompletedSale] = useState(null);
  const completedSaleRef = useRef(null);
  useEffect(() => {
    if (salesRepStockEnabled && completedSale?.id) {
      setSalesRepStockRefreshKey((current) => current + 1);
    }
  }, [salesRepStockEnabled, completedSale?.id]);
  /** Sale loaded for POS order edit — used for Reprint receipt while revising. */
  const [editSourceSale, setEditSourceSale] = useState(null);
  /** True only after the cashier intentionally opened a previous receipt for edit. */
  const previousOrderEditSessionRef = useRef(false);

  function beginPreviousOrderEditSession() {
    previousOrderEditSessionRef.current = true;
    clearPosFreshWorkspaceSyncHold();
  }

  function endPreviousOrderEditSession({ holdTillForNewOrder = false } = {}) {
    previousOrderEditSessionRef.current = false;
    setEditSourceSale(null);
    if (holdTillForNewOrder) {
      armPosFreshWorkspaceSyncHold();
    }
  }
  const [receiptPrintStatus, setReceiptPrintStatus] = useState(null);
  /** Live print step — F10 keyup must not read a stale shortcut snapshot. */
  const receiptPrintStatusRef = useRef(null);
  receiptPrintStatusRef.current = receiptPrintStatus;
  const [orderEditError, setOrderEditError] = useState(null);
  const [sessionPosOrders, setSessionPosOrders] = useState([]);
  const sessionPosOrdersRef = useRef([]);
  sessionPosOrdersRef.current = sessionPosOrders;
  const [editOrderNo, setEditOrderNo] = useState("");
  const [editBrowseIndex, setEditBrowseIndex] = useState(0);
  const orderNoUserEditedRef = useRef(false);
  const [orderNameResults, setOrderNameResults] = useState(null);
  const [orderNameLoading, setOrderNameLoading] = useState(false);
  const [orderNameHighlight, setOrderNameHighlight] = useState(0);
  const orderNameSearchSeqRef = useRef(0);
  const [replacingLineId, setReplacingLineId] = useState(null);
  const replacingLineIdRef = useRef(null);
  /** Snapshot of the line being swapped — survives TemporaryCart / optimistic id remints. */
  const replaceTargetSnapshotRef = useRef(null);
  const [swapDraft, setSwapDraft] = useState(null);
  const swapDraftRef = useRef(null);
  const swapLineQtyRef = useRef(null);
  const swapCommitInFlightRef = useRef(false);
  const [editAdjustmentDialog, setEditAdjustmentDialog] = useState(null);
  const resolveEditAdjustmentRef = useRef(null);
  const [leaveGuardOpen, setLeaveGuardOpen] = useState(false);
  const [leaveGuardBusy, setLeaveGuardBusy] = useState(false);
  const pendingLeaveHrefRef = useRef(null);
  const floatModalDismissedRef = useRef(false);
  const defaultScanFocusDoneRef = useRef(false);
  const cartRef = useRef(null);
  /** Server TemporaryCart ids checkout/delete already consumed — never reuse for line adds. */
  const consumedServerCartIdsRef = useRef(new Set());
  /** Coalesce concurrent TemporaryCart materialize (held restore + first scan). */
  const materializeInflightRef = useRef(null);
  /** Drop stale held-restore materialize when cashier starts another sale. */
  const heldRestoreGenerationRef = useRef(0);
  const cartSummaryRef = useRef(null);
  const lineBusyRef = useRef(false);
  /** True while runWithLineSaveOverlay / BlockingWait is up (add, delete, qty, swap). */
  const cartLineSaveWaitBusyRef = useRef(false);
  /**
   * Synchronous gate armed the instant Delete / Add starts — before the first await —
   * so fast Delete→scan→Enter cannot queue a twin add while removeSelectedLines is
   * still spinning up the blocking overlay.
   */
  const cartLineMutationGateRef = useRef(false);
  const productByCodeRef = useRef({});
  const retailByCodeRef = useRef({});
  const applyLiveCartCatalogPricesRef = useRef(null);
  const uomByIdRef = useRef(uomById);
  const vatByIdRef = useRef(vatById);
  const offlineModeRef = useRef(offlineMode);
  const combineIdenticalLinesRef = useRef(true);
  /** Line refs removed locally while TemporaryCart DELETE is still in flight. */
  const pendingLineDeleteRefsRef = useRef(new Set());
  /**
   * Product codes swapped away locally while TemporaryCart may still return the
   * old SKU (Banjab→Sugar then add Kamande must not resurrect Banjab).
   */
  const pendingSwappedAwayProductCodesRef = useRef(new Set());
  uomByIdRef.current = uomById;
  vatByIdRef.current = vatById;
  offlineModeRef.current = offlineMode;
  combineIdenticalLinesRef.current = posSalesConfig.combineIdenticalLines !== false;
  const sellWholesaleRef = useRef(false);

  /** Seed for switching a TemporaryCart into the local offline workspace. */
  function offlineOutageSeed(extra = {}) {
    return {
      branch_id: orderBranchIdValue,
      till_id: tillId,
      float_session_id: floatSessionId,
      combineIdenticalLines: combineIdenticalLinesRef.current,
      ...extra,
    };
  }

  /** Honour platform "Combine identical products on POS cart" on every cart merge. */
  function cartMergeOptions(extra = {}) {
    return {
      combineIdenticalLines: combineIdenticalLinesRef.current,
      excludedLineRefs: pendingLineDeleteRefsRef.current,
      excludedProductCodes: pendingSwappedAwayProductCodesRef.current,
      ...extra,
    };
  }

  function registerPendingLineDeletes(lines) {
    for (const line of lines ?? []) {
      const code = String(line?.product_code ?? "").trim();
      for (const key of cartLineIdentityKeys(line)) {
        const scoped = lineDeleteExclusionKey(key, code);
        if (scoped) pendingLineDeleteRefsRef.current.add(scoped);
      }
    }
  }

  /**
   * When every cart row for a SKU is being removed, also exclude by product_code.
   * Optimistic `pending-*` delete keys miss reminted TemporaryCart `CLU-` ids, so
   * a later add POST would resurrect the deleted row and twin the new SKU.
   */
  function registerFullyRemovedProductCodes(cartBefore, deletedLines) {
    const deleteCountByCode = new Map();
    for (const line of deletedLines ?? []) {
      const code = String(line?.product_code ?? "").trim();
      if (!code) continue;
      deleteCountByCode.set(code, (deleteCountByCode.get(code) ?? 0) + 1);
    }
    const cartCountByCode = new Map();
    for (const line of cartBefore?.lines ?? []) {
      const code = String(line?.product_code ?? "").trim();
      if (!code) continue;
      cartCountByCode.set(code, (cartCountByCode.get(code) ?? 0) + 1);
    }
    for (const [code, n] of deleteCountByCode) {
      if ((cartCountByCode.get(code) ?? 0) <= n) {
        registerSwappedAwayProductCode(code);
      }
    }
  }

  function clearFullyRemovedProductCodes(deletedLines) {
    for (const line of deletedLines ?? []) {
      const code = String(line?.product_code ?? "").trim();
      if (code) clearSwappedAwayProductCode(code);
    }
  }

  function registerSwappedAwayProductCode(productCode) {
    const code = String(productCode ?? "").trim();
    if (code) pendingSwappedAwayProductCodesRef.current.add(code);
  }

  function clearSwappedAwayProductCode(productCode) {
    const code = String(productCode ?? "").trim();
    if (code) pendingSwappedAwayProductCodesRef.current.delete(code);
  }

  function clearPendingLineDeleteKeysForLine(line) {
    const code = String(line?.product_code ?? "").trim();
    for (const key of cartLineIdentityKeys(line)) {
      const scoped = lineDeleteExclusionKey(key, code);
      if (scoped) pendingLineDeleteRefsRef.current.delete(scoped);
      // Legacy bare keys from earlier in the session.
      pendingLineDeleteRefsRef.current.delete(key);
    }
  }

  /** Drop delete/swap exclusion state (Clear, F8, held restore, fresh workspace). */
  function clearCartLineExclusionState() {
    pendingLineDeleteRefsRef.current.clear();
    pendingSwappedAwayProductCodesRef.current.clear();
  }

  function filterServerCartLines(lines) {
    return filterCartLinesExcludedProductCodes(
      filterCartLinesExcludedRefs(lines, pendingLineDeleteRefsRef.current),
      pendingSwappedAwayProductCodesRef.current,
    );
  }
  function markServerCartConsumed(cartId) {
    if (!isServerPosCartId(cartId)) return;
    consumedServerCartIdsRef.current.add(Number(cartId));
  }

  function isServerCartConsumed(cartId) {
    return isServerPosCartId(cartId) && consumedServerCartIdsRef.current.has(Number(cartId));
  }

  /** Live till adopted this TemporaryCart again (F8 wipe often reuses the same id). */
  function adoptLiveServerCart(cartId) {
    if (!isServerPosCartId(cartId)) return;
    consumedServerCartIdsRef.current.delete(Number(cartId));
  }

  /**
   * After F8 / checkout abandons a TemporaryCart, ignore late line POST/PATCH
   * responses so they cannot repaint the cleared workspace (felt like needing F8 twice).
   * If firstOrCreate returns the wiped cart as the new workspace, mutations must apply.
   */
  function shouldApplyServerCartMutation(fromCartId) {
    const liveId = cartRef.current?.id;
    if (
      fromCartId != null &&
      isServerPosCartId(liveId) &&
      Number(liveId) === Number(fromCartId) &&
      !isFreshWorkspacePlaceholder(cartRef.current)
    ) {
      return true;
    }
    if (fromCartId != null && isServerCartConsumed(fromCartId)) return false;
    if (isFreshWorkspacePlaceholder(cartRef.current)) return false;
    return true;
  }

  /** Drop workspace to a blank new-order shell without waiting on the network. */
  function applyFreshWorkspacePlaceholder(activeCart, peekNextPos) {
    endPreviousOrderEditSession();
    heldRestoreGenerationRef.current += 1;
    const placeholder = {
      id: "pending-fresh",
      channel,
      order_source: standalone ? "pos" : "backoffice",
      branch_id: orderBranchIdValue ?? activeCart?.branch_id ?? null,
      till_id: tillId ?? activeCart?.till_id ?? null,
      float_session_id: floatSessionId ?? activeCart?.float_session_id ?? null,
      lines: [],
      ...(peekNextPos != null ? { next_pos_order_num: peekNextPos } : {}),
    };
    cartRef.current = placeholder;
    setCart(placeholder);
    clearCartLineExclusionState();
    setEditOrderNo(peekNextPos != null ? String(peekNextPos) : "");
    return placeholder;
  }

  // After Ctrl+R prepare reseeds Cash Sales seq from server (cancelled #s consumed),
  // bump a blank workspace so the order box shows 275 instead of stale 274.
  useEffect(() => {
    if (!standalone || offlineNextPosOrderNum == null) return undefined;
    const cart = cartRef.current;
    const emptyFresh =
      !(cart?.lines?.length > 0) &&
      !(cart?.held_order_num && cart?.superseded_sale_id) &&
      !cart?.offline_client_sale_uuid;
    if (!emptyFresh) return undefined;
    const showing = Number(cart?.next_pos_order_num ?? editOrderNo ?? 0);
    if (Number(offlineNextPosOrderNum) > showing) {
      applyFreshWorkspacePlaceholder(cart, Number(offlineNextPosOrderNum));
    }
    return undefined;
  }, [standalone, offlineNextPosOrderNum, editOrderNo]);

  function getRetailPackage(code) {
    if (!code) return null;
    const cached = retailByCodeRef.current[code];
    let settings = cached;
    if (!settings) {
      // Prefer the item's embedded retail package settings (product list / show).
      settings = productByCodeRef.current[code]?.retail_package ?? null;
      if (settings) retailByCodeRef.current[code] = settings;
    }
    return settings
      ? {
          ...settings,
          organization_retail_package_selling_enabled: retailPackageSellingEnabled,
        }
      : null;
  }

  /** Ensure this SKU's retail_package_settings row is loaded before pricing. */
  async function ensureRetailPackageForProduct(product, { force = false } = {}) {
    const code = product?.product_code;
    if (!code) return null;

    const cached = retailByCodeRef.current[code];
    // Fast path: use memory / product embed immediately; soft-refresh in background
    // so select/Enter→add are never blocked on /retail-package-settings.
    if (!force && cached !== undefined) {
      void ensureRetailPackages([code], { force: true }).catch(() => {});
      return cached;
    }
    if (!force && product.retail_package) {
      retailByCodeRef.current[code] = product.retail_package;
      void ensureRetailPackages([code], { force: true }).catch(() => {});
      return product.retail_package;
    }

    // Cold miss: do not await the network on the typing/Enter path.
    if (!force) {
      void ensureRetailPackages([code]).catch(() => {});
      return getRetailPackage(code);
    }

    await ensureRetailPackages([code], { force: true });
    const fromApi = retailByCodeRef.current[code];
    if (fromApi) return fromApi;
    if (product.retail_package) {
      retailByCodeRef.current[code] = product.retail_package;
      return product.retail_package;
    }
    return getRetailPackage(code);
  }
  const cartCommitChainRef = useRef(Promise.resolve());
  /** >0 while enqueueCartCommit tasks are still running — F10 uses this for a fast idle check. */
  const cartCommitPendingRef = useRef(0);
  /** Drop duplicate qty Enter / blur commits for the same parked SKU within one beat. */
  const lastEntryQtyCommitRef = useRef({ key: null, at: 0 });
  /**
   * Drop twin Add commits (Search Enter leak → qty Enter + Add click, or Enter + blur)
   * that merge into qty 2 via combineIdenticalLines.
   */
  const lastAddLineDedupeRef = useRef({ key: null, at: 0 });
  /**
   * True while a product is parked for Add. clearClassicEntryFields (unlockUiEarly)
   * flips this off immediately so a twin Enter/Add cannot reuse stale selectedProduct
   * state — without blocking a later search→select→add.
   */
  const entryParkActiveRef = useRef(false);
  /**
   * After search pick, focus moves to qty — the same Enter key that selected the row
   * can land on qty and auto-add. Ignore qty Enter briefly so Add is a single action.
   */
  const ignoreEntryQtyEnterUntilRef = useRef(0);
  /**
   * Search/barcode Enter can land on qty after focus handoff. Swallow only while
   * that same Enter key is still down (or a short grace after release / async park).
   */
  const suppressNextEntryQtyEnterRef = useRef(false);
  const suppressNextEntryQtyEnterClearTimerRef = useRef(null);
  const suppressNextEntryQtyEnterKeyupRef = useRef(null);
  const enterKeyHeldRef = useRef(false);
  /** Cancels a pending scheduleFocusEntryQty when Add / clear runs first. */
  const entryQtyFocusGenRef = useRef(0);
  /** Bumps on each restoreOrderForEdit so a late restore-to-cart cannot wipe a newer browse. */
  const previousOrderRestoreGenRef = useRef(0);
  /** Drop queued line commits after hold / fresh workspace so they cannot restore parked lines. */
  const cartCommitGenerationRef = useRef(0);
  const editAutosaveTimerRef = useRef(null);
  const editAutosaveInFlightRef = useRef(false);
  const editAutosaveRerunRef = useRef(null);
  const skipEditAutosaveRef = useRef(false);
  const openCompletePaymentInFlightRef = useRef(false);
  const openCompletePaymentTaskRef = useRef(null);
  const [editAutosaveBusy, setEditAutosaveBusy] = useState(false);

  const [orderDiscountDraft, setOrderDiscountDraft] = useState("");
  const [applyingAdvisedDiscounts, setApplyingAdvisedDiscounts] = useState(false);

  const attachDiscountApprovalReasonToCheckoutBody = useCallback(
    async (body) => {
      if (!cart || !discountFeaturesEnabled) return body;

      const savedReason = existingOrderDiscountApprovalReason(cart);
      const needsReason =
        cartNeedsDiscountApprovalAtCheckout(cart, {
          discountApprovalActive,
          canAutoApproveDiscount,
          moduleSettings: capabilities?.module_settings,
        }) || (cart.discount_approval_pending && !savedReason);

      if (needsReason) {
        const reason = await requestDiscountApprovalReason(cart);
        if (!reason) return null;
        return { ...body, discount_approval_reason: reason };
      }

      if (savedReason) {
        return { ...body, discount_approval_reason: savedReason };
      }

      return body;
    },
    [
      cart,
      capabilities?.module_settings,
      canAutoApproveDiscount,
      discountApprovalActive,
      discountFeaturesEnabled,
      requestDiscountApprovalReason,
    ],
  );

  const cartLineCount = cart?.lines?.length ?? 0;
  const cartHasReservedItems = cartLineCount > 0;

  const activeOrderNum = useMemo(() => {
    if (cart?.held_order_num || cart?.superseded_sale_id) {
      return resolvePosBrowseNumber(cart);
    }
    return resolvePosNextBrowseNumber(cart);
  }, [
    cart?.held_order_num,
    cart?.superseded_sale_id,
    cart?.pos_order_num,
    cart?.next_pos_order_num,
  ]);

  const showStandaloneTillActions = standalone;
  const canUseSessionReports = Boolean(activeSession?.id);
  const showCartToolbar =
    !standalone &&
    (heldOrdersCount > 0 || (requireTillFloat && activeSession));

  const canGoPreviousOrder = sessionPosOrders.length > 0 && editBrowseIndex < sessionPosOrders.length - 1;
  const canGoNextOrder = sessionPosOrders.length > 0 && editBrowseIndex > 0;
  const hasSessionOrders = sessionPosOrders.length > 0;

  const prefilledEditCustomerName = useMemo(() => {
    const fromCart = String(cart?.customer_name_override ?? "").trim();
    if (fromCart) return fromCart;
    const orderNum = resolvePosBrowseNumber(cart) ?? cart?.held_order_num;
    if (!orderNum) return "";
    return getPosOrderCustomerName(orderNum);
  }, [cart?.customer_name_override, cart?.held_order_num, cart?.pos_order_num]);

  const prefilledEditCustomerNum = useMemo(() => {
    if (cart?.customer_num != null && Number(cart.customer_num) > 0) {
      return String(cart.customer_num);
    }
    const orderNum = resolvePosBrowseNumber(cart) ?? cart?.held_order_num;
    if (!orderNum) return "";
    const { customerNum } = getPosOrderCustomer(orderNum);
    return customerNum != null ? String(customerNum) : "";
  }, [cart?.customer_num, cart?.held_order_num, cart?.pos_order_num]);

  /** True only while revising a previous booked/completed receipt (not a restored held park). */
  const isCartEditSession = Boolean(
    cart?.held_order_num &&
      (cart?.superseded_sale_id || cart?.offline_client_sale_uuid),
  );
  const isEditableResubmit = Boolean(cart?.discount_resubmit && isCartEditSession);
  /** Modern POS: revising a completed order (hold disabled; Complete saves + prints). */
  const modernOrderEditLocked = Boolean(
    standalone && !classicLayout && isCartEditSession && !isEditableResubmit,
  );
  const lastReceiptFallback = useMemo(
    () => readPosLastReceipt(user?.id, user?.branch_id),
    // Re-read when user identity changes; completedSale updates also refresh via remember.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: seed from storage once per user/branch
    [user?.id, user?.branch_id, completedSale?.id],
  );
  const editCartPrintSnapshot = useMemo(() => {
    if (!isCartEditSession || !cart) return null;
    return buildPreviousOrderEditPrintSale(cart, {
      user,
      organization,
      sourceSale: editSourceSale,
      productByCode,
    });
  }, [isCartEditSession, cart, user, organization, editSourceSale, productByCode]);
  const reprintSale = useMemo(
    () =>
      resolvePosReprintSale({
        isCartEditSession,
        editSourceSale,
        completedSale,
        sessionPosOrders,
        lastReceiptFallback,
        editCartSnapshot: editCartPrintSnapshot,
      }),
    [
      isCartEditSession,
      editSourceSale,
      completedSale,
      sessionPosOrders,
      lastReceiptFallback,
      editCartPrintSnapshot,
    ],
  );
  const reprintReceiptLabel = (() => {
    const label = formatPosBrowseLabel(reprintSale);
    return label !== "—" ? `Reprint receipt #${label}` : "Reprint receipt";
  })();

  /** New-order mode: keep the # box on the next POS ticket until the user edits or opens a receipt. */
  useEffect(() => {
    if (!standalone) return;
    if (orderNoUserEditedRef.current) return;
    if (isCartEditSession) {
      const browse = resolvePosBrowseNumber(cart);
      if (browse != null) setEditOrderNo(String(browse));
      return;
    }
    const nextBrowse = resolvePosNextBrowseNumber(cart);
    let sessionNext = null;
    if (sessionPosOrders.length > 0) {
      let maxPos = 0;
      for (const row of sessionPosOrders) {
        const n = Number(resolvePosSessionTicketNumber(row) ?? 0);
        if (n > maxPos) maxPos = n;
      }
      if (maxPos > 0) sessionNext = maxPos + 1;
    }
    const derived = nextBrowse ?? sessionNext;
    if (derived == null) {
      // F8 / post-checkout placeholder owns editOrderNo — never derive from session list here.
      if (isFreshWorkspacePlaceholder(cart)) return;
      return;
    }
    if (isFreshWorkspacePlaceholder(cart)) {
      setEditOrderNo(String(derived));
      return;
    }
    // In-progress new sale: server watermark / session list must not rewind local #42 → #39.
    setEditOrderNo((current) => {
      const currentNum = Number(String(current ?? "").trim());
      const offlineNext = Number(offlineNextPosOrderNum ?? 0);
      const candidates = [derived, currentNum, offlineNext].filter(
        (n) => Number.isFinite(n) && n > 0,
      );
      if (!candidates.length) return String(derived);
      return String(Math.max(...candidates));
    });
  }, [
    standalone,
    isCartEditSession,
    cart?.id,
    cart?.held_order_num,
    cart?.pos_order_num,
    cart?.next_pos_order_num,
    sessionPosOrders,
    offlineNextPosOrderNum,
  ]);

  const advisedDiscountLines = useMemo(
    () => (Array.isArray(cart?.advised_discount_lines) ? cart.advised_discount_lines : []),
    [cart?.advised_discount_lines],
  );
  const advisedDiscountReady = Boolean(cart?.advised_discount_ready);
  const matchesAdvisedDiscounts = useMemo(
    () =>
      draftLinesMatchAdvisedDiscounts(cart?.lines ?? [], advisedDiscountLines, {
        getProductCode: (line) => line?.product_code,
        getDraftDiscount: (line) => {
          const product = productByCode[line?.product_code];
          const retailPackage = getRetailPackage(line?.product_code);
          if (product) {
            return cartLineEnteredDiscountPerUnit(line, product, retailPackage);
          }
          return lineDiscountPerUnit(line?.discount_given, line?.quantity);
        },
      }),
    [cart?.lines, advisedDiscountLines],
  );
  const cartResubmitMessage = useMemo(() => {
    if (!isEditableResubmit || !discountFeaturesEnabled) return null;
    if (advisedDiscountReady) {
      return isCartEditSession
        ? `Revising Cash Sales #${formatPosBrowseLabel(cart)}. Approver-advised discounts are applied — complete checkout to book.`
        : "Approver-advised discounts are applied. Complete checkout to book this order.";
    }
    if (advisedDiscountLines.length > 0) {
      return isCartEditSession
        ? `Revising Cash Sales #${formatPosBrowseLabel(cart)}. Apply advised discounts on each line, then complete checkout to resubmit.`
        : "Manager advised discounts per item. Apply them, then complete checkout to resubmit.";
    }
    return isCartEditSession
      ? `Revising Cash Sales #${formatPosBrowseLabel(cart)}. Update line discounts, then complete checkout to resubmit for approval.`
      : "Update line discounts, then complete checkout to resubmit for approval.";
  }, [
    advisedDiscountLines.length,
    advisedDiscountReady,
    cart?.held_order_num,
    cart?.pos_order_num,
    discountFeaturesEnabled,
    isCartEditSession,
    isEditableResubmit,
  ]);

  function rememberCompletedPosOrder(sale) {
    if (!sale?.id) return;
    rememberPosLastReceipt(user?.id, user?.branch_id, sale);
    // Online checkouts must land in IndexedDB too — offline previous-order edit
    // only opens receipts that have cached line items on this till.
    if (Array.isArray(sale.items) && sale.items.length > 0 && !sale.offline_pending_sync) {
      void cacheServerSaleForOfflineEdit(sale);
    }
    if (!enablePosOrderEdit) return;
    if (
      !isCheckoutCompleteStatus(sale.status, channelWorkflow, "pos") &&
      !sale.offline_pending_sync
    ) {
      return;
    }
    const browseNum = resolvePosBrowseNumber(sale);
    const deviceStamp =
      sale.pos_device_id ??
      sale.fulfillment_meta?.pos_device_id ??
      getPosDeviceIdentifier() ??
      null;
    const entry = {
      id: sale.id,
      order_num: sale.order_num,
      pos_order_num: sale.pos_order_num ?? null,
      pos_order_date: sale.pos_order_date ?? null,
      float_session_id: sale.float_session_id ?? floatSessionId ?? null,
      pos_device_id: deviceStamp,
      status: sale.status,
      ...(sale.offline_pending_sync ? { offline_pending_sync: true } : {}),
      ...(!sale.offline_pending_sync ? { _local_synced_mirror: true } : {}),
    };
    setSessionPosOrders((prev) => {
      // Same POS ticket after edit replaces the previous sale id so ← opens the live receipt.
      const next = sortPosOrdersByNumberDesc([
        entry,
        ...prev.filter(
          (row) =>
            String(row.id) !== String(entry.id) &&
            !sessionOrderMatchesBrowseNum(row, browseNum),
        ),
      ]);
      return next.slice(0, 15);
    });
    setEditBrowseIndex(0);
    // Leave editOrderNo on the completed ticket for ← browse; post-checkout advance sets the next #.
    if (!posSalesConfig.showCheckoutOnCreate) {
      if (browseNum != null) setEditOrderNo(String(browseNum));
    }
  }

  /** Keep Reprint enabled across clear-workspace / remount. */
  function markSaleForReprint(sale) {
    if (!sale?.id) return;
    completedSaleRef.current = sale;
    setCompletedSale(sale);
    rememberCompletedPosOrder(sale);
  }

  /** Blank the till right after checkout so the next ticket cannot merge into the completed cart. */
  function detachWorkspaceAfterStandaloneCheckout(sale, checkoutCart) {
    if (!standalone || sale?._previous_order_edit_finished) return;
    // Keep cart lines visible behind the payment dialog until ORDER COMPLETE → OK.
    if (paymentOpenRef.current) return;
    if (Boolean(checkoutCart?.held_order_num && checkoutCart?.superseded_sale_id)) {
      return;
    }
    const nextTicket = resolveImmediateNextPosTicket(
      checkoutCart,
      sessionPosOrders,
      sale,
      {
        localNextHint: offlineNextPosOrderNum,
        editOrderNoHint: editOrderNo,
        floatSessionId,
      },
    );
    applyFreshWorkspacePlaceholder(checkoutCart, nextTicket);
    setSelectedLineId(null);
    clearPosUiDraft();
    clearLineEntry();
    void clearLocalPosCart().catch(() => {});
  }

  function promptPreviousOrderPaymentAdjustment(delta, orderNum, options = {}) {
    return new Promise((resolve, reject) => {
      resolveEditAdjustmentRef.current = { resolve, reject };
      setEditAdjustmentDialog({
        delta,
        orderNum,
        confirmLabel: options.confirmLabel ?? "Save & continue",
      });
    });
  }

  async function ensurePreviousOrderPaymentAdjustment(cartNow, options = {}) {
    if (!cartNow?.held_order_num) return cartNow;
    if (!cartNow?.superseded_sale_id && !cartNow?.offline_client_sale_uuid) {
      return cartNow;
    }
    // Payment method / top-up / return only when the bill actually changed.
    // Offline outage can drop `_editDraftDirty` — still prompt from the delta.
    if (
      !options.force &&
      !previousOrderEditNeedsPaymentBreakdown(cartNow, editSourceSale, {
        cashRound: enablePosCashRounding,
      })
    ) {
      return cartNow;
    }
    const delta = computePreviousOrderEditPaymentDelta(editSourceSale, cartNow, {
      cashRound: enablePosCashRounding,
    });
    // No bill change → never prompt (even if a no-op keystroke left the cart dirty).
    if (!delta.type || !(Number(delta.amount) > 0)) return cartNow;
    if (previousOrderAdjustmentsMatchDelta(cartNow.payment_adjustments, delta)) return cartNow;

    // Background autosave / offline queue: never open the payment dialog mid-edit.
    // Stash a provisional cash adjustment; Alt+P / F8 still open Payment Breakdown
    // because provisional rows do not satisfy previousOrderAdjustmentsMatchDelta.
    if (options.provisional) {
      const methodRaw = String(
        cartNow.payment_method_code ?? editSourceSale?.payment_method_code ?? "CASH",
      )
        .trim()
        .toUpperCase();
      const method_code = !methodRaw || methodRaw === "CREDIT" ? "CASH" : methodRaw;
      const adjustments = [
        {
          adjustment_type: delta.type,
          method_code,
          amount: Math.round(Number(delta.amount) * 100) / 100,
          provisional: true,
        },
      ];
      const next = withEditDraftDirty({ ...cartNow, payment_adjustments: adjustments });
      cartRef.current = next;
      setCart(next);
      void savePreviousOrderEditDraft(next).catch(() => {});
      return next;
    }

    const adjustments = (
      await promptPreviousOrderPaymentAdjustment(
        delta,
        cartNow.held_order_num ?? resolvePosBrowseNumber(cartNow),
        options,
      )
    ).map((row) => {
      const { provisional: _p, _provisional: _pp, ...rest } = row ?? {};
      return rest;
    });
    const next = withEditDraftDirty({ ...cartNow, payment_adjustments: adjustments });
    cartRef.current = next;
    setCart(next);
    void savePreviousOrderEditDraft(next).catch(() => {});
    return next;
  }

  const loadCompletedPosOrders = useCallback(async () => {
    if (!enablePosOrderEdit || !standalone) return [];

    const TOMBSTONE_MIN = 9_000_000;
    const statusIn = Array.from(
      new Set([
        ...checkoutCompleteStatuses(channelWorkflow, "pos"),
        "paid",
        "completed",
        "delivered",
        "processed",
      ]),
    ).join(",");

    // Previous-order browse: today only, this cashier, current float session.
    const today = new Date().toISOString().slice(0, 10);
    const cashierId = user?.id != null ? Number(user.id) : null;
    const activeFloatId =
      floatSessionId != null && Number(floatSessionId) > 0
        ? Number(floatSessionId)
        : null;

    async function fetchRows(searchParams) {
      const res = await apiRequest("/sales", { searchParams });
      return Array.isArray(res?.data) ? res.data : [];
    }

    try {
      let rows = [];
      try {
        const baseExtra = {
            for_pos_order_edit: 1,
            channel: "pos",
            order_source: "pos",
            with_items: 0,
            sort: "-created_at",
          from_date: today,
          to_date: today,
            date_field: "placed",
          ...(cashierId != null ? { cashier_id: cashierId } : {}),
          ...(activeFloatId != null ? { float_session_id: activeFloatId } : {}),
        };
        rows = await fetchRows(
          buildPageParams({
            page: 1,
            perPage: 15,
            extra: {
              ...baseExtra,
              status_in: statusIn,
              exclude_statuses: "held,draft,cancelled,expired",
          },
        }),
      );

      if (!rows.length) {
        rows = await fetchRows(
          buildPageParams({
            page: 1,
              perPage: 15,
              extra: baseExtra,
          }),
        );
        }
      } catch {
        // Offline / slow: still show queued local sales for edit.
        rows = [];
      }

      let offlineOrders = [];
      try {
        offlineOrders = await listOfflinePendingSalesForEdit();
      } catch {
        offlineOrders = [];
      }
      // Keep unsynced sales from prior sessions visible for sync/edit, but the
      // Cash Sales # sequencer only counts the open float session (below).
      offlineOrders = offlineOrders.map((row) => ({
        ...row,
        float_session_id: row.float_session_id ?? null,
      }));

      // Synced outbox rows stay in IndexedDB (not deleted). Mirror them into browse
      // so upload does not blank Cash Sales # between pending → server list.
      let localSyncedOrders = [];
      try {
        localSyncedOrders = await listLocalSyncedSalesForBrowse();
      } catch {
        localSyncedOrders = [];
      }
      if (activeFloatId != null) {
        localSyncedOrders = localSyncedOrders.filter((row) => {
          const rowSession = Number(row.float_session_id ?? 0);
          return !(rowSession > 0 && rowSession !== activeFloatId);
        });
      }

      const offlineBrowseKeys = new Set(
        offlineOrders
          .map((row) => resolvePosSessionTicketNumber(row))
          .filter((n) => n != null)
          .map(String),
      );
      const localSyncedBrowseKeys = new Set(
        localSyncedOrders
          .map((row) => resolvePosSessionTicketNumber(row))
          .filter((n) => n != null && !offlineBrowseKeys.has(String(n)))
          .map(String),
      );
      const localSyncedIds = new Set(
        localSyncedOrders
          .map((row) => String(row?.id ?? "").trim())
          .filter((id) => id && !id.startsWith("offline:")),
      );
      const localOwnedTicketKeys = new Set([
        ...offlineBrowseKeys,
        ...localSyncedBrowseKeys,
      ]);
      const localOwnedSaleIds = new Set(localSyncedIds);

      const serverOrders = rows
        .filter((row) => row?.id != null && row?.order_num != null)
        .filter((row) => Number(row.order_num) < TOMBSTONE_MIN)
        .filter((row) => !row?.fulfillment_meta?.superseded_by_edit)
        .filter((row) => {
          if (cashierId != null) {
            const rowCashier = row.cashier_id ?? row.created_by;
            if (rowCashier != null && Number(rowCashier) !== cashierId) return false;
          }
          if (activeFloatId != null) {
            const rowSession = Number(row.float_session_id ?? 0);
            // Only exclude when the sale is stamped to a *different* open session.
            // Null/0 (legacy or remapped edits) must stay browseable by Cash Sales #.
            if (rowSession > 0 && rowSession !== activeFloatId) return false;
          }
          const source = String(row.order_source ?? row.channel ?? "pos").toLowerCase();
          if (source && source !== "pos") return false;
          const status = String(row.status ?? "").toLowerCase();
          if (["held", "draft", "cancelled", "expired"].includes(status)) return false;
          return true;
        })
        .map((row) => ({
          id: row.id,
          order_num: row.order_num,
          pos_order_num: row.pos_order_num ?? null,
          pos_order_date: row.pos_order_date ?? null,
          float_session_id: row.float_session_id ?? null,
          pos_device_id: row.pos_device_id ?? row.fulfillment_meta?.pos_device_id ?? null,
          status: row.status,
          order_total: row.order_total != null ? Number(row.order_total) : null,
          amount_paid: row.amount_paid != null ? Number(row.amount_paid) : null,
          ...(localOwnedSaleIds.has(String(row.id)) ||
          (resolvePosSessionTicketNumber(row) != null &&
            localOwnedTicketKeys.has(String(resolvePosSessionTicketNumber(row))))
            ? { _local_synced_mirror: true }
            : {}),
        }))
        .slice(0, 15);

      const orders = sortPosOrdersByNumberDesc([
        ...offlineOrders.map((row) => ({
          id: row.id,
          order_num: row.order_num,
          pos_order_num: row.pos_order_num ?? null,
          pos_order_date: row.pos_order_date ?? null,
          float_session_id: row.float_session_id ?? null,
          pos_device_id: row.pos_device_id ?? null,
          status: row.status,
          offline_pending_sync: true,
          offline_client_uuid: row.offline_client_uuid ?? row.client_sale_uuid ?? null,
        })),
        ...localSyncedOrders
          .filter((row) => {
            const ticket = resolvePosSessionTicketNumber(row);
            return ticket == null || !offlineBrowseKeys.has(String(ticket));
          })
          .map((row) => ({
            id: row.id,
            order_num: row.order_num,
            pos_order_num: row.pos_order_num ?? null,
            pos_order_date: row.pos_order_date ?? null,
            float_session_id: row.float_session_id ?? null,
            pos_device_id: row.pos_device_id ?? null,
            status: row.status,
            offline_client_uuid: row.offline_client_uuid ?? null,
            _local_synced_mirror: true,
          })),
        ...serverOrders.filter((row) => {
          const ticket = resolvePosSessionTicketNumber(row);
          if (ticket != null && offlineBrowseKeys.has(String(ticket))) return false;
          if (ticket != null && localSyncedBrowseKeys.has(String(ticket))) return false;
          if (localSyncedIds.has(String(row.id))) return false;
          return true;
        }),
        // Offline: keep already-browsed completed receipts in memory so a failed
        // lookup does not wipe them and steal their Cash Sales # as the "next" ticket.
        ...(serverOrders.length === 0
          ? (sessionPosOrdersRef.current ?? [])
              .filter((row) => {
                if (row?.id == null || isOfflinePendingSaleId(row.id)) return false;
                if (isHiddenFromPosOrderBrowse(row)) return false;
                const ticket = resolvePosSessionTicketNumber(row);
                if (ticket != null && offlineBrowseKeys.has(String(ticket))) return false;
                if (ticket != null && localSyncedBrowseKeys.has(String(ticket))) return false;
                if (localSyncedIds.has(String(row.id))) return false;
                if (serverOrders.some((s) => String(s.id) === String(row.id))) return false;
                return true;
              })
              .map((row) => ({
                id: row.id,
                order_num: row.order_num,
                pos_order_num: row.pos_order_num ?? null,
                pos_order_date: row.pos_order_date ?? null,
                float_session_id: row.float_session_id ?? null,
                pos_device_id: row.pos_device_id ?? null,
                status: row.status,
                ...(row._local_synced_mirror || row.offline_client_uuid
                  ? {
                      _local_synced_mirror: Boolean(row._local_synced_mirror),
                      offline_client_uuid: row.offline_client_uuid ?? null,
                    }
                  : {}),
              }))
          : []),
      ]).slice(0, 15);

      setSessionPosOrders(orders);
      // Server list fetch succeeded — mirror recent receipts so offline edit can reopen them.
      if (serverOrders.length > 0) {
        void prefetchServerSalesForOfflineEdit(serverOrders, {
          fetchSale: (id) => fetchPosSaleForEditRequest(id),
          limit: 15,
        });
      }
      // Restore Reprint target after remount when React state was wiped.
      setCompletedSale((prev) => {
        if (prev?.id) return prev;
        if (!orders[0]?.id) return prev;
        return orders[0];
      });
      if (orders[0]?.id) {
        const remembered = readPosLastReceipt(user?.id, user?.branch_id);
        if (!remembered?.id) {
          rememberPosLastReceipt(user?.id, user?.branch_id, orders[0]);
        }
      }
      setEditOrderNo((current) => {
        const live = cartRef.current;
        const editingPrevious = Boolean(live?.held_order_num && live?.superseded_sale_id);
        const onFreshNewOrder =
          isFreshWorkspacePlaceholder(live) ||
          (!editingPrevious && !live?.offline_client_sale_uuid);
        if (onFreshNewOrder) {
          // Prefer session-scoped next ticket — never fall back to prior-session max.
          // Include pending offline tickets even when float_session_id was omitted.
          // Always keep the on-screen next (current) — a short session list / stale
          // IndexedDB seq must not rewind New Order 32 → 14 when the link drops.
          const nextScoped = resolveFreshWorkspacePosNum(
            live,
            orders,
            null,
            null,
            activeFloatId,
          );
          const liveNext = resolvePosNextBrowseNumber(live);
          const currentNum = Number(String(current ?? "").trim());
          const candidates = [nextScoped, liveNext, currentNum]
            .map((n) => Number(n))
            .filter((n) => Number.isFinite(n) && n > 0);
          if (candidates.length) return String(Math.max(...candidates));
          if (String(current ?? "").trim()) return current;
          return "1";
        } else if (String(current ?? "").trim()) {
          return current;
        }
        const browse = resolvePosBrowseNumber(orders[0]);
        return browse != null ? String(browse) : current;
      });
      return orders;
    } catch (e) {
      const message =
        e instanceof ApiError ? dedupeErrorMessage(e.message) : "Could not load completed POS orders";
      setOrderEditError(message);
      setStatusMessage(message);
      return [];
    }
  }, [
    enablePosOrderEdit,
    standalone,
    channelWorkflow,
    user?.id,
    user?.branch_id,
    floatSessionId,
  ]);

  const clearOrderNameSearch = useCallback(() => {
    orderNameSearchSeqRef.current += 1;
    setOrderNameResults(null);
    setOrderNameLoading(false);
    setOrderNameHighlight(0);
  }, []);

  const searchPosOrdersByCustomerName = useCallback(
    async (nameQuery) => {
      const trimmed = String(nameQuery ?? "").trim();
      if (trimmed.length < 2) return [];

      const TOMBSTONE_MIN = 9_000_000;
      const needle = trimmed.toLowerCase();
      const cashierId = user?.id != null ? Number(user.id) : null;
      const activeFloatId =
        floatSessionId != null && Number(floatSessionId) > 0
          ? Number(floatSessionId)
          : null;

      let offlineMatches = [];
      try {
        const offlineOrders = await listOfflinePendingSalesForEdit();
        offlineMatches = offlineOrders
          .filter((row) => {
            if (activeFloatId == null) return true;
            return Number(row.float_session_id ?? 0) === activeFloatId;
          })
          .filter((row) => {
            const label = saleCustomerLabel(row).toLowerCase();
            const override = String(row.customer_name_override ?? "").toLowerCase();
            return label.includes(needle) || override.includes(needle);
          })
          .map(mapPosOrderNameResult);
      } catch {
        offlineMatches = [];
      }

      let serverMatches = [];
      try {
        const res = await apiRequest("/sales", {
          searchParams: buildPageParams({
            page: 1,
            perPage: 25,
            q: trimmed,
            extra: {
              for_pos_order_edit: 1,
              channel: "pos",
              order_source: "pos",
              with_items: 0,
              filter_customer: trimmed,
              sort: "-created_at",
              ...(cashierId != null ? { cashier_id: cashierId } : {}),
              ...(activeFloatId != null ? { float_session_id: activeFloatId } : {}),
            },
          }),
        });
        const rows = Array.isArray(res?.data) ? res.data : [];
        serverMatches = rows
          .filter((row) => row?.id != null)
          .filter((row) => Number(row.order_num) < TOMBSTONE_MIN)
          .filter((row) => !row?.fulfillment_meta?.superseded_by_edit)
          .filter((row) => isRestorablePosSaleForEdit(row))
          .filter((row) => {
            if (cashierId != null) {
              const rowCashier = row.cashier_id ?? row.created_by;
              if (rowCashier != null && Number(rowCashier) !== cashierId) return false;
            }
            if (activeFloatId != null) {
              const rowSession = Number(row.float_session_id ?? 0);
              // Same rule as ← browse: unstamped rows stay findable.
              if (rowSession > 0 && rowSession !== activeFloatId) return false;
            }
            return true;
          })
          .map(mapPosOrderNameResult);
      } catch {
        serverMatches = [];
      }

      const offlineIds = new Set(offlineMatches.map((row) => String(row.id)));
      const merged = [
        ...offlineMatches,
        ...serverMatches.filter((row) => !offlineIds.has(String(row.id))),
      ];
      return merged.slice(0, 25);
    },
    [user?.id, floatSessionId],
  );

  const orderNameSearchQuery = useMemo(() => {
    if (!classicLayout || !enablePosOrderEdit) return "";
    const trimmed = String(editOrderNo ?? "").trim();
    if (trimmed.length < 2) return "";
    if (looksLikePosOrderNumberLookup(trimmed)) return "";
    // Don't treat the next-ticket placeholder as a name while user hasn't edited.
    if (!orderNoUserEditedRef.current) return "";
    return trimmed;
  }, [classicLayout, enablePosOrderEdit, editOrderNo]);

  const debouncedOrderNameQuery = useDebouncedValue(orderNameSearchQuery, 300);

  useEffect(() => {
    if (!debouncedOrderNameQuery) {
      // Do not clear results here — keep the dropdown open while typing/pausing
      // until Esc, selection, empty field, or order-# lookup.
      setOrderNameLoading(false);
      return;
    }

    const seq = ++orderNameSearchSeqRef.current;
    let cancelled = false;
    setOrderNameLoading(true);
    void (async () => {
      try {
        const results = await searchPosOrdersByCustomerName(debouncedOrderNameQuery);
        if (cancelled || seq !== orderNameSearchSeqRef.current) return;
        setOrderNameResults(results);
        setOrderNameHighlight(0);
      } catch {
        if (cancelled || seq !== orderNameSearchSeqRef.current) return;
        setOrderNameResults([]);
        setOrderNameHighlight(0);
      } finally {
        if (!cancelled && seq === orderNameSearchSeqRef.current) {
          setOrderNameLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [debouncedOrderNameQuery, searchPosOrdersByCustomerName]);

  // Hydrate last receipt for Reprint when returning to POS (module switch / remount).
  useEffect(() => {
    if (!standalone || !user?.id) return;
    setCompletedSale((prev) => {
      if (prev?.id) return prev;
      return readPosLastReceipt(user.id, user.branch_id);
    });
  }, [standalone, user?.id, user?.branch_id]);

  useEffect(() => {
    lineBusyRef.current = lineBusy;
  }, [lineBusy]);

  useEffect(() => {
    cartLineSaveWaitBusyRef.current = cartLineSaveWaitBusy;
  }, [cartLineSaveWaitBusy]);

  useEffect(() => {
    // External POS unlockUiEarly: cashiers search the next SKU while the prior
    // line save finishes. Closing Find when the slow-save overlay appears wiped
    // Kamande mid-search after Sugar.
    if (!cartLineSaveWaitBusy || standalone || classicLayout) return;
    productSearchRef.current?.closeDropdown?.();
  }, [cartLineSaveWaitBusy, standalone, classicLayout]);

  useEffect(() => {
    if (!enablePosOrderEdit || !standalone) return;
    void loadCompletedPosOrders();
  }, [enablePosOrderEdit, standalone, loadCompletedPosOrders]);

  useEffect(() => {
    if (!standalone || !enablePosOrderEdit) return;
    if (offlineSyncing) return;
    if (!lastSyncMessage) return;
    // Only refresh ← browse after a successful sync. Failed retries used to reload
    // completed orders on every attempt (and reopen the pending-sync popup).
    if (!/^Synced\s+\d+/i.test(String(lastSyncMessage).trim())) return;
    void loadCompletedPosOrders();
  }, [
    standalone,
    enablePosOrderEdit,
    offlineSyncing,
    lastSyncMessage,
    loadCompletedPosOrders,
  ]);

  const closePendingSyncOverlay = useCallback(() => {
    // Treat as acknowledged so Close cannot be undone by a stale syncProgress
    // "failed" flag re-opening the dialog on the next effect pass.
    pendingSyncAlertRef.current = true;
    setPendingSyncOpen(false);
  }, []);

  useEffect(() => {
    if (!standalone) return;
    if (failedSyncOrders.length <= 0) {
      // Mid-flush progress can briefly under-count; keep the popup stable until flush ends.
      if (offlineSyncing) return;
      if (pendingSync <= 0) {
        pendingSyncAlertRef.current = false;
        setPendingSyncOpen(false);
      }
      return;
    }
    // Auto-open only when sync failed — waiting orders sync silently in the background.
    if (!pendingSyncAlertRef.current) {
      pendingSyncAlertRef.current = true;
      setPendingSyncOpen(true);
    }
  }, [standalone, pendingSync, offlineSyncing, failedSyncOrders.length]);

  /** Keep the order # box ahead of tickets already saved in pending/failed outbox rows. */
  useEffect(() => {
    if (!standalone) return undefined;
    let cancelled = false;
    void (async () => {
      const nextTicket = await peekNextPosTicketNumber(null, floatSessionId).catch(() => null);
      if (cancelled || nextTicket == null) return;
      const live = cartRef.current;
      const hasLines = (live?.lines?.length ?? 0) > 0;
      const editingPrevious = Boolean(live?.held_order_num && live?.superseded_sale_id);
      const editingQueued = isActiveOfflineEditSession(live) && Boolean(live?.offline_client_sale_uuid);
      if (hasLines || editingPrevious || editingQueued) return;
      const showing = Number(resolvePosNextBrowseNumber(live) ?? editOrderNo ?? 0);
      if (showing > 0 && showing < Number(nextTicket)) {
        applyFreshWorkspacePlaceholder(live, Number(nextTicket));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [standalone, pendingSync, failedSyncOrders.length, editOrderNo, floatSessionId]);

  /** After a failed sync, drop stale offline/edit markers so a new ticket cannot reattach to the old order. */
  useEffect(() => {
    if (!standalone) return;
    if (syncProgress?.phase !== "complete" || !(Number(syncProgress?.failed ?? 0) > 0)) return;

    const failKey = `fail:${Number(syncProgress.failed)}:${String(syncProgress.message ?? "")}`;
    if (failedSyncDetachKeyRef.current === failKey) return;

    const current = cartRef.current;

    // Never disrupt checkout, payment, or receipt print for an unrelated live ticket.
    if (
      paymentOpenRef.current ||
      busy ||
      receiptPrintStatus === "pending" ||
      isPosOfflineCheckoutInFlight()
    ) {
      return;
    }

    // Keep an explicit reopen-for-edit (has offline_edit_snapshot). Everything else
    // attached to a failed outbox must release the till for the next sale.
    if (isActiveOfflineEditSession(current) && current?.offline_edit_snapshot) {
      failedSyncDetachKeyRef.current = failKey;
      return;
    }
    if (current?.held_order_num && current?.superseded_sale_id && editedOrderHasLocalDraftChanges(current)) {
      failedSyncDetachKeyRef.current = failKey;
      return;
    }

    failedSyncDetachKeyRef.current = failKey;

    void (async () => {
      const wipeStickyIfNeeded = async (maybeCart) => {
        if (isServerPosCartId(maybeCart?.id)) {
          markServerCartConsumed(maybeCart.id);
          await wipeTemporaryCartLines(maybeCart).catch(() => {});
          return;
        }
        if (!orderBranchIdValue) return;
        try {
          const sticky = await apiRequest("/sales/carts", {
            method: "POST",
            body: {
              channel: "pos",
              order_source: "pos",
              branch_id: orderBranchIdValue,
              ...(tillId ? { till_id: tillId } : {}),
            },
            loading: false,
            reportIssues: false,
          });
          if (isServerPosCartId(sticky?.id) && (sticky.lines?.length ?? 0) > 0) {
            markServerCartConsumed(sticky.id);
            await wipeTemporaryCartLines(sticky).catch(() => {});
          }
        } catch {
          /* next scan forceEmpty will retry */
        }
      };

      const live = cartRef.current;
      if (!live) return;

      // Cashier is building a fresh offline ticket while another row failed sync —
      // scrub orphan sticky server lines only; never wipe the live workspace.
      if (isFreshOfflinePosNewSale(live)) {
        await wipeStickyIfNeeded(live);
        return;
      }

      if (isFreshWorkspacePlaceholder(live)) {
        await wipeStickyIfNeeded(live);
        return;
      }

      // Only detach when the workspace is actually tied to a failed outbox row.
      if (!cartMatchesFailedOutboxResidue(live, failedSyncOrders)) {
        return;
      }

      await clearLocalPosCart().catch(() => {});

      await wipeStickyIfNeeded(live);
      const nextPos = resolveFreshWorkspacePosNum(
        stripOfflineSaleMarkers(live),
        sessionPosOrders,
        null,
        null,
        floatSessionId,
      );
      applyFreshWorkspacePlaceholder(live, nextPos);
      setStatusMessage(
        "Sync failed for a queued sale — workspace cleared for a new order. Use Sync failed to retry.",
      );
    })();
  }, [
    standalone,
    syncProgress?.phase,
    syncProgress?.failed,
    syncProgress?.message,
    sessionPosOrders,
    floatSessionId,
    orderBranchIdValue,
    tillId,
    busy,
    receiptPrintStatus,
    failedSyncOrders,
  ]);

  // Keep IndexedDB Available qty fresh (every ~60s + on tab focus). Search stays local.
  // Any overlay tick (this interval, offline-support hook, or warm) rematerializes Find.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    if (offlineMode) return undefined;
    let cancelled = false;
    const branchId = productBranchParams?.branch_id ?? user?.branch_id ?? null;

    const applyStockToOpenSearch = () => {
      if (cancelled) return;
      setSearchResults((prev) => {
        if (!prev?.length) return prev;
        let changed = false;
        const next = prev.map((row) => {
          const code = row?.product_code;
          if (!code) return row;
          const fresh = getPosSearchProduct(code);
          if (!fresh || productStockFieldsMissing(fresh)) return row;
          if (productStockOverlaySame(row, fresh)) return row;
          changed = true;
          return mergeProductStockFields(row, fresh);
        });
        return changed ? next : prev;
      });
    };

    const unsub = subscribePosOfflineCatalogStock(() => {
      applyStockToOpenSearch();
    });

    const tick = (force = false) => {
      if (cancelled) return;
      void refreshPosOfflineCatalogStock({ force, branchId }).catch(() => {});
    };

    tick(false);
    // First stock overlay is awaited in prepare() on workspace open.
    // The branch-aware refresh above corrects the catalog when Create Order selects
    // a branch other than the user's default. Interval / focus stay TTL-gated.
    const timer = window.setInterval(() => tick(false), POS_OFFLINE_STOCK_TTL_MS);
    const onFocus = () => tick(false);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick(false);
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      unsub();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [offlineMode, productBranchParams?.branch_id, user?.branch_id]);

  // Create Order: pick up Live/Fast search mode without a full page reload.
  useEffect(() => {
    if (standalone) return undefined;
    void refreshCapabilities({ maxAgeMs: 0 }).catch(() => {});
    return undefined;
  }, [standalone, refreshCapabilities]);

  // When the offline catalog refreshes, apply new prices to open cart lines.
  // Pause while offline, and also while a continued offline / queued-edit cart is open
  // so reconnect does not rewrite prices mid-sale.
  useEffect(() => {
    if (!standalone || offlineMode) return undefined;
    let cancelled = false;

    async function syncCatalogPricesToCart() {
      const activeCart = cartRef.current;
      if (!activeCart?.lines?.length) return;
      if (
        activeCart.offline ||
        activeCart.offline_client_sale_uuid ||
        activeCart.held_order_num ||
        activeCart.superseded_sale_id ||
        activeCart.restored_from_local_held_id
      ) {
        return;
      }
      try {
        const warm = await warmPosOfflineCatalog({ force: false });
        if (cancelled || warm.skipped) return;
        const codes = [
          ...new Set((activeCart.lines ?? []).map((l) => l.product_code).filter(Boolean)),
        ];
        const productMeta = {};
        const rows = await getPosOfflineProducts(codes);
        for (const row of rows) {
          if (row?.product_code) productMeta[row.product_code] = row;
        }
        if (cancelled || !Object.keys(productMeta).length) return;
        applyLiveCartCatalogPricesRef.current?.(productMeta);
      } catch {
        /* ignore background price refresh */
      }
    }

    void syncCatalogPricesToCart();
    const timer = window.setInterval(() => {
      void syncCatalogPricesToCart();
    }, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [standalone, offlineMode, lastSyncMessage]);

  useEffect(() => {
    if (!classicLayout) return;
    const live = new Set((cart?.lines ?? []).map((line) => String(line.id)));
    setSelectedLineIds((prev) => {
      const next = new Set([...prev].filter((id) => live.has(id)));
      return next.size === prev.size ? prev : next;
    });
    if (selectedLineId != null && !live.has(String(selectedLineId))) {
      setSelectedLineId(null);
    }
  }, [cart?.lines, classicLayout, selectedLineId, setSelectedLineIds]);

  useEffect(() => {
    const lineCount = cart?.lines?.length ?? 0;
    const prevCount = prevCartLineCountRef.current;
    prevCartLineCountRef.current = lineCount;
    if (lineCount <= prevCount) return;

    const scrollToLatest = () => {
      if (classicLayout) {
        const el = classicCartTableScrollRef.current;
        if (!el) return;
        // Scroll only inside the cart pane — never scrollIntoView (that jumps
        // outer layout and can pin the scan box at the top of the screen).
        el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
        return;
      }
      const el = cartLinesScrollRef.current;
      if (!el) return;
      el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    };

    requestAnimationFrame(() => {
      scrollToLatest();
      // Second frame: layout may grow after the new row paints.
      requestAnimationFrame(scrollToLatest);
    });
  }, [cart?.lines?.length, classicLayout]);

  const cartSummary = useMemo(() => {
    const rows = cart?.lines ?? [];
    const lineDiscounts = rows.reduce((sum, line) => sum + Number(line.discount_given ?? 0), 0);
    const net = enablePosCashRounding
      ? rows.reduce((sum, line) => sum + posCashLineAmount(line.amount ?? 0), 0)
      : rows.reduce((sum, line) => sum + Number(line.amount ?? 0), 0);
    const vat = rows.reduce((sum, line) => sum + Number(line.product_vat ?? 0), 0);
    const orderDiscountRaw =
      showOrderDiscountInput || enableVouchers
        ? orderDiscountDraft !== ""
          ? Math.max(0, parseDecimalInput(orderDiscountDraft))
          : Number(cart?.order_discount ?? 0)
        : 0;
    const orderDiscount = Math.min(Math.max(0, orderDiscountRaw), net);
    const grossTotal = Math.max(0, net - orderDiscount);
    const voucherPayment = Math.max(0, Number(cart?.voucher_payment_amount ?? 0));
    const pointsPayment = Math.max(0, Number(cart?.points_payment_amount ?? 0));
    const mpesaPayment = Math.max(0, Number(cart?.mpesa_payment_amount ?? 0));
    const amountDue = Math.max(0, grossTotal - voucherPayment - pointsPayment - mpesaPayment);
    return {
      subtotal: net + lineDiscounts,
      lineDiscounts,
      orderDiscount,
      discounts: lineDiscounts + orderDiscount,
      vat,
      total: enablePosCashRounding ? roundLightStoresAmount(grossTotal) : grossTotal,
      voucherPayment,
      pointsPayment,
      mpesaPayment,
      amountDue: enablePosCashRounding ? roundLightStoresAmount(amountDue) : amountDue,
    };
  }, [
    cart?.lines,
    cart?.order_discount,
    cart?.voucher_payment_amount,
    cart?.points_payment_amount,
    cart?.mpesa_payment_amount,
    orderDiscountDraft,
    showOrderDiscountInput,
    enablePosCashRounding,
    enableVouchers,
  ]);

  cartSummaryRef.current = cartSummary;
  productByCodeRef.current = productByCode;
  sellWholesaleRef.current = sellWholesale;

  // Keep cartRef in sync with React state without clobbering a newer mutation
  // that already painted cartRef (fast delete/qty/swap before re-render).
  useLayoutEffect(() => {
    const liveSeq = Number(cartRef.current?._local_mutation_seq ?? 0);
    const stateSeq = Number(cart?._local_mutation_seq ?? 0);
    if (stateSeq >= liveSeq) {
      cartRef.current = cart;
    }
  }, [cart]);

  // Publish live TemporaryCart occupancy so outbox sync defers instead of wiping
  // an online mid-sale (IDB active cart is often empty for TemporaryCart tills).
  useLayoutEffect(() => {
    if (!standalone) {
      clearLiveTemporaryCartOccupancy();
      return undefined;
    }
    let published = cart;
    if (
      !previousOrderEditSessionRef.current &&
      (cart?.held_order_num || cart?.superseded_sale_id || cart?.previous_order_edit)
    ) {
      const cleaned = stripLeakedPreviousOrderEditForNewSale(cart);
      cartRef.current = cleaned;
      setCart(cleaned);
      published = cleaned;
    }
    setLiveTemporaryCartOccupancy(published);
    return undefined;
  }, [standalone, cart]);

  useEffect(() => {
    if (!standalone) return undefined;
    const heartbeat = window.setInterval(() => {
      setLiveTemporaryCartOccupancy(cartRef.current);
    }, 60_000);
    return () => {
      window.clearInterval(heartbeat);
      clearLiveTemporaryCartOccupancy();
      clearPosFreshWorkspaceSyncHold();
    };
  }, [standalone]);

  const kraFiscalizeOnPosCheckout = useMemo(
    () =>
      shouldSubmitKraOnCheckout(
        capabilities?.module_settings,
        capabilities,
        cartSummary?.total ?? cartSummary?.amountDue,
        "pos",
      ),
    [capabilities, cartSummary?.total, cartSummary?.amountDue],
  );

  /** Previous-order edits finish with Alt+P (KRA and non-KRA). F10 is not required online. */
  const instantAutoEditSync = useMemo(() => {
    if (!standalone || !isCartEditSession) return false;
    return true;
  }, [standalone, isCartEditSession]);

  /** KRA-on previous-order edit: print without QR; fiscalize on background outbox sync. */
  const kraEditBackgroundFiscalize = useMemo(() => {
    if (!standalone || !isCartEditSession) return false;
    return shouldSubmitKraOnCheckout(
      capabilities?.module_settings,
      capabilities,
      cartSummary?.total ?? cartSummary?.amountDue,
      "pos",
    );
  }, [
    standalone,
    isCartEditSession,
    capabilities,
    cartSummary?.total,
    cartSummary?.amountDue,
  ]);

  const paymentPanelBillTotal = useMemo(() => cartSummary.amountDue, [cartSummary.amountDue]);

  const previousOrderEditAdjustment = useMemo(() => {
    if (!isCartEditSession) return null;
    // Untouched previous orders must use the normal payment panel (or Alt+P reprint),
    // never top-up/return breakdown.
    if (
      !previousOrderEditNeedsPaymentBreakdown(cart, editSourceSale, {
        cashRound: enablePosCashRounding,
      })
    ) {
      return null;
    }
    const delta = computePreviousOrderEditSignedDelta(editSourceSale, cart, {
      cashRound: enablePosCashRounding,
    });
    if (!delta.type || !(Number(delta.amount) > 0)) return null;
    return {
      ...delta,
      orderNum: resolvePosBrowseNumber(cart) ?? null,
    };
  }, [isCartEditSession, editSourceSale, cart, enablePosCashRounding]);
  const previousOrderEditReadyToPrint = useMemo(() => {
    if (!instantAutoEditSync || !isCartEditSession) return false;
    // Autosave for *this* edit only — global pendingSync must not block Print/Alt+P.
    if (editAutosaveBusy) return false;
    if (editedOrderHasLocalDraftChanges(cart)) return false;
    return (cart?.lines?.length ?? 0) > 0;
  }, [instantAutoEditSync, isCartEditSession, editAutosaveBusy, cart]);

  // Classic External POS: full theme palette on the cashier desk.
  // Leaving POS restores sidebar + button org theme (backoffice keeps default surfaces).
  useEffect(() => {
    if (!classicLayout) return undefined;
    const previous = getTheme();
    const forceLight = !isDarkClassicPosTheme(posThemeTemplate);
    if (forceLight) applyTheme("light");
    if (isDarkClassicPosTheme(posThemeTemplate)) applyTheme("dark");
    applyClassicPosDocumentTheme(posThemeTemplate, posThemeColors);
    return () => {
      applyTheme(previous);
      applyOrgErpSidebarTheme(erpThemeTemplate, erpThemeColors, { mode: previous });
    };
  }, [classicLayout, posThemeTemplate, posThemeColors, erpThemeTemplate, erpThemeColors]);

  useEffect(() => {
    if (cart?.discount_approval_pending && cart?.discount_approval_request?.discount_amount != null) {
      const pending = Number(cart.discount_approval_request.discount_amount);
      setOrderDiscountDraft(pending > 0 ? String(pending) : "");
      return;
    }
    const value = Number(cart?.order_discount ?? 0);
    setOrderDiscountDraft(value > 0 ? String(value) : "");
  }, [cart?.id, cart?.order_discount, cart?.discount_approval_pending, cart?.discount_approval_request]);

  const loadHeldOrdersCount = useCallback(async () => {
    try {
      const localCount = await countLocalHeldOrders();
      let serverCount = 0;
      try {
        const res = await apiRequest("/sales", {
          searchParams: { per_page: 1, "filter[status]": "held" },
          loading: false,
          reportIssues: false,
        });
        serverCount = Number(res.total ?? (res.data ?? []).length ?? 0);
      } catch {
        serverCount = 0;
      }
      setHeldOrdersCount(localCount + serverCount);
    } catch (e) {
      if (isAbortError(e)) return;
      setHeldOrdersCount(0);
    }
  }, []);

  useEffect(() => {
    loadHeldOrdersCount();
  }, [loadHeldOrdersCount]);

  // Classic: after leave auto-hold, prompt restore/delete on next POS open.
  useEffect(() => {
    if (!classicLayout || !standalone) return undefined;
    const pending = peekAutoHeldOrder();
    if (!pending?.localHeldId && !pending?.saleId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        if (pending.localHeldId && isLocalHeldId(pending.localHeldId)) {
          const park = await getLocalHeldOrder(pending.localHeldId);
          if (cancelled) return;
          if (!park) {
            clearAutoHeldOrder();
            return;
          }
          setAutoHeldPrompt({
            localHeldId: park.id,
            holdLabel: park.hold_label ?? pending.holdLabel,
            saleId: null,
            orderNum: null,
          });
          return;
        }

        const sale = await apiRequest(`/sales/${pending.saleId}`);
        if (cancelled) return;
        if (String(sale?.status ?? "").toLowerCase() !== "held") {
          clearAutoHeldOrder();
          return;
        }
        setAutoHeldPrompt({
          saleId: pending.saleId,
          orderNum: sale.pos_order_num ?? pending.orderNum ?? null,
          localHeldId: null,
          holdLabel: null,
        });
      } catch {
        if (!cancelled) clearAutoHeldOrder();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [classicLayout, standalone]);

  const cartActionPending = busy || lineBusy;

  const beginPreviousOrderLoading = useCallback((
    message = "Loading previous order…",
    { detail = "Restoring lines and payment details…", soft = false } = {},
  ) => {
    previousOrderLoadingDepthRef.current += 1;
    setPreviousOrderLoadingMessage(message);
    setPreviousOrderLoadingDetail(detail);
    setPreviousOrderLoadingSoft(Boolean(soft));
    setPreviousOrderLoading(true);
    closeProductSearchDropdown();
    searchInputRef.current?.blur?.();
    defaultScanFocusDoneRef.current = false;
  }, []);

  const endPreviousOrderLoading = useCallback(() => {
    previousOrderLoadingDepthRef.current = Math.max(0, previousOrderLoadingDepthRef.current - 1);
    if (previousOrderLoadingDepthRef.current === 0) {
      setPreviousOrderLoading(false);
      setPreviousOrderLoadingSoft(false);
      defaultScanFocusDoneRef.current = false;
    }
  }, []);

  const posOverlayBlocksScan =
    floatDeclareDialogOpen ||
    floatDetailsOpen ||
    recordExpenseOpen ||
    paymentOpen ||
    saveOrderOpen ||
    heldOrdersOpen ||
    pendingSyncOpen ||
    leaveGuardOpen ||
    priceCheckerOpen ||
    zReportOpen ||
    xReportOpen ||
    closeSessionOpen ||
    discountReasonDialogOpen ||
    Boolean(autoHeldPrompt) ||
    Boolean(editAdjustmentDialog) ||
    Boolean(ticketSyncConflict) ||
    preparingNextOpen ||
    (previousOrderLoading && !previousOrderLoadingSoft) ||
    Boolean(autoHeldBusy);

  // Hide Find while payment / modal overlays own the till — never while a line
  // save is in flight. unlockUiEarly clears the entry so the cashier can search
  // the next SKU; folding cartLineSaveWaitBusy here made item #2 unselectable
  // until reload when the save gate stuck or ran long.
  const suppressProductSearchDropdown = posOverlayBlocksScan;

  /** Block switching to Accounts / other applications while outbox sales are uploading. */
  const blocksWorkspaceSwitch = useMemo(() => {
    if (!standalone) return false;
    return pendingSync > 0 || offlineSyncing || failedSyncOrders.length > 0;
  }, [standalone, pendingSync, offlineSyncing, failedSyncOrders.length]);

  const workspaceSwitchBlockedMessage = useMemo(() => {
    if (offlineSyncing && pendingSync > 0) {
      return `Uploading ${pendingSync} sale${pendingSync === 1 ? "" : "s"} — wait for sync to finish before switching applications.`;
    }
    if (offlineSyncing) {
      return "Sale upload in progress — wait for sync to finish before switching applications.";
    }
    if (failedSyncOrders.length > 0) {
      return `Unsynced sale${failedSyncOrders.length === 1 ? "" : "s"} on this till — open Pending sync to retry or delete before switching applications.`;
    }
    if (pendingSync > 0) {
      return `Pending sync has ${pendingSync} sale${pendingSync === 1 ? "" : "s"} to upload — wait for sync to finish before switching applications.`;
    }
    return "Sync in progress. Wait for sync to finish before switching workspace.";
  }, [offlineSyncing, pendingSync, failedSyncOrders.length]);

  const posPendingOutboxUploadActive = blocksWorkspaceSwitch;

  posOverlayBlocksScanRef.current = posOverlayBlocksScan;

  const posSearchSuspended =
    posOverlayBlocksScan || preparingNextOpen || Boolean(autoHeldBusy);

  const orderEditBusy = busy || previousOrderLoading;
  /** Blocks cart qty/swap only on hard waits — soft previous-order load still allows edits. */
  const cartInteractionBusy =
    busy ||
    (previousOrderLoading && !previousOrderLoadingSoft) ||
    Boolean(ticketSyncConflict);

  useEffect(() => {
    if (!posSearchSuspended) return undefined;
    focusSearchAfterAdd.current = false;
    // Overlay flicker must never blur or wipe mid-type. Dropdown hide is handled by
    // suppressProductSearchDropdown — leave the draft and focus alone while typing.
    const activeQuery = String(
      searchInputRef.current?.value ?? searchQueryRef.current ?? "",
    ).trim();
    if (!activeQuery) {
      closeProductSearchDropdown();
      setSearchResults([]);
    }
    defaultScanFocusDoneRef.current = false;
    return undefined;
  }, [posSearchSuspended]);

  useEffect(() => {
    if (cartActionPending || posSearchSuspended || !focusSearchAfterAdd.current) return;
    focusSearchAfterAdd.current = false;
    const frame = window.requestAnimationFrame(() => {
      if (posOverlayBlocksScanRef.current) return;
      focusPosScanInput({ selectAll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [cartActionPending, posSearchSuspended]);

  const posShellReady = !sessionLoading && uomById.size > 0;
  usePageNavigationReady(posShellReady);

  // Default keyboard focus: Scan code so cashiers can start searching/scanning immediately.
  useEffect(() => {
    if (!standalone) return undefined;
    if (!posShellReady || cart == null) return undefined;

    if (posOverlayBlocksScan) {
      // Re-focus scan after till float / other overlays close.
      defaultScanFocusDoneRef.current = false;
      return undefined;
    }

    if (defaultScanFocusDoneRef.current) return undefined;

    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (
      active &&
      active !== document.body &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.tagName === "SELECT" ||
        active.isContentEditable)
    ) {
      if (active === searchInputRef.current) {
        defaultScanFocusDoneRef.current = true;
      }
      return undefined;
    }

    defaultScanFocusDoneRef.current = true;
    const frame = window.requestAnimationFrame(() => {
      if (posOverlayBlocksScanRef.current) return;
      focusPosScanInput({ selectAll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    standalone,
    posShellReady,
    cart,
    posOverlayBlocksScan,
  ]);

  const loadPosReferenceData = useCallback(async () => {
    // UOMs unblock the shell first; VATs hydrate after so first paint stays lean.
    const uoms = await fetchUomsCached();
    const uomMap = new Map();
    for (const u of uoms) uomMap.set(String(u.id), u);
    setUomById(uomMap);

    const vats = await fetchVatsCached().catch(() => []);
    const vatMap = new Map();
    for (const v of vats) vatMap.set(String(v.id), v);
    setVatById(vatMap);
    return { uomMap, vatMap };
  }, []);

  const retailPackageInflightRef = useRef(new Map());

  const ensureRetailPackages = useCallback(async (productCodes, { force = false } = {}) => {
    const wanted = [
      ...new Set(
        (productCodes ?? [])
          .map((c) => String(c ?? "").trim())
          .filter((code) => {
            if (!code) return false;
            if (force) return true;
            return retailByCodeRef.current[code] === undefined;
          }),
      ),
    ];
    if (!wanted.length) return;

    if (force) {
      for (const code of wanted) {
        delete retailByCodeRef.current[code];
      }
    }

    const waitExisting = [];
    const toFetch = [];
    for (const code of wanted) {
      const inflight = retailPackageInflightRef.current.get(code);
      if (inflight) waitExisting.push(inflight);
      else toFetch.push(code);
    }

    let fetchPromise = Promise.resolve();
    if (toFetch.length) {
      // Track in-flight without nulling the cache — null made search/entry flash
      // wholesale-only prices, then jump when markup arrived.
      fetchPromise = (async () => {
        try {
          const rows = await fetchRetailPackagesForProductCodes(toFetch);
          for (const code of toFetch) {
            if (retailByCodeRef.current[code] === undefined) {
              retailByCodeRef.current[code] = null;
            }
          }
          for (const row of rows ?? []) {
            if (row?.product_code) retailByCodeRef.current[row.product_code] = row;
          }
          setRetailByCode({ ...retailByCodeRef.current });
        } catch {
          for (const code of toFetch) {
            if (retailByCodeRef.current[code] === undefined) {
              retailByCodeRef.current[code] = null;
            }
          }
          setRetailByCode({ ...retailByCodeRef.current });
        } finally {
          for (const code of toFetch) {
            retailPackageInflightRef.current.delete(code);
          }
        }
      })();
      for (const code of toFetch) {
        retailPackageInflightRef.current.set(code, fetchPromise);
      }
    }

    await Promise.all([...waitExisting, fetchPromise]);
  }, []);

  useEffect(() => {
    loadPosReferenceData().catch(() => {});
  }, [loadPosReferenceData]);

  useEffect(() => {
    if (!cart?.lines?.length || uomById.size === 0) return;
    const missing = [
      ...new Set(
        cart.lines
          .map((l) => l.product_code)
          .filter((code) => code && !productByCodeRef.current[code]),
      ),
    ];
    const cartCodes = cart.lines.map((l) => l.product_code).filter(Boolean);
    void ensureRetailPackages(cartCodes);
    if (!missing.length) return;
    let cancelled = false;

    async function hydrateMissingProducts() {
      const fromOffline = {};
      // Previous-order / offline carts: fill from IndexedDB first so qty/swap work
      // without waiting on product GETs that fail when the link is down.
      if (
        standalone &&
        (offlineMode ||
          usesPosLocalDraftLineEdits(cart) ||
          usesLocalPosCartWorkspace(cart))
      ) {
        try {
          const rows = await getPosOfflineProducts(missing);
          for (const row of rows) {
            if (cancelled) return;
            if (row?.product_code && isSellableCatalogProduct(row)) {
              fromOffline[row.product_code] = enrichProductForLpo(row, uomById, vatById);
            }
          }
        } catch {
          /* ignore */
        }
        if (cancelled) return;
        if (Object.keys(fromOffline).length) {
          for (const [code, product] of Object.entries(fromOffline)) {
            productByCodeRef.current[code] = productByCodeRef.current[code] ?? product;
          }
          setProductByCode((prev) => ({ ...fromOffline, ...prev }));
        }
      }

      const stillMissing = missing.filter((code) => !productByCodeRef.current[code]);
      if (!stillMissing.length || cancelled) return;

      const rows = await mapWithConcurrency(
        stillMissing,
        (code) =>
          apiRequest(`/products/${encodeURIComponent(code)}`, {
            searchParams: productBranchParams,
          }).catch(() => null),
        4,
      );
      if (cancelled) return;
      setProductByCode((prev) => {
        const next = { ...prev };
        for (const row of rows) {
          if (row?.product_code) {
            const enriched = enrichProductForLpo(row, uomById, vatById);
            next[row.product_code] = enriched;
            productByCodeRef.current[row.product_code] = enriched;
          }
        }
        return next;
      });
    }

    void hydrateMissingProducts();
    return () => {
      cancelled = true;
    };
  }, [
    cart?.lines,
    cart?.offline,
    cart?.offline_client_sale_uuid,
    cart?.held_order_num,
    cart?.superseded_sale_id,
    uomById,
    vatById,
    productBranchParams,
    ensureRetailPackages,
    standalone,
    offlineMode,
  ]);

  const loadCashierCart = useCallback(async (options = {}) => {
    const skipEditDraftRestore = Boolean(options.skipEditDraftRestore);
    // Fresh till workspace: sticky TemporaryCart must not bring back failed-sync lines.
    const forceEmpty = Boolean(options.forceEmpty);
    // When false, fetch/create only — caller decides whether to paint (hold/print clear).
    const applyState = options.applyState !== false;
    if (!orderBranchIdValue) return null;
    if (standalone && offlineMode) {
      const current = cartRef.current;
      // Mid-sale outage: keep the open workspace lines — do not rebuild/copy the cart.
      if (
        current &&
        (current.lines?.length > 0 || current.held_order_num)
      ) {
        if (current.offline) return current;
        const local = await continueOpenCartThroughOutage(current, offlineOutageSeed());
        const presented = presentLocalOfflineCart(local);
        if (applyState) {
          cartRef.current = presented;
          setCart(presented);
        }
        return presented;
      }
      const local = await loadOrCreateLocalPosCart({
        branch_id: orderBranchIdValue,
        till_id: tillId,
        float_session_id: floatSessionId,
      });
      const presented = presentLocalOfflineCart(local);
      if (applyState) {
        cartRef.current = presented;
        setCart(presented);
      }
      return presented;
    }
    const body = {
      channel,
      order_source: standalone ? "pos" : "backoffice",
      branch_id: orderBranchIdValue,
    };
    if (tillId) body.till_id = tillId;
    if (usesRouteMarkup) {
      body.route_id = Number(selectedRouteId);
    }
    const created = await apiRequest("/sales/carts", {
      method: "POST",
      body,
    });
    let full = Array.isArray(created?.lines)
      ? created
      : await apiRequest(`/sales/carts/${created.id}`);

    // Resume a previous-order edit draft from local cache (lines edited before refresh).
    if (!skipEditDraftRestore && !forceEmpty) {
      try {
        const draft = await loadPreviousOrderEditDraft();
        if (
          draft?.server_cart_id &&
          String(draft.server_cart_id) === String(full?.id) &&
          draft.held_order_num &&
          Array.isArray(draft.lines) &&
          draft.lines.length > 0
        ) {
          const resumed = {
            ...full,
            held_order_num: draft.held_order_num,
            superseded_sale_id: draft.superseded_sale_id ?? full.superseded_sale_id,
            order_discount: draft.order_discount ?? full.order_discount,
            ...(Array.isArray(draft.payment_adjustments) && draft.payment_adjustments.length
              ? { payment_adjustments: draft.payment_adjustments }
              : {}),
            lines: draft.lines,
            ...(draft._editDraftDirty ? { _editDraftDirty: true } : {}),
          };
          if (applyState) {
            beginPreviousOrderEditSession();
            cartRef.current = resumed;
            setCart(resumed);
            if (showRouteOrderUi && resumed?.route_id) {
              const route = routes.find((r) => r.id === resumed.route_id);
              appliedRouteMarkupRef.current = Number(route?.route_markup_price ?? 0);
            } else {
              appliedRouteMarkupRef.current = 0;
            }
          }
          return resumed;
        }
      } catch {
        // Ignore draft restore failures — fall through to server cart.
      }
    }

    if (
      forceEmpty &&
      standalone &&
      isServerPosCartId(full?.id) &&
      ((full.lines?.length ?? 0) > 0 || full.held_order_num || full.superseded_sale_id)
    ) {
      full = await wipeTemporaryCartLines(full);
    }
    if (forceEmpty) {
      full = stripLeakedPreviousOrderEditForNewSale(stripOfflineSaleMarkers(full));
    } else if (
      full?.held_order_num &&
      (full.superseded_sale_id || full.offline_client_sale_uuid) &&
      (full.lines?.length ?? 0) > 0
    ) {
      beginPreviousOrderEditSession();
    }

    if (applyState) {
      // Never blank an in-flight scan: TemporaryCart create/wipe can finish after
      // paintOptimisticOn. Merge is O(lines) — no extra network.
      const live = cartRef.current;
      const filteredFullLines = filterServerCartLines(full?.lines);
      const toApply =
        cartHasOptimisticLines(live)
          ? {
              ...full,
              lines: mergePreservedOptimisticLines(filteredFullLines, live.lines, cartMergeOptions()),
              next_pos_order_num: raisePosNextTicketNumber(
                full?.next_pos_order_num,
                live?.next_pos_order_num,
                editOrderNo,
                offlineNextPosOrderNum,
              ),
              next_order_num: full?.next_order_num ?? live?.next_order_num,
            }
          : {
              ...full,
              lines: filteredFullLines,
              next_pos_order_num: raisePosNextTicketNumber(
                full?.next_pos_order_num,
                live?.next_pos_order_num,
                editOrderNo,
                offlineNextPosOrderNum,
              ),
            };
      cartRef.current = toApply;
      setCart(toApply);
      if (showRouteOrderUi && toApply?.route_id) {
        const route = routes.find((r) => r.id === toApply.route_id);
        appliedRouteMarkupRef.current = Number(route?.route_markup_price ?? 0);
      } else {
        appliedRouteMarkupRef.current = 0;
      }
      return toApply;
    }
    return full;
  }, [
    channel,
    standalone,
    offlineMode,
    orderBranchIdValue,
    tillId,
    floatSessionId,
    showRouteOrderUi,
    usesRouteMarkup,
    selectedRouteId,
    routes,
    editOrderNo,
    offlineNextPosOrderNum,
  ]);

  const recoverMissingServerCart = useCallback(async () => {
    markServerCartConsumed(cartRef.current?.id);
    await clearLocalPosCart().catch(() => {});
    await clearPreviousOrderEditDraft().catch(() => {});
    return loadCashierCart({ skipEditDraftRestore: true });
  }, [loadCashierCart]);

  const refreshCart = useCallback(async (cartId) => {
    try {
      const updated = await apiRequest(`/sales/carts/${cartId}`, POS_CART_REQUEST);
      const lines = filterServerCartLines(updated?.lines);
      const next = { ...updated, lines };
      cartRef.current = next;
      setCart(next);
      return next;
    } catch (e) {
      if (
        isMissingTemporaryCartError(e) &&
        cartRef.current?.held_order_num &&
        cartRef.current?.superseded_sale_id
      ) {
        const saleId = cartRef.current.superseded_sale_id;
        const restoreDeviceId = posDeviceIdForRestoreRequest(
          editSourceSale ?? cartRef.current,
        );
        const restored = await apiRequest(`/sales/orders/${saleId}/restore-to-cart`, {
          method: "POST",
          body: {
            replace: true,
            ...(restoreDeviceId ? { pos_device_id: restoreDeviceId } : {}),
          },
          ...POS_CART_REQUEST,
        });
        const presented =
          presentRestoredEditCart(restored, editSourceSale ?? { id: saleId }) ?? restored;
        cartRef.current = presented;
        setCart(presented);
        return presented;
      }
      if (isMissingTemporaryCartError(e)) {
        markServerCartConsumed(cartId);
        return recoverMissingServerCart();
      }
      throw e;
    }
  }, [editSourceSale, recoverMissingServerCart]);

  /** After reconnect, push a local offline cart onto a fresh server cart so lines survive. */
  const materializeOfflineCartOnServer = useCallback(
    async (localCart, options = {}) => {
      const applyToWorkspace = options.applyToWorkspace !== false;
      if (!orderBranchIdValue || !localCart?.lines?.length) {
        return loadCashierCart();
      }
      if (materializeInflightRef.current) {
        const inflight = await materializeInflightRef.current;
        if (applyToWorkspace && inflight && isServerPosCartId(inflight.id)) {
          const live = cartRef.current;
          if (!isServerPosCartId(live?.id)) {
            cartRef.current = inflight;
            setCart(inflight);
          }
        }
        return inflight;
      }

      const task = (async () => {
        // Previous-order edits must restore onto the original sale — never POST a blank
        // TemporaryCart (that drops superseded_sale_id and mints a new order on checkout).
        if (
          localCart.held_order_num &&
          localCart.superseded_sale_id &&
          !localCart.offline_client_sale_uuid
        ) {
          const saleId = Number(localCart.superseded_sale_id);
          const restored = await apiRequest(`/sales/orders/${saleId}/restore-to-cart`, {
            method: "POST",
            body: { replace: true },
            ...POS_CART_REQUEST,
          });
          const linePayload = (localCart.lines ?? [])
            .filter((line) => line?.product_code && Number(line.quantity) > 0)
            .map((line) => {
              const qty = Number(line.quantity);
              const unitPrice = Number(line.unit_price ?? 0);
              return {
                product_code: line.product_code,
                quantity: qty,
                unit_price: Number.isFinite(unitPrice) ? unitPrice : 0,
                display_unit_price:
                  line.display_unit_price != null ? Number(line.display_unit_price) : undefined,
                uom: line.uom ?? undefined,
                on_wholesale_retail: Number(line.on_wholesale_retail ?? 0) ? 1 : 0,
                discount_given: Number(line.discount_given ?? 0) || 0,
                product_vat: line.product_vat != null ? Number(line.product_vat) : undefined,
                amount: line.amount != null ? Number(line.amount) : undefined,
              };
            });
          let serverCart = restored;
          if (linePayload.length || Number(localCart.order_discount ?? 0)) {
            serverCart = await apiRequest(`/sales/carts/${restored.id}/lines`, {
              method: "PUT",
              body: {
                lines: linePayload,
                order_discount: Number(localCart.order_discount ?? 0) || 0,
              },
              ...POS_CART_REQUEST,
            });
          }
          const withMarkers = {
            ...(normalizeCartResponse(serverCart) ?? serverCart),
            held_order_num: localCart.held_order_num,
            superseded_sale_id: saleId,
          };
          if (Array.isArray(localCart.payment_adjustments)) {
            withMarkers.payment_adjustments = localCart.payment_adjustments;
          }
          void clearLocalPosCart().catch(() => {});
          if (applyToWorkspace) {
            cartRef.current = withMarkers;
            setCart(withMarkers);
          }
          return withMarkers;
        }

        const body = {
          channel: localCart.channel ?? channel ?? "pos",
          order_source: "pos",
          branch_id:
            localCart.held_order_num && localCart.superseded_sale_id
              ? localCart.branch_id ?? orderBranchIdValue
              : orderBranchIdValue ?? localCart.branch_id,
        };
        if (localCart.till_id ?? tillId) body.till_id = localCart.till_id ?? tillId;
        let serverCart = await apiRequest("/sales/carts", {
          method: "POST",
          body,
          ...POS_CART_REQUEST,
        });

        const linePayload = (localCart.lines ?? [])
          .filter((line) => line?.product_code && Number(line.quantity) > 0)
          .map((line) => {
            const qty = Number(line.quantity);
            const unitPrice = Number(line.unit_price ?? 0);
            return {
              product_code: line.product_code,
              quantity: qty,
              unit_price: Number.isFinite(unitPrice) ? unitPrice : 0,
              display_unit_price:
                line.display_unit_price != null ? Number(line.display_unit_price) : undefined,
              uom: line.uom ?? undefined,
              on_wholesale_retail: Number(line.on_wholesale_retail ?? 0) ? 1 : 0,
              discount_given: Number(line.discount_given ?? 0) || 0,
              product_vat: line.product_vat != null ? Number(line.product_vat) : undefined,
              amount: line.amount != null ? Number(line.amount) : undefined,
            };
          });

        if (linePayload.length) {
          serverCart = await apiRequest(`/sales/carts/${serverCart.id}/lines`, {
            method: "PUT",
            body: {
              lines: linePayload,
              order_discount: Number(localCart.order_discount ?? 0) || 0,
            },
            ...POS_CART_REQUEST,
          });
        }

        const customerPatch = {
          ...(localCart.customer_num != null ? { customer_num: localCart.customer_num } : {}),
          ...(localCart.customer_name_override
            ? { customer_name_override: localCart.customer_name_override }
            : {}),
          ...(localCart.customer_phone ? { customer_phone: localCart.customer_phone } : {}),
        };
        if (Object.keys(customerPatch).length > 0) {
          serverCart = { ...serverCart, ...customerPatch };
          void apiRequest(`/sales/carts/${serverCart.id}`, {
            method: "PATCH",
            body: customerPatch,
            ...POS_CART_REQUEST,
          }).catch(() => {
            /* customer optional */
          });
        }

        void clearLocalPosCart().catch(() => {});

        const payFields = [
          "mpesa_payment_amount",
          "mpesa_transaction_code",
          "mpesa_phone",
          "voucher_payment_amount",
          "points_payment_amount",
          "amount_paid",
        ];
        const withLocalMeta = { ...(normalizeCartResponse(serverCart) ?? serverCart) };
        for (const key of payFields) {
          if (localCart?.[key] != null && localCart[key] !== "") {
            withLocalMeta[key] = localCart[key];
          }
        }
        if (localCart.restored_from_local_held_id) {
          withLocalMeta.restored_from_local_held_id = localCart.restored_from_local_held_id;
          Object.assign(withLocalMeta, overlayFrozenHeldCartLines(withLocalMeta, localCart));
        }
        if (localCart.restored_from_hold_label) {
          withLocalMeta.restored_from_hold_label = localCart.restored_from_hold_label;
        }

        if (applyToWorkspace) {
          cartRef.current = withLocalMeta;
          setCart(withLocalMeta);
        }
        return withLocalMeta;
      })();

      materializeInflightRef.current = task;
      try {
        return await task;
      } finally {
        if (materializeInflightRef.current === task) {
          materializeInflightRef.current = null;
        }
      }
    },
    [orderBranchIdValue, tillId, loadCashierCart, channel],
  );

  const applyAdvisedDiscountsToCart = useCallback(async () => {
    if (!cart?.id || !advisedDiscountLines.length || applyingAdvisedDiscounts) return;

    setApplyingAdvisedDiscounts(true);
    try {
      const advisedByCode = buildAdvisedDiscountMap(advisedDiscountLines);
      let latestCart = cart;

      for (const line of cart.lines ?? []) {
        const code = String(line.product_code ?? "").trim();
        if (!code || !advisedByCode.has(code)) continue;

        const lineRef = serverPersistedCartLineRef(line) ?? cartLineRef(line);
        if (!lineRef) continue;
        const advisedPerUnit = advisedByCode.get(code);
        const product = productByCode?.[code] ?? null;
        const retailPackage = getRetailPackage(code);
        const packQty = Number(
          cartLinePackQtyForDiscount(line, product, retailPackage),
        );
        const qtyForDiscount = packQty > 0 ? packQty : Number(line.quantity ?? 0);
        const updated = await apiRequest(`/sales/carts/${cart.id}/lines/${lineRef}`, {
          method: "PATCH",
          body: {
            discount_given: lineDiscountTotal(advisedPerUnit, qtyForDiscount),
            quantity: line.quantity,
            on_wholesale_retail: line.on_wholesale_retail,
            update_no: latestCart.update_no,
          },
          ...POS_CART_REQUEST,
        });
        latestCart = applyCartMutationResponse(latestCart, updated, cartMergeOptions({ targetLineRef: lineRef }));
      }

      await refreshCart(cart.id);
      notifySuccess("Advised discounts applied to each line.");
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Could not apply advised discounts.");
    } finally {
      setApplyingAdvisedDiscounts(false);
    }
  }, [advisedDiscountLines, applyingAdvisedDiscounts, cart, productByCode, refreshCart, retailByCode]);

  const ensureCart = useCallback(async () => {
    const current = cartRef.current;
    if (!orderBranchIdValue && !current?.branch_id) {
      return null;
    }
    // Background previous-order edit briefly owns TemporaryCart. Keep selling on a
    // local workspace so sync cannot merge old lines into the live till.
    if (
      standalone &&
      isBackgroundPreviousOrderEditSyncActive() &&
      !isPreviousOrderEditSession(current) &&
      !isActiveOfflineEditSession(current)
    ) {
      if (current?.offline && Array.isArray(current.lines)) return current;
      const local = await continueOpenCartThroughOutage(
        current && (current.lines?.length > 0 || current.id === "pending-fresh")
          ? current
          : {
              id: "pending-fresh",
              channel,
              lines: [],
              branch_id: orderBranchIdValue,
              till_id: tillId,
              float_session_id: floatSessionId,
            },
        offlineOutageSeed(),
      );
      const presented = presentLocalOfflineCart(local);
      cartRef.current = presented;
      setCart(presented);
      return presented;
    }
    if (
      standalone &&
      current &&
      isServerPosCartId(current.id) &&
      getBackgroundPreviousOrderEditSyncCartId() != null &&
      Number(current.id) === Number(getBackgroundPreviousOrderEditSyncCartId()) &&
      !isPreviousOrderEditSession(current)
    ) {
      // Same TemporaryCart id the background edit is using — do not POST into it.
      const local = await continueOpenCartThroughOutage(
        { ...current, lines: current.lines ?? [] },
        offlineOutageSeed(),
      );
      const presented = presentLocalOfflineCart(local);
      cartRef.current = presented;
      setCart(presented);
      return presented;
    }
    if (
      standalone &&
      current &&
      (await cartHasStaleFailedOutboxAttachment(current))
    ) {
      await clearLocalPosCart().catch(() => {});
      if (isServerPosCartId(current.id)) {
        markServerCartConsumed(current.id);
        await wipeTemporaryCartLines(current).catch(() => {});
      }
      const nextPos = resolveImmediateNextPosTicket(
        stripOfflineSaleMarkers(current),
        sessionPosOrders,
        null,
        {
          localNextHint: offlineNextPosOrderNum,
          editOrderNoHint: editOrderNo,
          floatSessionId,
        },
      );
      applyFreshWorkspacePlaceholder(current, nextPos);
      return loadCashierCart({ skipEditDraftRestore: true, forceEmpty: true });
    }
    if (standalone && offlineMode) {
      if (current?.offline && Array.isArray(current.lines)) return current;
      if (current && (current.lines?.length > 0 || current.held_order_num)) {
        const local = await continueOpenCartThroughOutage(current, offlineOutageSeed());
        const presented = presentLocalOfflineCart(local);
        cartRef.current = presented;
        setCart(presented);
        return presented;
      }
      return loadCashierCart();
    }
    // Back online: never call the API with the local "active" cart id.
    // Detached previous-order edits (`edit:123`) stay local until sync restores a TemporaryCart.
    if (
      standalone &&
      current?.held_order_num &&
      current?.superseded_sale_id &&
      !isServerPosCartId(current.id) &&
      !current.offline &&
      !current.offline_client_sale_uuid
    ) {
      return current;
    }
    if (standalone && (current?.offline || (current && !isServerPosCartId(current.id)))) {
      // Optimistic F8 / post-sale placeholder — always finish TemporaryCart bootstrap.
      // Do not treat pending-fresh + optimistic lines as an offline cart to materialize
      // (that wiped the row and re-priced markup in the background).
      if (current?.id === "pending-fresh") {
        const pendingOptimistic = (current.lines ?? []).filter((line) => line?._optimistic);
        let bootstrapped = null;
        if (freshCartBootstrapRef.current) {
          bootstrapped = await freshCartBootstrapRef.current.catch(() => null);
        }
        if (!bootstrapped || !isServerPosCartId(bootstrapped.id)) {
          // applyState:false — paint once below after optional wipe + optimistic merge.
          bootstrapped = await loadCashierCart({
            skipEditDraftRestore: true,
            forceEmpty: true,
            applyState: false,
          });
        }
        if (
          bootstrapped &&
          isServerPosCartId(bootstrapped.id) &&
          ((bootstrapped.lines?.length ?? 0) > 0 ||
            isServerCartConsumed(bootstrapped.id) ||
            bootstrapped.held_order_num ||
            bootstrapped.superseded_sale_id)
        ) {
          // Sticky cart still held previous-order / failed-sync lines — wipe before
          // the first new-order POST or Sugar 2kg lands twice (optimistic + leftover).
          bootstrapped = await wipeTemporaryCartLines(bootstrapped);
        }
        if (bootstrapped && pendingOptimistic.length) {
          // Keep the instantly painted rows while TemporaryCart finishes creating.
          const merged = {
            ...bootstrapped,
            lines: mergePreservedOptimisticLines(
              bootstrapped.lines,
              current.lines,
              cartMergeOptions(),
            ),
          };
          adoptLiveServerCart(merged.id);
          cartRef.current = merged;
          setCart(merged);
          return merged;
        }
        if (bootstrapped) {
          adoptLiveServerCart(bootstrapped.id);
          cartRef.current = bootstrapped;
          setCart(bootstrapped);
        }
        return bootstrapped;
      }
      // Open sale already continuing locally after an outage — keep it.
      // Rematerializing onto TemporaryCart re-POSTed lines and duplicated items.
      // Includes queued offline edits (offline_client_sale_uuid) after reconnect.
      if (
        usesLocalPosCartWorkspace(current) &&
        (current.lines?.length > 0 ||
          current.held_order_num ||
          current.offline_client_sale_uuid)
      ) {
        return current;
      }
      if (current?.lines?.length > 0 || current?.held_order_num) {
        try {
          return await materializeOfflineCartOnServer(current);
        } catch (e) {
          console.warn("Could not rehydrate offline cart after reconnect", e);
          notifyError(
            e instanceof Error
              ? e.message
              : "Could not restore cart online. Starting a fresh server cart.",
          );
        }
      }
      return loadCashierCart();
    }
    if (
      current?.id &&
      isServerPosCartId(current.id) &&
      isServerCartConsumed(current.id)
    ) {
      return recoverMissingServerCart();
    }
    // Trust the live TemporaryCart for line adds. A GET refresh here races
    // optimistic UI and briefly drops/replaces lines (cart flicker).
    if (current?.id && isServerPosCartId(current.id) && current.channel === channel) {
      return current;
    }
    return loadCashierCart();
  }, [
    channel,
    orderBranchIdValue,
    loadCashierCart,
    recoverMissingServerCart,
    standalone,
    offlineMode,
    tillId,
    floatSessionId,
    sessionPosOrders,
    materializeOfflineCartOnServer,
    editOrderNo,
    offlineNextPosOrderNum,
  ]);

  function enqueueCartCommit(task) {
    const generation = cartCommitGenerationRef.current;
    cartCommitPendingRef.current += 1;
    const wrapped = async () => {
      // Drop only when the workspace was invalidated (F8 / post-sale / hold).
      // Do NOT skip pending-fresh — first qty Enter must call ensureCart inside the task.
      if (generation !== cartCommitGenerationRef.current) {
        // finishSwap may have armed this before enqueue — never leave it stuck.
        swapCommitInFlightRef.current = false;
        return;
      }
      return task();
    };
    const run = cartCommitChainRef.current
      .then(wrapped, wrapped)
      .finally(() => {
        cartCommitPendingRef.current = Math.max(0, cartCommitPendingRef.current - 1);
        // If release was skipped while this commit was still pending, clear the gate now.
        releaseCartLineMutationGate();
      });
    // Keep the chain alive after failures, and never leave void callers unhandled.
    cartCommitChainRef.current = run.catch(() => {});
    // Return `run` (not the swallowed catch) so awaiters see task failures.
    return run;
  }

  /**
   * Blocking overlay while a queued cart line save runs (add / qty / F12 / swap / delete).
   * Nested calls share one overlay so rapid Enter does not clear it early.
   * While open, scan/add/shortcuts must wait — otherwise delete→add races revive lines.
   */
  const lineSaveOverlayDepthRef = useRef(0);
  function armCartLineMutationGate() {
    cartLineMutationGateRef.current = true;
  }
  function releaseCartLineMutationGate() {
    // Do not wait on cartLineSaveWaitBusyRef — React busy can lag one frame after
    // overlay finally and left the Scan/Add gate stuck until a full reload.
    if (
      lineSaveOverlayDepthRef.current <= 0 &&
      cartCommitPendingRef.current <= 0
    ) {
      cartLineMutationGateRef.current = false;
    }
  }
  /** True while an overlay/commit is actually running (excludes Delete-key pre-arm). */
  function isCartLineSaveBusy() {
    return (
      lineSaveOverlayDepthRef.current > 0 ||
      cartCommitPendingRef.current > 0 ||
      cartLineSaveWaitBusyRef.current ||
      cartLineSaveWaitBusy
    );
  }
  function isCartLineSaveBlocking() {
    return cartLineMutationGateRef.current || isCartLineSaveBusy();
  }
  /**
   * unlockUiEarly already painted the line and cleared the entry. Free Scan/Add
   * immediately so Sugar → Kamande is not stuck on "finishing cart update…" while
   * TemporaryCart / IndexedDB finish in the background. enqueueCartCommit still
   * serializes the network writes; entryParkActiveRef blocks twin Enter.
   */
  function releaseLineSaveUiForNextSku() {
    lineBusyRef.current = false;
    setLineBusy(false);
    cartLineMutationGateRef.current = false;
  }
  /**
   * Heal a drifted gate (pending/depth already 0 but Scan/Add still blocked).
   * Call from pick / Add so a hung prior save cannot strand the till.
   */
  function healStuckCartLineSaveGate() {
    if (
      lineSaveOverlayDepthRef.current <= 0 &&
      cartCommitPendingRef.current <= 0
    ) {
      cartLineMutationGateRef.current = false;
      if (lineBusyRef.current) {
        lineBusyRef.current = false;
        setLineBusy(false);
      }
    }
  }
  async function runWithLineSaveOverlay(task, opts = {}) {
    armCartLineMutationGate();
    lineSaveOverlayDepthRef.current += 1;
    const outer = lineSaveOverlayDepthRef.current === 1;
    if (outer) {
      lineBusyRef.current = true;
      setLineBusy(true);
    }
    try {
      if (outer) {
        return await runBlockingTask(task, {
          message: "Updating cart…",
          detail: "Queued cart save — please wait until it finishes.",
          settleMs: 0,
          ...opts,
        });
      }
      return await task();
    } finally {
      lineSaveOverlayDepthRef.current = Math.max(0, lineSaveOverlayDepthRef.current - 1);
      if (lineSaveOverlayDepthRef.current === 0) {
        lineBusyRef.current = false;
        setLineBusy(false);
        // Outer overlay finished — free Scan/Add even if pending accounting lagged.
        if (cartCommitPendingRef.current <= 0) {
          cartLineMutationGateRef.current = false;
        } else {
          releaseCartLineMutationGate();
        }
      } else {
        releaseCartLineMutationGate();
      }
    }
  }

  /** Flip dirty only after a real qty / swap / add / remove — never on F12-only reprice. */
  function markPreviousOrderDraftDirtyNow() {
    const current = cartRef.current;
    if (!isPreviousOrderEditSession(current) || current._editDraftDirty) return;
    const next = withEditDraftDirty(current);
    cartRef.current = next;
    setCart(next);
    // Online previous-order edits debounce into the outbox; queued offline sales
    // mirror into the outbox on every saveLocalPosCart.
    if (current.superseded_sale_id && !current.offline_client_sale_uuid) {
      scheduleEditedOrderAutosave();
    }
  }

  /**
   * @param {"qty" | "swap" | "add"} kind
   * @param {string} [message] Optional detail, e.g. "Quantity updated from 5kg to 2kg"
   * @returns {Promise<void>}
   */
  function notePreviousOrderEditSuccess(kind, message) {
    if (!isPreviousOrderEditSession(cartRef.current)) return Promise.resolve();
    const wasDirty = Boolean(cartRef.current._editDraftDirty);
    markPreviousOrderDraftDirtyNow();
    const dirty = cartRef.current;
    // First real edit: queue outbox immediately. Later edits debounce — callers often
    // already persisted the draft; forcing queue every time double-flushed sync.
    let persistPromise = Promise.resolve();
    if (dirty) {
      if (!wasDirty) {
        persistPromise = persistPreviousOrderLocalDraft(dirty, { immediate: true });
      } else {
        scheduleEditedOrderAutosave();
        persistPromise = persistPreviousOrderLocalDraft(dirty, { immediate: false });
      }
    }
    if (kind === "qty") {
      const msg = message || "Quantity updated successfully";
      notifySuccess(msg);
      setStatusMessage(msg);
    } else if (kind === "swap") {
      const msg = message || "Item changed successfully";
      notifySuccess(msg);
      setStatusMessage(msg);
    } else if (kind === "add") {
      const msg = message || "Item added successfully";
      notifySuccess(msg);
      setStatusMessage(msg);
    }
    return persistPromise;
  }

  function announceQuantityUpdated(fromLabel, toLabel) {
    const msg = formatQuantityUpdatedSuccess(fromLabel, toLabel);
    notifySuccess(msg);
    setStatusMessage(msg);
    return msg;
  }

  function announceItemChanged(fromName, toName) {
    const msg = formatItemChangedSuccess(fromName, toName);
    notifySuccess(msg);
    setStatusMessage(msg);
    return msg;
  }

  async function persistPreviousOrderLocalDraft(nextCart, { immediate = false } = {}) {
    if (!isPreviousOrderEditSession(nextCart)) {
      return;
    }
    // Offline / queued-edit carts persist via saveLocalPosCart (mirrors outbox).
    if (nextCart.offline || nextCart.offline_client_sale_uuid) {
      try {
        await saveLocalPosCart({
          ...nextCart,
          id: "active",
          offline: true,
          lines: (nextCart.lines ?? []).map((l) => ({
            ...l,
            client_line_id: l.client_line_id ?? l.update_code ?? l.id,
          })),
        });
      } catch (e) {
        console.error("Failed to persist offline previous-order draft", e);
      }
      return;
    }
    // Online previous-order edit: local draft + outbox upsert (immediate for qty/swap).
    try {
      await savePreviousOrderEditDraft(nextCart);
    } catch (e) {
      console.error("Failed to save previous-order edit draft", e);
    }
    if (!editedOrderHasLocalDraftChanges(nextCart)) return;
    // queuePreviousOrderEditOutboxNow reads cartRef — sync it to nextCart first so
    // empty Clear / last-line delete queues a cancel, not the stale cart with lines.
    cartRef.current = nextCart;
    if (immediate) {
      try {
        await queuePreviousOrderEditOutboxNow({ force: true, cart: nextCart });
      } catch (e) {
        console.error("Failed to upsert previous-order outbox after edit", e);
        scheduleEditedOrderAutosave({ immediate: true });
      }
      return;
    }
    scheduleEditedOrderAutosave({ immediate: false });
  }

  /**
   * After a previous-order edit syncs, keep editing on the local cart and point
   * superseded_sale_id at the new live sale. Do NOT call restore-to-cart here —
   * that re-cancels the order and makes it vanish from Sales & Orders / X/Z maths
   * for the whole remaining edit session.
   *
   * Empty-line cancel sync returns status=cancelled — leave the edit session.
   */
  async function refreshPreviousOrderEditCartAfterSync(sale, { workspaceGeneration } = {}) {
    if (!sale?.id || !standalone) return;
    if (skipEditAutosaveRef.current) return;
    const active = cartRef.current;
    if (!active?.held_order_num || !active?.superseded_sale_id) return;
    if (isFreshWorkspacePlaceholder(active)) return;
    // Finish/print already moved on — never repaint the edited ticket.
    if (
      workspaceGeneration != null &&
      freshWorkspaceGenerationRef.current !== workspaceGeneration
    ) {
      return;
    }

    // Match by org S# or Cash Sales # — edit checkout mints a new sale id under the same ticket.
    const sameTicket =
      Number(active.held_order_num) === Number(sale.order_num) ||
      (active.pos_order_num != null &&
        sale.pos_order_num != null &&
        Number(active.pos_order_num) === Number(sale.pos_order_num));
    if (!sameTicket) return;

    if (String(sale.status ?? "").toLowerCase() === "cancelled") {
      skipEditAutosaveRef.current = true;
      try {
        await clearPreviousOrderEditDraft().catch(() => {});
        markSaleForReprint(sale);
        setEditSourceSale(null);
        setCompletedSale(sale);
        // Drop edit markers first so F8/fresh bootstrap does not prompt to leave edit.
        const cleared = stripPreviousOrderEditSession({
          ...active,
          lines: [],
          payment_adjustments: undefined,
          _editDraftDirty: undefined,
        });
        cartRef.current = cleared;
        setCart(cleared);
        await startFreshWorkspace();
        setStatusMessage(
          `Cash Sales #${formatPosBrowseLabel({
            pos_order_num: sale.pos_order_num,
          })} cancelled — return recorded.`,
        );
        if (enablePosOrderEdit) {
          void loadCompletedPosOrders();
        }
      } finally {
        skipEditAutosaveRef.current = false;
      }
      return;
    }

    const keepDirty = editedOrderHasLocalDraftChanges(active);
    const base = isServerPosCartId(active.id)
      ? detachPreviousOrderEditCartId(active)
      : active;
    const next = {
      ...base,
      // Detached edit cart — next sync restores from this live sale id once.
      server_sale_id: sale.id,
      superseded_sale_id: sale.id,
      held_order_num: Number(sale.order_num),
      // Baseline for the next top-up/return is the total just synced (never lock 0
      // when the prior sale still has tenders / a previous locked total).
      original_order_total: (() => {
        const resolved = resolvePreviousOrderEditPriorTotal(sale, active);
        if (resolved > 0.009) return resolved;
        const prev = Math.round(Number(active.original_order_total ?? 0) * 100) / 100;
        return prev > 0.009 ? prev : Math.round(Number(sale.order_total ?? 0) * 100) / 100;
      })(),
      ...(sale.pos_order_num != null
        ? { pos_order_num: Number(sale.pos_order_num) }
        : {}),
      ...(sale.pos_order_date ? { pos_order_date: sale.pos_order_date } : {}),
      ...(keepDirty ? { _editDraftDirty: true } : {}),
    };
    const normalized = keepDirty ? next : stripPreviousOrderDraftMarkers(next);
    cartRef.current = normalized;
    setCart(normalized);
    setEditSourceSale(sale);
    // Keep ← / Cash Sales # browse on the live revised sale (edit checkout mints a new id).
    // Re-apply after list refresh so a slow/empty API response cannot wipe the ticket.
    rememberCompletedPosOrder(sale);
    void savePreviousOrderEditDraft(normalized).catch(() => {});
    if (enablePosOrderEdit) {
      void loadCompletedPosOrders().finally(() => {
        rememberCompletedPosOrder(sale);
      });
    }
    if (keepDirty) {
      scheduleEditedOrderAutosave();
    }
  }

  async function waitForCartLineSavesToFinish() {
    await cartCommitChainRef.current.catch(() => {});
    // Callers inside runWithLineSaveOverlay must not invoke this — lineBusy is held
    // by that overlay until finally (polling it burned ~5s after classic qty/swap).
    if (
      !lineBusyRef.current &&
      cartCommitPendingRef.current <= 0 &&
      lineSaveOverlayDepthRef.current <= 0
    ) {
      return;
    }
    await new Promise((resolve) => {
      const startedAt = Date.now();
      const tick = () => {
        if (
          (!lineBusyRef.current &&
            cartCommitPendingRef.current <= 0 &&
            lineSaveOverlayDepthRef.current <= 0) ||
          Date.now() - startedAt > 5000
        ) {
          resolve();
          return;
        }
        window.setTimeout(tick, 40);
      };
      tick();
    });
  }

  /** Drop stale `_optimistic` paint flags once the commit chain is idle (F10 must not soft-fail). */
  function adoptCartWithoutOptimisticFlags(cartNow) {
    if (!cartHasOptimisticLines(cartNow)) return cartNow;
    const cleaned = {
      ...cartNow,
      lines: (cartNow.lines ?? []).map((line) => {
        if (!line?._optimistic) return line;
        const { _optimistic: _drop, ...rest } = line;
        return rest;
      }),
    };
    cartRef.current = cleaned;
    setCart(cleaned);
    return cleaned;
  }

  function closeProductSearchDropdown() {
    productSearchRef.current?.closeDropdown?.();
  }

  function resetProductSearchField() {
    productSearchRef.current?.clearDraft?.();
    updateSearchQuery("");
    lastHitsQueryRef.current = "";
    setSearchResults([]);
  }

  /** Close Scan search and stop it from reclaiming focus while a modal is opening. */
  function parkScanForOverlay() {
    posOverlayBlocksScanRef.current = true;
    focusSearchAfterAdd.current = false;
    closeProductSearchDropdown();
    setSearchResults([]);
    searchInputRef.current?.blur?.();
  }

  /**
   * Close F10 checkout. Hard-locked while open:
   * - `user-cancel` — Esc or Cancel Payment only
   * - `sale-finished` — ORDER COMPLETE → OK / auto-continue / previous-order finish
   * - `guard` — refuse untouched previous-order / sync-guard (close without "cancelled" tone)
   * Any other caller (prepare-next race, F8, restore, stale print) is ignored so
   * cashiers never lose the payment screen while typing amounts or pressing Page Down.
   */
  function closePaymentDialog({ reason = null } = {}) {
    if (!paymentOpenRef.current) {
      setPaymentOpen(false);
      return true;
    }
    if (reason !== "user-cancel" && reason !== "sale-finished" && reason !== "guard") {
      return false;
    }
    paymentOpenRef.current = false;
    setPosPaymentDialogOpen(false);
    receiptPrintStatusRef.current = null;
    setPaymentOpen(false);
    setReceiptPrintStatus(null);
    openCompletePaymentInFlightRef.current = false;
    if (lineBusyRef.current) {
      lineBusyRef.current = false;
      setLineBusy(false);
    }
    return true;
  }

  function previousOrderUntouchedCheckoutMessage() {
    // Pending / failed outbox must never change this message or block the till —
    // unsynced receipts stay in background sync UI only.
    return "No updates on this receipt — close payment and print with Alt+P, or edit qty/items first.";
  }

  function healPreviousOrderEditMarkers(cartNow) {
    if (!previousOrderEditSessionRef.current) return cartNow;
    if (
      cartNow?.held_order_num &&
      !cartNow.superseded_sale_id &&
      !cartNow.offline_client_sale_uuid &&
      editSourceSale?.id
    ) {
      return {
        ...cartNow,
        superseded_sale_id: Number(editSourceSale.id),
      };
    }
    return cartNow;
  }

  /** True when F10 must not open a full new-sale CHECKOUT on a loaded receipt. */
  function isUntouchedPreviousOrderCheckout(cartNow) {
    if (!previousOrderEditSessionRef.current) return false;
    const healed = healPreviousOrderEditMarkers(cartNow);
    if (!isPreviousOrderEditSession(healed) && !(editSourceSale?.id && healed?.held_order_num)) {
      return false;
    }
    if (
      previousOrderEditNeedsPaymentBreakdown(healed, editSourceSale, {
        cashRound: enablePosCashRounding,
      })
    ) {
      return false;
    }
    // Real line edits with no tender delta still must not re-checkout the full bill.
    return true;
  }

  /** Open the F10 payment dialog once — safe against keydown+keyup double fire. */
  function openPaymentDialog(options = {}) {
    if (mixtureDraft.length > 0) {
      setPaymentError("Finish or cancel the mixture before completing the sale.");
      return false;
    }
    const allowPreviousOrderAdjustment = options.allowPreviousOrderAdjustment === true;
    let activeCart = healPreviousOrderEditMarkers(cartRef.current ?? cart);
    if (activeCart !== (cartRef.current ?? cart)) {
      cartRef.current = activeCart;
      setCart(activeCart);
    }

    if (!allowPreviousOrderAdjustment && isUntouchedPreviousOrderCheckout(activeCart)) {
      flashPosShortcutMessage(previousOrderUntouchedCheckoutMessage(), { error: false });
      setPaymentError(null);
      return false;
    }

    paymentOpenRef.current = true;
    paymentOpenedAtRef.current = Date.now();
    setPosPaymentDialogOpen(true);
    // Drop leftover "printed" from the previous ticket so F10 keyup cannot treat
    // this newly opened checkout as ORDER COMPLETE and immediately close it.
    receiptPrintStatusRef.current = null;
    parkScanForOverlay();
    // Discard uncommitted entry row. F10 while focus is on qty would otherwise blur-commit
    // and merge a second bag after payment already opened on the 1-bag total.
    setLineForm(EMPTY_LINE);
    setSelectedProduct(null);
    selectedProductRef.current = null;
    entryParkActiveRef.current = false;
    setSelectedProductCode(null);
    clearSuppressNextEntryQtyEnter();
    resetProductSearchField();
    setUnitPriceTouched(false);
    setReceiptPrintStatus(null);
    setPaymentError(null);
    setPaymentDialogSession((n) => n + 1);
    setPaymentOpen(true);
    return true;
  }

  function assertPaymentDialogClosed(actionLabel = "continue") {
    if (!paymentOpenRef.current) return true;
    const message = `Cancel payment first (Esc or Cancel Payment), then ${actionLabel}.`;
    setStatusMessage(message);
    if (standalone) notifyError(message);
    return false;
  }

  function focusClassicProductSearch({ forceSelectAll = false } = {}) {
    closeProductSearchDropdown();
    window.requestAnimationFrame(() => {
      focusPosScanInput({ selectAll: true, forceSelectAll });
    });
  }

  /** Focus Scan code only — used after Esc closes overlays without clearing the entry row. */
  function focusScanCode() {
    focusClassicProductSearch({ forceSelectAll: true });
  }

  /** After a line is added: return keyboard to Scan code for the next item. */
  function focusScanAfterItemAdded() {
    focusSearchAfterAdd.current = true;
    closeProductSearchDropdown();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!focusSearchAfterAdd.current) return;
        focusSearchAfterAdd.current = false;
        // Prefer the live input; fall back to PosProductSearch.focusInput if remounted.
        focusPosScanInput({ selectAll: true });
        if (
          typeof document !== "undefined" &&
          searchInputRef.current &&
          document.activeElement !== searchInputRef.current
        ) {
          productSearchRef.current?.focusInput?.({ selectAll: true });
        }
      });
    });
  }

  function clearSuppressNextEntryQtyEnter() {
    suppressNextEntryQtyEnterRef.current = false;
    if (suppressNextEntryQtyEnterClearTimerRef.current != null) {
      window.clearTimeout(suppressNextEntryQtyEnterClearTimerRef.current);
      suppressNextEntryQtyEnterClearTimerRef.current = null;
    }
    if (suppressNextEntryQtyEnterKeyupRef.current) {
      window.removeEventListener("keyup", suppressNextEntryQtyEnterKeyupRef.current, true);
      suppressNextEntryQtyEnterKeyupRef.current = null;
    }
  }

  /**
   * Swallow qty/swap Enter only while the Search/barcode Enter key is still down
   * (same physical key leaking after focus). Keyup + short grace clears so a
   * second Enter can add default qty. Async barcode park after keyup uses grace only.
   */
  function armSuppressNextEntryQtyEnter() {
    clearSuppressNextEntryQtyEnter();
    suppressNextEntryQtyEnterRef.current = true;
    const startGraceClear = (ms) => {
      if (suppressNextEntryQtyEnterClearTimerRef.current != null) {
        window.clearTimeout(suppressNextEntryQtyEnterClearTimerRef.current);
      }
      suppressNextEntryQtyEnterClearTimerRef.current = window.setTimeout(() => {
        clearSuppressNextEntryQtyEnter();
      }, ms);
    };
    if (!enterKeyHeldRef.current) {
      // Originating Enter already released (barcode await) — do not block confirm.
      startGraceClear(80);
      return;
    }
    const onKeyUp = (e) => {
      if (e.key !== "Enter") return;
      window.removeEventListener("keyup", onKeyUp, true);
      suppressNextEntryQtyEnterKeyupRef.current = null;
      startGraceClear(80);
    };
    suppressNextEntryQtyEnterKeyupRef.current = onKeyUp;
    window.addEventListener("keyup", onKeyUp, true);
    startGraceClear(500);
  }

  /** Park keyboard on Classic entry qty after Find/select (Enter adds the line). */
  function scheduleFocusEntryQty(opts = {}) {
    // Cancel any pending "focus Scan after add" so it cannot steal qty focus.
    focusSearchAfterAdd.current = false;
    // Do not default a time window here — that swallowed a fast confirm Enter.
    // Keyboard leak uses suppressNextEntryQtyEnterRef; Add twins use handleAddLine.
    const ignoreEnterMs = opts.ignoreEnterMs ?? 0;
    if (ignoreEnterMs > 0) {
      ignoreEntryQtyEnterUntilRef.current = Date.now() + Math.max(0, ignoreEnterMs);
    }
    const gen = ++entryQtyFocusGenRef.current;
    const focusQty = () => {
      if (gen !== entryQtyFocusGenRef.current) return false;
      const el = qtyInputRef.current;
      if (!el || el.disabled) return false;
      el.focus({ preventScroll: true });
      el.select?.();
      return typeof document !== "undefined" && document.activeElement === el;
    };
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (focusQty()) return;
        window.setTimeout(() => {
          if (focusQty()) return;
          window.setTimeout(() => focusQty(), 80);
        }, 40);
      });
    });
  }

  function cancelScheduledEntryQtyFocus() {
    entryQtyFocusGenRef.current += 1;
  }

  function clearClassicEntryFields(opts = {}) {
    const onlyProductCode = opts.onlyProductCode;
    // unlockUiEarly clears the entry immediately, then commitCartLine awaits
    // TemporaryCart / IndexedDB. A second clear after that await must not wipe
    // the next SKU the cashier already parked or typed into Find.
    if (onlyProductCode != null && entryParkActiveRef.current) {
      const parkedCode = String(selectedProductRef.current?.product_code ?? "");
      if (parkedCode && parkedCode !== String(onlyProductCode)) {
        return false;
      }
    }
    if (onlyProductCode != null) {
      const draft = String(productSearchRef.current?.getDraftValue?.() ?? "").trim();
      if (
        draft &&
        draft.toLowerCase() !== String(onlyProductCode).toLowerCase()
      ) {
        return false;
      }
    }
    cancelScheduledEntryQtyFocus();
    clearSuppressNextEntryQtyEnter();
    setLineForm(EMPTY_LINE);
    setSelectedProductCode(null);
    setSelectedProduct(null);
    selectedProductRef.current = null;
    entryParkActiveRef.current = false;
    lastEntryQtyCommitRef.current = { key: null, at: 0 };
    lastAddLineDedupeRef.current = { key: null, at: 0 };
    resetProductSearchField();
    setUnitPriceTouched(false);
    setEditingLineId(null);
    setEditingLineRef(null);
    setSelectedLineId(null);
    closeProductSearchDropdown();
    focusScanAfterItemAdded();
    return true;
  }

  /**
   * Late clear after awaits. When unlockUiEarly already cleared at paint, only
   * reinforce Scan focus — never reset Find (that wiped item #2 search).
   */
  function clearEntryAfterLineCommit(productCode, { unlockUiEarly = false } = {}) {
    if (unlockUiEarly) {
      if (!entryParkActiveRef.current) {
        focusScanAfterItemAdded();
      }
      return;
    }
    clearClassicEntryFields({ onlyProductCode: productCode });
  }

  /** Drop swap draft / replacing chrome so the next Enter is a normal qty edit. */
  function clearSwapChrome() {
    swapDraftRef.current = null;
    setSwapDraft(null);
    replaceTargetSnapshotRef.current = null;
    setReplacingLineId(null);
    replacingLineIdRef.current = null;
  }

  useEffect(() => {
    if (!orderBranchIdValue) return;
    let cancelled = false;
    setCart(null);
    loadCashierCart().catch(() => {
      if (!cancelled) setCart(null);
    });
    return () => {
      cancelled = true;
    };
    // Only remount when channel/branch changes — not when offlineMode flips
    // (that would wipe an open mid-sale cart). Outage continue keeps the sale in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [channel, orderBranchIdValue]);

  // Mid-sale outage: keep the open sale in place. Do not copy/rebuild the cart into
  // IndexedDB (that raced classic line adds and created duplicate rows). Quietly mark
  // the workspace as local-only; completed-order sync is what waits for reconnect.
  // Also raise the on-device Cash Sales counter to the UI next so a blank New Order 32
  // does not allocate from a stale IndexedDB seq (e.g. print #14) after the drop.
  const wasOfflineModeRef = useRef(offlineMode);
  useEffect(() => {
    if (!standalone) return;
    const wasOffline = wasOfflineModeRef.current;
    wasOfflineModeRef.current = offlineMode;
    if (!offlineMode || wasOffline) return;

    let cancelled = false;
    void (async () => {
      try {
        const current = cartRef.current;
        const uiNext = Math.max(
          Number(editOrderNo) || 0,
          Number(offlineNextPosOrderNum) || 0,
          Number(current?.next_pos_order_num) || 0,
        );
        const issuedOnCart = Number(current?.pos_order_num) || 0;
        // next_pos_order_num / editOrderNo are the *next* ticket to issue — seed lastIssued = next−1.
        const lastIssuedHint = Math.max(issuedOnCart, uiNext > 0 ? uiNext - 1 : 0);
        if (lastIssuedHint > 0) {
          await seedLocalPosTicketSeq(lastIssuedHint, null, floatSessionId || null);
        }
      } catch {
        /* non-fatal */
      }
      if (cancelled) return;

      const current = cartRef.current;
      if (!current || current.offline) return;
      if (!(current.lines?.length > 0 || current.held_order_num)) return;

      try {
        const uiNext = Math.max(
          Number(editOrderNo) || 0,
          Number(offlineNextPosOrderNum) || 0,
          Number(current?.next_pos_order_num) || 0,
        );
        const local = await continueOpenCartThroughOutage(
          current,
          offlineOutageSeed(
            uiNext > 0
              ? {
                  next_pos_order_num: uiNext,
                  next_pos_order_date: todayPosOrderDate(),
                }
              : {},
          ),
        );
        if (cancelled) return;
        // Only flip the working cart if a line-add has not already continued locally.
        if (cartRef.current?.offline) return;
        const presented = presentLocalOfflineCart(local);
        cartRef.current = presented;
        setCart(presented);
        const n = presented.lines?.length ?? 0;
        setStatusMessage(
          n
            ? `Connection dropped — sale continues (${n} item${n === 1 ? "" : "s"}). Sync when back online.`
            : "Connection dropped — sale continues offline. Sync when back online.",
        );
        void refreshOfflineCounts();
      } catch (e) {
        console.warn("Failed to continue cart through outage", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    standalone,
    offlineMode,
    user?.branch_id,
    tillId,
    floatSessionId,
    editOrderNo,
    offlineNextPosOrderNum,
    refreshOfflineCounts,
  ]);

  // Reconnect: do not rematerialize an open mid-sale cart onto TemporaryCart.
  // Checkout is already local-first (outbox → sync). Rematerializing mid-sale
  // re-POSTed lines and duplicated items when the link flapped.

  useEffect(() => {
    if (!cart?.route_id || !showRouteOrderUi || !routes.length) return;
    setIsRouteOrder(true);
    setSelectedRouteId(String(cart.route_id));
    const route = routes.find((r) => r.id === cart.route_id);
    appliedRouteMarkupRef.current = Number(route?.route_markup_price ?? 0);
  }, [cart?.id, cart?.route_id, showRouteOrderUi, routes]);

  const searchProducts = useCallback(
    async (q, maps = null) => {
      const uomMap = maps?.uomMap ?? uomById;
      const vatMap = maps?.vatMap ?? vatById;
      const trimmed = q.trim();
      const seq = ++searchSeq.current;
      searchAbortRef.current?.abort();
      const abort = new AbortController();
      searchAbortRef.current = abort;

      const rankOpts = {
        limit: 40,
        // Skip getAvailableQty on the typing path — stock is shown in the dropdown
        // from product fields; ranking by live qty made every keystroke scan the cart stock math.
      };

      const seedRetailAndIndex = (list) => {
        const novelForIndex = [];
        const novelForState = [];
        for (const p of list) {
          const code = p?.product_code;
          if (!code) continue;
          if (retailByCodeRef.current[code] == null && p.retail_package) {
            retailByCodeRef.current[code] = p.retail_package;
          }
          if (!posSearchCatalogHasCode(code)) novelForIndex.push(p);
          const existingRef = productByCodeRef.current[code];
          if (existingRef) {
            const merged = mergeProductStockFields(existingRef, p);
            if (merged !== existingRef) productByCodeRef.current[code] = merged;
          } else {
            productByCodeRef.current[code] = p;
            novelForState.push(p);
          }
        }
        // Only index truly new codes — re-upserting known catalog rows used to
        // rebuild the full prefix index on every keystroke (felt heavy).
        if (novelForIndex.length) upsertPosSearchProducts(novelForIndex);
        // Avoid setProductByCode on every keystroke (full POS re-render). Only
        // publish truly new codes, and defer so search paint stays first.
        if (novelForState.length) {
          startTransition(() => {
            setProductByCode((prev) => {
              let changed = false;
              let next = prev;
              for (const p of novelForState) {
                const code = p?.product_code;
                if (!code || prev[code]) continue;
                if (!changed) {
                  next = { ...prev };
                  changed = true;
                }
                next[code] = productByCodeRef.current[code] ?? p;
              }
              return changed ? next : prev;
            });
          });
        }
      };

      let committedNonEmpty = false;

      /** Paint hits without blanking prior results (fast typing used to wipe the list). */
      const commitSearchResults = (list, { allowEmpty = false } = {}) => {
        if (list.length > 0) {
          committedNonEmpty = true;
          lastHitsQueryRef.current = trimmed;
          setSearchResults((prev) => (sameSearchResultList(prev, list) ? prev : list));
          return;
        }
        if (!allowEmpty) return;
        // Index/API often miss one extra letter (yab→yabal). Keep prior hits while
        // the cashier is still refining that successful query.
        setSearchResults((prev) => {
          if (!prev?.length) {
            lastHitsQueryRef.current = "";
            return [];
          }
          const lastQ = String(lastHitsQueryRef.current ?? "").trim().toLowerCase();
          const nextQ = trimmed.toLowerCase();
          if (lastQ && nextQ.startsWith(lastQ)) {
            const still = prev.filter((p) => productMatchesPosSearch(p, trimmed));
            return still.length ? still : prev;
          }
          lastHitsQueryRef.current = "";
          return [];
        });
      };

      if (!trimmed) {
        lastHitsQueryRef.current = "";
        setSearchResults([]);
        setSearching(false);
        return;
      }
      // Name searches need at least 2 chars; code/barcode can be 1+ (handled by looksLike).
      if (!looksLikeProductCodeQuery(trimmed) && trimmed.length < 2) {
        // Keep prior hits while the cashier is still forming a name query.
        setSearching(false);
        return;
      }
      // Keep the prior list visible while this query is in flight. Clearing early when the
      // query lengthens (yab → yabal) blanked the dropdown before index/API responded.
      const stampMissingIdbStock = (list) => {
        const missingCodes = (list ?? [])
          .filter((row) => productStockFieldsMissing(row))
          .map((row) => row?.product_code)
          .filter(Boolean);
        if (!missingCodes.length) return;
        const paintSeq = seq;
        void getPosOfflineProducts(missingCodes)
          .then((idbRows) => {
            const byCode = new Map(
              (idbRows ?? [])
                .filter((row) => row?.product_code && !productStockFieldsMissing(row))
                .map((row) => [String(row.product_code), row]),
            );
            if (!byCode.size) return;
            upsertPosSearchProducts([...byCode.values()]);
            if (paintSeq !== searchSeq.current) return;
            setSearchResults((prev) => {
              if (!prev?.length) return prev;
              let changed = false;
              const next = prev.map((row) => {
                const idb = byCode.get(String(row?.product_code ?? ""));
                if (!idb) return row;
                const merged = mergeProductStockFields(row, idb);
                if (merged !== row) changed = true;
                return merged;
              });
              return changed ? next : prev;
            });
          })
          .catch(() => {});
      };

      /** Offline/index search is already ranked — paint fast from memory; stock is background. */
      const paintFromOffline = async () => {
        const local = await searchOffline(trimmed, rankOpts.limit);
        const stamped = scopeSalesRepPosProducts(
          local.map((p) => {
            const enriched = enrichProductForLpo(p, uomMap, vatMap);
            const code = enriched?.product_code;
            if (!code) return enriched;
            // Sync stamp from in-memory catalog only — no await on IDB/network here.
            const fresh = getPosSearchProduct(code);
            if (!fresh || productStockFieldsMissing(fresh)) return enriched;
            return mergeProductStockFields(enriched, fresh);
          }),
        ).slice(0, rankOpts.limit);

        // If POS-open overlay already wrote Available to IndexedDB, stamp it
        // without hitting stock APIs (search stays local).
        stampMissingIdbStock(stamped);
        return stamped;
      };

      const finishRetailPackages = (list) => {
        const missingPkg = list
          .filter((p) => p?.product_code && retailByCodeRef.current[p.product_code] === undefined)
          .map((p) => p.product_code);
        // Only warm packages for the first few hits — full-list fanout fought select/add.
        const cap = 6;
        if (!missingPkg.length) return;
        void ensureRetailPackages(missingPkg.slice(0, cap)).then(() => {
          if (seq !== searchSeq.current || abort.signal.aborted) return;
          // Ref already updated; skip setRetailByCode unless the parked SKU needs a paint.
          const parked = selectedProductRef.current?.product_code;
          if (parked && retailByCodeRef.current[parked] != null) {
            setRetailByCode({ ...retailByCodeRef.current });
          }
        });
      };

      const applyRemoteMerge = (remoteRaw) => {
        if (seq !== searchSeq.current || abort.signal.aborted) return;
        const remote = scopeSalesRepPosProducts(
          (remoteRaw ?? []).map((p) => {
            const enriched = enrichProductForLpo(p, uomMap, vatMap);
            const code = enriched?.product_code;
            if (!code) return enriched;
            if (!productStockFieldsMissing(enriched)) return enriched;
            const local = getPosSearchProduct(code);
            if (!local || productStockFieldsMissing(local)) return enriched;
            return mergeProductStockFields(enriched, local);
          }),
        );
        let list = mergePosSearchResults(localPaint, remote, trimmed, rankOpts);
        // Remote can return empty or unrelated rows while local index already matched.
        if (!list.length && localPaint.length) {
          list = localPaint.filter((p) => productMatchesPosSearch(p, trimmed));
        }
        seedRetailAndIndex(list);
        for (const p of list) {
          const code = p?.product_code;
          if (!code || retailByCodeRef.current[code] != null) continue;
          if (p.retail_package) retailByCodeRef.current[code] = p.retail_package;
        }
        // Keep local hits when the API merge is empty — avoids dropdown blink.
        commitSearchResults(list, { allowEmpty: !localPaint.length });
        finishRetailPackages(list);
        stampMissingIdbStock(list);
      };

      const salesProductSearchParams = {
        per_page: 40,
        q: trimmed,
        fields: "lean",
        status: "active",
        sales_stock: 1,
        ...productBranchParams,
      };

      let localPaint = [];
      // Create Order only: admin "Live" → query /products directly (current stock).
      // External POS stays IndexedDB-first. Online adds still use TemporaryCart
      // (same sticky-cart pattern as mobile) regardless of search mode.
      const preferLiveSearch =
        !standalone &&
        resolveBackofficeProductSearchMode(capabilities?.module_settings) === "live";
      try {
        if (standalone && offlineMode) {
          const list = await paintFromOffline();
          if (seq !== searchSeq.current) return;
          seedRetailAndIndex(list);
          commitSearchResults(list);
          setSearching(false);
          finishRetailPackages(list);
          return;
        }

        // Live Create Order: server-first. Do not paint IndexedDB first (stale stock).
        // Select aborts this request (searchSeq++) so late /products cannot race Add.
        if (preferLiveSearch) {
          setSearching(true);
          try {
            const res = await apiRequest("/products", {
              searchParams: salesProductSearchParams,
              signal: abort.signal,
              loading: false,
              reportIssues: false,
            });
            if (seq !== searchSeq.current || abort.signal.aborted) return;
            applyRemoteMerge(res.data ?? []);
            return;
          } catch (liveErr) {
            if (isAbortError(liveErr) || abort.signal.aborted || seq !== searchSeq.current) {
              return;
            }
            // Network blip: fall through to IndexedDB so the desk can keep selling.
          }
        }

        // Fast mode (and live fallback): paint warmed IndexedDB catalog first.
        try {
          localPaint = await paintFromOffline();
          if (seq === searchSeq.current && localPaint.length) {
            seedRetailAndIndex(localPaint);
            commitSearchResults(localPaint);
            setSearching(false);
            finishRetailPackages(localPaint);
          }
        } catch {
          /* fall through to API */
        }

        // Fast/IndexedDB: Available is only what the background stock overlay
        // already wrote into IndexedDB. Search does not fetch live stock; the
        // ~60s/focus overlay updates IDB and rematerializes open Find via subscribe.
        if (localPaint.length > 0) {
          return;
        }

        // Local catalog miss: wait on the network.
        setSearching(true);
        const res = await apiRequest("/products", {
          searchParams: salesProductSearchParams,
          signal: abort.signal,
          loading: false,
          reportIssues: false,
        });
        if (seq !== searchSeq.current || abort.signal.aborted) return;
        applyRemoteMerge(res.data);
      } catch (err) {
        if (isAbortError(err) || abort.signal.aborted || seq !== searchSeq.current) return;
        // Network drop mid-search: keep IndexedDB paint whenever available.
        try {
          if (localPaint.length) {
            commitSearchResults(localPaint);
            if (standalone) {
              setStatusMessage("Offline catalog — prices from last sync.");
            }
            return;
          }
          const list = await paintFromOffline();
          if (seq !== searchSeq.current) return;
          seedRetailAndIndex(list);
          commitSearchResults(list);
          if (list.length) {
            if (standalone) {
              setStatusMessage("Offline catalog — prices from last sync.");
            }
            return;
          }
        } catch {
          /* ignore */
        }
        // Keep prior hits — do not blank the dropdown on a transient network drop.
        if (err instanceof ApiError && err.status === 403) {
          setStatusMessage("You do not have permission to search products.");
        } else if (standalone) {
          setStatusMessage("Cannot reach server and no offline catalog match.");
        }
      } finally {
        if (seq === searchSeq.current) {
          setSearching(false);
          // Do not clear mid-search when the remote returned empty — keep whatever
          // was already painted (local catalog) so the dropdown never blinks shut.
          if (!committedNonEmpty && trimmed) {
            setSearchResults((prev) => prev);
          }
        }
      }
    },
    [
      uomById,
      vatById,
      productBranchParams,
      ensureRetailPackages,
      scopeSalesRepPosProducts,
      standalone,
      offlineMode,
      searchOffline,
      capabilities?.module_settings,
      user?.branch_id,
    ],
  );

  useEffect(() => {
    const trimmed = String(searchQuery ?? "").trim();
    const parked = selectedProductRef.current;
    // After Find/select the scan field shows the parked product code — skip re-search.
    if (
      parked?.product_code &&
      trimmed.toLowerCase() === String(parked.product_code).trim().toLowerCase()
    ) {
      setSearching(false);
      return;
    }
    const codeLike = looksLikeProductCodeQuery(searchQuery);
    const liveCreateOrderSearch =
      !standalone &&
      resolveBackofficeProductSearchMode(capabilities?.module_settings) === "live";
    // IndexedDB is sync — keep debounce tiny. Live Create Order hits /products; give
    // typing a short pause so TemporaryCart add is not fighting every keystroke.
    const delay = !trimmed
      ? 0
      : codeLike
        ? 0
        : liveCreateOrderSearch
          ? 300
          : classicLayout
            ? 40
            : 60;
    const t = setTimeout(() => searchProducts(searchQueryRef.current), delay);
    return () => clearTimeout(t);
  }, [
    searchQuery,
    searchProducts,
    classicLayout,
    standalone,
    capabilities?.module_settings,
  ]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const query = String(searchQuery ?? "").trim();
    const digits = query.replace(/\D/g, "");
    if (!serializedInventoryEnabled || !standalone || digits.length < 4) {
      setSerializedSearchResults([]);
      setSerializedSearchError("");
      setSerializedSearching(false);
      return () => {
        active = false;
        controller.abort();
      };
    }

    const timer = window.setTimeout(async () => {
      const branchId = orderBranchIdValue ?? user?.branch_id ?? null;
      if (!branchId) {
        setSerializedSearchResults([]);
        setSerializedSearchError("Select a branch to search sellable IMEI stock.");
        setSerializedSearching(false);
        return;
      }

      const locations = posSalesConfig.perLineStockRouting
        ? ["shop", "store"]
        : [posLineStockLocation(sellFromShop, posSalesConfig, false)];
      setSerializedSearching(true);
      setSerializedSearchError("");
      try {
        const pagesByLocation = await Promise.all(
          locations.map(async (stockLocation) => {
            const units = [];
            let page = 1;
            let lastPage = 1;
            do {
              const response = await apiRequest("/inventory/serialized-units", {
                searchParams: {
                  q: digits,
                  branch_id: branchId,
                  stock_location: stockLocation,
                  page,
                  per_page: 200,
                },
                signal: controller.signal,
                loading: false,
                reportIssues: false,
              });
              const rows = Array.isArray(response?.data) ? response.data : [];
              units.push(
                ...rows.map((unit) => ({
                  ...unit,
                  stock_location: unit.stock_location ?? stockLocation,
                })),
              );
              lastPage = Math.max(1, Number(response?.last_page ?? 1));
              page += 1;
            } while (page <= lastPage && active);
            return units;
          }),
        );
        if (!active) return;
        const seen = new Set();
        const results = pagesByLocation.flat().filter((unit) => {
          const id = String(unit?.id ?? "");
          if (!id || seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        setSerializedSearchResults(results);
      } catch (error) {
        if (!active || controller.signal.aborted) return;
        setSerializedSearchResults([]);
        setSerializedSearchError(
          error instanceof Error ? error.message : "Could not search sellable IMEI stock.",
        );
      } finally {
        if (active) setSerializedSearching(false);
      }
    }, 240);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    searchQuery,
    serializedInventoryEnabled,
    standalone,
    orderBranchIdValue,
    user?.branch_id,
    posSalesConfig,
    sellFromShop,
  ]);

  async function addSerializedUnitFromSearch(unit) {
    if (!serializedInventoryEnabled || !standalone) {
      setStatusMessage("IMEI-only selling is available in the standard POS.");
      return;
    }
    const unitId = Number(unit?.id);
    const productCode = String(unit?.product_code ?? "").trim();
    if (!Number.isInteger(unitId) || unitId <= 0 || !productCode) {
      setStatusMessage("The IMEI search result is invalid.");
      return;
    }
    const lines = cartRef.current?.lines ?? cart?.lines ?? [];
    if (
      lines.some(
        (line) =>
          Number(line.serial_unit_id ?? line.serial_unit?.id) === unitId,
      ) ||
      serializedSearchAddIdsRef.current.has(unitId)
    ) {
      setStatusMessage("This IMEI device is already in the cart.");
      return;
    }
    if (!assertRouteReadyForAdd()) return;

    serializedSearchAddIdsRef.current.add(unitId);
    try {
      const product = await resolveProductByCode(productCode);
      if (!product?.track_imei) {
        setStatusMessage("The product for this IMEI is unavailable or not IMEI-tracked.");
        return;
      }
      const stockLocation = String(unit.stock_location ?? "").toLowerCase();
      if (stockLocation !== "shop" && stockLocation !== "store") {
        setStatusMessage("The IMEI search result has an invalid stock location.");
        return;
      }
      const stockAsRetail = posSalesConfig.perLineStockRouting
        ? stockLocation === "shop"
        : posLineRetailStockFlag(
            posSalesConfig,
            sellWholesaleRef.current,
            false,
            product,
          );
      const sellWholesaleOverride = posSalesConfig.perLineStockRouting
        ? stockLocation !== "shop"
        : null;
      const computed = applyComputedPrice(
        product,
        "1",
        0,
        null,
        posSalesConfig.perLineStockRouting ? stockAsRetail : null,
        sellWholesaleOverride,
      );
      const added = await commitCartLine({
        product,
        computed,
        incrementBaseQty: computed.baseQty,
        lineRetailStockFlagOverride: posSalesConfig.perLineStockRouting
          ? stockAsRetail
          : null,
        serialUnit: unit,
        successMessage: `${posProductDisplayName(product)} added`,
      });
      if (added) {
        updateSearchQuery("");
        setSearchResults([]);
        setSerializedSearchResults([]);
        setSerializedSearchError("");
      }
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Could not add the IMEI device.",
      );
    } finally {
      serializedSearchAddIdsRef.current.delete(unitId);
    }
  }

  function retailLineFlagFor(product, entryQty, retailLine = null, sellWholesaleOverride = null) {
    if (retailLine != null) return retailLine;
    const sellMode = sellWholesaleOverride ?? sellWholesaleRef.current;
    const retailPackage = getRetailPackage(product.product_code);
    const resolved = resolvePosQuantity(entryQty, product, retailPackage, sellMode);
    return posLineRetailStockFlag(posSalesConfig, sellMode, resolved.isRetail, product);
  }

  /** Keep sellWholesaleRef in sync so F12 → Enter/scan prices the new mode immediately. */
  function setSellWholesaleMode(nextOrUpdater) {
    const next =
      typeof nextOrUpdater === "function"
        ? nextOrUpdater(sellWholesaleRef.current)
        : nextOrUpdater;
    sellWholesaleRef.current = Boolean(next);
    setSellWholesale(Boolean(next));
  }

  function applyComputedPrice(
    product,
    entryQty,
    discount,
    overridePrice = null,
    retailLine = null,
    sellWholesaleOverride = null,
    retailMeasureLevel = lineForm.retail_measure_level ?? "full",
    retailQuantityUnit = null,
  ) {
    // Prefer the F12 ref — state can lag one frame after toggle, which priced
    // the next Enter/scan at the previous wholesale/retail mode.
    const sellMode = sellWholesaleOverride ?? sellWholesaleRef.current;
    const retailPackage = getRetailPackage(product.product_code);
    const lineRetailFlag = retailLineFlagFor(product, entryQty, retailLine, sellMode);
    const selectedQuantityOption =
      retailQuantityUnit && isPosRetailSession(sellMode)
        ? retailPackageQuantityOptions(product, retailPackage).find(
            (option) => option.unit === retailQuantityUnit,
          )
        : null;
    const pricingOverridePrice =
      selectedQuantityOption && Number(overridePrice) > 0
        ? Number(overridePrice) / selectedQuantityOption.units_per_package
        : overridePrice;
    const sellsByAmount = productSellsByAmount(product);
    const isService = productIsService(product);
    const autoProductDiscount =
      !isService &&
      !sellsByAmount &&
      allowDiscounts &&
      productHasConfiguredDiscount(product);
    const cashRound = enablePosCashRounding;
    let discountAmount = 0;

    if (!sellsByAmount && allowDiscounts && autoProductDiscount) {
      const preDiscount = computePosLine({
        product,
        entryQty,
        sellWholesale: sellMode,
        retailPackage,
        discount: 0,
        unitPriceOverride: pricingOverridePrice,
        routeMarkupPerUnit,
        retailLine: lineRetailFlag,
        cashRound,
        formulas: pricingFormulas,
        retailMeasureLevel,
        retailQuantityUnit,
      });
      discountAmount = computeProductLineDiscount(
        product,
        preDiscount.lineAmountBeforeDiscount,
        preDiscount.packQty,
      );
    } else if (
      !isService &&
      !sellsByAmount &&
      (allowEditLineDiscount || discountApprovalActive)
    ) {
      const perUnitDiscount = parseDecimalInput(discount);
      const qtyForDiscount = Math.max(1, Number(computePosLine({
        product,
        entryQty,
        sellWholesale: sellMode,
        retailPackage,
        discount: 0,
        unitPriceOverride: pricingOverridePrice,
        routeMarkupPerUnit,
        retailLine: lineRetailFlag,
        cashRound,
        formulas: pricingFormulas,
        retailMeasureLevel,
        retailQuantityUnit,
      }).packQty ?? 0));
      // Cashier input is per sold pack/unit; convert to line-total discount.
      discountAmount = perUnitDiscount * qtyForDiscount;
    }

    const computed = computePosLine({
      product,
      entryQty,
      sellWholesale: sellMode,
      retailPackage,
      discount: isService || sellsByAmount ? 0 : discountAmount,
      unitPriceOverride: pricingOverridePrice,
      routeMarkupPerUnit,
      retailLine: lineRetailFlag,
      cashRound,
      formulas: pricingFormulas,
      retailMeasureLevel,
      retailQuantityUnit,
    });

    return {
      ...computed,
      autoProductDiscount,
      discountAmount: isService || sellsByAmount ? 0 : discountAmount,
    };
  }

  function reconcileCatalogPricedMutationCart(
    nextCart,
    product,
    {
      targetLineRef = null,
      onWholesaleRetailFlag = 0,
      override = null,
    } = {},
  ) {
    if (!nextCart?.lines?.length || !product?.product_code || override != null) {
      return nextCart;
    }

    const retailPackage = getRetailPackage(product.product_code);
    if (!retailPackage) return nextCart;

    const lines = [...(nextCart.lines ?? [])];
    let lineIdx =
      targetLineRef != null && String(targetLineRef).trim() !== ""
        ? findCartLineIndexByRef(lines, targetLineRef)
        : -1;
    if (lineIdx < 0) {
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const line = lines[i];
        if (String(line?.product_code) !== String(product.product_code)) continue;
        if (Number(line?.on_wholesale_retail ?? 0) !== Number(onWholesaleRetailFlag ?? 0)) continue;
        lineIdx = i;
        break;
      }
    }
    if (lineIdx < 0) return nextCart;

    const liveLine = lines[lineIdx];
    const isRetailLine =
      Number(liveLine?.on_wholesale_retail) === 1 && productSellsRetail(product);
    const entryQty = posEntryQtyFromCartLine(liveLine, product, retailPackage);
    const packQty = cartLinePackQtyForDiscount(liveLine, product, retailPackage);
    const perUnitDiscount = lineDiscountPerUnit(liveLine?.discount_given, packQty);
    const retailQuantityUnit = posRetailQuantityUnitFromCartLine(
      liveLine,
      product,
      retailPackage,
      retailPackageSellingEnabled,
    );
    const expected = applyComputedPrice(
      product,
      entryQty,
      perUnitDiscount,
      null,
      isRetailLine,
      !isRetailLine,
      liveLine?.retail_measure_level ?? "full",
      retailQuantityUnit,
    );

    const currentAmount = Number(liveLine?.amount ?? 0);
    const currentDisplay = Number(liveLine?.display_unit_price ?? liveLine?.unit_price ?? 0);
    if (
      Math.abs(currentAmount - expected.lineAmount) < 0.009
      && Math.abs(currentDisplay - expected.displayUnitPrice) < 0.009
    ) {
      return nextCart;
    }

    lines[lineIdx] = {
      ...liveLine,
      unit_price: expected.unitPricePerBase,
      display_unit_price: expected.displayUnitPrice,
      amount: expected.lineAmount,
      product_vat: lineProductVat(product, expected.lineAmount),
    };
    return { ...nextCart, lines };
  }

  function preserveUntouchedMutationLinePricing(
    prevCart,
    nextCart,
    {
      targetLineRef = null,
      targetProductCode = null,
      targetOnWholesaleRetailFlag = null,
    } = {},
  ) {
    return preserveUntouchedCartLines(prevCart, nextCart, {
      targetLineRef,
      targetProductCode,
      targetOnWholesaleRetailFlag,
    });
  }

  const stockDisplayMode = useMemo(
    () => posStockDisplayMode(posSalesConfig, sellWholesale),
    [posSalesConfig, sellWholesale],
  );

  const selectedProductStockLabel = useMemo(
    () =>
      selectedProduct
        ? productCartStockLabel(selectedProduct, posSalesConfig, { sellWholesale })
        : "",
    [selectedProduct, posSalesConfig, sellWholesale],
  );

  async function resolveProductByCode(code) {
    const trimmed = String(code ?? "").trim();
    if (!trimmed) return null;
    const branchId = productBranchParams?.branch_id ?? user?.branch_id ?? null;
    // Prefer cache first — previous-order qty edits must not wait on retail-package fetch.
    const cached = productByCodeRef.current[trimmed];
    if (cached) {
      if (!isSellableCatalogProduct(cached)) {
        delete productByCodeRef.current[trimmed];
        setProductByCode((prev) => {
          if (!prev[trimmed]) return prev;
          const next = { ...prev };
          delete next[trimmed];
          return next;
        });
      } else {
        let resolved = cached;
        if (productStockFieldsMissing(cached)) {
          resolved = await hydrateProductLiveStock(
            enrichProductForLpo(cached, uomById, vatById),
            branchId,
            apiRequest,
          );
          productByCodeRef.current[trimmed] = resolved;
          setProductByCode((prev) => ({ ...prev, [trimmed]: resolved }));
        }
        await ensureRetailPackageForProduct(resolved);
        return resolved;
      }
    }
    const fromResults = searchResults.find(
      (p) =>
        p.product_code.toLowerCase() === trimmed.toLowerCase()
        && isSellableCatalogProduct(p),
    );
    if (fromResults) {
      productByCodeRef.current[fromResults.product_code] = fromResults;
      await ensureRetailPackageForProduct(fromResults);
      return fromResults;
    }

    // Offline / previous-order edit / Create Order: use the warmed IndexedDB catalog
    // before any GET so barcode and code lookups match External POS search.
    if (
      !standalone ||
      (standalone &&
        (offlineMode ||
          usesPosLocalDraftLineEdits(cartRef.current) ||
          usesLocalPosCartWorkspace(cartRef.current)))
    ) {
      try {
        const local = await getPosOfflineProduct(trimmed);
        if (local && isSellableCatalogProduct(local)) {
          let enriched = enrichProductForLpo(local, uomById, vatById);
          if (productStockFieldsMissing(enriched)) {
            enriched = await hydrateProductLiveStock(enriched, branchId, apiRequest);
          }
          productByCodeRef.current[enriched.product_code] = enriched;
          setProductByCode((prev) =>
            prev[enriched.product_code]
              ? { ...prev, [enriched.product_code]: mergeProductStockFields(prev[enriched.product_code], enriched) }
              : { ...prev, [enriched.product_code]: enriched },
          );
          await ensureRetailPackageForProduct(enriched);
          return enriched;
        }
      } catch {
        /* fall through to API */
      }
    }

    try {
      const row = await apiRequest(`/products/${encodeURIComponent(trimmed)}`, {
        searchParams: { status: "active", ...productBranchParams },
      });
      const enriched = enrichProductForLpo(row, uomById, vatById);
      if (!isSellableCatalogProduct(enriched)) return null;
      productByCodeRef.current[enriched.product_code] = enriched;
      setProductByCode((prev) => ({ ...prev, [enriched.product_code]: enriched }));
      await ensureRetailPackageForProduct(enriched);
      return enriched;
    } catch {
      // Last resort after a failed GET (drop mid-edit while still "online").
      try {
        const local = await getPosOfflineProduct(trimmed);
        if (local && isSellableCatalogProduct(local)) {
          const enriched = enrichProductForLpo(local, uomById, vatById);
          productByCodeRef.current[enriched.product_code] = enriched;
          setProductByCode((prev) =>
            prev[enriched.product_code] ? prev : { ...prev, [enriched.product_code]: enriched },
          );
          await ensureRetailPackageForProduct(enriched);
          return enriched;
        }
      } catch {
        /* ignore */
      }
      return null;
    }
  }

  function assertRouteReadyForAdd() {
    if (showRouteOrderUi && isRouteOrder && !selectedRouteId) {
      setStatusMessage(
        lockedToRouteOrder
          ? "Select a route to apply markup — this POS requires a route on every sale."
          : "Select a route to apply markup.",
      );
      return false;
    }
    return true;
  }

  async function commitCartLine({
    product,
    computed,
    incrementBaseQty,
    retailQuantityUnit = null,
    retailQuantityCount = null,
    mergeTarget = null,
    editingId = null,
    editingRef = null,
    discount = 0,
    override = null,
    priceAdjustmentMultiplier = 1,
    successMessage,
    clearEntry = true,
    unlockUiEarly = false,
    lineRetailStockFlagOverride = null,
    serialUnit = null,
    serviceComponentsUsed,
    serviceExpenses: suppliedServiceExpenses = undefined,
    /** When true, a failed TemporaryCart PATCH keeps the painted edit (classic qty). */
    keepOptimisticOnFailure = false,
    /** Frozen cart from an in-place swap — used to keep the new SKU if the server lags. */
    clientSkuSnapshot = null,
    /** Persist before setCart — classic qty Enter waits on IndexedDB / TemporaryCart. */
    skipOptimisticPaint = false,
  }) {
    if (productIsService(product) && !serviceSalesEnabled) {
      setStatusMessage("Services & Labour is not enabled for this organization.");
      return false;
    }
    const serviceExpenseResult = serviceExpensesForSubmission(
      product,
      suppliedServiceExpenses ?? lineForm.service_expenses,
    );
    if (serviceExpenseResult.error) {
      setStatusMessage(serviceExpenseResult.error);
      return false;
    }
    const requestedServiceExpenses = serviceExpenseResult.expenses;
    if (Boolean(product?.track_imei) && (!standalone || !serialUnit)) {
      setStatusMessage(
        standalone
          ? "Search by IMEI to add this device to the sale."
          : "IMEI device selling is available in the standard POS.",
      );
      return false;
    }
    const liveCart = cartRef.current ?? cart;
    if (!orderBranchIdValue && !liveCart?.branch_id) {
      return false;
    }
    const retailPackage = getRetailPackage(product.product_code);
    let finalComputed = computed;
    let finalPriceAdjustmentMultiplier =
      sellingPriceAdjustmentMode &&
      Number.isFinite(Number(priceAdjustmentMultiplier)) &&
      Number(priceAdjustmentMultiplier) > 0
        ? Number(priceAdjustmentMultiplier)
        : 1;
    const intendedEdit = editingId != null || editingRef != null;
    const mergeEntryQuantity = (target, newBaseQty) => {
      if (
        retailQuantityUnit &&
        retailQuantityCount != null &&
        target &&
        (target.retail_measure_level ?? null) ===
          (retailQuantityUnit === "small" ? null : retailQuantityUnit)
      ) {
        return (
          Number(posEntryQtyFromCartLine(target, product, retailPackage)) +
          Number(retailQuantityCount)
        );
      }
      return posEntryQtyFromBaseQty(
        newBaseQty,
        product,
        retailPackage,
        cartLineRetailStockFlag(target),
        target?.retail_measure_level,
      );
    };
    const isSerializedProduct = Boolean(product?.track_imei);
    let selectedSerialUnit = serialUnit;
    if (isSerializedProduct) {
      if (intendedEdit) {
        setStatusMessage(
          "IMEI-tracked sale lines cannot be edited. Remove the device and select it again.",
        );
        return false;
      }
      if (Math.abs(Number(computed?.baseQty ?? 0) - 1) > 0.0001) {
        setStatusMessage(
          "Add one IMEI-tracked device per line. Set the quantity to one and select the device.",
        );
        return false;
      }
      if (
        offlineMode ||
        usesLocalPosCartWorkspace(liveCart) ||
        (standalone && (pendingSync > 0 || failedSyncOrders.length > 0))
      ) {
        setStatusMessage(
          "IMEI-tracked devices can only be sold from an online POS cart.",
        );
        return false;
      }
      if (!selectedSerialUnit) {
        const serialBranchId =
          orderBranchIdValue ?? liveCart?.branch_id ?? user?.branch_id;
        if (!serialBranchId) {
          setStatusMessage("Select a branch before selling an IMEI-tracked device.");
          return false;
        }
        const serialStockAsRetail =
          lineRetailStockFlagOverride != null
            ? lineRetailStockFlagOverride
            : posLineRetailStockFlag(
                posSalesConfig,
                sellWholesaleRef.current,
                computed.isRetail,
                product,
              );
        selectedSerialUnit = await requestSerializedUnitPicker({
          product,
          branchId: serialBranchId,
          stockLocation: posLineStockLocation(
            sellFromShop,
            posSalesConfig,
            serialStockAsRetail,
          ),
          excludeIds: (liveCart?.lines ?? [])
            .map((line) => line.serial_unit_id)
            .filter((id) => id != null),
        });
      }
      if (!selectedSerialUnit) return false;
    }
    // Cashier intentionally adding this SKU again after a swap — allow it back.
    if (!intendedEdit && product?.product_code) {
      clearSwappedAwayProductCode(product.product_code);
    }
    const combineIdentical =
      !isSerializedProduct && combineIdenticalLinesRef.current !== false;
    // Always re-resolve merge against the live cart. Classic Qty-Enter queues
    // commits with a stale mergeTarget from React state — during an outage that
    // spawned one optimistic row per key-repeat instead of one merged line.
    // When combine is off, never merge — Sugar 1 bag + Sugar 1 bag stay two lines.
    let resolvedMergeTarget = null;
    if (!intendedEdit && combineIdentical) {
      resolvedMergeTarget =
        findMergeableCartLine(
          liveCart?.lines,
          product.product_code,
          computed,
          posSalesConfig,
          sellWholesaleRef.current,
          null,
          product,
          {
            combineIdenticalLines: true,
            serviceComponentsUsed,
            ...(productIsService(product)
              ? { serviceExpenses: requestedServiceExpenses ?? [] }
              : {}),
          },
        ) ?? (mergeTarget && combineIdentical ? mergeTarget : null);
    }
    /** Qty on the merge target before this commit paints — avoids double-adding after paint. */
    let mergeQtyBeforePaint =
      resolvedMergeTarget != null && !intendedEdit
        ? Number(resolvedMergeTarget.quantity ?? 0)
        : null;
    let targetLineRef =
      serverPersistedCartLineRef(
        editingRef != null || editingId != null
          ? { update_code: editingRef, id: editingId }
          : resolvedMergeTarget,
      ) ??
      cartLineRef(
        editingRef != null || editingId != null
          ? { update_code: editingRef, id: editingId }
          : resolvedMergeTarget,
      );
    if (!targetLineRef && resolvedMergeTarget) {
      targetLineRef =
        serverPersistedCartLineRef(resolvedMergeTarget) ??
        cartLineRef(resolvedMergeTarget);
    }

    if (intendedEdit && !targetLineRef) {
      setStatusMessage("Could not resolve the cart line to update.");
      return false;
    }

    if (resolvedMergeTarget && !editingId) {
      finalPriceAdjustmentMultiplier = 1;
      const newBaseQty =
        (mergeQtyBeforePaint != null && Number.isFinite(mergeQtyBeforePaint)
          ? mergeQtyBeforePaint
          : Number(resolvedMergeTarget.quantity)) + incrementBaseQty;
      const mergedEntryQty = mergeEntryQuantity(resolvedMergeTarget, newBaseQty);
      // Keep the cashier-facing price already on the cart line (important for order edits / same-day append).
      // Never lock API amortized unit_price — retail paths would × conversion again (e.g. 3600×25).
      const lockedUnit =
        cartLineLockedUnitOverride(
          resolvedMergeTarget,
          product.uom,
          cartLineRetailStockFlag(resolvedMergeTarget),
          { cashRound: enablePosCashRounding },
        ) ?? override;
      finalComputed = applyComputedPrice(
        product,
        mergedEntryQty,
        discount,
        lockedUnit,
        null,
        null,
        resolvedMergeTarget.retail_measure_level ?? "full",
        retailQuantityUnit,
      );
    }

    // Freeze the TemporaryCart line ref for merge PATCH *before* optimistic paint.
    // Paint marks the row `_optimistic`; older checks then skipped PATCH and POSTed a twin.
    // Never set when combine is off — that must always POST a new line.
    let mergePatchRef =
      combineIdentical &&
      !intendedEdit &&
      resolvedMergeTarget &&
      isServerPersistedCartLine(resolvedMergeTarget)
        ? String(
            serverPersistedCartLineRef(resolvedMergeTarget) ??
              cartLineRef(resolvedMergeTarget) ??
              "",
          )
        : "";

    const stockAsRetail =
      lineRetailStockFlagOverride != null
        ? lineRetailStockFlagOverride
        : posLineRetailStockFlag(posSalesConfig, sellWholesaleRef.current, computed.isRetail, product);
    const onWholesaleRetailFlag =
      lineRetailStockFlagOverride != null
        ? Boolean(lineRetailStockFlagOverride) && productSellsRetail(product)
        : posLineWholesaleRetailFlag(
            product,
            sellWholesaleRef.current,
            computed.isRetail,
            posSalesConfig,
          );

    const stockBaseQty =
      resolvedMergeTarget && !editingId
        ? (mergeQtyBeforePaint != null && Number.isFinite(mergeQtyBeforePaint)
            ? mergeQtyBeforePaint
            : Number(resolvedMergeTarget.quantity)) + incrementBaseQty
        : computed.baseQty;

    const stockCheck = posStockAvailability({
      product,
      baseQty: stockBaseQty,
      cartLines: liveCart?.lines,
      sellFromShop,
      posSalesConfig,
      allowNegativeStock,
      stockAsRetail,
      productByCode: productByCodeRef.current,
      excludeLineId: editingId ?? resolvedMergeTarget?.id ?? resolvedMergeTarget?.update_code,
      salesRepStock: salesRepPosStock,
    });
    if (!stockCheck.ok) {
      setStatusMessage(
        posStockInsufficientMessage(stockCheck, {
          product,
          sellWholesale: sellWholesaleRef.current,
          retailPackage,
          posSalesConfig,
        }),
      );
      return false;
    }

    // Paint the cart line BEFORE IndexedDB / TemporaryCart awaits so Search→Select→Enter
    // feels instant. Persistence continues below on the same commit.
    const needsLineDiscountApproval =
      discountApprovalActive &&
      !canAutoApproveDiscount &&
      !finalComputed.autoProductDiscount &&
      Number(
        allowDiscounts || discountApprovalActive ? finalComputed.discountApplied : 0,
      ) > 0;
    const lineAlreadyMatchesEdit =
      intendedEdit &&
      targetLineRef != null &&
      (liveCart?.lines ?? []).some(
        (line) =>
          cartLineMatchesRef(line, targetLineRef) &&
          String(line.product_code) === String(product.product_code) &&
          Math.abs(Number(line.quantity ?? 0) - Number(finalComputed.baseQty)) < 0.0001 &&
          Number(line.on_wholesale_retail ?? 0) === Number(onWholesaleRetailFlag ? 1 : 0),
      );
    const sourceServiceLine = targetLineRef != null
      ? (liveCart?.lines ?? []).find((line) => cartLineMatchesRef(line, targetLineRef))
      : null;
    const effectiveServiceComponentsUsed = Array.isArray(serviceComponentsUsed)
      ? serviceComponentsUsed
      : sourceServiceLine &&
          String(sourceServiceLine.product_code) === String(product.product_code) &&
          Array.isArray(sourceServiceLine.service_components_used)
        ? sourceServiceLine.service_components_used
        : isConfiguredService(product)
          ? serializeServiceUsage(product, serviceUsageForForm(product))
          : null;
    const effectiveServiceExpenses =
      requestedServiceExpenses ??
      (sourceServiceLine &&
      String(sourceServiceLine.product_code) === String(product.product_code) &&
      Array.isArray(sourceServiceLine.service_expenses)
        ? sourceServiceLine.service_expenses
        : null);
    const serviceCasuals = isConfiguredService(product)
      ? (Array.isArray(lineForm.service_casuals) && lineForm.service_casuals.length
          ? lineForm.service_casuals
          : lineForm.service_laborer_id
            ? [{ service_laborer_id: Number(lineForm.service_laborer_id) }]
            : [])
      : [];
    const serviceLaborerId = serviceCasuals[0]?.service_laborer_id
      ? Number(serviceCasuals[0].service_laborer_id)
      : null;
    if (isConfiguredService(product) && serviceLaborerId === null) {
      setStatusMessage("Select at least one casual before adding this service.");
      return false;
    }
    let lineBody = {
      product_code: product.product_code,
      quantity: finalComputed.baseQty,
      unit_price: finalComputed.unitPricePerBase,
      display_unit_price: finalComputed.displayUnitPrice,
      uom: finalComputed.uomLabel || product.package_name,
      on_wholesale_retail: onWholesaleRetailFlag ? 1 : 0,
      retail_measure_level:
        finalComputed.retailPackageQuantity &&
        finalComputed.retailQuantityUnit !== "small"
          ? finalComputed.retailQuantityUnit
          : finalComputed.retailPackageOnly
            ? finalComputed.measureLevel
            : null,
      discount_given:
        allowDiscounts || discountApprovalActive ? finalComputed.discountApplied : 0,
      product_vat: lineProductVat(product, finalComputed.lineAmount),
      amount: finalComputed.lineAmount,
      service_laborer_id: serviceLaborerId,
      ...serviceCasualLinePayload({ service_casuals: serviceCasuals }),
      ...(effectiveServiceComponentsUsed !== null
        ? { service_components_used: effectiveServiceComponentsUsed }
        : {}),
      ...(effectiveServiceExpenses !== null
        ? { service_expenses: effectiveServiceExpenses }
        : {}),
      ...(finalPriceAdjustmentMultiplier !== 1
        ? { price_adjustment_multiplier: finalPriceAdjustmentMultiplier }
        : {}),
      ...(selectedSerialUnit?.id != null
        ? { serial_unit_id: Number(selectedSerialUnit.id) }
        : {}),
    };

    const paintOptimisticOn = (baseCart) => {
      if (skipOptimisticPaint) return null;
      if (!baseCart?.id || needsLineDiscountApproval || lineAlreadyMatchesEdit) return null;
      const optimisticLine = buildOptimisticCartLine(product, lineBody, finalComputed);
      if (selectedSerialUnit) optimisticLine.serial_unit = selectedSerialUnit;
      const optimisticCart = applyOptimisticCartMutation(baseCart, optimisticLine, {
        mergeTarget: resolvedMergeTarget,
        editingRef: intendedEdit ? targetLineRef : null,
        editingId: intendedEdit ? editingId : null,
        combineIdenticalLines: combineIdentical,
      });
      cartRef.current = optimisticCart;
      setCart(optimisticCart);
      return { optimisticLine, optimisticCart };
    };

    let painted =
      unlockUiEarly && !skipOptimisticPaint && !needsLineDiscountApproval
        ? paintOptimisticOn(liveCart)
        : null;
    if (painted && unlockUiEarly && clearEntry) {
      clearClassicEntryFields({ onlyProductCode: product.product_code });
      // Let the cashier park Kamande while Sugar's TemporaryCart write finishes.
      releaseLineSaveUiForNextSku();
    }

    // Background previous-order edit owns TemporaryCart — sell on a local workspace
    // so scans never merge into the edit being uploaded.
    if (
      standalone &&
      isBackgroundPreviousOrderEditSyncActive() &&
      !isPreviousOrderEditSession(cartRef.current) &&
      !isActiveOfflineEditSession(cartRef.current)
    ) {
      await ensureCart();
    }
    // Failed sync must never own the till — detach before merge/add so old lines
    // cannot be recopied into the next Cash Sales #.
    if (
      standalone &&
      cartRef.current &&
      (await cartHasStaleFailedOutboxAttachment(cartRef.current))
    ) {
      await clearLocalPosCart().catch(() => {});
      const stale = cartRef.current;
      if (isServerPosCartId(stale?.id)) {
        markServerCartConsumed(stale.id);
        await wipeTemporaryCartLines(stale).catch(() => {});
      }
      const nextPos = resolveFreshWorkspacePosNum(
        stripOfflineSaleMarkers(stale),
        sessionPosOrders,
        null,
        null,
        floatSessionId,
      );
      applyFreshWorkspacePlaceholder(stale, nextPos);
      const bootstrapped = await loadCashierCart({
        skipEditDraftRestore: true,
        forceEmpty: true,
      }).catch(() => null);
      if (bootstrapped) {
        const merged = mergeFreshWorkspaceCart(
          stripOfflineSaleMarkers(stripPreviousOrderEditSession(bootstrapped)),
          nextPos,
        );
        adoptLiveServerCart(merged?.id);
        cartRef.current = merged;
        setCart(merged);
        // Re-paint onto the fresh workspace if we already showed a line.
        if (painted && unlockUiEarly) {
          painted = paintOptimisticOn(merged) ?? painted;
        }
      }
    }

    // Local workspace: true offline/slow, OR mid-sale cart kept local after reconnect,
    // OR pending outbox still draining — IndexedDB owns Cash Sales # until upload completes.
    const hasPendingOutboxQueue = pendingSync > 0 || failedSyncOrders.length > 0;
    if (
      standalone &&
      (offlineMode ||
        usesLocalPosCartWorkspace(liveCart) ||
        (hasPendingOutboxQueue && !isPreviousOrderEditSession(liveCart)))
    ) {
      // Stamp before any await so a later delete/qty/swap wins the IDB race.
      const localMutationSeq = nextLocalCartMutationSeq();
      // Continue the open sale in place — never rebuild/copy TemporaryCart lines here.
      const live = cartRef.current ?? liveCart;
      const activeCart =
        usesLocalPosCartWorkspace(live) && Array.isArray(live.lines)
          ? live
          : presentLocalOfflineCart(
              await continueOpenCartThroughOutage(
                live ?? (await ensureCart()),
                offlineOutageSeed(
                  Number(editOrderNo) > 0 ||
                    Number(offlineNextPosOrderNum) > 0 ||
                    Number(live?.next_pos_order_num) > 0
                    ? {
                        next_pos_order_num: Math.max(
                          Number(editOrderNo) || 0,
                          Number(offlineNextPosOrderNum) || 0,
                          Number(live?.next_pos_order_num) || 0,
                        ),
                        next_pos_order_date: todayPosOrderDate(),
                      }
                    : {},
                ),
              ),
            );
      if (activeCart && !usesLocalPosCartWorkspace(cartRef.current)) {
        cartRef.current = activeCart;
        setCart(activeCart);
      }
      const working = cartRef.current ?? activeCart;
      // Re-resolve against the offline workspace — continueOpenCart may have just
      // collapsed duplicate rows from a link flap.
      const offlineMerge =
        !intendedEdit && combineIdentical
          ? findMergeableCartLine(
              working?.lines,
              product.product_code,
              computed,
              posSalesConfig,
              sellWholesaleRef.current,
              null,
              product,
              {
                combineIdenticalLines: true,
                ...(productIsService(product)
                  ? { serviceExpenses: requestedServiceExpenses ?? [] }
                  : {}),
              },
            ) ?? resolvedMergeTarget
          : resolvedMergeTarget;
      if (offlineMerge && !editingId && offlineMerge !== resolvedMergeTarget) {
        finalPriceAdjustmentMultiplier = 1;
        mergeQtyBeforePaint = Number(offlineMerge.quantity ?? 0);
        const newBaseQty = mergeQtyBeforePaint + incrementBaseQty;
        const mergedEntryQty = mergeEntryQuantity(offlineMerge, newBaseQty);
        const lockedUnit =
          cartLineLockedUnitOverride(
            offlineMerge,
            product.uom,
            cartLineRetailStockFlag(offlineMerge),
            { cashRound: enablePosCashRounding },
          ) ?? override;
        finalComputed = applyComputedPrice(
          product,
          mergedEntryQty,
          discount,
          lockedUnit,
          null,
          null,
          offlineMerge.retail_measure_level ?? "full",
          retailQuantityUnit,
        );
        resolvedMergeTarget = offlineMerge;
        targetLineRef = cartLineRef(offlineMerge);
      }
      const preserveOfflineIdentity = isActiveOfflineEditSession(working);
      // unlockUiEarly already painted this add. A pending previous-order-edit outbox
      // forces the IndexedDB path — minting a new client_line_id here inserted Sugar
      // a second time (combine-off showed two qty-1 rows).
      const paintedSource =
        !intendedEdit && painted?.optimisticLine
          ? (working?.lines ?? []).find(
              (row) =>
                cartLinesShareIdentity(row, painted.optimisticLine) ||
                String(cartLineRef(row)) === String(cartLineRef(painted.optimisticLine)),
            ) ?? painted.optimisticLine
          : null;
      const editSourceLine =
        intendedEdit
          ? (working?.lines ?? []).find(
              (row) =>
                cartLineMatchesRef(row, targetLineRef) ||
                cartLineMatchesRef(row, editingRef) ||
                cartLineMatchesRef(row, editingId) ||
                (resolvedMergeTarget && cartLinesShareIdentity(row, resolvedMergeTarget)),
            ) ?? resolvedMergeTarget
          : resolvedMergeTarget ?? paintedSource;
      const localLine = {
        client_line_id: String(
          editSourceLine?.client_line_id ??
            editSourceLine?.update_code ??
            editSourceLine?.id ??
            (editingId != null ? editingRef ?? editingId : null) ??
            resolvedMergeTarget?.client_line_id ??
            resolvedMergeTarget?.update_code ??
            resolvedMergeTarget?.id ??
            newClientSaleUuid(),
        ),
        id: editSourceLine?.id ?? resolvedMergeTarget?.id,
        update_code:
          editSourceLine?.update_code ??
          editSourceLine?.client_line_id ??
          resolvedMergeTarget?.update_code,
        product_code: product.product_code,
        product_name:
          saleLineProductName(product) ??
          product.product_name ??
          product.description ??
          product.product_code,
        style_code: product.style_code ?? null,
        size_label: product.size_label ?? null,
        quantity: finalComputed.baseQty,
        unit_price: finalComputed.unitPricePerBase,
        display_unit_price: finalComputed.displayUnitPrice,
        // Persist priced amount (aggregate + RPS markup), not unit×qty alone.
        amount: finalComputed.lineAmount,
        ...(finalPriceAdjustmentMultiplier !== 1
          ? { price_adjustment_multiplier: finalPriceAdjustmentMultiplier }
          : {}),
        uom: finalComputed.uomLabel || product.package_name,
        unit_id: product.unit_id ?? product.uom?.id ?? null,
        unit: snapshotUomForPrint(product.uom ?? product.unit),
        on_wholesale_retail: onWholesaleRetailFlag,
        retail_measure_level:
          finalComputed.retailPackageQuantity &&
          finalComputed.retailQuantityUnit !== "small"
            ? finalComputed.retailQuantityUnit
            : finalComputed.retailPackageOnly
              ? finalComputed.measureLevel
              : null,
        discount_given:
          allowDiscounts || discountApprovalActive ? finalComputed.discountApplied : 0,
        service_laborer_id: serviceLaborerId,
        ...serviceCasualLinePayload({ service_casuals: serviceCasuals }),
        ...(effectiveServiceComponentsUsed !== null
          ? { service_components_used: effectiveServiceComponentsUsed }
          : {}),
        ...(effectiveServiceExpenses !== null
          ? { service_expenses: effectiveServiceExpenses }
          : {}),
        vat_rate: vatRateFromProduct(product),
        product_vat: lineProductVat(product, finalComputed.lineAmount),
      };
      const nextLocal = await upsertLocalPosCartLine(
        {
          id: "active",
          offline: true,
          _local_mutation_seq: localMutationSeq,
          lines: (working?.lines ?? []).map((l) => ({
            ...l,
            client_line_id: l.client_line_id ?? l.update_code ?? l.id,
          })),
          branch_id: working?.branch_id ?? user?.branch_id,
          till_id: tillId ?? working?.till_id,
          float_session_id: floatSessionId ?? working?.float_session_id,
          order_discount: Number(working?.order_discount ?? 0) || 0,
          held_order_num: preserveOfflineIdentity ? working?.held_order_num ?? null : null,
          superseded_sale_id: preserveOfflineIdentity
            ? working?.superseded_sale_id ?? null
            : null,
          offline_client_sale_uuid: preserveOfflineIdentity
            ? working?.offline_client_sale_uuid ?? null
            : null,
          offline_edit_snapshot: preserveOfflineIdentity
            ? working?.offline_edit_snapshot ?? null
            : null,
          customer_num: working?.customer_num ?? null,
          customer_name_override: working?.customer_name_override ?? null,
          customer_phone: working?.customer_phone ?? null,
          migrated_from_online_cart_id: working?.migrated_from_online_cart_id ?? null,
          // Carry the ticket the cashier already sees (New Order - 32) through offline adds.
          ...(working?.pos_order_num != null && Number(working.pos_order_num) > 0
            ? {
                pos_order_num: Number(working.pos_order_num),
                pos_order_date: working.pos_order_date ?? null,
              }
            : {}),
          ...(working?.next_pos_order_num != null && Number(working.next_pos_order_num) > 0
            ? {
                next_pos_order_num: Number(working.next_pos_order_num),
                next_pos_order_date: working.next_pos_order_date ?? null,
              }
            : Number(editOrderNo) > 0
              ? {
                  next_pos_order_num: Number(editOrderNo),
                  next_pos_order_date: todayPosOrderDate(),
                }
              : {}),
        },
        localLine,
        { combineIdenticalLines: combineIdenticalLinesRef.current },
      );
      const presented = presentLocalOfflineCart(nextLocal);
      const liveAfter = cartRef.current;
      const liveSeq = Number(liveAfter?._local_mutation_seq ?? 0);
      const presentedSeq = Number(presented?._local_mutation_seq ?? localMutationSeq);
      // A faster delete/qty/swap already painted a newer cart — keep it.
      if (liveAfter && liveSeq > presentedSeq) {
        if (clearEntry) {
          clearEntryAfterLineCommit(product.product_code, { unlockUiEarly });
        }
        void refreshOfflineCounts();
        return true;
      }
      cartRef.current = presented;
      setCart(presented);
      setStatusMessage(
        successMessage ??
          (offlineMode
            ? `Added offline (will sync when online).`
            : `Added.`),
      );
      if (clearEntry) {
        clearEntryAfterLineCommit(product.product_code, { unlockUiEarly });
      }
      void refreshOfflineCounts();
      return true;
    }

    // Refresh priced body after offline merge adjustments (same shape as early paint).
    lineBody = {
      product_code: product.product_code,
      quantity: finalComputed.baseQty,
      unit_price: finalComputed.unitPricePerBase,
      display_unit_price: finalComputed.displayUnitPrice,
      uom: finalComputed.uomLabel || product.package_name,
      on_wholesale_retail: onWholesaleRetailFlag ? 1 : 0,
      retail_measure_level:
        finalComputed.retailPackageQuantity &&
        finalComputed.retailQuantityUnit !== "small"
          ? finalComputed.retailQuantityUnit
          : finalComputed.retailPackageOnly
            ? finalComputed.measureLevel
            : null,
      discount_given:
        allowDiscounts || discountApprovalActive ? finalComputed.discountApplied : 0,
      product_vat: lineProductVat(product, finalComputed.lineAmount),
      // Always send the workspace line amount so hold/restore/checkout never
      // recompute from unit_price × quantity (tier / pack pricing).
      amount: finalComputed.lineAmount,
      service_laborer_id: serviceLaborerId,
      ...serviceCasualLinePayload({ service_casuals: serviceCasuals }),
      ...(effectiveServiceComponentsUsed !== null
        ? { service_components_used: effectiveServiceComponentsUsed }
        : {}),
      ...(effectiveServiceExpenses !== null
        ? { service_expenses: effectiveServiceExpenses }
        : {}),
      ...(finalPriceAdjustmentMultiplier !== 1
        ? { price_adjustment_multiplier: finalPriceAdjustmentMultiplier }
        : {}),
      ...(selectedSerialUnit?.id != null
        ? { serial_unit_id: Number(selectedSerialUnit.id) }
        : {}),
    };

    const discountAmount = Number(lineBody.discount_given ?? 0);

    // Snapshot the pre-edit row before optimistic paint so failed PATCHes can restore it.
    const previousLineSnapshot =
      targetLineRef != null
        ? {
            ...(resolvedMergeTarget ??
              liveCart.lines?.find(
                (line) => String(cartLineRef(line)) === String(targetLineRef),
              ) ??
              {}),
          }
        : null;
    const serverUpdateNo = liveCart?.update_no;
    const preservePosTickets = [editOrderNo, offlineNextPosOrderNum];

    // Already painted for unlockUiEarly Enter→add — only paint now if we skipped earlier.
    if (!painted) {
      painted = paintOptimisticOn(liveCart);
      if (painted && unlockUiEarly && clearEntry) {
        clearClassicEntryFields({ onlyProductCode: product.product_code });
        releaseLineSaveUiForNextSku();
      }
    }

    // Classic line qty/swap edits already have a TemporaryCart id on the workspace.
    // Calling ensureCart here rematerialized the server cart and snapped the qty
    // back (e.g. typed 1 → briefly/always 2) before PATCH could land.
    // Persist-first (skipOptimisticPaint) must also skip ensureCart — otherwise the
    // overlay waits on a rematerialized old qty and never paints the Entered value.
    const activeCart =
      intendedEdit &&
      (unlockUiEarly || skipOptimisticPaint) &&
      isServerPosCartId(liveCart?.id) &&
      !isFreshWorkspacePlaceholder(liveCart)
        ? liveCart
        : await ensureCart();
    // ensureCart may replace pending-fresh — re-paint so the row never blanks.
    // Never stack a second optimistic row for the *same* add (pending-fresh id swap
    // used to push BanjaB twice before the first POST landed).
    // When combine is off, only treat *this* commit's optimistic token as painted —
    // another Sugar line in flight must not block a second intentional add.
    const optimisticAddAlreadyPainted = isOptimisticAddAlreadyPainted({
      paintedOptimisticLine: painted?.optimisticLine ?? null,
      liveLines: cartRef.current?.lines ?? [],
      productCode: product.product_code,
      onWholesaleRetail: onWholesaleRetailFlag ? 1 : 0,
      combineIdenticalLines: combineIdenticalLinesRef.current !== false,
    });
    if (
      activeCart?.id &&
      !optimisticAddAlreadyPainted &&
      (!painted ||
        String(cartRef.current?.id) !== String(activeCart.id) ||
        !(cartRef.current?.lines ?? []).some((line) => line?._optimistic))
    ) {
      painted = paintOptimisticOn(cartRef.current ?? activeCart) ?? painted;
    }
    // unlockUiEarly already cleared at first paint. A second clear after ensureCart
    // wiped Find while the cashier typed/selected item #2.
    if (painted && unlockUiEarly && clearEntry && !entryParkActiveRef.current) {
      focusScanAfterItemAdded();
    }

    // Server cart may exist now — merge into a persisted row, not a second POST.
    if (!intendedEdit && combineIdentical) {
      const postEnsureLines = (cartRef.current ?? activeCart)?.lines ?? [];
      // Prefer an already-synced TemporaryCart row over an in-flight optimistic twin.
      const serverMergeTarget =
        findMergeableCartLine(
          postEnsureLines.filter((line) => isServerPersistedCartLine(line)),
          product.product_code,
          computed,
          posSalesConfig,
          sellWholesaleRef.current,
          null,
          product,
          {
            combineIdenticalLines: true,
            ...(productIsService(product)
              ? { serviceExpenses: requestedServiceExpenses ?? [] }
              : {}),
          },
        ) ??
        findMergeableCartLine(
          postEnsureLines,
          product.product_code,
          computed,
          posSalesConfig,
          sellWholesaleRef.current,
          null,
          product,
          {
            combineIdenticalLines: true,
            ...(productIsService(product)
              ? { serviceExpenses: requestedServiceExpenses ?? [] }
              : {}),
          },
        );
      if (serverMergeTarget && !editingId) {
        resolvedMergeTarget = serverMergeTarget;
        targetLineRef = cartLineRef(serverMergeTarget);
        if (isServerPersistedCartLine(serverMergeTarget)) {
          mergePatchRef = String(
            serverPersistedCartLineRef(serverMergeTarget) ??
              cartLineRef(serverMergeTarget) ??
              mergePatchRef,
          );
        }
        // Own just-painted optimistic row is NOT a pre-existing merge base.
        // Re-adding incrementBaseQty here turned Create Order "add 1" into POST qty 2.
        const mergingOwnOptimisticPaint =
          Boolean(serverMergeTarget._optimistic) &&
          mergeQtyBeforePaint == null &&
          !isServerPersistedCartLine(serverMergeTarget);
        if (!mergingOwnOptimisticPaint) {
          finalPriceAdjustmentMultiplier = 1;
          delete lineBody.price_adjustment_multiplier;
          // Always merge from the pre-paint qty — painted rows already include incrementBaseQty.
          const baseBefore =
            mergeQtyBeforePaint != null && Number.isFinite(mergeQtyBeforePaint)
              ? mergeQtyBeforePaint
              : Number(serverMergeTarget.quantity);
          const newBaseQty = baseBefore + incrementBaseQty;
          const mergedEntryQty = mergeEntryQuantity(serverMergeTarget, newBaseQty);
          const lockedUnit =
            cartLineLockedUnitOverride(
              serverMergeTarget,
              product.uom,
              cartLineRetailStockFlag(serverMergeTarget),
              { cashRound: enablePosCashRounding },
            ) ?? override;
          finalComputed = applyComputedPrice(
            product,
            mergedEntryQty,
            discount,
            lockedUnit,
            null,
            null,
            serverMergeTarget.retail_measure_level ?? "full",
            retailQuantityUnit,
          );
          lineBody = {
            ...lineBody,
            quantity: finalComputed.baseQty,
            unit_price: finalComputed.unitPricePerBase,
            display_unit_price: finalComputed.displayUnitPrice,
            uom: finalComputed.uomLabel || product.package_name,
            discount_given:
              allowDiscounts || discountApprovalActive ? finalComputed.discountApplied : 0,
            product_vat: lineProductVat(product, finalComputed.lineAmount),
            amount: finalComputed.lineAmount,
          };
        }
      }
    }

    const persistedPatchRef = (() => {
      if (mergePatchRef) return mergePatchRef;
      if (resolvedMergeTarget && isServerPersistedCartLine(resolvedMergeTarget)) {
        return serverPersistedCartLineRef(resolvedMergeTarget);
      }
      // Classic F12 mode convert / qty edit: mergeTarget is null, but editingRef
      // still points at the TemporaryCart row that must be PATCHed (not POSTed).
      if (intendedEdit) {
        const needleRefs = [targetLineRef, editingRef, editingId].filter(
          (v) => v != null && String(v).trim() !== "",
        );
        const liveLines = [
          ...(cartRef.current?.lines ?? []),
          ...(liveCart?.lines ?? []),
          ...(activeCart?.lines ?? []),
        ];
        for (const row of liveLines) {
          if (
            needleRefs.some((needle) => cartLineMatchesRef(row, needle)) ||
            (editingId != null && sameLineId(row.id, editingId))
          ) {
            const ref = serverPersistedCartLineRef(row);
            if (ref) return ref;
          }
        }
        const fromEditArgs = serverPersistedCartLineRef({
          update_code: editingRef,
          id: editingId,
        });
        if (fromEditArgs) return fromEditArgs;
        for (const needle of needleRefs) {
          if (needle == null || isLocalCartLineId(needle)) continue;
          const s = String(needle);
          if (/^\d+$/.test(s) || /^CLU-/i.test(s)) return s;
        }
        // Last resort: sole same-SKU+mode TemporaryCart row (identity reminted mid-await).
        if (product?.product_code) {
          const code = String(product.product_code);
          const mode = Number(onWholesaleRetailFlag ? 1 : 0);
          const sameMode = (cartRef.current?.lines ?? liveCart?.lines ?? []).filter(
            (row) =>
              String(row?.product_code ?? "") === code &&
              (Number(row?.on_wholesale_retail ?? 0) ? 1 : 0) === mode &&
              isServerPersistedCartLine(row),
          );
          if (sameMode.length === 1) {
            return serverPersistedCartLineRef(sameMode[0]);
          }
        }
      }
      return null;
    })();
    const lineBodyForApi = (body) => {
      if (
        !retailQuantityUnit ||
        retailQuantityCount == null ||
        (!intendedEdit && resolvedMergeTarget)
      ) {
        return body;
      }
      return {
        ...body,
        quantity: retailQuantityCount,
        retail_quantity_unit: retailQuantityUnit,
      };
    };

    if (needsLineDiscountApproval) {
      try {
        let lineRef = persistedPatchRef;
        let cartState = activeCart;
        const grossPerBase =
          finalComputed.baseQty > 0
            ? finalComputed.lineAmountBeforeDiscount / finalComputed.baseQty
            : finalComputed.unitPricePerBase;
        const deferredLineBody = {
          ...lineBodyForApi(lineBody),
          discount_given: 0,
          unit_price: grossPerBase,
          display_unit_price: finalComputed.displayUnitPrice,
          amount: finalComputed.lineAmountBeforeDiscount,
          product_vat: lineProductVat(product, finalComputed.lineAmountBeforeDiscount),
        };

        if (!lineRef) {
          const added = await apiRequest(`/sales/carts/${activeCart.id}/lines`, {
            method: "POST",
            body: deferredLineBody,
            ...POS_CART_REQUEST,
          });
          cartState = applyCartMutationResponse(
            cartRef.current ?? activeCart,
            added,
            cartMergeOptions({ extraPosTickets: preservePosTickets }),
          );
          if (shouldApplyServerCartMutation(activeCart.id)) {
            cartRef.current = cartState;
            setCart(cartState);
          }
          const newLine = [...(added.lines ?? [])]
            .reverse()
            .find((line) => line.product_code === product.product_code);
          lineRef = newLine ? cartLineRef(newLine) : null;
        } else {
          const updated = await apiRequest(`/sales/carts/${activeCart.id}/lines/${lineRef}`, {
            method: "PATCH",
            body: {
              ...deferredLineBody,
              update_no: serverUpdateNo ?? activeCart.update_no,
            },
            ...POS_CART_REQUEST,
          });
          cartState = applyCartMutationResponse(
            cartRef.current ?? activeCart,
            updated,
            cartMergeOptions({ targetLineRef: lineRef, extraPosTickets: preservePosTickets }),
          );
          if (shouldApplyServerCartMutation(activeCart.id)) {
            cartRef.current = cartState;
            setCart(cartState);
          }
        }
        if (!lineRef) {
          setStatusMessage("Could not resolve cart line for discount request.");
          return false;
        }
        const res = await apiRequest(`/sales/carts/${cartState.id}/discount-requests`, {
          method: "POST",
          body: {
            scope: "line",
            line_ref: String(lineRef),
            discount_amount: discountAmount,
            defer_approval: true,
          },
          ...POS_CART_REQUEST,
        });
        if (res.cart) {
          const next = applyCartMutationResponse(
            cartRef.current ?? cartState,
            res.cart,
            cartMergeOptions(),
          );
          cartRef.current = next;
          setCart(next);
        }
        setStatusMessage(
          "Discount saved on this line. Manager approval is requested when you save the order.",
        );
        if (clearEntry) {
          clearClassicEntryFields({ onlyProductCode: product.product_code });
        }
        return true;
      } catch (error) {
        setStatusMessage(error instanceof ApiError ? error.message : "Discount request failed.");
        throw error;
      }
    }

    const optimisticLine =
      painted?.optimisticLine ??
      (lineAlreadyMatchesEdit
        ? null
        : buildOptimisticCartLine(product, lineBody, finalComputed));
    const optimisticCart =
      painted?.optimisticCart ??
      (lineAlreadyMatchesEdit
        ? activeCart
        : applyOptimisticCartMutation(activeCart, optimisticLine, {
            mergeTarget: resolvedMergeTarget,
            editingRef: intendedEdit ? targetLineRef : null,
            editingId: intendedEdit ? editingId : null,
            combineIdenticalLines: combineIdentical,
          }));

    // Previous-order edit: keep line add/update local until Complete saves + prints.
    if (isPreviousOrderEditSession(activeCart)) {
      const draftLines = (optimisticCart.lines ?? []).map((line) => {
        const { _optimistic, ...rest } = line;
        return { ...rest, _draftEdit: true };
      });
      // Preserve real server line ids when updating/merging an existing restored line.
      if (targetLineRef || resolvedMergeTarget) {
        const base =
          resolvedMergeTarget ??
          activeCart.lines?.find((line) => String(cartLineRef(line)) === String(targetLineRef));
        if (base && !String(base.id ?? "").startsWith("pending-")) {
          const preserveRef = targetLineRef ?? cartLineRef(resolvedMergeTarget);
          let idx = draftLines.findIndex(
            (line) => String(cartLineRef(line)) === String(preserveRef),
          );
          if (idx < 0 && resolvedMergeTarget) {
            idx = draftLines.findIndex(
              (line) =>
                String(line.product_code) === String(product.product_code) &&
                Number(line.on_wholesale_retail ?? 0) === Number(lineBody.on_wholesale_retail ?? 0),
            );
          }
          if (idx >= 0) {
            draftLines[idx] = {
              ...draftLines[idx],
              id: base.id,
              update_code: base.update_code ?? base.id,
            };
          }
        }
      }
      const draftCart = {
        ...optimisticCart,
        lines: draftLines,
        // Keep dirty if already set by a real qty/swap/add — never mark dirty here
        // (F12-only reprice and no-op commits must not open payment C/M).
        ...(activeCart._editDraftDirty ? { _editDraftDirty: true } : {}),
      };
      cartRef.current = draftCart;
      setCart(draftCart);
      await persistPreviousOrderLocalDraft(draftCart);
      setCartLineSaveFailed(false);
      if (successMessage) setStatusMessage(successMessage);
      if (clearEntry && !unlockUiEarly) {
        clearClassicEntryFields({ onlyProductCode: product.product_code });
      }
      return true;
    }

    // When skipOptimisticPaint, TemporaryCart must succeed before setCart.
    if (!painted && !skipOptimisticPaint) {
      cartRef.current = optimisticCart;
      setCart(optimisticCart);
    }

    // Already cleared at optimistic paint when unlockUiEarly. A blind second clear
    // here races the next search→park and blocks adding a second line.
    if (unlockUiEarly && clearEntry) {
      clearEntryAfterLineCommit(product.product_code, { unlockUiEarly: true });
    }

    try {
      if (persistedPatchRef) {
        const updated = await apiRequest(`/sales/carts/${activeCart.id}/lines/${persistedPatchRef}`, {
          method: "PATCH",
          body: {
            ...lineBodyForApi(lineBody),
            // Prefer the live cart's update_no — a stale snapshot caused
            // "Cart was updated elsewhere" and snapped qty edits back.
            update_no:
              cartRef.current?.update_no ?? serverUpdateNo ?? activeCart.update_no,
          },
          ...POS_CART_REQUEST,
        });
        const prevCartState = cartRef.current ?? activeCart;
        let nextCart = applyCartMutationResponse(
          prevCartState,
          updated,
          cartMergeOptions({ targetLineRef: persistedPatchRef, extraPosTickets: preservePosTickets }),
        );
        nextCart = preserveUntouchedMutationLinePricing(prevCartState, nextCart, {
          targetLineRef: persistedPatchRef,
          targetProductCode: product.product_code,
          targetOnWholesaleRetailFlag: onWholesaleRetailFlag,
        });
        nextCart = reconcileCatalogPricedMutationCart(nextCart, product, {
          targetLineRef: persistedPatchRef,
          onWholesaleRetailFlag,
          override,
        });
        if (intendedEdit && product?.product_code) {
          nextCart = preserveClientLineSkuAfterMutation(
            clientSkuSnapshot ?? prevCartState,
            nextCart,
            {
              targetLineRef: persistedPatchRef,
              expectedProductCode: product.product_code,
              replacedProductCode:
                clientSkuSnapshot?._replaced_product_code ?? null,
            },
          );
        }
        nextCart = {
          ...nextCart,
          lines: finalizeCartLineList(nextCart.lines, cartMergeOptions()),
        };
        if (shouldApplyServerCartMutation(activeCart.id)) {
          cartRef.current = nextCart;
          setCart(nextCart);
        }
      } else if (intendedEdit) {
        // Swap / in-place edit must never POST a second row when the line ref is missing.
        // Classic qty Enter may already have painted (unlockUiEarly) — keep that qty.
        // Persist-first (skipOptimisticPaint) has nothing on screen yet; still return
        // false so the caller can surface the message (do not soft-succeed).
        if (keepOptimisticOnFailure && unlockUiEarly) {
          setCartLineSaveFailed(false);
          if (clearEntry) focusScanAfterItemAdded();
          return true;
        }
        setStatusMessage("Could not sync the line change — try the qty Enter again.");
        setCartLineSaveFailed(true);
        if (clearEntry && !unlockUiEarly) clearClassicEntryFields();
        else if (clearEntry && unlockUiEarly) focusScanAfterItemAdded();
        return false;
      } else {
        const updated = await apiRequest(`/sales/carts/${activeCart.id}/lines`, {
          method: "POST",
          body: lineBodyForApi(lineBody),
          ...POS_CART_REQUEST,
        });
        const prevCartState = cartRef.current ?? activeCart;
        let nextCart = applyCartMutationResponse(
          prevCartState,
          updated,
          cartMergeOptions({ extraPosTickets: preservePosTickets }),
        );
        nextCart = preserveUntouchedMutationLinePricing(prevCartState, nextCart, {
          targetProductCode: product.product_code,
          targetOnWholesaleRetailFlag: onWholesaleRetailFlag,
        });
        nextCart = reconcileCatalogPricedMutationCart(nextCart, product, {
          onWholesaleRetailFlag,
          override,
        });
        nextCart = {
          ...nextCart,
          lines: finalizeCartLineList(nextCart.lines, cartMergeOptions()),
        };
        if (shouldApplyServerCartMutation(activeCart.id)) {
          cartRef.current = nextCart;
          setCart(nextCart);
        }
      }
      setCartLineSaveFailed(false);
    } catch (error) {
      if (
        isMissingTemporaryCartError(error) &&
        standalone &&
        isServerPosCartId(activeCart.id) &&
        !activeCart.held_order_num
      ) {
        markServerCartConsumed(activeCart.id);
        try {
          const fresh = await recoverMissingServerCart();
          if (fresh?.id && !isServerCartConsumed(fresh.id)) {
            if (persistedPatchRef) {
              const updated = await apiRequest(`/sales/carts/${fresh.id}/lines/${persistedPatchRef}`, {
                method: "PATCH",
                body: {
                  ...lineBodyForApi(lineBody),
                  update_no: fresh.update_no,
                },
                ...POS_CART_REQUEST,
              });
              const prevCartState = cartRef.current ?? fresh;
              let nextCart = applyCartMutationResponse(
                prevCartState,
                updated,
                cartMergeOptions({ targetLineRef: persistedPatchRef, extraPosTickets: preservePosTickets }),
              );
              nextCart = preserveUntouchedMutationLinePricing(prevCartState, nextCart, {
                targetLineRef: persistedPatchRef,
                targetProductCode: product.product_code,
                targetOnWholesaleRetailFlag: onWholesaleRetailFlag,
              });
              nextCart = reconcileCatalogPricedMutationCart(nextCart, product, {
                targetLineRef: persistedPatchRef,
                onWholesaleRetailFlag,
                override,
              });
              if (intendedEdit && product?.product_code) {
                nextCart = preserveClientLineSkuAfterMutation(
                  clientSkuSnapshot ?? prevCartState,
                  nextCart,
                  {
                    targetLineRef: persistedPatchRef,
                    expectedProductCode: product.product_code,
                    replacedProductCode:
                      clientSkuSnapshot?._replaced_product_code ?? null,
                  },
                );
              }
              if (shouldApplyServerCartMutation(fresh.id)) {
                cartRef.current = nextCart;
                setCart(nextCart);
              }
            } else {
              const updated = await apiRequest(`/sales/carts/${fresh.id}/lines`, {
                method: "POST",
                body: lineBodyForApi(lineBody),
                ...POS_CART_REQUEST,
              });
              const prevCartState = cartRef.current ?? fresh;
              let nextCart = applyCartMutationResponse(
                prevCartState,
                updated,
                cartMergeOptions({ extraPosTickets: preservePosTickets }),
              );
              nextCart = preserveUntouchedMutationLinePricing(prevCartState, nextCart, {
                targetProductCode: product.product_code,
                targetOnWholesaleRetailFlag: onWholesaleRetailFlag,
              });
              nextCart = reconcileCatalogPricedMutationCart(nextCart, product, {
                onWholesaleRetailFlag,
                override,
              });
              if (shouldApplyServerCartMutation(fresh.id)) {
                cartRef.current = nextCart;
                setCart(nextCart);
              }
            }
            setCartLineSaveFailed(false);
            if (successMessage) setStatusMessage(successMessage);
            if (clearEntry && !unlockUiEarly) clearClassicEntryFields();
            return true;
          }
        } catch (retryErr) {
          setStatusMessage(
            retryErr instanceof ApiError ? retryErr.message : "Failed to add line after new cart",
          );
          throw retryErr;
        }
      }

      // Link dropped mid-add: keep the workspace line and continue the sale locally.
      // Do not revert + retry TemporaryCart (that spawned duplicate classic lines).
      if (isSerializedProduct && standalone && isPosNetworkDropError(error)) {
        setCart((current) => {
          const reverted = revertOptimisticCartMutation(current, {
            previousLineSnapshot: null,
            optimisticLine,
          });
          cartRef.current = reverted;
          return reverted;
        });
        setCartLineSaveFailed(true);
        setStatusMessage(
          "Could not confirm this device was added. Reconnect and refresh the cart before retrying.",
        );
        return false;
      }
      if (standalone && isPosNetworkDropError(error)) {
        const live = cartRef.current ?? optimisticCart ?? activeCart;
        const committed = {
          ...live,
          lines: (live?.lines ?? []).map((line) => {
            const { _optimistic: _drop, ...rest } = line;
            return rest;
          }),
        };
        const local = await continueOpenCartThroughOutage(committed, offlineOutageSeed());
        const presented = presentLocalOfflineCart(local);
        cartRef.current = presented;
        setCart(presented);
        setCartLineSaveFailed(false);
        setStatusMessage(
          successMessage ??
            "Connection dropped — line kept. Sale continues; sync when back online.",
        );
        if (clearEntry && !unlockUiEarly) clearClassicEntryFields();
        else if (clearEntry && unlockUiEarly) focusScanAfterItemAdded();
        void refreshOfflineCounts();
        return true;
      }

      setCart((current) => {
        if (keepOptimisticOnFailure && intendedEdit) {
          // Keep cashier's painted qty/price; only drop the optimistic flag.
          const kept = {
            ...current,
            lines: (current?.lines ?? []).map((line) => {
              const { _optimistic: _drop, ...rest } = line;
              return rest;
            }),
          };
          cartRef.current = kept;
          return kept;
        }
        const reverted = revertOptimisticCartMutation(current, {
          previousLineSnapshot:
            previousLineSnapshot?.product_code != null ? previousLineSnapshot : null,
          optimisticLine,
        });
        cartRef.current = reverted;
        return reverted;
      });
      setCartLineSaveFailed(true);
      throw error;
    }

    if (successMessage) setStatusMessage(successMessage);

    if (clearEntry && !unlockUiEarly) {
      clearClassicEntryFields({ onlyProductCode: product.product_code });
    } else if (clearEntry && unlockUiEarly) {
      // Entry was cleared early. Only reinforce Scan if the cashier has not
      // already parked the next product during the save.
      if (!entryParkActiveRef.current) {
        focusScanAfterItemAdded();
      }
    }

    return true;
  }

  async function quickAddOrIncrementProduct(product) {
    if (busy || !product) return;
    if (productSellsByAmount(product)) {
      void pickProduct(product);
      return;
    }
    if (productIsService(product) && productUsesExpenses(product)) {
      void pickProduct(product);
      return;
    }
    healStuckCartLineSaveGate();
    if (paymentOpenRef.current || openCompletePaymentInFlightRef.current) {
      setStatusMessage("Cancel payment first, then add items.");
      return;
    }
    // Never append a row while a line swap is in progress.
    if (
      replacingLineIdRef.current ||
      replaceTargetSnapshotRef.current ||
      swapDraftRef.current
    ) {
      void pickProduct(product);
      return;
    }
    if (!assertRouteReadyForAdd()) return;
    armCartLineMutationGate();

    try {
      setProductByCode((prev) => {
        const existing = prev[product.product_code];
        if (!existing) return { ...prev, [product.product_code]: product };
        const merged = mergeProductStockFields(existing, product);
        return merged === existing ? prev : { ...prev, [product.product_code]: merged };
      });
      productByCodeRef.current[product.product_code] = mergeProductStockFields(
        productByCodeRef.current[product.product_code],
        product,
      ) ?? product;

      // Retail markup comes from retail_package_settings for this item — load before pricing.
      await ensureRetailPackageForProduct(product);
      const computed = applyComputedPrice(product, "1", 0);
      if (computed.baseQty <= 0) {
        return;
      }

      // Always serialize adds — same-mode lines merge when combine is on.
      // Opposite mode (Sugar bag + Sugar kg) must append a new row — never convert
      // the sole existing SKU. Mode convert only happens on that line's qty Enter + F12.
      const runQuickAdd = async () => {
        const mergeTarget = findMergeableCartLine(
          cartRef.current?.lines,
          product.product_code,
          computed,
          posSalesConfig,
          sellWholesaleRef.current,
          null,
          product,
          { combineIdenticalLines: posSalesConfig.combineIdenticalLines !== false },
        );
        try {
          const ok = await commitCartLine({
            product,
            computed,
            incrementBaseQty: computed.baseQty,
            mergeTarget,
            successMessage: null,
            unlockUiEarly: true,
          });
          if (ok) {
            if (mergeTarget) {
              const retailPkg = getRetailPackage(product.product_code);
              const fromQtyLabel = formatPosEntryQtyLabel(
                posEntryQtyFromCartLine(mergeTarget, product, retailPkg),
                posCartLineEntryUnitLabel(mergeTarget, product, retailPkg),
              );
              const mergedBase =
                Number(mergeTarget.quantity ?? 0) + Number(computed.baseQty ?? 0);
              const mergedEntry = posEntryQtyFromCartLine(
                {
                  ...mergeTarget,
                  quantity: mergedBase,
                  on_wholesale_retail: computed.isRetail ? 1 : 0,
                },
                product,
                retailPkg,
              );
              const toQtyLabel = formatPosEntryQtyLabel(
                mergedEntry,
                posCartLineEntryUnitLabel(
                  {
                    ...mergeTarget,
                    quantity: mergedBase,
                    on_wholesale_retail: computed.isRetail ? 1 : 0,
                  },
                  product,
                  retailPkg,
                ) || computed.uomLabel,
              );
              const qtyMsg = formatQuantityUpdatedSuccess(fromQtyLabel, toQtyLabel);
              if (isPreviousOrderEditSession(cartRef.current)) {
                notePreviousOrderEditSuccess("qty", qtyMsg);
              } else {
                announceQuantityUpdated(fromQtyLabel, toQtyLabel);
              }
            } else {
              notePreviousOrderEditSuccess("add");
            }
          }
        } catch (e) {
          setStatusMessage(e instanceof ApiError ? e.message : "Failed to add line");
        }
      };
      const localDraftEdit = usesPosLocalDraftLineEdits(cartRef.current);
      if (classicLayout || localDraftEdit || standalone) {
        // No blocking overlay — barcode/next scan must not wait on TemporaryCart.
        await enqueueCartCommit(runQuickAdd);
        return;
      }
      await enqueueCartCommit(runQuickAdd);
    } catch (e) {
      setStatusMessage(e instanceof ApiError ? e.message : "Failed to add line");
    } finally {
      releaseCartLineMutationGate();
    }
  }

  async function handleBarcodeEnter(code) {
    if (!enableBarcodeScanner) return false;
    healStuckCartLineSaveGate();
    const trimmed = String(code ?? "").trim();
    if (!trimmed) return false;

    const swapActive = Boolean(
      replacingLineIdRef.current ||
        replaceTargetSnapshotRef.current ||
        swapDraftRef.current,
    );

    // Product already parked on the entry row with this code — Enter confirms qty
    // (covers focus stuck on Scan after select). Do not quick-add a second line.
    // Never treat a mid-swap Scan Enter as a new-line add.
    if (
      (selectedProductRef.current || selectedProduct) &&
      String((selectedProductRef.current ?? selectedProduct)?.product_code ?? selectedProductCode ?? "").trim().toLowerCase() ===
        trimmed.toLowerCase() &&
      !swapActive
    ) {
      handleQuantityEnter();
      return true;
    }

    let product = null;
    // Prefer the warmed offline catalog whenever available — Create Order shares the
    // same IndexedDB index as External POS so scans do not wait on live product GETs.
    if (
      !standalone ||
      classicLayout ||
      offlineMode ||
      usesLocalPosCartWorkspace(cartRef.current)
    ) {
      try {
        const local = await getPosOfflineProduct(trimmed);
        if (local && isSellableCatalogProduct(local)) {
          let enriched = enrichProductForLpo(local, uomById, vatById);
          const branchId = productBranchParams?.branch_id ?? user?.branch_id ?? null;
          if (productStockFieldsMissing(enriched)) {
            enriched = await hydrateProductLiveStock(enriched, branchId, apiRequest);
          }
          product = enriched;
        }
      } catch {
        /* fall through to API */
      }
    }
    if (!product) {
      product = await resolveProductByCode(trimmed);
    }
    if (!product) {
      setStatusMessage("Barcode not found — search by name or code.");
      return false;
    }
    // Swap in progress — always park replacement on the target line (never quick-add).
    if (swapActive) {
      void pickProduct(product, { fromKeyboard: true });
      return true;
    }
    // Classic search+add: park on qty and let Enter on qty be the single add path.
    // Quick-add here plus a second qty Enter duplicated rows (e.g. ZULLY HB 2KG ×2).
    if (classicLayout) {
      await pickProduct(product, { fromKeyboard: true });
      return true;
    }
    await quickAddOrIncrementProduct(product);
    return true;
  }

  async function completeSwapFromDraft(entryQtyRaw) {
    const draft = swapDraftRef.current;
    if (!draft?.line || !draft?.product) return false;
    if (swapCommitInFlightRef.current) {
      setStatusMessage("Swap already saving — wait a moment.");
      return false;
    }
    const entryQty = parseDecimalInput(entryQtyRaw ?? draft.quantity);
    if (!(entryQty > 0)) {
      setStatusMessage("Enter a quantity greater than zero to complete the swap.");
      return false;
    }
    let serviceComponentsUsed = null;
    if (isConfiguredService(draft.product) && serviceComponentRecipe(draft.product).length) {
      const usage = serviceUsageForForm(
        draft.product,
        lineForm.service_components_used,
      );
      if (
        usage.some((component) => {
          const quantity = Number(component.quantity);
          return (
            String(component.quantity ?? "").trim() === "" ||
            !Number.isFinite(quantity) ||
            quantity < 0 ||
            quantity > 1_000_000_000
          );
        })
      ) {
        setStatusMessage("Enter a valid non-negative quantity for each material used.");
        return false;
      }
      serviceComponentsUsed = serializeServiceUsage(draft.product, usage);
    }
    const expenseResult = serviceExpensesForSubmission(
      draft.product,
      lineForm.service_expenses,
    );
    if (expenseResult.error) {
      setStatusMessage(expenseResult.error);
      return false;
    }

    swapCommitInFlightRef.current = true;
    setStatusMessage("Changing item…");

    const finishSwap = async () => {
      try {
        const ok = await replaceCartLineWithProduct(
          draft.line,
          draft.product,
          String(entryQtyRaw ?? entryQty),
          0,
          null,
          null,
          1,
          serviceComponentsUsed,
          expenseResult.expenses,
        );
        if (ok) {
          clearSwapChrome();
          setSelectedProduct(null);
          setSelectedProductCode(null);
          resetProductSearchField();
          setLineForm(EMPTY_LINE);
          // replaceCartLineWithProduct already notifies / sets status.
          // After swap qty Enter, focus Scan code for the next new line.
          focusScanAfterItemAdded();
        }
        return ok;
      } catch (e) {
        setStatusMessage(e instanceof ApiError ? e.message : "Failed to swap line");
        return false;
      } finally {
        swapCommitInFlightRef.current = false;
      }
    };

    const localDraftEdit = usesPosLocalDraftLineEdits(cartRef.current);
    if (classicLayout || localDraftEdit || standalone) {
      try {
        return await runWithLineSaveOverlay(
          async () => {
            let ok = false;
            // enqueueCartCommit already awaits this swap's persist — do not call
            // waitForCartLineSavesToFinish here (it polls lineBusy held by this
            // overlay and burned ~5s after every save).
            await enqueueCartCommit(async () => {
              ok = Boolean(await finishSwap());
            });
            return ok;
          },
          {
            message: "Changing item…",
            detail: "Saving swap — please wait until IndexedDB / cart sync finishes.",
          },
        );
      } catch (e) {
        swapCommitInFlightRef.current = false;
        setStatusMessage(e instanceof ApiError ? e.message : "Failed to swap line");
        return false;
      }
    }

    setLineBusy(true);
    try {
      return await finishSwap();
    } finally {
      setLineBusy(false);
    }
  }

  function handleSwapDraftQtyChange(line, value) {
    const draft = swapDraftRef.current;
    if (!draft) return;
    const matches =
      cartLineMatchesRef(line, draft.lineId) ||
      cartLineMatchesRef(line, draft.line) ||
      sameLineId(draft.line?.update_code, line.update_code) ||
      sameLineId(draft.line?.update_code, line.id);
    if (!matches) return;
    const next = { ...draft, quantity: value };
    swapDraftRef.current = next;
    setSwapDraft(next);
  }

  async function pickProduct(product, opts = {}) {
    if (!product) return;
    if (isConfiguredService(product) && (replacingLineIdRef.current || replaceTargetSnapshotRef.current)) {
      setStatusMessage("Remove the existing line and add this service separately.");
      return;
    }
    if (Boolean(product?.track_imei) && !opts.serialUnit && !opts.sizeResolved) {
      setStatusMessage("Search by IMEI to add this device to the sale.");
      return;
    }
    if (paymentOpenRef.current || openCompletePaymentInFlightRef.current) {
      setStatusMessage("Cancel payment first, then add items.");
      return;
    }
    // Style & size catalogue: pick a concrete size SKU before parking the line.
    if (
      styleSizeCatalogue &&
      !opts.sizeResolved &&
      String(product.style_code || "").trim()
    ) {
      setStyleSizePicker({
        styleCode: String(product.style_code).trim(),
        styleName: product.product_name || "",
        opts,
      });
      return;
    }
    // Never soft-block select on cart-save busy — unlockUiEarly already freed the
    // entry for the next SKU. Heal a drifted gate so Add is not stuck after Sugar.
    healStuckCartLineSaveGate();
    // Freeze swap intent BEFORE any await. hydrateProductLiveStock / retail package
    // can yield long enough for remounts or cart sync to clear replacingLineIdRef,
    // which parked Kamande as a new line instead of swapping Sugar.
    const frozenReplacingId = replacingLineIdRef.current;
    const frozenSnap = replaceTargetSnapshotRef.current
      ? { ...replaceTargetSnapshotRef.current }
      : null;
    const frozenDraft = swapDraftRef.current;
    const swapIntent = Boolean(frozenReplacingId || frozenSnap || frozenDraft?.line);

    const branchId = productBranchParams?.branch_id ?? user?.branch_id ?? null;
    // Never await stock on select — park first. Only soft-refresh when cache has no
    // stock fields (do not force GET on every select — that raced TemporaryCart adds).
    const parkedCodeForStock = product.product_code;
    if (productStockFieldsMissing(product)) {
      void hydrateProductLiveStock(product, branchId, apiRequest)
        .then((fresh) => {
          if (!fresh?.product_code || String(fresh.product_code) !== String(parkedCodeForStock)) {
            return;
          }
          productByCodeRef.current[fresh.product_code] =
            mergeProductStockFields(productByCodeRef.current[fresh.product_code] ?? product, fresh) ??
            fresh;
          if (String(selectedProductRef.current?.product_code ?? "") === String(parkedCodeForStock)) {
            selectedProductRef.current =
              mergeProductStockFields(selectedProductRef.current, fresh) ?? fresh;
            setSelectedProduct((prev) =>
              prev && String(prev.product_code) === String(parkedCodeForStock)
                ? mergeProductStockFields(prev, fresh) ?? fresh
                : prev,
            );
          }
          startTransition(() => {
            setProductByCode((prev) => {
              const existing = prev[fresh.product_code] ?? product;
              const merged = mergeProductStockFields(existing, fresh);
              if (merged === existing) return prev;
              return { ...prev, [fresh.product_code]: merged };
            });
          });
        })
        .catch(() => {});
    }
    productByCodeRef.current[product.product_code] = mergeProductStockFields(
      productByCodeRef.current[product.product_code],
      product,
    ) ?? product;
    startTransition(() => {
      setProductByCode((prev) => {
        const existing = prev[product.product_code];
        if (!existing) return { ...prev, [product.product_code]: product };
        const merged = mergeProductStockFields(existing, product);
        return merged === existing ? prev : { ...prev, [product.product_code]: merged };
      });
    });

    if (
      swapIntent &&
      !replacingLineIdRef.current &&
      !replaceTargetSnapshotRef.current &&
      !swapDraftRef.current
    ) {
      if (frozenSnap) replaceTargetSnapshotRef.current = frozenSnap;
      const restoredId =
        frozenReplacingId ??
        (frozenSnap ? cartLineRef(frozenSnap) ?? frozenSnap.id : null) ??
        frozenDraft?.lineId ??
        null;
      if (restoredId != null) {
        replacingLineIdRef.current = restoredId;
        setReplacingLineId(restoredId);
      }
      if (frozenDraft?.line && !swapDraftRef.current) {
        swapDraftRef.current = frozenDraft;
        setSwapDraft(frozenDraft);
      }
    }

    const activeReplacingId = replacingLineIdRef.current ?? frozenReplacingId;
    const activeCart = cartRef.current ?? cart;
    const isSwap = Boolean(
      swapIntent ||
        activeReplacingId ||
        replaceTargetSnapshotRef.current ||
        swapDraftRef.current,
    );

    // Swap still needs retail package before drafting qty; Find/select must park first
    // so qty mounts even when retail_package fetch is slow or offline.
    if (isSwap) {
      await ensureRetailPackageForProduct(product);
    }

    const replaceNeedle =
      replaceTargetSnapshotRef.current ??
      frozenSnap ??
      (activeReplacingId
        ? { id: activeReplacingId, update_code: activeReplacingId, client_line_id: activeReplacingId }
        : frozenDraft?.line ?? null);
    const replaceLine = replaceNeedle
      ? findCartLineForEdit(activeCart?.lines, replaceNeedle, {
          preferProductCode: replaceNeedle.product_code,
        })
      : null;

    if (isSwap) {
      if (!replaceLine) {
        setStatusMessage("Could not find the line to swap — press Esc and try again.");
        return;
      }
      if (String(replaceLine.product_code) === String(product.product_code)) {
        setStatusMessage("Choose a different product to swap onto this line.");
        return;
      }
      // Keep the cashier-facing qty on the line being replaced (e.g. "2"), applied
      // as the new product's entry qty. Do NOT re-base old stock through the new UOM
      // (1 base unit ÷ conversion 50 became 0.02 bags).
      const oldProduct =
        productByCodeRef.current[replaceLine.product_code] ??
        productByCode[replaceLine.product_code] ??
        null;
      const quantity = posEntryQtyFromCartLine(
        replaceLine,
        oldProduct,
        getRetailPackage(replaceLine.product_code),
      );
      const stableLineId = cartLineRef(replaceLine) ?? replaceLine.id;
      const nextSwapDraft = {
        lineId: stableLineId,
        line: replaceLine,
        product,
        quantity: String(quantity),
      };
      replaceTargetSnapshotRef.current = {
        id: replaceLine.id,
        update_code: replaceLine.update_code ?? stableLineId,
        client_line_id: replaceLine.client_line_id ?? null,
        product_code: replaceLine.product_code,
        on_wholesale_retail: replaceLine.on_wholesale_retail,
        quantity: replaceLine.quantity,
      };
      swapDraftRef.current = nextSwapDraft;
      setSwapDraft(nextSwapDraft);
      setReplacingLineId(stableLineId);
      replacingLineIdRef.current = stableLineId;
      updateSearchQuery(product.product_code ?? "");
      productSearchRef.current?.setDraftValue?.(product.product_code ?? "");
      setSearchResults([]);
      setStatusMessage(
        `Swapping to ${posProductDisplayName(product)} — adjust qty if needed, then press Enter.`,
      );
      if (opts.fromKeyboard) {
        armSuppressNextEntryQtyEnter();
      } else {
        clearSuppressNextEntryQtyEnter();
      }
      // Park on line qty so the cashier confirms (or changes) qty before the swap saves.
      let cancelled = false;
      const focusSwapQty = () => {
        if (cancelled) return;
        const el = swapLineQtyRef.current;
        if (!el) return false;
        el.focus({ preventScroll: true });
        el.select?.();
        return typeof document !== "undefined" && document.activeElement === el;
      };
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (focusSwapQty()) return;
          window.setTimeout(() => focusSwapQty(), 40);
        });
      });
      return;
    }

    // Classic / Find select: park entry row immediately, price from cache/embed,
    // focus qty — never await network on the select click (that felt multi-second).
    const parkCode = product.product_code;
    focusSearchAfterAdd.current = false;
    entryParkActiveRef.current = true;
    // New park is a deliberate next add — drop the prior add's twin-dedupe key.
    lastAddLineDedupeRef.current = { key: null, at: 0 };
    lastEntryQtyCommitRef.current = { key: null, at: 0 };
    setSelectedProductCode(parkCode);
    setSelectedProduct(product);
    selectedProductRef.current = product;
    setUnitPriceTouched(false);

    if (product.retail_package && retailByCodeRef.current[parkCode] == null) {
      retailByCodeRef.current[parkCode] = product.retail_package;
    }

    // Mount the entry row immediately (description / provisional qty) so focus can land.
    const shellPkg = getRetailPackage(parkCode);
    const shellQty = defaultPosEntryQty(product, sellWholesaleRef.current, shellPkg);
    const shellRetailQuantityUnit = isPosRetailSession(sellWholesaleRef.current)
      ? defaultRetailPackageQuantityUnit(product, shellPkg)
      : null;
    const shellMeasure = productSellsRetailPackagesOnly(product, shellPkg)
      ? retailPackageOnlyMeasureOptions(product)[0]?.level ?? "full"
      : null;
    const shellPriced = applyComputedPrice(
      product,
      shellQty,
      0,
      null,
      null,
      null,
      shellMeasure ?? "full",
      shellRetailQuantityUnit,
    );
    setLineForm({
      product_code: parkCode,
      description: saleLineProductName(product) ?? product.product_name ?? "",
      package: shellPriced.retailPackageOnly
        ? shellPriced.packagingLabel
        : product.uom
        ? uomCompactPackageLabel(product.uom)
        : shellPriced.packagingLabel,
      quantity: shellQty,
      retail_measure_level: shellMeasure ?? "full",
      retail_quantity_unit: shellRetailQuantityUnit,
      discount: String(shellPriced.discountAmount ?? 0),
      unit_price: String(shellPriced.displayUnitPrice),
      service_laborer_id: "",
      service_casuals: [],
      service_components_used: serviceUsageForForm(product),
      service_expenses: [],
    });
    updateSearchQuery(parkCode ?? "");
    productSearchRef.current?.setDraftValue?.(parkCode ?? "");
    productSearchRef.current?.dismissDropdown?.();
    searchAbortRef.current?.abort();
    searchSeq.current += 1;
    setSearching(false);
    setSearchResults([]);
    // Keyboard Find Enter can land on qty after focus handoff (past any short ms window).
    if (opts.fromKeyboard) {
      armSuppressNextEntryQtyEnter();
    } else {
      clearSuppressNextEntryQtyEnter();
    }
    scheduleFocusEntryQty();

    // Soft-refresh package in background; update price only if still parked.
    void ensureRetailPackageForProduct(product)
      .then(() => {
        if (String(selectedProductRef.current?.product_code ?? "") !== String(parkCode)) return;
        const pricedPkg = getRetailPackage(parkCode);
        setLineForm((prev) => {
          if (String(prev.product_code) !== String(parkCode)) return prev;
          const qty =
            prev.quantity != null && String(prev.quantity).trim() !== ""
              ? prev.quantity
              : defaultPosEntryQty(product, sellWholesaleRef.current, pricedPkg);
          const quantityOptions = retailPackageQuantityOptions(product, pricedPkg);
          const retailQuantityUnit = isPosRetailSession(sellWholesaleRef.current)
            ? quantityOptions.some(
                (option) => option.unit === prev.retail_quantity_unit,
              )
              ? prev.retail_quantity_unit
              : defaultRetailPackageQuantityUnit(product, pricedPkg)
            : null;
          const priced = applyComputedPrice(
            product,
            qty,
            0,
            null,
            null,
            null,
            prev.retail_measure_level ?? "full",
            retailQuantityUnit,
          );
          return {
            ...prev,
            quantity: qty,
            retail_measure_level: prev.retail_measure_level ?? "full",
            retail_quantity_unit: retailQuantityUnit,
            package: priced.retailPackageOnly
              ? priced.packagingLabel
              : product.uom
              ? uomCompactPackageLabel(product.uom)
              : priced.packagingLabel,
            discount: String(priced.discountAmount ?? 0),
            unit_price: String(priced.displayUnitPrice),
          };
        });
      })
      .catch(() => {});
  }

  function beginReplaceCartLine(lineId) {
    const line = findCartLineForEdit(cartRef.current?.lines ?? cart?.lines, lineId);
    if (!line) {
      setStatusMessage("Could not find that line to swap — try again.");
      return;
    }
    // Classic / local drafts enqueue without freezing the grid — allow swap while a
    // parallel line save finishes. Create Order queues the same way as External POS.
    const localDraftEdit = usesPosLocalDraftLineEdits(cartRef.current);
    if (lineBusy && !classicLayout && !standalone && !localDraftEdit) {
      setStatusMessage("Please wait — saving the previous line, then swap again.");
      return;
    }
    if (busy && !previousOrderLoadingSoft && !classicLayout && !localDraftEdit) {
      setStatusMessage("Please wait — checkout is busy. Cancel payment first if it is open.");
      return;
    }
    if (paymentOpenRef.current) {
      setStatusMessage("Cancel payment first, then swap the item.");
      return;
    }
    swapCommitInFlightRef.current = false;
    swapDraftRef.current = null;
    setSwapDraft(null);
    const stableLineId = cartLineRef(line) ?? line.id;
    replaceTargetSnapshotRef.current = {
      id: line.id,
      update_code: line.update_code ?? stableLineId,
      client_line_id: line.client_line_id ?? null,
      product_code: line.product_code,
      on_wholesale_retail: line.on_wholesale_retail,
      quantity: line.quantity,
    };
    replacingLineIdRef.current = stableLineId;
    setReplacingLineId(stableLineId);
    setSelectedLineId(stableLineId);
    setEditingLineId(null);
    setEditingLineRef(null);
    setSelectedProduct(null);
    selectedProductRef.current = null;
    entryParkActiveRef.current = false;
    setSelectedProductCode(null);
    clearSuppressNextEntryQtyEnter();
    resetProductSearchField();
    setLineForm({
      product_code: "",
      description: "",
      package: "",
      quantity: posEntryQtyFromCartLine(
        line,
        productByCodeRef.current[line.product_code] ??
          productByCode[line.product_code] ??
          null,
        getRetailPackage(line.product_code),
      ),
      discount: "0",
      unit_price: "",
    });
    setStatusMessage(
      `Swap ${posProductDisplayName(line)}: search or scan the replacement product (Enter selects). Esc cancels.`,
    );
    // Move keyboard to Scan so the replacement can be typed immediately.
    window.requestAnimationFrame(() => {
      focusPosScanInput({ selectAll: true });
    });
  }

  function cancelReplaceCartLine() {
    if (!replacingLineId && !swapDraftRef.current && !replaceTargetSnapshotRef.current) {
      return;
    }
    swapCommitInFlightRef.current = false;
    clearSwapChrome();
    setSelectedProduct(null);
    setSelectedProductCode(null);
    resetProductSearchField();
    setLineForm(EMPTY_LINE);
    setStatusMessage("Swap cancelled.");
    focusProductSearch();
  }

  async function replaceCartLineWithProduct(
    line,
    product,
    entryQty,
    discount = 0,
    override = null,
    retailQuantityUnit = null,
    priceAdjustmentMultiplier = 1,
    serviceComponentsUsed = null,
    serviceExpenses = null,
  ) {
    const activeCart = cartRef.current ?? cart;
    if (!line || !product || !activeCart?.id) return false;

    // Prefer the live cart row — previous-order restore can remint TemporaryCart ids
    // after the swap draft was opened against the optimistic sale-item lines.
    const replaceNeedle =
      replaceTargetSnapshotRef.current ??
      line ??
      {
        id: replacingLineIdRef.current ?? swapDraftRef.current?.lineId,
        update_code: replacingLineIdRef.current ?? swapDraftRef.current?.lineId,
        client_line_id: replacingLineIdRef.current ?? swapDraftRef.current?.lineId,
        product_code: line.product_code,
        on_wholesale_retail: line.on_wholesale_retail,
      };
    const liveLine =
      findCartLineForEdit(activeCart.lines, replaceNeedle, {
        preferProductCode: replaceNeedle.product_code ?? line.product_code,
      }) ??
      findCartLineForEdit(activeCart.lines, line, {
        preferProductCode: line.product_code,
      }) ??
      line;

    const fromItemName = posProductDisplayName(liveLine);
    const toItemName = posProductDisplayName(product);

    // Keep the replaced line's bag/kg mode for the carried qty (Sugar 2 bag →
    // Kamande 2 bag). F12 session alone used to reprice bags as kg/pieces.
    const lineIsRetail = cartLineRetailStockFlag(liveLine);
    const selectedRetailQuantityUnit = lineIsRetail ? retailQuantityUnit : null;
    let computed = applyComputedPrice(
      product,
      entryQty,
      discount,
      override,
      lineIsRetail,
      !lineIsRetail,
      liveLine.retail_measure_level ?? "full",
      selectedRetailQuantityUnit,
    );
    if (sellingPriceAdjustmentMode && priceAdjustmentMultiplier !== 1) {
      computed = scaleComputedPosPrice(
        computed,
        priceAdjustmentMultiplier,
        enablePosCashRounding,
      );
    }
    if (computed.baseQty <= 0) {
      setStatusMessage("Enter a valid quantity.");
      return false;
    }
    const isRetailLine = Boolean(lineIsRetail && productSellsRetail(product));

    // Build the swapped cart in memory first — paint only after IndexedDB / TemporaryCart
    // persists (same persist-first rule as qty Enter / delete).
    const stockAsRetail = Boolean(isRetailLine);
    const stockCheck = posStockAvailability({
      product,
      baseQty: computed.baseQty,
      cartLines: activeCart.lines,
      sellFromShop,
      posSalesConfig,
      allowNegativeStock,
      stockAsRetail,
      productByCode: productByCodeRef.current,
      // Pass the full line so client_line_id / reminted ids still exclude this row.
      excludeLineId: liveLine,
      salesRepStock: salesRepPosStock,
    });
    if (!stockCheck.ok) {
      setStatusMessage(
        posStockInsufficientMessage(stockCheck, {
          product,
          sellWholesale,
          retailPackage: getRetailPackage(product.product_code),
          posSalesConfig,
        }),
      );
      return false;
    }

    const onWholesaleRetailFlag = posLineWholesaleRetailFlag(
      product,
      !isRetailLine,
      isRetailLine,
      posSalesConfig,
    );
    const preservedId = liveLine.id;
    const preservedRef =
      liveLine.update_code ?? liveLine.client_line_id ?? liveLine.id;
    const replacedProductCode = String(liveLine.product_code ?? "").trim();
    const nextProductCode = String(product.product_code ?? "").trim();
    const nextLine = {
      ...liveLine,
      id: preservedId,
      update_code: preservedRef,
      client_line_id: liveLine.client_line_id ?? preservedRef,
      product_code: product.product_code,
      product_name:
        saleLineProductName(product) ??
        product.product_name ??
        product.description ??
        product.product_code,
      size_label: product.size_label ?? null,
      quantity: computed.baseQty,
      unit_price: computed.unitPricePerBase,
      display_unit_price: computed.displayUnitPrice,
      amount: computed.lineAmount,
      uom: computed.uomLabel || product.package_name,
      unit_id: product.unit_id ?? product.uom?.id ?? null,
      unit: snapshotUomForPrint(product.uom ?? product.unit),
      on_wholesale_retail: onWholesaleRetailFlag ? 1 : 0,
      retail_measure_level:
        computed.retailPackageQuantity && computed.retailQuantityUnit !== "small"
          ? computed.retailQuantityUnit
          : computed.retailPackageOnly
            ? computed.measureLevel
            : null,
      discount_given:
        allowDiscounts || discountApprovalActive ? computed.discountApplied : 0,
      vat_rate: vatRateFromProduct(product),
      product_vat: lineProductVat(product, computed.lineAmount),
      ...(sellingPriceAdjustmentMode && priceAdjustmentMultiplier !== 1
        ? { price_adjustment_multiplier: priceAdjustmentMultiplier }
        : {}),
      ...(Array.isArray(serviceExpenses)
        ? { service_expenses: serviceExpenses }
        : {}),
      ...(isPreviousOrderEditSession(activeCart) ? { _draftEdit: true } : {}),
    };

    const { lines: swappedLines, idx: swapIdx } = applyInPlaceLineSwap(
      activeCart.lines,
      {
        targetLine: liveLine,
        nextLine,
        combineIdenticalLines: posSalesConfig.combineIdenticalLines !== false,
      },
    );
    if (swapIdx < 0 || !swappedLines?.length) {
      setStatusMessage("Could not resolve the line to replace. Try selecting the line again.");
      return false;
    }
    const nextCart = withLocalCartMutation(
      isPreviousOrderEditSession(activeCart)
        ? withEditDraftDirty({ ...activeCart, lines: swappedLines })
        : { ...activeCart, lines: swappedLines },
    );
    const swapSyncSnapshot = {
      ...nextCart,
      lines: swappedLines.map((line) => ({ ...line })),
      _replaced_product_code: replacedProductCode || null,
    };

    const finishSwapUi = (presented) => {
      // TemporaryCart often keeps the old SKU after swap PATCH — block it on merges
      // only after the swap actually persisted.
      if (replacedProductCode && replacedProductCode !== nextProductCode) {
        registerSwappedAwayProductCode(replacedProductCode);
      }
      cartRef.current = presented;
      setCart(presented);
      clearSwapChrome();
      announceItemChanged(fromItemName, toItemName);
      clearClassicEntryFields();
    };

    if (isPreviousOrderEditSession(nextCart)) {
      try {
            await persistPreviousOrderLocalDraft(nextCart, { immediate: true });
        const collapsed = finalizeCartLineList(nextCart.lines, {
          combineIdenticalLines: posSalesConfig.combineIdenticalLines !== false,
        });
        const presented =
          collapsed.length !== (nextCart.lines ?? []).length
            ? { ...nextCart, lines: collapsed }
            : nextCart;
        if (presented !== nextCart) {
          await persistPreviousOrderLocalDraft(presented, { immediate: true });
        }
        finishSwapUi(presented);
        return true;
      } catch (e) {
        setStatusMessage(
          e instanceof ApiError ? e.message : "Could not save item change. Try again.",
        );
        return false;
      }
    }

    // Offline / local workspace — persist IndexedDB before painting the swap.
    if (usesLocalPosCartWorkspace(nextCart) || !isServerPosCartId(nextCart.id)) {
      try {
        if (usesLocalPosCartWorkspace(nextCart)) {
          const saved = await saveLocalPosCart({
            ...nextCart,
            lines: (nextCart.lines ?? []).map((l) => ({
              ...l,
              client_line_id: l.client_line_id ?? l.update_code ?? l.id,
            })),
          });
          // saveLocalPosCart already awaited this put — skip full-queue drain.
          const presented = presentLocalOfflineCart(saved);
          const liveAfter = cartRef.current;
          if (
            liveAfter &&
            Number(liveAfter._local_mutation_seq ?? 0) >
              Number(presented?._local_mutation_seq ?? 0)
          ) {
            setStatusMessage(
              "Could not save item change — cart was updated again. Try the swap once more.",
            );
            return false;
          }
          finishSwapUi(presented);
        } else {
          finishSwapUi(nextCart);
        }
        return true;
      } catch (e) {
        setStatusMessage(
          e instanceof ApiError ? e.message : "Could not save item change. Try again.",
        );
        return false;
      }
    }

    // Live TemporaryCart: PATCH first (no optimistic paint), then UI from response.
    const lineRef =
      serverPersistedCartLineRef(nextLine) ??
      serverPersistedCartLineRef(line) ??
      cartLineRef(nextLine);
    if (!lineRef) {
      setStatusMessage("Could not resolve the line to replace.");
      return false;
    }
    // Register before PATCH so TemporaryCart responses cannot resurrect the old SKU.
    if (replacedProductCode && replacedProductCode !== nextProductCode) {
      registerSwappedAwayProductCode(replacedProductCode);
    }
    try {
      const ok = await commitCartLine({
        product,
        computed,
        incrementBaseQty: computed.baseQty,
        retailQuantityUnit: selectedRetailQuantityUnit,
        retailQuantityCount: selectedRetailQuantityUnit ? Number(entryQty) : null,
        editingId: nextLine.id,
        editingRef: lineRef,
        discount,
        override,
        priceAdjustmentMultiplier,
        serviceComponentsUsed,
        serviceExpenses,
        clearEntry: false,
        successMessage: null,
        unlockUiEarly: false,
        skipOptimisticPaint: true,
        keepOptimisticOnFailure: false,
        lineRetailStockFlagOverride: isRetailLine,
        clientSkuSnapshot: swapSyncSnapshot,
      });
      if (!ok) {
        if (replacedProductCode) clearSwappedAwayProductCode(replacedProductCode);
        setStatusMessage("Could not save item change. Try again.");
        return false;
      }
      let live = cartRef.current ?? nextCart;
      const after =
        findCartLineForEdit(live.lines, {
          id: nextLine.id,
          update_code: lineRef,
          client_line_id: nextLine.client_line_id,
        }) ??
        findCartLineForEdit(live.lines, replaceNeedle, {
          preferProductCode: product.product_code,
        });
      if (after && String(after.product_code) !== String(product.product_code)) {
        const repairedLines = finalizeCartLineList(
          applyInPlaceLineSwap(live.lines, {
            targetLine: after,
            nextLine,
            combineIdenticalLines: posSalesConfig.combineIdenticalLines !== false,
          }).lines ?? live.lines,
          { combineIdenticalLines: posSalesConfig.combineIdenticalLines !== false },
        );
        live = { ...live, lines: repairedLines };
        cartRef.current = live;
        setCart(live);
      } else if (
        !(live.lines ?? []).some(
          (row) => String(row.product_code) === String(product.product_code),
        )
      ) {
        live = { ...live, lines: swapSyncSnapshot.lines };
        cartRef.current = live;
        setCart(live);
      } else {
        const collapsed = finalizeCartLineList(live.lines, {
          combineIdenticalLines: posSalesConfig.combineIdenticalLines !== false,
        });
        if (collapsed.length !== (live.lines ?? []).length) {
          live = { ...live, lines: collapsed };
          cartRef.current = live;
          setCart(live);
        }
      }
      if (replacedProductCode && replacedProductCode !== nextProductCode) {
        registerSwappedAwayProductCode(replacedProductCode);
      }
      clearSwapChrome();
      announceItemChanged(fromItemName, toItemName);
      clearClassicEntryFields();
      return true;
    } catch (e) {
      if (replacedProductCode) clearSwappedAwayProductCode(replacedProductCode);
      setStatusMessage(
        e instanceof ApiError ? e.message : "Could not save item change. Try again.",
      );
      return false;
    }
  }

  useEffect(() => {
    replacingLineIdRef.current = replacingLineId;
    if (replacingLineId == null) {
      replaceTargetSnapshotRef.current = null;
    }
  }, [replacingLineId]);

  useEffect(() => {
    swapDraftRef.current = swapDraft;
  }, [swapDraft]);

  // Optimistic TemporaryCart remints change line.id while swap still holds pending-*.
  // Heal replacingLineId / swapDraft so the classic row keeps showing the scan slot.
  useEffect(() => {
    const snap = replaceTargetSnapshotRef.current;
    const activeId = replacingLineIdRef.current;
    if (!snap && !activeId) return;
    const lines = cart?.lines ?? [];
    if (!lines.length) return;
    const needle =
      snap ??
      ({
        id: activeId,
        update_code: activeId,
        client_line_id: activeId,
      });
    const live = findCartLineForEdit(lines, needle, {
      preferProductCode: needle.product_code,
    });
    if (!live) return;
    const stable = cartLineRef(live) ?? live.id;
    replaceTargetSnapshotRef.current = {
      id: live.id,
      update_code: live.update_code ?? stable,
      client_line_id: live.client_line_id ?? null,
      product_code: live.product_code,
      on_wholesale_retail: live.on_wholesale_retail,
      quantity: live.quantity ?? snap?.quantity,
    };
    if (String(stable) !== String(activeId)) {
      replacingLineIdRef.current = stable;
      setReplacingLineId(stable);
    }
    const draft = swapDraftRef.current;
    if (
      draft &&
      (cartLineMatchesRef(live, draft.lineId) ||
        cartLineMatchesRef(live, snap) ||
        String(draft.lineId) === String(activeId))
    ) {
      if (
        String(draft.lineId) !== String(stable) ||
        !cartLineMatchesRef(draft.line, live.id)
      ) {
        const nextDraft = { ...draft, lineId: stable, line: live };
        swapDraftRef.current = nextDraft;
        setSwapDraft(nextDraft);
      }
    }
  }, [cart?.lines]);

  useEffect(() => {
    if (!classicLayout || !replacingLineId || swapDraft) return;
    const frame = window.requestAnimationFrame(() => {
      focusPosScanInput({ selectAll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [classicLayout, replacingLineId, swapDraft]);

  useEffect(() => {
    if (editingLineId) return;
    setUnitPriceTouched(false);
  }, [sellWholesale, routeMarkupPerUnit, editingLineId]);

  useEffect(() => {
    const onDown = (e) => {
      if (e.key === "Enter") enterKeyHeldRef.current = true;
    };
    const onUp = (e) => {
      if (e.key === "Enter") enterKeyHeldRef.current = false;
    };
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keyup", onUp, true);
    };
  }, []);

  useEffect(() => {
    if (!selectedProduct?.product_code || replacingLineId) return;
    // pickProduct already scheduled focus. Re-running resets focus generation and
    // used to re-arm a time window after the Search Enter ignore had expired.
    if (suppressNextEntryQtyEnterRef.current) return;
    if (Date.now() < ignoreEntryQtyEnterUntilRef.current) return;
    scheduleFocusEntryQty({ ignoreEnterMs: 0 });
  }, [selectedProduct?.product_code, replacingLineId]);

  const retailQuantityOptions = useMemo(
    () =>
      selectedProduct
        ? retailPackageQuantityOptions(
            selectedProduct,
            getRetailPackage(selectedProduct.product_code),
          )
        : [],
    [selectedProduct, retailByCode, retailPackageSellingEnabled],
  );
  const activeRetailQuantityUnit =
    selectedProduct && isPosRetailSession(sellWholesale)
      ? retailQuantityOptions.some(
          (option) => option.unit === lineForm.retail_quantity_unit,
        )
        ? lineForm.retail_quantity_unit
        : !editingLineId
          ? defaultRetailPackageQuantityUnit(
              selectedProduct,
              getRetailPackage(selectedProduct.product_code),
            )
          : null
      : null;

  useEffect(() => {
    if (!selectedProduct || editingLineId) return;
    const retailPackage = getRetailPackage(selectedProduct.product_code);
    const autoRetailPrice = usesPosRetailPricing(
      sellWholesale,
      selectedProduct,
      retailPackage,
    );
    if (unitPriceTouched && !autoRetailPrice) return;
    const computed = applyComputedPrice(
      selectedProduct,
      lineForm.quantity,
      parseDecimalInput(lineForm.discount),
      undefined,
      undefined,
      undefined,
      lineForm.retail_measure_level ?? "full",
      activeRetailQuantityUnit,
    );
    setLineForm((prev) => {
      const nextPackage = computed.retailPackageOnly
        ? computed.packagingLabel
        : selectedProduct.uom
        ? uomCompactPackageLabel(selectedProduct.uom)
        : computed.packagingLabel;
      const nextPrice = String(computed.displayUnitPrice);
      const nextDiscount =
        allowDiscounts && computed.autoProductDiscount
          ? String(computed.discountAmount ?? 0)
          : allowEditLineDiscount || discountApprovalActive
            ? prev.discount
            : "0";
      if (
        prev.unit_price === nextPrice &&
        prev.package === nextPackage &&
        prev.discount === nextDiscount
      ) {
        return prev;
      }
      return {
        ...prev,
        package: nextPackage,
        unit_price: nextPrice,
        discount: nextDiscount,
      };
    });
  }, [
    selectedProduct,
    lineForm.quantity,
    activeRetailQuantityUnit,
    lineForm.retail_measure_level,
    sellWholesale,
    retailByCode,
    retailPackageSellingEnabled,
    unitPriceTouched,
    allowDiscounts,
    allowEditLineDiscount,
    discountApprovalActive,
    routeMarkupPerUnit,
    lineForm.retail_measure_level,
    editingLineId,
  ]);

  const retailPricingSession = isPosRetailSession(sellWholesale);

  const unitPriceLabel = useMemo(() => {
    if (!selectedProduct) return "Unit price";
    if (productIsService(selectedProduct)) {
      return `Service price (minimum ${formatSaleKes(Number(selectedProduct.unit_price ?? 0))})`;
    }
    const retailPackage = getRetailPackage(selectedProduct.product_code);
    return posUnitPriceFieldLabel(
      selectedProduct,
      sellWholesale,
      retailPackage,
      lineForm.quantity,
      routeMarkupPerUnit,
      retailLineFlagFor(selectedProduct, lineForm.quantity),
      activeRetailQuantityUnit,
    );
  }, [
    selectedProduct,
    sellWholesale,
    retailByCode,
    lineForm.quantity,
    routeMarkupPerUnit,
    retailPackageSellingEnabled,
    activeRetailQuantityUnit,
  ]);
  const allowEditSelectedUnitPrice =
    allowEditUnitPrice || productIsService(selectedProduct);
  const servicePriceMinimum = Number(selectedProduct?.unit_price ?? 0);

  const priceAdjustmentBaseComputed =
    selectedProduct && !productSellsByAmount(selectedProduct)
      ? applyComputedPrice(
          selectedProduct,
          lineForm.quantity,
          0,
          null,
          null,
          null,
          lineForm.retail_measure_level ?? "full",
          activeRetailQuantityUnit,
        )
      : null;
  const priceAdjustmentBase = Number(
    priceAdjustmentBaseComputed?.displayUnitPrice ?? 0,
  );
  const priceAdjustmentRange = sellingPriceAdjustmentBounds(
    priceAdjustmentBase,
    sellingPriceAdjustmentPolicy,
  );
  const unitPriceAdjustmentError = productIsService(selectedProduct)
    ? unitPriceTouched &&
      (!Number.isFinite(parseDecimalInput(lineForm.unit_price)) ||
        parseDecimalInput(lineForm.unit_price) <
          Number(selectedProduct.unit_price ?? 0))
      ? `Service price must be at least ${formatSaleKes(Number(selectedProduct.unit_price ?? 0))}.`
      : null
    : sellingPriceAdjustmentMode &&
        unitPriceTouched &&
        selectedProduct &&
        !productSellsByAmount(selectedProduct)
      ? sellingPriceAdjustmentError(
          parseDecimalInput(lineForm.unit_price),
          priceAdjustmentBase,
          sellingPriceAdjustmentPolicy,
        )
      : null;

  const qtyFieldMeta = useMemo(() => {
    if (!selectedProduct) {
      return isPosRetailSession(sellWholesale)
        ? posQuantityFieldMeta(null, sellWholesale, null, lineForm.quantity)
        : null;
    }
    const retailPackage = getRetailPackage(selectedProduct.product_code);
    return posQuantityFieldMeta(
      selectedProduct,
      sellWholesale,
      retailPackage,
      lineForm.quantity,
      lineForm.retail_measure_level,
      activeRetailQuantityUnit,
    );
  }, [
    selectedProduct,
    sellWholesale,
    retailByCode,
    lineForm.quantity,
    lineForm.retail_measure_level,
    activeRetailQuantityUnit,
    retailPackageSellingEnabled,
  ]);

  const stockDeductionHint = useMemo(() => {
    if (!selectedProduct) return null;
    const retailPackage = getRetailPackage(selectedProduct.product_code);
    const computed = computePosLine({
      product: selectedProduct,
      entryQty: lineForm.quantity || "1",
      sellWholesale,
      retailPackage,
      discount: 0,
      routeMarkupPerUnit,
      formulas: pricingFormulas,
      retailMeasureLevel: lineForm.retail_measure_level,
      retailQuantityUnit: activeRetailQuantityUnit,
    });
    const lineRetailStockFlag = posLineRetailStockFlag(
      posSalesConfig,
      sellWholesale,
      computed.isRetail,
      selectedProduct,
    );
    const loc = posStockLocationLabel(
      posLineStockLocation(sellFromShop, posSalesConfig, lineRetailStockFlag),
      posSalesConfig,
    );
    const hint = posStockDeductionHint(
      lineForm.quantity,
      selectedProduct,
      sellWholesale,
      retailPackage,
      lineForm.retail_measure_level,
      activeRetailQuantityUnit,
    );
    return hint ? `${hint} (${loc})` : null;
  }, [
    selectedProduct,
    lineForm.quantity,
    sellWholesale,
    retailByCode,
    retailPackageSellingEnabled,
    posSalesConfig,
    sellFromShop,
    routeMarkupPerUnit,
    lineForm.retail_measure_level,
    activeRetailQuantityUnit,
  ]);

  const entryRowComputed = useMemo(() => {
    if (!selectedProduct || !lineForm.quantity) return null;
    return applyComputedPrice(
      selectedProduct,
      lineForm.quantity,
      parseDecimalInput(lineForm.discount),
      undefined,
      undefined,
      undefined,
      lineForm.retail_measure_level ?? "full",
      activeRetailQuantityUnit,
    );
  }, [
    selectedProduct,
    lineForm.quantity,
    lineForm.discount,
    sellWholesale,
    retailByCode,
    routeMarkupPerUnit,
    lineForm.retail_measure_level,
    activeRetailQuantityUnit,
    retailPackageSellingEnabled,
  ]);

  const swapLinePreview = useMemo(() => {
    if (!swapDraft?.product || swapDraft.quantity == null || swapDraft.quantity === "") {
      return null;
    }
    const retailPackage = getRetailPackage(swapDraft.product.product_code);
    // New product follows the current F12 session — not the old line's retail flag.
    const computed = applyComputedPrice(swapDraft.product, swapDraft.quantity, 0);
    const amount = enablePosCashRounding
      ? roundLightStoresAmount(computed.lineAmount)
      : computed.lineAmount;
    const qtyUnit =
      posCartLineEntryUnitLabel(
        {
          on_wholesale_retail: computed.isRetail ? 1 : 0,
        },
        swapDraft.product,
        retailPackage,
      ) ||
      posQuantityFieldMeta(swapDraft.product, sellWholesale, retailPackage, swapDraft.quantity)
        .unit ||
      "";
    return {
      lineId: swapDraft.lineId,
      productCode: swapDraft.product.product_code,
      productName:
        swapDraft.product.product_name ??
        swapDraft.product.description ??
        swapDraft.product.product_code,
      package: swapDraft.product.uom
        ? uomCompactPackageLabel(swapDraft.product.uom)
        : computed.packagingLabel,
      qtyUnit,
      unitPrice: computed.displayUnitPrice,
      vat: lineProductVat(swapDraft.product, computed.lineAmount),
      amount,
    };
  }, [
    swapDraft,
    sellWholesale,
    retailByCode,
    routeMarkupPerUnit,
    enablePosCashRounding,
    retailPackageSellingEnabled,
  ]);

  const lineStockCheck = useMemo(() => {
    if (!selectedProduct || allowNegativeStock) {
      return { ok: true };
    }
    const cached = productByCode[selectedProduct.product_code];
    const product =
      cached && !productStockFieldsMissing(cached)
        ? cached
        : selectedProduct;
    const retailPackage = getRetailPackage(product.product_code);
    const computed = computePosLine({
      product,
      entryQty: lineForm.quantity,
      sellWholesale,
      retailPackage,
      discount: 0,
      routeMarkupPerUnit,
      formulas: pricingFormulas,
      retailMeasureLevel: lineForm.retail_measure_level,
      retailQuantityUnit: activeRetailQuantityUnit,
    });
    const mergeTarget = editingLineId
      ? null
      : findMergeableCartLine(
          cart?.lines,
          product.product_code,
          computed,
          posSalesConfig,
          sellWholesale,
          null,
          product,
          { combineIdenticalLines: posSalesConfig.combineIdenticalLines !== false },
        );
    const stockBaseQty =
      mergeTarget && !editingLineId
        ? Number(mergeTarget.quantity) + computed.baseQty
        : computed.baseQty;
    return posStockAvailability({
      product,
      baseQty: stockBaseQty,
      cartLines: cart?.lines,
      sellFromShop,
      posSalesConfig,
      allowNegativeStock,
      stockAsRetail: posLineRetailStockFlag(
        posSalesConfig,
        sellWholesale,
        computed.isRetail,
        product,
      ),
      productByCode,
      excludeLineId: editingLineId ?? mergeTarget?.id ?? mergeTarget?.update_code,
      salesRepStock: salesRepPosStock,
    });
  }, [
    selectedProduct,
    lineForm.quantity,
    sellWholesale,
    retailByCode,
    cart?.lines,
    sellFromShop,
    posSalesConfig,
    allowNegativeStock,
    routeMarkupPerUnit,
    lineForm.retail_measure_level,
    activeRetailQuantityUnit,
    editingLineId,
    productByCode,
    salesRepPosStock,
  ]);

  const lineStockMessage = useMemo(() => {
    if (!selectedProduct) return null;
    const product = productByCode[selectedProduct.product_code] ?? selectedProduct;
    const retailPackage = getRetailPackage(product.product_code);
    return posStockInsufficientMessage(lineStockCheck, {
      product,
      sellWholesale,
      retailPackage,
      posSalesConfig,
    });
  }, [lineStockCheck, selectedProduct, productByCode, sellWholesale, retailByCode, posSalesConfig]);

  const cartStockBlocked = useMemo(
    () =>
      !allowNegativeStock &&
      posCartHasInsufficientStock(
        cart?.lines,
        productByCode,
        sellFromShop,
        posSalesConfig,
        allowNegativeStock,
        salesRepPosStock,
      ),
    [
      cart?.lines,
      productByCode,
      sellFromShop,
      posSalesConfig,
      allowNegativeStock,
      salesRepPosStock,
    ],
  );

  // Previous-order drafts never wait on line API saves — only live carts do.
  const checkoutBlocked =
    salesRepStockEnabled && !salesRepPosBalancesReady
      ? true
      : !isCartEditSession && (lineBusy || cartHasOptimisticLines(cart));

  const addLineBlocked =
    !selectedProduct ||
    (lineStockCheck.ok === false && !allowNegativeStock);

  async function syncCartRoute(routeId) {
    if (!cart?.id) return null;
    if (usesLocalPosCartWorkspace(cart) || !isServerPosCartId(cart.id)) {
      const nextCart = { ...cart, route_id: routeId ?? null };
      let saved = nextCart;
      if (usesLocalPosCartWorkspace(cart)) {
        saved = presentLocalOfflineCart(await saveLocalPosCart(nextCart));
      }
      cartRef.current = saved;
      setCart(saved);
      return saved;
    }
    const updated = await apiRequest(`/sales/carts/${cart.id}`, {
      method: "PATCH",
      body: { route_id: routeId ?? null },
    });
    const next = applyCartMutationResponse(cartRef.current ?? cart, updated, cartMergeOptions());
    cartRef.current = next;
    setCart(next);
    return next;
  }

  async function commitOrderDiscount(rawValue = orderDiscountDraft) {
    if (!cart?.id || !showOrderDiscountInput) return;
    const parsed = Math.max(0, parseDecimalInput(rawValue));
    const net = (cart.lines ?? []).reduce((sum, line) => sum + Number(line.amount ?? 0), 0);
    const next = Math.min(parsed, net);
    if (
      !cart.discount_approval_pending &&
      next === Number(cart.order_discount ?? 0)
    ) {
      setOrderDiscountDraft(next > 0 ? String(next) : "");
      return;
    }
    setBusy(true);
    try {
      // Local workspace / previous-order draft — never PATCH TemporaryCart "active".
      if (
        usesLocalPosCartWorkspace(cart) ||
        (cart.held_order_num &&
          cart.superseded_sale_id &&
          !cart.discount_resubmit)
      ) {
        const nextCart = withEditDraftDirty({ ...cart, order_discount: next });
        let saved = nextCart;
        if (usesLocalPosCartWorkspace(cart)) {
          saved = presentLocalOfflineCart(
            await saveLocalPosCart({
              ...nextCart,
              lines: (nextCart.lines ?? []).map((l) => ({
                ...l,
                client_line_id: l.client_line_id ?? l.id,
              })),
            }),
          );
        } else {
          persistPreviousOrderLocalDraft(nextCart);
        }
        cartRef.current = saved;
        setCart(saved);
        setOrderDiscountDraft(next > 0 ? String(next) : "");
        return;
      }

      if (discountApprovalActive && !canAutoApproveDiscount && next > 0) {
        const res = await apiRequest(`/sales/carts/${cart.id}/discount-requests`, {
          method: "POST",
          body: { scope: "order", discount_amount: next, defer_approval: true },
          ...POS_CART_REQUEST,
        });
        if (res.cart) {
          const next = applyCartMutationResponse(
            cartRef.current ?? cart,
            res.cart,
            cartMergeOptions(),
          );
          cartRef.current = next;
          setCart(next);
        }
        setStatusMessage(
          "Order discount saved. Manager approval is requested when you save the order.",
        );
        setOrderDiscountDraft(next > 0 ? String(next) : "");
        return;
      }

      const updated = await apiRequest(`/sales/carts/${cart.id}`, {
        method: "PATCH",
        body: { order_discount: next },
      });
      const patched = applyCartMutationResponse(
        cartRef.current ?? cart,
        updated,
        cartMergeOptions(),
      );
      cartRef.current = patched;
      setCart(patched);
      setOrderDiscountDraft(next > 0 ? String(next) : "");
    } catch (e) {
      setStatusMessage(e instanceof ApiError ? e.message : "Failed to update order discount");
      setOrderDiscountDraft(
        Number(cart.order_discount ?? 0) > 0 ? String(cart.order_discount) : "",
      );
    } finally {
      setBusy(false);
    }
  }

  async function repriceCartForRouteMarkup(nextMarkup) {
    if (!cart?.id) {
      appliedRouteMarkupRef.current = nextMarkup;
      return;
    }
    if (!cart.lines?.length) {
      appliedRouteMarkupRef.current = nextMarkup;
      return;
    }

    const repriced = [];
    for (const row of cart.lines) {
      const product =
        productByCode[row.product_code] ?? (await resolveProductByCode(row.product_code));
      if (!product) {
        repriced.push(row);
        continue;
      }
      const retailPackage = getRetailPackage(row.product_code);
      const isRetailLine = cartLineRetailStockFlag(row);
      const entryQty = posEntryQtyFromCartLine(row, product, retailPackage);
      const computed = computePosLine({
        product,
        entryQty,
        sellWholesale: !isRetailLine,
        retailPackage,
        discount: Number(row.discount_given ?? 0),
        routeMarkupPerUnit: nextMarkup,
        retailLine: isRetailLine,
        formulas: pricingFormulas,
      });
      repriced.push({
        ...row,
        quantity: computed.baseQty,
        unit_price: computed.unitPricePerBase,
        display_unit_price: computed.displayUnitPrice,
        amount: computed.lineAmount,
        discount_given: computed.discountApplied,
        product_vat: lineProductVat(product, computed.lineAmount),
      });
    }

    await rebuildCart(repriced);
    appliedRouteMarkupRef.current = nextMarkup;
  }

  async function handleOrderTypeChange(routeOrder) {
    if (routeOrder === isRouteOrder) return;
    if (cart?.lines?.length) {
      const ok = await confirm({
        title: "Change order type",
        message: "Changing order type will reprice cart lines. Continue?",
        confirmLabel: "Continue",
      });
      if (!ok) return;
    }
    setIsRouteOrder(routeOrder);
    // Allow entry-form reprice from the new route markup (do not keep a typed catalog price).
    setUnitPriceTouched(false);
    if (!routeOrder) {
      setSelectedRouteId("");
    }
    const routeId =
      routeOrder && selectedRouteId ? Number(selectedRouteId) : null;
    const nextMarkup =
      routeOrder && selectedRouteId
        ? Number(
            routes.find((r) => String(r.id) === String(selectedRouteId))
              ?.route_markup_price ?? 0,
          )
        : 0;
    if (cart?.id) {
      setBusy(true);
      try {
        await syncCartRoute(routeId);
        await repriceCartForRouteMarkup(nextMarkup);
      } catch (e) {
        setStatusMessage(e instanceof ApiError ? e.message : "Failed to update order type");
      } finally {
        setBusy(false);
      }
    } else {
      appliedRouteMarkupRef.current = nextMarkup;
    }
  }

  async function handleRouteChange(routeId) {
    if (String(selectedRouteId) === String(routeId)) return;
    if (cart?.lines?.length) {
      const ok = await confirm({
        title: "Change route",
        message: "Changing route will reprice cart lines. Continue?",
        confirmLabel: "Continue",
      });
      if (!ok) return;
    }
    setSelectedRouteId(routeId);
    // Entry unit price must pick up route markup (see unitPriceTouched gate).
    setUnitPriceTouched(false);
    const nextMarkup = routeId
      ? Number(routes.find((r) => String(r.id) === String(routeId))?.route_markup_price ?? 0)
      : 0;
    if (cart?.id && isRouteOrder) {
      setBusy(true);
      try {
        await syncCartRoute(routeId ? Number(routeId) : null);
        await repriceCartForRouteMarkup(nextMarkup);
      } catch (e) {
        setStatusMessage(e instanceof ApiError ? e.message : "Failed to update route");
      } finally {
        setBusy(false);
      }
    } else {
      appliedRouteMarkupRef.current = nextMarkup;
    }
  }

  async function handleAddLine() {
    if (mixtureDraft.length > 0) {
      setStatusMessage("Finish or cancel the mixture before adding a separate item.");
      return;
    }
    if (paymentOpenRef.current || openCompletePaymentInFlightRef.current) {
      setStatusMessage("Cancel payment first, then add items.");
      return;
    }

    // Never soft-block Add on "finishing cart update" — that stranded Kamande after
    // Sugar while TemporaryCart was still writing. Queue via enqueueCartCommit.
    healStuckCartLineSaveGate();
    // Stop a pending search→qty focus from racing this Add (felt like a second add).
    cancelScheduledEntryQtyFocus();
    // Arm twin-Enter ignore only after validation — early returns must not leave
    // qty Enter silently dead for 400ms (parked SCAN+QTY row looked hung).
    armCartLineMutationGate();
    if (swapDraftRef.current?.product) {
      ignoreEntryQtyEnterUntilRef.current = Date.now() + 400;
      void completeSwapFromDraft(
        lineFormQtyCommitRef.current ?? swapDraftRef.current.quantity ?? lineForm.quantity,
      ).finally(() => {
        releaseCartLineMutationGate();
      });
      return;
    }
    // Incomplete swap chrome (waiting for a replacement) — do not treat as a normal add.
    if (
      (replacingLineIdRef.current || replaceTargetSnapshotRef.current) &&
      !entryParkActiveRef.current
    ) {
      releaseCartLineMutationGate();
      setStatusMessage("Choose the replacement product, then press Enter on the line qty.");
      return;
    }
    // After unlockUiEarly clear, park is inactive — reject twin Enter/Add that still
    // sees stale selectedProduct state. Normal search→select sets park active again.
    if (!entryParkActiveRef.current) {
      releaseCartLineMutationGate();
      setStatusMessage("Select a product first.");
      return;
    }
    const productForAdd = selectedProductRef.current ?? selectedProduct;
    if (!productForAdd?.product_code) {
      releaseCartLineMutationGate();
      setStatusMessage("Select a product first.");
      return;
    }
    if (
      isConfiguredService(productForAdd) &&
      !(Array.isArray(lineForm.service_casuals) && lineForm.service_casuals.length) &&
      (!lineForm.service_laborer_id ||
        !serviceLaborers.some(
          (laborer) => String(laborer.id) === String(lineForm.service_laborer_id),
        ))
    ) {
      releaseCartLineMutationGate();
      setStatusMessage(
        serviceLaborersError || "Select at least one registered casual before adding this service.",
      );
      return;
    }
    let serviceComponentsUsed = null;
    if (isConfiguredService(productForAdd) && serviceComponentRecipe(productForAdd).length) {
      const serviceUsageForm = serviceUsageForForm(
        productForAdd,
        lineForm.service_components_used,
      );
      if (
        serviceUsageForm.some((component) => {
          const quantity = Number(component.quantity);
          return (
            String(component.quantity ?? "").trim() === "" ||
            !Number.isFinite(quantity) ||
            quantity < 0 ||
            quantity > 1_000_000_000
          );
        })
      ) {
        releaseCartLineMutationGate();
        setStatusMessage("Enter a valid non-negative quantity for each material used.");
        return;
      }
      serviceComponentsUsed = serializeServiceUsage(productForAdd, serviceUsageForm);
    }
    const expenseResult = serviceExpensesForSubmission(
      productForAdd,
      lineForm.service_expenses,
    );
    if (expenseResult.error) {
      releaseCartLineMutationGate();
      setStatusMessage(expenseResult.error);
      return;
    }
    const serviceExpenses = expenseResult.expenses;
    if (!assertRouteReadyForAdd()) {
      releaseCartLineMutationGate();
      return;
    }

    // Prefer qty captured from the input on Enter (last keystroke may not be in state yet).
    const entryQtyRaw =
      lineFormQtyCommitRef.current != null
        ? lineFormQtyCommitRef.current
        : lineForm.quantity;
    lineFormQtyCommitRef.current = null;
    if (
      entryQtyRaw != null &&
      String(entryQtyRaw) !== String(lineForm.quantity ?? "")
    ) {
      setLineForm((p) => ({ ...p, quantity: String(entryQtyRaw) }));
    }
    if (productSellsByAmount(productForAdd)) {
      const minimumAmount = Number(productForAdd.sell_by_amount_price ?? 0);
      const enteredAmount = Number(entryQtyRaw);
      if (!Number.isFinite(enteredAmount) || enteredAmount < minimumAmount) {
        if (shouldUseMixtureForBelowMinimumAmount({
          mixturesEnabled: productMixturesEnabled,
          product: productForAdd,
          amount: enteredAmount,
          minimumAmount,
        })) {
          addSelectedProductToMixture(enteredAmount);
          releaseCartLineMutationGate();
          return;
        }
        releaseCartLineMutationGate();
        setStatusMessage(
          productMixturesEnabled && productForAdd.track_imei
            ? "IMEI-tracked devices cannot be added as mixture components."
            : `Minimum sale amount is ${formatSaleKes(minimumAmount)}.`,
        );
        return;
      }
    }

    // Qty Enter (from Search Enter leak) + Add click both call this within one beat;
    // without this, combineIdenticalLines merges two +1 commits into qty 2.
    // Only dedupe while this park is still active — after clear, the next park is a new add.
    const addDedupeKey = `${String(productForAdd.product_code ?? "")}|${String(entryQtyRaw ?? "")}|${String(lineForm.retail_quantity_unit ?? "")}|${String(editingLineId ?? "")}`;
    const addDedupeAt = Date.now();
    if (
      entryParkActiveRef.current &&
      lastAddLineDedupeRef.current.key === addDedupeKey &&
      addDedupeAt - lastAddLineDedupeRef.current.at < 750
    ) {
      releaseCartLineMutationGate();
      return;
    }
    lastAddLineDedupeRef.current = { key: addDedupeKey, at: addDedupeAt };
    lastEntryQtyCommitRef.current = {
      key: `${productForAdd.product_code}|${String(entryQtyRaw ?? "")}`,
      at: addDedupeAt,
    };
    // Past validation — block twin Enter/Add for this commit only.
    clearSuppressNextEntryQtyEnter();
    ignoreEntryQtyEnterUntilRef.current = Date.now() + 400;

    // Enter→add must not await network. Seed embed sync; soft-refresh in background.
    if (
      productForAdd.retail_package &&
      retailByCodeRef.current[productForAdd.product_code] == null
    ) {
      retailByCodeRef.current[productForAdd.product_code] = productForAdd.retail_package;
    }
    void ensureRetailPackageForProduct(productForAdd).catch(() => {});

    const discount = productSellsByAmount(productForAdd)
      ? 0
      : parseDecimalInput(lineForm.discount);
    const retailPackage = getRetailPackage(productForAdd.product_code);
    const packageQuantityOptions = retailPackageQuantityOptions(
      productForAdd,
      retailPackage,
    );
    const retailQuantityUnit = isPosRetailSession(sellWholesale)
      ? packageQuantityOptions.some(
          (option) => option.unit === lineForm.retail_quantity_unit,
        )
        ? lineForm.retail_quantity_unit
        : defaultRetailPackageQuantityUnit(productForAdd, retailPackage)
      : null;
    // Retail totals come from package settings: aggregate wholesale + markup.
    // Do not treat the Price field as unit×qty override (that drops/doubles the add-on).
    const retailPricing = usesPosRetailPricing(
      sellWholesale,
      productForAdd,
      retailPackage,
    );
    const serviceLine = productIsService(productForAdd);
    const baseComputed = !serviceLine && sellingPriceAdjustmentMode
      ? applyComputedPrice(
          productForAdd,
          entryQtyRaw,
          discount,
          null,
          null,
          null,
          lineForm.retail_measure_level ?? "full",
          retailQuantityUnit,
        )
      : null;
    const serviceMinimumPrice = Number(productForAdd.unit_price ?? 0);
    const enteredServicePrice = parseDecimalInput(lineForm.unit_price);
    const priceError = serviceLine
      ? !Number.isFinite(enteredServicePrice) ||
        enteredServicePrice < serviceMinimumPrice
        ? `Service price must be at least ${formatSaleKes(serviceMinimumPrice)}.`
        : null
      : sellingPriceAdjustmentMode && unitPriceTouched
        ? sellingPriceAdjustmentError(
            parseDecimalInput(lineForm.unit_price),
            baseComputed.displayUnitPrice,
            sellingPriceAdjustmentPolicy,
          )
        : null;
    if (priceError) {
      lastAddLineDedupeRef.current = { key: null, at: 0 };
      releaseCartLineMutationGate();
      setStatusMessage(priceError);
      return;
    }
    const priceAdjustmentMultiplier =
      !serviceLine && sellingPriceAdjustmentMode && unitPriceTouched
        ? sellingPriceAdjustmentMultiplier(
            parseDecimalInput(lineForm.unit_price),
            baseComputed.displayUnitPrice,
          )
        : 1;
    const override =
      (serviceLine || !sellingPriceAdjustmentMode) &&
      !productSellsByAmount(productForAdd) &&
      unitPriceTouched &&
      !retailPricing
        ? parseDecimalInput(lineForm.unit_price)
        : null;

    const replaceNeedle =
      replaceTargetSnapshotRef.current ??
      (replacingLineIdRef.current
        ? {
            id: replacingLineIdRef.current,
            update_code: replacingLineIdRef.current,
            client_line_id: replacingLineIdRef.current,
          }
        : null);
    const replaceLine = replaceNeedle
      ? findCartLineForEdit(cartRef.current?.lines ?? cart?.lines, replaceNeedle, {
          preferProductCode: replaceNeedle.product_code,
        })
      : null;

    if (replaceLine) {
      if (String(replaceLine.product_code) === String(productForAdd.product_code)) {
        lastAddLineDedupeRef.current = { key: null, at: 0 };
        releaseCartLineMutationGate();
        setStatusMessage("Choose a different product to replace this line.");
        return;
      }
      const runReplace = async () => {
        try {
          const ok = await replaceCartLineWithProduct(
            replaceLine,
            productForAdd,
            entryQtyRaw,
            discount,
            override,
            retailQuantityUnit,
            priceAdjustmentMultiplier,
            serviceComponentsUsed,
            serviceExpenses,
          );
          if (ok) {
            replaceTargetSnapshotRef.current = null;
            replacingLineIdRef.current = null;
            setReplacingLineId(null);
            // replaceCartLineWithProduct already announces swap success.
          }
        } catch (e) {
          setStatusMessage(e instanceof ApiError ? e.message : "Failed to replace line");
        }
      };
      const localDraftEdit = usesPosLocalDraftLineEdits(cartRef.current);
      if (classicLayout || localDraftEdit || standalone) {
        void runWithLineSaveOverlay(
          async () => {
            // See swap Enter path — enqueue awaits persist; skip lineBusy poll.
            await enqueueCartCommit(runReplace);
          },
          {
            message: "Changing item…",
            detail: "Saving swap — please wait until IndexedDB / cart sync finishes.",
          },
        )
          .catch((e) => {
            setStatusMessage(e instanceof ApiError ? e.message : "Failed to replace line");
          })
          .finally(() => {
            if (
              lineSaveOverlayDepthRef.current <= 0 &&
              cartCommitPendingRef.current <= 0
            ) {
              cartLineMutationGateRef.current = false;
            } else {
              releaseCartLineMutationGate();
            }
          });
        return;
      }
      void enqueueCartCommit(runReplace).finally(() => {
        releaseCartLineMutationGate();
      });
      return;
    }

    const computed = !serviceLine && sellingPriceAdjustmentMode
      ? scaleComputedPosPrice(
          baseComputed,
          priceAdjustmentMultiplier,
          enablePosCashRounding,
        )
      : applyComputedPrice(
          productForAdd,
          entryQtyRaw,
          discount,
          override,
          null,
          null,
          lineForm.retail_measure_level ?? "full",
          retailQuantityUnit,
        );
    if (computed.baseQty <= 0) {
      lastAddLineDedupeRef.current = { key: null, at: 0 };
      releaseCartLineMutationGate();
      setStatusMessage("Enter a valid quantity.");
      return;
    }

    const wasEditing = editingLineId;
    const editingLine = cart?.lines?.find((l) => sameLineId(l.id, editingLineId)) ?? null;

    // Mode convert (bag↔kg) only when Enter is pressed on an existing cart line
    // with F12 flipped — never when adding a new parked line. Cashiers must be
    // able to keep Sugar 1 bag and Sugar 25 kg as two rows.
    const addProductCode = String(productForAdd.product_code ?? "");

    const run = async () => {
    try {
      const liveLines = cartRef.current?.lines;
      const mergeCandidate = editingLineId
        ? null
        : findMergeableCartLine(
            liveLines,
            addProductCode,
            computed,
            posSalesConfig,
            sellWholesale,
            null,
            productForAdd,
            {
              combineIdenticalLines: posSalesConfig.combineIdenticalLines !== false,
              serviceComponentsUsed,
              ...(productIsService(productForAdd)
                ? { serviceExpenses: serviceExpenses ?? [] }
                : {}),
            },
          );
      const mergeTarget =
        mergeCandidate &&
        String(mergeCandidate.product_code ?? "") === addProductCode
          ? mergeCandidate
          : null;
      const ok = await commitCartLine({
        product: productForAdd,
        computed,
        incrementBaseQty: computed.baseQty,
        retailQuantityUnit,
        retailQuantityCount: retailQuantityUnit ? Number(entryQtyRaw) : null,
        mergeTarget,
        editingId: editingLineId,
        editingRef: editingLineRef ?? cartLineRef(editingLine),
        discount,
        override,
        priceAdjustmentMultiplier,
        serviceComponentsUsed,
        serviceExpenses,
        successMessage: null,
        unlockUiEarly: true,
      });
      if (!ok) {
        lastAddLineDedupeRef.current = { key: null, at: 0 };
        return;
      }
      const retailPkg = getRetailPackage(productForAdd.product_code);
      const toQtyLabel = formatPosEntryQtyLabel(
        String(entryQtyRaw),
        posCartLineEntryUnitLabel(
          {
            quantity: computed.baseQty,
            on_wholesale_retail: computed.isRetail ? 1 : 0,
            retail_measure_level:
              computed.retailPackageQuantity &&
              computed.retailQuantityUnit !== "small"
                ? computed.retailQuantityUnit
                : null,
          },
          productForAdd,
          retailPkg,
        ) || computed.uomLabel,
      );
      if (editingLineId && editingLine) {
        const fromQtyLabel = formatPosEntryQtyLabel(
          posEntryQtyFromCartLine(editingLine, productForAdd, retailPkg),
          posCartLineEntryUnitLabel(editingLine, productForAdd, retailPkg),
        );
        const qtyMsg = formatQuantityUpdatedSuccess(fromQtyLabel, toQtyLabel);
        if (isPreviousOrderEditSession(cartRef.current)) {
          notePreviousOrderEditSuccess("qty", qtyMsg);
        } else {
          announceQuantityUpdated(fromQtyLabel, toQtyLabel);
        }
      } else if (mergeTarget) {
        const fromQtyLabel = formatPosEntryQtyLabel(
          posEntryQtyFromCartLine(mergeTarget, productForAdd, retailPkg),
          posCartLineEntryUnitLabel(mergeTarget, productForAdd, retailPkg),
        );
        // Merged line shows the new total entry qty after increment.
        const mergedBase =
          Number(mergeTarget.quantity ?? 0) + Number(computed.baseQty ?? 0);
        const mergedEntry = posEntryQtyFromCartLine(
          {
            ...mergeTarget,
            quantity: mergedBase,
            on_wholesale_retail: computed.isRetail ? 1 : 0,
          },
          productForAdd,
          retailPkg,
        );
        const mergedToLabel = formatPosEntryQtyLabel(
          mergedEntry,
          posCartLineEntryUnitLabel(
            {
              ...mergeTarget,
              quantity: mergedBase,
              on_wholesale_retail: computed.isRetail ? 1 : 0,
            },
            productForAdd,
            retailPkg,
          ) || computed.uomLabel,
        );
        const qtyMsg = formatQuantityUpdatedSuccess(fromQtyLabel, mergedToLabel);
        if (isPreviousOrderEditSession(cartRef.current)) {
          notePreviousOrderEditSuccess("qty", qtyMsg);
        } else {
          announceQuantityUpdated(fromQtyLabel, mergedToLabel);
        }
      } else {
        notePreviousOrderEditSuccess("add");
      }
      focusScanAfterItemAdded();
    } catch (e) {
      lastAddLineDedupeRef.current = { key: null, at: 0 };
      setStatusMessage(
        e instanceof ApiError
          ? e.message
          : wasEditing
            ? "Failed to update line"
            : "Failed to add line",
      );
      }
    };

    // Always serialize line adds — rapid Enter/click must not create duplicate rows.
    // Queue without a blocking overlay so the next SKU can be searched/added while
    // TemporaryCart finishes. unlockUiEarly paints the line then frees Scan.
    void enqueueCartCommit(run)
      .catch((e) => {
        lastAddLineDedupeRef.current = { key: null, at: 0 };
        setStatusMessage(
          e instanceof ApiError
            ? e.message
            : wasEditing
              ? "Failed to update line"
              : "Failed to add line",
        );
      })
      .finally(() => {
        healStuckCartLineSaveGate();
        releaseCartLineMutationGate();
      });
  }

  function addSelectedProductToMixture(amountOverride = null) {
    if (!productMixturesEnabled) {
      setStatusMessage("Product mixtures are not enabled for this organization.");
      return;
    }
    const product = selectedProductRef.current ?? selectedProduct;
    const amount = Number(
      amountOverride ?? qtyInputRef.current?.value ?? lineForm.quantity,
    );
    lineFormQtyCommitRef.current = null;
    if (product?.track_imei) {
      setStatusMessage("IMEI-tracked devices cannot be added as mixture components.");
      return;
    }
    if (!productSellsByAmount(product) || !Number.isFinite(amount) || amount <= 0) {
      setStatusMessage("Enter a positive amount for this mixture component.");
      return;
    }
    if (mixtureDraft.some((component) => String(component.product_code) === String(product.product_code))) {
      setStatusMessage("A product can only be added once to a mixture.");
      return;
    }
    setMixtureDraftId((current) =>
      current || `MIX-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    );
    setMixtureDraft((current) => [
      ...current,
      {
        product_code: String(product.product_code),
        product_name: String(product.product_name ?? product.name ?? product.product_code),
        amount: Math.round(amount * 100) / 100,
        minimum_amount: Number(product.sell_by_amount_price ?? 0),
      },
    ]);
    setLineForm((current) => ({ ...current, quantity: "" }));
    setStatusMessage(
      mixtureDraft.length > 0
        ? `${product.product_name ?? product.name} added to mixture. Add another amount-based product or finish the mixture.`
        : `${product.product_name ?? product.name} added as the first mixture component. Select another amount-based product to continue.`,
    );
  }

  async function finishMixture() {
    if (!productMixturesEnabled) {
      setStatusMessage("Product mixtures are not enabled for this organization.");
      return;
    }
    const activeCart = cartRef.current ?? cart;
    if (mixtureDraft.length < 2) {
      setStatusMessage("A mixture needs at least two different products.");
      return;
    }
    const mixtureTotal = mixtureDraft.reduce((sum, component) => sum + component.amount, 0);
    const mixtureMinimum = mixtureDraft[0].minimum_amount;
    if (mixtureTotal + 0.0001 < mixtureMinimum) {
      setStatusMessage(
        `The mixture total must be at least ${formatSaleKes(mixtureMinimum)}.`,
      );
      return;
    }
    if (!activeCart?.id || !isServerPosCartId(activeCart.id) || usesLocalPosCartWorkspace(activeCart)) {
      setStatusMessage("Mixtures need an online POS cart. Reconnect and try again.");
      return;
    }
    setMixtureBusy(true);
    try {
      await apiRequest(`/sales/carts/${activeCart.id}/mixtures`, {
        method: "POST",
        body: {
          mixture_group_id: mixtureDraftId,
          components: mixtureDraft.map(({ product_code, amount }) => ({ product_code, amount })),
        },
        ...POS_CART_REQUEST,
      });
      await refreshCart(activeCart.id);
      setMixtureDraft([]);
      setMixtureDraftId(null);
      setStatusMessage("Mixture added to cart.");
    } catch (error) {
      setStatusMessage(error instanceof ApiError ? error.message : "Could not add mixture to cart.");
    } finally {
      setMixtureBusy(false);
    }
  }

  function canEditManualLineDiscount(product = selectedProduct) {
    if (productIsService(product)) return false;
    if (!discountFeaturesEnabled) return false;
    if (discountApprovalActive) {
      return true;
    }

    return (
      allowDiscounts &&
      allowEditLineDiscount &&
      !productHasConfiguredDiscount(product)
    );
  }

  function focusLineField(ref) {
    ref.current?.focus({ preventScroll: true });
    ref.current?.select?.();
  }

  function handleQuantityEnter() {
    if (paymentOpenRef.current || openCompletePaymentInFlightRef.current) {
      return;
    }
    // Search keyboard Enter → park → focus qty: swallow that same Enter once.
    if (suppressNextEntryQtyEnterRef.current) {
      clearSuppressNextEntryQtyEnter();
      ignoreEntryQtyEnterUntilRef.current = 0;
      if (classicLayout) {
        window.requestAnimationFrame(() => {
          const el = qtyInputRef.current;
          if (!el || el.disabled) return;
          el.focus({ preventScroll: true });
          el.select?.();
        });
      }
      return;
    }
    // Modern Create Order: short time window for Enter leak + Add click.
    if (Date.now() < ignoreEntryQtyEnterUntilRef.current) {
      ignoreEntryQtyEnterUntilRef.current = 0;
      return;
    }
    const parkedProduct = selectedProductRef.current ?? selectedProduct;
    if (!entryParkActiveRef.current || !parkedProduct) {
      setStatusMessage("Select a product first, then press Enter on qty.");
      return;
    }
    const qtySnapshot =
      lineFormQtyCommitRef.current != null
        ? String(lineFormQtyCommitRef.current)
        : String(lineForm.quantity ?? "");
    const dedupeKey = `${parkedProduct.product_code}|${qtySnapshot}`;
    const now = Date.now();
    if (
      lastEntryQtyCommitRef.current.key === dedupeKey &&
      now - lastEntryQtyCommitRef.current.at < 400
    ) {
      return;
    }
    // Keep React state aligned if a draft/search race cleared selectedProduct.
    if (!selectedProduct || selectedProduct.product_code !== parkedProduct.product_code) {
      setSelectedProduct(parkedProduct);
      setSelectedProductCode(parkedProduct.product_code);
    }
    // Classic / previous-order drafts enqueue without freezing on TemporaryCart lineBusy —
    // Enter on qty must still add the item (same rule as swap / line qty edits).
    const localDraftEdit = usesPosLocalDraftLineEdits(cartRef.current);
    healStuckCartLineSaveGate();
    // Soft previous-order load must not block Classic qty Enter → add.
    if (busy && !(classicLayout && previousOrderLoadingSoft)) {
      setStatusMessage("Please wait — finishing the previous cart update, then press Enter again.");
      return;
    }
    // External POS / Classic queue adds — do not freeze on lineBusy from the prior SKU.
    if (lineBusy && !classicLayout && !standalone && !localDraftEdit) {
      setStatusMessage("Please wait — saving the previous line, then press Enter again.");
      return;
    }
    const stockBlocked =
      lineStockCheck.ok === false && !allowNegativeStock;
    if (stockBlocked) {
      if (classicLayout && lineStockMessage) setStatusMessage(lineStockMessage);
      else setStatusMessage("Not enough stock for this quantity.");
      return;
    }
    // Arm dedupe only after gates — busy/stock returns must not kill the next Enter.
    lastEntryQtyCommitRef.current = { key: dedupeKey, at: now };
    // Classic entry row only edits qty — Enter adds the line.
    if (classicLayout) {
      if (
        replacingLineIdRef.current ||
        swapDraftRef.current ||
        replaceTargetSnapshotRef.current
      ) {
        setStatusMessage("Finish or press Esc to cancel the item swap first.");
        return;
      }
      void handleAddLine();
      return;
    }
    // Qty Enter → discount (when editable) → unit price (when allowed) → add to cart.
    if (showLineDiscountField && canEditManualLineDiscount(parkedProduct)) {
      focusLineField(discountInputRef);
      return;
    }
    if (allowEditUnitPrice || productIsService(parkedProduct)) {
      focusLineField(unitPriceRef);
      return;
    }
    void handleAddLine();
  }

  function handleDiscountEnter(e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!selectedProduct || busy) return;
    const localDraftEdit = usesPosLocalDraftLineEdits(cartRef.current);
    if (lineBusy && !classicLayout && !standalone && !localDraftEdit) return;
    if (addLineBlocked) return;
    if (allowEditSelectedUnitPrice) {
      focusLineField(unitPriceRef);
      return;
    }
    void handleAddLine();
  }

  function handleUnitPriceEnter(e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (busy) return;
    const localDraftEdit = usesPosLocalDraftLineEdits(cartRef.current);
    if (lineBusy && !classicLayout && !standalone && !localDraftEdit) return;
    if (!addLineBlocked) void handleAddLine();
  }

  async function rebuildCart(remainingLines) {
    if (!cart?.id) return;
    if (!isServerPosCartId(cart.id) || usesLocalPosCartWorkspace(cart)) {
      const nextCart = { ...cart, lines: remainingLines };
      cartRef.current = nextCart;
      setCart(nextCart);
      if (isPreviousOrderEditSession(nextCart)) {
        await persistPreviousOrderLocalDraft(nextCart);
      }
      return;
    }
    // Previous-order edit: never DELETE /lines (clears markers → new order on checkout).
    // Replace-lines keeps held_order_num / superseded_sale_id.
    if (isPreviousOrderEditSession(cart)) {
      const linePayload = (remainingLines ?? [])
        .filter((row) => row?.product_code && Number(row.quantity) > 0)
        .map((row) => ({
          product_code: row.product_code,
          quantity: row.quantity,
          unit_price: row.unit_price,
          display_unit_price:
            row.display_unit_price != null ? Number(row.display_unit_price) : undefined,
          amount: row.amount != null ? Number(row.amount) : undefined,
          uom: row.uom,
          on_wholesale_retail: row.on_wholesale_retail,
          discount_given: Number(row.discount_given ?? 0),
          product_vat: row.product_vat != null ? Number(row.product_vat) : undefined,
          ...(row.service_laborer_id != null
            ? { service_laborer_id: row.service_laborer_id }
            : row.service_laborer_employee_id != null
              ? { service_laborer_employee_id: row.service_laborer_employee_id }
              : {}),
          ...serviceCasualLinePayload(row),
          ...(Array.isArray(row.service_expenses)
            ? { service_expenses: row.service_expenses }
            : {}),
        }));
      const updated = await apiRequest(`/sales/carts/${cart.id}/lines`, {
        method: "PUT",
        body: {
          lines: linePayload,
          order_discount: Number(cart.order_discount ?? 0) || 0,
        },
        ...POS_CART_REQUEST,
      });
      const merged = applyCartMutationResponse(cart, updated, cartMergeOptions());
      const withMarkers = {
        ...merged,
        held_order_num: cart.held_order_num ?? merged.held_order_num,
        superseded_sale_id: cart.superseded_sale_id ?? merged.superseded_sale_id,
      };
      cartRef.current = withMarkers;
      setCart(withMarkers);
      await persistPreviousOrderLocalDraft(withMarkers);
      return;
    }
    const linePayload = (remainingLines ?? [])
      .filter((row) => row?.product_code && Number(row.quantity) > 0)
      .map((row) => ({
        product_code: row.product_code,
        quantity: row.quantity,
        unit_price: row.unit_price,
        display_unit_price:
          row.display_unit_price != null ? Number(row.display_unit_price) : undefined,
        amount: row.amount != null ? Number(row.amount) : undefined,
        uom: row.uom,
        on_wholesale_retail: row.on_wholesale_retail,
        discount_given: Number(row.discount_given ?? 0),
        product_vat: row.product_vat != null ? Number(row.product_vat) : undefined,
        ...(row.service_laborer_id != null
          ? { service_laborer_id: row.service_laborer_id }
          : row.service_laborer_employee_id != null
            ? { service_laborer_employee_id: row.service_laborer_employee_id }
            : {}),
        ...serviceCasualLinePayload(row),
        ...(Array.isArray(row.service_expenses)
          ? { service_expenses: row.service_expenses }
          : {}),
      }));
    await apiRequest(`/sales/carts/${cart.id}/lines`, {
      method: "PUT",
      body: {
        lines: linePayload,
        order_discount: Number(cart.order_discount ?? 0) || 0,
      },
      ...POS_CART_REQUEST,
    });
    await refreshCart(cart.id);
  }

  function cartLineQtyAdjustState(line, product, delta) {
    if (!line || !product) {
      return { canDecrease: false, canIncrease: false };
    }
    const retailPackage = getRetailPackage(line.product_code);
    const currentBase = Number(line.quantity ?? 0);
    const decreaseCheck = canAdjustCartLineQuantity({
      line,
      product,
      retailPackage,
      delta: -1,
      cartLines: cart?.lines,
      sellFromShop,
      posSalesConfig,
      allowNegativeStock,
      productByCode,
    });
    const increaseCheck = canAdjustCartLineQuantity({
      line,
      product,
      retailPackage,
      delta: 1,
      cartLines: cart?.lines,
      sellFromShop,
      posSalesConfig,
      allowNegativeStock,
      productByCode,
    });
    return {
      canDecrease: currentBase > 0 && decreaseCheck.ok,
      canIncrease: increaseCheck.ok,
      increaseCheck,
    };
  }

  async function adjustCartLineQuantity(line, delta) {
    if (!line || !cart?.id || !delta) return;
    const localDraftEdit = usesPosLocalDraftLineEdits(cartRef.current);
    // Live cart still blocks while another line request is in flight.
    if (!localDraftEdit && (busy || lineBusy)) return;

    const run = async () => {
      const activeCart = cartRef.current ?? cart;
      const product =
        productByCodeRef.current[line.product_code] ??
        (await resolveProductByCode(line.product_code));
      if (!product) {
        setStatusMessage("Product not found for this cart line.");
        return;
      }

      const retailPackage = getRetailPackage(line.product_code);
      // +/- keeps this line's own wholesale/retail mode (F12 only applies on qty Enter).
      const isRetailLine = cartLineRetailStockFlag(line);
      const adjustCheck = canAdjustCartLineQuantity({
        line,
        product,
        retailPackage,
        delta,
        cartLines: activeCart?.lines,
        sellFromShop,
        posSalesConfig,
        allowNegativeStock,
        productByCode: productByCodeRef.current,
      });

      if (!adjustCheck.ok) {
        setStatusMessage(
          posStockInsufficientMessage(adjustCheck.stockCheck, {
            product,
            sellWholesale: !isRetailLine,
            retailPackage,
            posSalesConfig,
          }),
        );
        return;
      }

      const nextBaseQty = cartLineNextBaseQty(line, product, retailPackage, delta);

      if (adjustCheck.willRemove || nextBaseQty <= 0) {
        const lineRef = cartLineRef(line);
        if (!lineRef && line?.id == null) return;
        // Same persist-first path as Delete — overlay until IndexedDB / TemporaryCart finishes.
        await removeCartLinesByIds([
          line.id ?? lineRef ?? line.client_line_id ?? line.update_code,
        ].filter((v) => v != null && String(v) !== ""));
        return;
      }

      const entryQty = cartLineEntryQtyForBaseQty(line, product, retailPackage, nextBaseQty);
      const fromEntry = posEntryQtyFromCartLine(line, product, retailPackage);
      const fromUnit = posCartLineEntryUnitLabel(line, product, retailPackage);
      const toUnit = posCartLineEntryUnitLabel(
        {
          ...line,
          quantity: nextBaseQty,
          on_wholesale_retail: isRetailLine ? 1 : 0,
        },
        product,
        retailPackage,
      );
      const qtySuccessMsg = formatQuantityUpdatedSuccess(
        formatPosEntryQtyLabel(fromEntry, fromUnit),
        formatPosEntryQtyLabel(String(entryQty), toUnit),
      );
      const packQty = cartLinePackQtyForDiscount(
        { ...line, quantity: nextBaseQty },
        product,
        retailPackage,
      );
      const perUnitDiscount = lineDiscountPerUnit(line.discount_given, packQty);
      const lockedUnit = cartLineLockedUnitOverride(line, product.uom, isRetailLine, {
        cashRound: enablePosCashRounding,
      });
      const computed = applyComputedPrice(
        product,
        entryQty,
        perUnitDiscount,
        lockedUnit,
        isRetailLine,
        !isRetailLine,
      );

      const ok = await commitCartLine({
        product,
        computed,
        incrementBaseQty: computed.baseQty,
        editingId: line.id,
        editingRef: serverPersistedCartLineRef(line) ?? cartLineRef(line),
        discount: perUnitDiscount,
        clearEntry: false,
        successMessage: null,
        lineRetailStockFlagOverride: isRetailLine,
      });
      if (ok) {
        setSelectedLineId(line.id);
        if (isPreviousOrderEditSession(cartRef.current)) {
          notePreviousOrderEditSuccess("qty", qtySuccessMsg);
        } else {
          announceQuantityUpdated(
            formatPosEntryQtyLabel(fromEntry, fromUnit),
            formatPosEntryQtyLabel(String(entryQty), toUnit),
          );
        }
      }
    };

    // Match fast new-order adds: don't freeze the grid while a local draft updates.
    if (localDraftEdit) {
      void enqueueCartCommit(async () => {
        try {
          await run();
        } catch (e) {
          setStatusMessage(e instanceof ApiError ? e.message : "Failed to update quantity");
        }
      });
      return;
    }

    setLineBusy(true);
    try {
      await run();
    } catch (e) {
      setStatusMessage(e instanceof ApiError ? e.message : "Failed to update quantity");
    } finally {
      setLineBusy(false);
    }
  }

  /**
   * Classic qty Enter: only this line updates. Typed qty stays as entered (e.g. 6 → 6);
   * price/mode follow the current F12 retail/wholesale session. Other lines are unchanged.
   */
  async function setCartLineEntryQuantity(line, entryQtyRaw) {
    if (!line || !(cartRef.current ?? cart)?.id) {
      setStatusMessage("No open cart — scan or search a product first.");
      return;
    }
    const swapDraft = swapDraftRef.current;
    if (suppressNextEntryQtyEnterRef.current) {
      clearSuppressNextEntryQtyEnter();
      window.requestAnimationFrame(() => {
        const el = swapLineQtyRef.current;
        if (!el || el.disabled) return;
        el.focus({ preventScroll: true });
        el.select?.();
      });
      return;
    }
    // Only the line being swapped — never match by product_code alone (that stole
    // normal qty Enter into completeSwapFromDraft and left the qty unchanged).
    const swapTargetsThisLine =
      cartLineMatchesRef(line, replacingLineIdRef.current) ||
      cartLineMatchesRef(line, replaceTargetSnapshotRef.current) ||
      (Boolean(swapDraft) &&
        (cartLineMatchesRef(line, swapDraft.lineId) ||
          cartLineMatchesRef(line, swapDraft.line) ||
          sameLineId(swapDraft.line?.update_code, line.update_code) ||
          sameLineId(swapDraft.line?.update_code, line.id) ||
          sameLineId(swapDraft.lineId, line.update_code) ||
          sameLineId(swapDraft.line?.client_line_id, line.id) ||
          sameLineId(swapDraft.line?.client_line_id, line.update_code)));
    if (swapDraft?.product || replacingLineIdRef.current || replaceTargetSnapshotRef.current) {
      if (!swapTargetsThisLine) {
        setStatusMessage("Finish or press Esc to cancel the item swap first.");
        return;
      }
      if (swapDraft?.product) {
        void completeSwapFromDraft(entryQtyRaw);
        return;
      }
      // Incomplete swap draft on this line — clear and apply a normal qty edit.
      clearSwapChrome();
    }
    const localDraftEdit = usesPosLocalDraftLineEdits(cartRef.current);
    if (!classicLayout && !standalone && !localDraftEdit && (busy || lineBusy)) {
      setStatusMessage("Please wait — saving the previous line, then press Enter again.");
      return;
    }
    const entryQty = parseDecimalInput(entryQtyRaw);
    if (!(entryQty > 0)) {
      setStatusMessage("Enter a quantity greater than zero, or use − to remove the line.");
      return;
    }

    // Unchanged qty + same retail/wholesale mode must not mark a previous-order
    // edit dirty — that wrongly opened Payment Breakdown on Alt+P. After F12,
    // session mode can differ while the typed number is the same — that must
    // still reprice.
    let qtyActuallyChanged = true;
    let modeActuallyChanged = false;
    let fromQtyLabel = "";
    {
      const activeCart = cartRef.current ?? cart;
      const liveLine =
        findCartLineForEdit(activeCart?.lines, line, {
          preferProductCode: line.product_code,
        }) ?? line;
      const productMeta =
        productByCodeRef.current[liveLine.product_code] ??
        productByCode[liveLine.product_code] ??
        null;
      const retailPackageMeta = getRetailPackage(liveLine.product_code);
      const currentEntryStr = posEntryQtyFromCartLine(
        liveLine,
        productMeta,
        retailPackageMeta,
      );
      const currentEntry = Number(parseDecimalInput(currentEntryStr));
      const fromUnit = posCartLineEntryUnitLabel(
        liveLine,
        productMeta,
        retailPackageMeta,
      );
      fromQtyLabel = formatPosEntryQtyLabel(currentEntryStr, fromUnit);
      const lineIsRetail = cartLineRetailStockFlag(liveLine);
      // Always follow F12 — never the line's old retail flag. When retail pricing
      // is off, sellWholesale is forced on; using lineIsRetail here treated bag
      // entry as kg (e.g. QTY 2 + Bags(50) → receipt "2 kg" at bag price).
      const sessionIsRetail = posSalesConfig.enableRetailPricing
        ? isPosRetailSession(sellWholesaleRef.current)
        : false;
      const qtyUnchanged =
        Number.isFinite(currentEntry) && Math.abs(currentEntry - entryQty) < 0.0001;
      qtyActuallyChanged = !qtyUnchanged;
      modeActuallyChanged = lineIsRetail !== sessionIsRetail;
      if (qtyUnchanged && !modeActuallyChanged) {
        setSelectedLineId(null);
        focusScanAfterItemAdded();
        return;
      }
    }

    const run = async () => {
      const activeCart = cartRef.current ?? cart;
      const liveLine =
        findCartLineForEdit(activeCart?.lines, line, {
          preferProductCode: line.product_code,
        }) ?? line;
      // Freeze TemporaryCart identity BEFORE any await (product load / retail package).
      // Otherwise a parallel merge can remint ids and qty Enter intermittently fails
      // with "Could not sync the line change".
      const frozenServerPatchRef =
        serverPersistedCartLineRef(liveLine) ??
        serverPersistedCartLineRef(line);
      const frozenEditingId = liveLine.id ?? line.id ?? null;
      const frozenEditingRef =
        frozenServerPatchRef ??
        cartLineRef(liveLine) ??
        cartLineRef(line);
      const lineRef = frozenEditingRef;
      if (!lineRef && !frozenServerPatchRef) {
        setStatusMessage("Could not resolve the cart line to update.");
        return;
      }
      // Prefer cache — qty↔unit conversion only needs product UOM, not a network round-trip.
      let product = productByCodeRef.current[liveLine.product_code] ?? null;
      if (!product) {
        const fromCatalog = getPosSearchProduct(liveLine.product_code);
        if (fromCatalog && isSellableCatalogProduct(fromCatalog)) {
          product = enrichProductForLpo(fromCatalog, uomById, vatById);
          productByCodeRef.current[product.product_code] = product;
          setProductByCode((prev) =>
            prev[product.product_code] ? prev : { ...prev, [product.product_code]: product },
          );
        }
      }
      if (!product) {
        // Classic qty edits must not fail when the GET is slow — use warmed IndexedDB first.
        try {
          const local = await getPosOfflineProduct(liveLine.product_code);
          if (local && isSellableCatalogProduct(local)) {
            product = enrichProductForLpo(local, uomById, vatById);
            productByCodeRef.current[product.product_code] = product;
            setProductByCode((prev) =>
              prev[product.product_code] ? prev : { ...prev, [product.product_code]: product },
            );
          }
        } catch {
          /* fall through */
        }
      }
      if (!product) {
        product = await resolveProductByCode(liveLine.product_code);
      }
      if (!product) {
        setStatusMessage(
          `Product ${liveLine.product_code} is not loaded — wait a moment and press Enter on qty again.`,
        );
        return;
      }

      const lineIsRetail = cartLineRetailStockFlag(liveLine);
      const sessionIsRetail = posSalesConfig.enableRetailPricing
        ? isPosRetailSession(sellWholesaleRef.current)
        : false;
      const switchingMode = sessionIsRetail !== lineIsRetail;

      // Retail markups/tiers live on retail_package — load whenever pricing retail,
      // not only on a mode flip (otherwise retail amount missed markup).
      if (
        sessionIsRetail &&
        retailByCodeRef.current[liveLine.product_code] === undefined &&
        !product?.retail_package
      ) {
        await ensureRetailPackageForProduct(product);
      }
      const retailPackage = getRetailPackage(liveLine.product_code);

      // Classic LightStores: the number in the qty field is the sold qty in the
      // *current* F12 mode. F12 + Enter with "2" on a kg line → 2 bags (not 2 kg
      // of stock re-expressed as a fraction of a bag).
      const pricingEntryQty = entryQty;

      // When F12 session differs from the line's mode, reprice from catalog —
      // do not lock the old wholesale/retail unit.
      const lockedUnit = !switchingMode
        ? cartLineLockedUnitOverride(liveLine, product.uom, lineIsRetail, {
            cashRound: enablePosCashRounding,
          })
        : null;
      const computedPreview = applyComputedPrice(
        product,
        pricingEntryQty,
        0,
        lockedUnit,
        sessionIsRetail,
        !sessionIsRetail,
      );
      const packQty = cartLinePackQtyForDiscount(
        {
          ...liveLine,
          quantity: computedPreview.baseQty,
          on_wholesale_retail: sessionIsRetail ? 1 : 0,
        },
        product,
        retailPackage,
      );
      const perUnitDiscount = lineDiscountPerUnit(liveLine.discount_given, packQty);
      const computed = applyComputedPrice(
        product,
        pricingEntryQty,
        perUnitDiscount,
        lockedUnit,
        sessionIsRetail,
        !sessionIsRetail,
      );

      const toUnit =
        posCartLineEntryUnitLabel(
          {
            ...liveLine,
            quantity: computed.baseQty,
            on_wholesale_retail: sessionIsRetail ? 1 : 0,
          },
          product,
          retailPackage,
        ) ||
        computed.uomLabel ||
        "";
      const toQtyLabel = formatPosEntryQtyLabel(String(pricingEntryQty), toUnit);
      // Refresh from-label if product was missing during the pre-check.
      const resolvedFromQtyLabel =
        fromQtyLabel ||
        formatPosEntryQtyLabel(
          posEntryQtyFromCartLine(liveLine, product, retailPackage),
          posCartLineEntryUnitLabel(liveLine, product, retailPackage),
        );
      const qtySuccessMsg = formatQuantityUpdatedSuccess(
        resolvedFromQtyLabel,
        toQtyLabel,
      );

      if (!allowNegativeStock) {
        const stockCheck = posStockAvailability({
          product,
          baseQty: computed.baseQty,
          cartLines: activeCart?.lines,
          sellFromShop,
          posSalesConfig,
          allowNegativeStock,
          stockAsRetail: posLineRetailStockFlag(
            posSalesConfig,
            !sessionIsRetail,
            computed.isRetail,
            product,
          ),
          productByCode: productByCodeRef.current,
          excludeLineId: liveLine?.id ?? liveLine?.update_code,
          salesRepStock: salesRepPosStock,
        });
        if (!stockCheck.ok) {
          const stockMsg = posStockInsufficientMessage(stockCheck, {
            product,
            sellWholesale: !sessionIsRetail,
            retailPackage,
            posSalesConfig,
          });
          setStatusMessage(
            switchingMode
              ? `${stockMsg} (F12 ${sessionIsRetail ? "kg" : "bags"} needs more stock for qty ${pricingEntryQty}.)`
              : stockMsg,
          );
          return;
        }
      }

      // Classic / previous-order / offline: build the next cart in memory, persist
      // IndexedDB / TemporaryCart under the overlay, THEN update the UI.
      if (classicLayout || localDraftEdit) {
        const live = cartRef.current ?? activeCart;
        const skuLineCountBefore = (live?.lines ?? []).filter(
          (row) => String(row.product_code) === String(liveLine.product_code),
        ).length;
        const lines = [...(live?.lines ?? [])];
        let idx = findCartLineIndexByRef(lines, lineRef);
        if (idx < 0) {
          idx = lines.findIndex((row) => sameLineId(row.id, liveLine.id));
        }
        if (idx < 0) {
          setStatusMessage("Could not resolve the cart line to update.");
          return;
        }
        const existing = lines[idx];
        lines[idx] = {
          ...existing,
          quantity: computed.baseQty,
          unit_price: computed.unitPricePerBase,
          display_unit_price: computed.displayUnitPrice,
          amount: computed.lineAmount,
          on_wholesale_retail: sessionIsRetail ? 1 : 0,
          discount_given:
            allowDiscounts || discountApprovalActive ? computed.discountApplied : 0,
          product_vat: lineProductVat(product, computed.lineAmount),
          uom: computed.uomLabel || existing.uom || product.package_name,
        };
        let paintedLines = finalizeCartLineList(lines, {
          combineIdenticalLines: posSalesConfig.combineIdenticalLines !== false,
        });
        paintedLines = dedupeSkuLinesAfterInPlaceEdit(paintedLines, {
          productCode: existing.product_code,
          keepLine: lines[idx],
          modeFlipped: switchingMode,
          skuLineCountBefore,
        });
        const nextCart = withLocalCartMutation(
          isPreviousOrderEditSession(live)
            ? withEditDraftDirty({ ...live, lines: paintedLines })
            : { ...live, lines: paintedLines },
        );

        const surviving =
          (frozenServerPatchRef
            ? paintedLines.find(
                (row) =>
                  serverPersistedCartLineRef(row) === frozenServerPatchRef ||
                  cartLineMatchesRef(row, frozenServerPatchRef),
              )
            : null) ??
          paintedLines.find((row) => cartLinesShareIdentity(row, existing)) ??
          paintedLines.find(
            (row) =>
              String(row.product_code) === String(existing.product_code) &&
              Number(row.on_wholesale_retail ?? 0) === Number(sessionIsRetail ? 1 : 0),
          ) ??
          paintedLines.find(
            (row) =>
              sameLineId(row.id, existing.id) ||
              String(cartLineRef(row)) === String(cartLineRef(existing) ?? lineRef),
          ) ??
          existing;
        const commitComputed =
          surviving &&
          Math.abs(Number(surviving.quantity ?? 0) - Number(computed.baseQty)) > 0.0001
            ? {
                ...computed,
                baseQty: Number(surviving.quantity),
                lineAmount: Number(surviving.amount ?? computed.lineAmount),
                unitPricePerBase: Number(
                  surviving.unit_price ?? computed.unitPricePerBase,
                ),
                displayUnitPrice: Number(
                  surviving.display_unit_price ?? computed.displayUnitPrice,
                ),
              }
            : computed;

        const finishQtyUi = () => {
          if (qtyActuallyChanged || modeActuallyChanged) {
            if (isPreviousOrderEditSession(cartRef.current)) {
              void notePreviousOrderEditSuccess("qty", qtySuccessMsg);
            } else {
              announceQuantityUpdated(resolvedFromQtyLabel, toQtyLabel);
            }
          }
          if (modeActuallyChanged) {
            setSelectedProduct(null);
            selectedProductRef.current = null;
            setSelectedProductCode(null);
            setLineForm(EMPTY_LINE);
          }
          setSelectedLineId(null);
          focusedCartQtyLineIdRef.current = null;
          setFocusedCartQtyLineId(null);
          focusScanAfterItemAdded();
        };

        if (isPreviousOrderEditSession(nextCart)) {
          try {
            // Persist draft first — notePreviousOrderEditSuccess would save cartRef (stale).
            await persistPreviousOrderLocalDraft(nextCart, { immediate: true });
            cartRef.current = nextCart;
            setCart(nextCart);
            if (qtyActuallyChanged || modeActuallyChanged) {
              const msg = qtySuccessMsg || "Quantity updated successfully";
              notifySuccess(msg);
              setStatusMessage(msg);
            }
            if (modeActuallyChanged) {
              setSelectedProduct(null);
              selectedProductRef.current = null;
              setSelectedProductCode(null);
              setLineForm(EMPTY_LINE);
            }
            setSelectedLineId(null);
            focusedCartQtyLineIdRef.current = null;
            setFocusedCartQtyLineId(null);
            focusScanAfterItemAdded();
          } catch (e) {
            setStatusMessage(
              e instanceof ApiError ? e.message : "Could not save quantity. Try again.",
            );
          }
          return;
        }

        if (usesLocalPosCartWorkspace(nextCart) || !isServerPosCartId(nextCart.id)) {
          try {
            if (usesLocalPosCartWorkspace(nextCart)) {
              const saved = await saveLocalPosCart({
                ...nextCart,
                lines: (nextCart.lines ?? []).map((l) => ({
                  ...l,
                  client_line_id: l.client_line_id ?? l.update_code ?? l.id,
                })),
              });
              // saveLocalPosCart already awaited this write — skip draining the full queue.
              let presented = presentLocalOfflineCart(saved);
              const qtyMatchesIntent = (rows) =>
                (rows ?? []).some((row) => {
                  const sameLine =
                    cartLinesShareIdentity(row, existing) ||
                    (String(row.product_code) === String(existing.product_code) &&
                      Number(row.on_wholesale_retail ?? 0) ===
                        Number(sessionIsRetail ? 1 : 0));
                  if (!sameLine) return false;
                  // Prefer the post-finalize line qty (combine/dedupe may differ from
                  // computed.baseQty) so a valid IDB put is not treated as failure.
                  const intended = (nextCart.lines ?? []).find(
                    (line) =>
                      cartLinesShareIdentity(line, row) ||
                      (String(line.product_code) === String(row.product_code) &&
                        Number(line.on_wholesale_retail ?? 0) ===
                          Number(row.on_wholesale_retail ?? 0)),
                  );
                  const expectQty = Number(intended?.quantity ?? computed.baseQty);
                  return Math.abs(Number(row.quantity ?? 0) - expectQty) < 0.0001;
                });
              if (!qtyMatchesIntent(presented?.lines)) {
                // Stale IDB return (seq/epoch race) — force one more write then paint.
                const forced = withLocalCartMutation({
                  ...nextCart,
                  lines: nextCart.lines,
                });
                const saved2 = await saveLocalPosCart({
                  ...forced,
                  lines: (forced.lines ?? []).map((l) => ({
                    ...l,
                    client_line_id: l.client_line_id ?? l.update_code ?? l.id,
                  })),
                });
                presented = presentLocalOfflineCart(saved2);
                if (!qtyMatchesIntent(presented?.lines)) {
                  // Still verify-failed (racey IDB snapshot) — paint the cashier's
                  // Entered cart and re-queue save so Enter is not a hard no-op.
                  presented = presentLocalOfflineCart({
                    ...forced,
                    id: "active",
                    offline: true,
                    lines: (forced.lines ?? []).map((l) => ({
                      ...l,
                      client_line_id: l.client_line_id ?? l.update_code ?? l.id,
                    })),
                  });
                  void saveLocalPosCart({
                    ...presented,
                    lines: (presented.lines ?? []).map((l) => ({
                      ...l,
                      client_line_id: l.client_line_id ?? l.update_code ?? l.id,
                    })),
                  }).catch(() => {});
                }
              }
              cartRef.current = presented;
              setCart(presented);
            } else {
              cartRef.current = nextCart;
              setCart(nextCart);
            }
            finishQtyUi();
          } catch (e) {
            setStatusMessage(
              e instanceof ApiError ? e.message : "Could not save quantity. Try again.",
            );
          }
          return;
        }

        // Live TemporaryCart: PATCH first (no optimistic paint), then force-paint the
        // cashier's qty (merge alone often kept the old number after skipOptimisticPaint).
        try {
          const patchArgs = {
            product,
            computed: commitComputed,
            incrementBaseQty: commitComputed.baseQty,
            editingId: frozenEditingId ?? surviving.id,
            editingRef:
              frozenServerPatchRef ??
              serverPersistedCartLineRef(surviving) ??
              serverPersistedCartLineRef(existing) ??
              frozenEditingRef ??
              cartLineRef(surviving) ??
              cartLineRef(existing) ??
              lineRef,
            discount: perUnitDiscount,
            clearEntry: false,
            successMessage: null,
            unlockUiEarly: false,
            skipOptimisticPaint: true,
            lineRetailStockFlagOverride: sessionIsRetail,
            keepOptimisticOnFailure: false,
          };
          let ok = await commitCartLine(patchArgs);
          // Brief TemporaryCart identity race — one retry with the frozen refs.
          if (!ok && frozenServerPatchRef) {
            ok = await commitCartLine({
              ...patchArgs,
              editingRef: frozenServerPatchRef,
              editingId: frozenEditingId,
            });
          }
          if (!ok) {
            // commitCartLine already set a specific status (stock / sync / resolve).
            // Do not replace it with a generic "Could not save quantity".
            return;
          }
          const liveAfter = cartRef.current;
          let paintedLines = nextCart.lines ?? [];
          paintedLines = dedupeSkuLinesAfterInPlaceEdit(paintedLines, {
            productCode: existing.product_code,
            keepLine: surviving,
            modeFlipped: switchingMode,
            skuLineCountBefore,
          });
          const presented = {
            ...(liveAfter && String(liveAfter.id) === String(nextCart.id)
              ? liveAfter
              : nextCart),
            lines: paintedLines,
            update_no: liveAfter?.update_no ?? nextCart.update_no,
          };
          cartRef.current = presented;
          setCart(presented);
          finishQtyUi();
        } catch (e) {
          setStatusMessage(
            e instanceof ApiError ? e.message : "Could not save quantity. Try again.",
          );
        }
        return;
      }

      const ok = await commitCartLine({
        product,
        computed,
        incrementBaseQty: computed.baseQty,
        editingId: frozenEditingId ?? liveLine.id,
        editingRef: frozenServerPatchRef ?? frozenEditingRef ?? lineRef,
        discount: perUnitDiscount,
        clearEntry: false,
        successMessage: null,
        unlockUiEarly: classicLayout,
        lineRetailStockFlagOverride: sessionIsRetail,
      });
      if (ok) {
        setSelectedLineId(null);
        focusedCartQtyLineIdRef.current = null;
        setFocusedCartQtyLineId(null);
        focusScanAfterItemAdded();
        if (qtyActuallyChanged || modeActuallyChanged) {
          if (isPreviousOrderEditSession(cartRef.current)) {
            notePreviousOrderEditSuccess("qty", qtySuccessMsg);
          } else {
            announceQuantityUpdated(resolvedFromQtyLabel, toQtyLabel);
          }
        }
      }
    };

    // Classic (and previous-order local drafts): persist IndexedDB / TemporaryCart
    // under the blocking overlay first; UI updates only after the save succeeds.
    if (classicLayout || localDraftEdit) {
      void runWithLineSaveOverlay(
        async () => {
          // enqueueCartCommit awaits the IndexedDB / TemporaryCart save.
          // Do not waitForCartLineSavesToFinish here — that polls lineBusy which
          // this overlay holds until finally, so it always hit the ~5s timeout.
          await enqueueCartCommit(async () => {
            await run();
          });
        },
        {
          message: modeActuallyChanged ? "Updating line…" : "Updating quantity…",
          detail: "Queued cart save — please wait until it finishes.",
        },
      ).catch((e) => {
        setStatusMessage(e instanceof ApiError ? e.message : "Failed to update quantity");
      });
      return;
    }

    setLineBusy(true);
    try {
      await run();
    } catch (e) {
      setStatusMessage(e instanceof ApiError ? e.message : "Failed to update quantity");
    } finally {
      setLineBusy(false);
    }
  }

  function cartLineMatchesSelection(line, idSet) {
    if (!line || !idSet?.size) return false;
    return [...idSet].some(
      (id) =>
        sameLineId(line.id, id) ||
        sameLineId(line.update_code, id) ||
        sameLineId(line.client_line_id, id) ||
        sameLineId(cartLineRef(line), id),
    );
  }

  function clearClassicLineSelection() {
    clearCartLineSelection();
    setSelectedLineId(null);
  }

  function handleClassicSelectLine(lineId) {
    setSelectedLineId(lineId);
    setSelectedLineIds((prev) => {
      const key = String(lineId);
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }

  function previousOrderLineRemoveConfirmMessage(count = 1) {
    return count === 1
      ? "Remove this item from the order?"
      : `Remove ${count} items from the order?`;
  }

  async function removeCartLinesByIds(rawIds) {
    const ids = [...new Set((rawIds ?? []).map(String))].filter(Boolean);
    const liveCart = cartRef.current ?? cart;
    if (!liveCart?.id || !liveCart?.lines?.length || !ids.length) {
      releaseCartLineMutationGate();
      return;
    }
    // Do NOT abort when a prior unlockUiEarly add is still committing — queue on the
    // same chain so Delete always runs after TemporaryCart remints CLU ids.
    // Arm before confirm / first await so Delete→Enter cannot sneak an add in.
    armCartLineMutationGate();

    const idSet = new Set(ids);
    const initiallySelected = (liveCart.lines ?? []).filter((line) =>
      cartLineMatchesSelection(line, idSet),
    );
    const selectedMixtureGroups = new Set(
      initiallySelected
        .map((line) => String(line.mixture_group_id ?? ""))
        .filter(Boolean),
    );
    const targets = (liveCart.lines ?? []).filter(
      (line) =>
        cartLineMatchesSelection(line, idSet) ||
        selectedMixtureGroups.has(String(line.mixture_group_id ?? "")),
    );
    if (!targets.length) {
      releaseCartLineMutationGate();
      return;
    }

    const isPreviousOrderEdit = Boolean(
      liveCart.held_order_num && liveCart.superseded_sale_id,
    );
    if (isPreviousOrderEdit || targets.length > 1) {
      const ok = await confirm({
        title: targets.length === 1 ? "Remove item" : "Remove selected items",
        message: isPreviousOrderEdit
          ? previousOrderLineRemoveConfirmMessage(targets.length)
          : `Remove ${targets.length} items from the cart?`,
        confirmLabel: "Remove",
        destructive: true,
      });
      if (!ok) {
        releaseCartLineMutationGate();
        return;
      }
    }

    // Snapshot before any await — used for product-code exclusion + local nextCart.
    const cartBeforeDelete = liveCart;
    registerPendingLineDeletes(targets);
    registerFullyRemovedProductCodes(cartBeforeDelete, targets);

    setStatusMessage(null);
    const clearsEditing = targets.some((line) => sameLineId(editingLineId, line.id));
    const onlinePreviousOrderDraft =
      isPreviousOrderEditSession(cartBeforeDelete) &&
      isServerPosCartId(cartBeforeDelete.id) &&
      !cartBeforeDelete.offline &&
      !(standalone && offlineMode);
    const persistLocal =
      !onlinePreviousOrderDraft &&
      (Boolean(cartBeforeDelete.offline) ||
        usesLocalPosCartWorkspace(cartBeforeDelete) ||
        !isServerPosCartId(cartBeforeDelete.id) ||
        (standalone && offlineMode));

    const removeWaitMessage =
      targets.length === 1 ? "Removing item…" : `Removing ${targets.length} items…`;
    const removeWaitDetail = isPreviousOrderEdit
      ? "Saving this previous order so the item does not come back."
      : "Saving this till so the item does not come back.";

    const dropIdentityKeys = new Set();
    for (const row of targets) {
      for (const key of cartLineIdentityKeys(row)) {
        dropIdentityKeys.add(String(key));
      }
    }
    const deleteRefsForRows = (rows) => {
      const seenMixtureGroups = new Set();
      return [
        ...new Set(
          rows
            .filter((line) => {
              const groupId = String(line.mixture_group_id ?? "");
              if (!groupId) return true;
              if (seenMixtureGroups.has(groupId)) return false;
              seenMixtureGroups.add(groupId);
              return true;
            })
            .map((line) => serverPersistedCartLineRef(line))
            .filter((ref) => ref != null && String(ref).trim() !== "")
            .map(String),
        ),
      ];
    };

    const paintRemoved = (presented) => {
      cartRef.current = presented;
      setCart(presented);
      if (clearsEditing) clearLineEntry();
      clearClassicLineSelection();
    };

    try {
      await runWithLineSaveOverlay(
        async () => {
          // Same commit chain as Enter→add so delete∥add cannot twin a new SKU.
          await enqueueCartCommit(async () => {
          if (isPreviousOrderEditSession(cartBeforeDelete) && onlinePreviousOrderDraft) {
            const working = cartRef.current ?? cartBeforeDelete;
            const nextLines = (working.lines ?? []).filter(
              (line) =>
                !cartLineMatchesSelection(line, idSet) &&
                !cartLineIdentityKeys(line).some((k) => dropIdentityKeys.has(String(k))),
            );
            const nextCart = withLocalCartMutation(
              withEditDraftDirty({ ...working, lines: nextLines }),
            );
            const label =
              targets.length === 1
                ? targets[0]?.product_name || targets[0]?.product_code || "Item"
                : `${targets.length} items`;
            await persistPreviousOrderLocalDraft(nextCart, { immediate: true });
            paintRemoved(nextCart);
            if ((nextCart.lines?.length ?? 0) === 0 && nextCart.held_order_num) {
              setStatusMessage(
                `Cash Sales #${formatPosBrowseLabel(working)} — cancelling order on sync…`,
              );
            } else if (standalone && instantAutoEditSync) {
              setStatusMessage(
                `${label} removed from Cash Sales #${formatPosBrowseLabel(working)} — syncing…`,
              );
            } else if (!standalone) {
              setStatusMessage(
                `${label} removed from revised Cash Sales #${formatPosBrowseLabel(working)}. Saved locally — syncing…`,
              );
            }
            // Last line removed → empty edit = cancel on sync (same as Clear all).
            if ((nextCart.lines?.length ?? 0) === 0 && nextCart.held_order_num) {
              const workspaceGeneration = freshWorkspaceGenerationRef.current;
              flushPreviousOrderEditOutboxInBackground(
                nextCart.held_order_num,
                workspaceGeneration,
              );
            }
            return;
          }

          if (persistLocal || (isPreviousOrderEditSession(cartBeforeDelete) && !onlinePreviousOrderDraft)) {
            const working = cartRef.current ?? cartBeforeDelete;
            const nextLines = (working.lines ?? []).filter(
              (line) =>
                !cartLineMatchesSelection(line, idSet) &&
                !cartLineIdentityKeys(line).some((k) => dropIdentityKeys.has(String(k))),
            );
            const nextCart = withLocalCartMutation(
              withEditDraftDirty({ ...working, lines: nextLines }),
            );
            const snapshot = {
              ...nextCart,
              id: "active",
              offline: true,
              _local_mutation_seq: nextCart._local_mutation_seq,
              lines: nextLines.map((l) => ({
                ...l,
                client_line_id: String(l.client_line_id ?? l.update_code ?? l.id ?? ""),
              })),
            };
            const saved = await saveLocalPosCart(snapshot);
            const presented = presentLocalOfflineCart(saved);
            const live = cartRef.current;
            const liveSeq = Number(live?._local_mutation_seq ?? 0);
            const savedSeq = Number(presented?._local_mutation_seq ?? 0);
            if (live && liveSeq > savedSeq) {
              return;
            }
            paintRemoved(presented);
            return;
          }

          // After prior unlockUiEarly adds finish, TemporaryCart rows have CLU ids —
          // re-resolve so DELETE hits the server instead of local-only paint.
          const liveNow = cartRef.current ?? cartBeforeDelete;
          const liveTargets = [];
          for (const t of targets) {
            const found = findCartLineForEdit(liveNow?.lines, t, {
              preferProductCode: t.product_code,
            });
            if (found) {
              liveTargets.push(found);
              for (const key of cartLineIdentityKeys(found)) {
                dropIdentityKeys.add(String(key));
              }
            }
          }
          const deleteRows = liveTargets.length ? liveTargets : targets;
          registerPendingLineDeletes(deleteRows);
          registerFullyRemovedProductCodes(cartBeforeDelete, targets);

          const serverCartId = isServerPosCartId(liveNow.id) ? liveNow.id : null;
          const serverLineRefs = deleteRefsForRows(deleteRows);

          const nextLines = (liveNow.lines ?? []).filter(
            (line) =>
              !cartLineMatchesSelection(line, idSet) &&
              !cartLineIdentityKeys(line).some((k) => dropIdentityKeys.has(String(k))),
          );
          let nextCart = withLocalCartMutation(
            withEditDraftDirty({ ...liveNow, lines: nextLines }),
          );

          // Online TemporaryCart: DELETE first, then remove from the grid.
          if (serverCartId && !offlineMode) {
            let refsToDelete = serverLineRefs;
            // Local-only paint used to run when rows were still pending-* — TemporaryCart
            // kept the line, then the next add POST resurrected it beside Kamande.
            if (refsToDelete.length === 0) {
              try {
                const remote = await apiRequest(`/sales/carts/${serverCartId}`, {
                  ...POS_CART_REQUEST,
                  loading: false,
                  reportIssues: false,
                });
                const remoteLines = Array.isArray(remote?.lines) ? remote.lines : [];
                const codesFullyRemoved = new Set(
                  targets
                    .map((t) => String(t.product_code ?? "").trim())
                    .filter(
                      (code) =>
                        code && pendingSwappedAwayProductCodesRef.current.has(code),
                    ),
                );
                const matched = [];
                for (const t of targets) {
                  const found = findCartLineForEdit(remoteLines, t, {
                    preferProductCode: t.product_code,
                  });
                  if (found) matched.push(found);
                }
                const byFullSku = remoteLines.filter((row) =>
                  codesFullyRemoved.has(String(row?.product_code ?? "").trim()),
                );
                const toDelete = [...matched, ...byFullSku];
                refsToDelete = deleteRefsForRows(toDelete);
                registerPendingLineDeletes(toDelete);
              } catch {
                /* keep local exclusions; paint below */
              }
            }

            if (refsToDelete.length > 0) {
            const cartIdAtRemove = serverCartId;
            let presented = nextCart;
            for (const lineRef of refsToDelete) {
              try {
                const updated = await apiRequest(
                  `/sales/carts/${cartIdAtRemove}/lines/${encodeURIComponent(lineRef)}`,
                  {
                    method: "DELETE",
                    ...POS_CART_REQUEST,
                  },
                );
                // Keep pendingLineDeleteRefs until the workspace is replaced —
                // clearing here let in-flight POSTs resurrect the deleted row.
                if (updated && typeof updated === "object") {
                  presented = withLocalCartMutation(
                    applyCartMutationResponse(
                      cartRef.current ?? presented,
                      updated,
                      cartMergeOptions(),
                    ),
                  );
                }
              } catch (e) {
                if (e instanceof ApiError && (e.status === 404 || e.status === 410)) {
                  // Already gone on the server — keep exclusion keys so a stale
                  // sibling response cannot paint the row back.
                  continue;
                }
                if (isPosNetworkDropError(e) || isMissingTemporaryCartError(e)) {
                  const current = presented;
                  if (!standalone) throw e;
                  const local = presentLocalOfflineCart(
                    await continueOpenCartThroughOutage(current, offlineOutageSeed()),
                  );
                  await saveLocalPosCart({
                    ...local,
                    id: "active",
                    offline: true,
                    lines: (local.lines ?? []).map((l) => ({
                      ...l,
                      client_line_id: String(
                        l.client_line_id ?? l.update_code ?? l.id ?? "",
                      ),
                    })),
                  });
                  await awaitLocalCartWrites().catch(() => {});
                  paintRemoved(local);
                  return;
                }
                throw e;
              }
            }
            // Belt-and-suspenders: never paint excluded refs even if merge missed one.
            presented = {
              ...presented,
              lines: filterServerCartLines(presented.lines ?? []),
            };
            paintRemoved(presented);
            return;
            }
          }

          // No server refs yet (still pending-*) — local paint + exclusions; a later
          // merge will drop the TemporaryCart row once product exclusion filters it.
          paintRemoved({
            ...nextCart,
            lines: filterServerCartLines(nextCart.lines ?? []),
          });
          });
        },
        {
          message: removeWaitMessage,
          detail: removeWaitDetail,
        },
      );
    } catch (e) {
      console.error("Failed to remove cart line(s)", e);
      for (const line of targets) {
        clearPendingLineDeleteKeysForLine(line);
      }
      clearFullyRemovedProductCodes(targets);
      releaseCartLineMutationGate();
      setStatusMessage(
        e instanceof ApiError
          ? e.message
          : isPreviousOrderEdit
            ? "Could not remove item from this order. Try again."
            : "Could not remove item from this till. Try again.",
      );
      notifyError(
        e instanceof ApiError
          ? e.message
          : isPreviousOrderEdit
            ? "Could not remove item from this order. Try again."
            : "Could not remove item from this till. Try again.",
      );
    }
  }

  async function removeSelectedLine() {
    if (!selectedLineId) return;
    await removeCartLinesByIds([selectedLineId]);
  }

  async function removeSelectedLines() {
    const ids = [...selectedLineIds];
    if (!ids.length && selectedLineId) {
      await removeCartLinesByIds([selectedLineId]);
      return;
    }
    await removeCartLinesByIds(ids);
  }

  async function clearAllLines() {
    const liveCart = cartRef.current ?? cart;
    if (!liveCart?.id || !liveCart?.lines?.length) return;
    if (
      !(await confirm({
        title: isPreviousOrderEditSession(liveCart) ? "Cancel order" : "Clear cart",
        message: liveCart.held_order_num
          ? `Clear all items from Cash Sales #${formatPosBrowseLabel(liveCart)}? This cancels the order on the server (full return) once sync completes.`
          : "Clear all items from the cart?",
        confirmLabel: isPreviousOrderEditSession(liveCart) ? "Cancel order" : "Clear",
        destructive: true,
      }))
    ) {
      return;
    }

    setStatusMessage(null);
    // Drop any in-flight add/qty/swap after Clear — otherwise a late commit can keep
    // cartLineMutationGate stuck ("Please wait — finishing cart update…") forever.
    cartCommitGenerationRef.current += 1;
    clearCartLineExclusionState();
    const working = cartRef.current ?? liveCart;
    const serverCartId = isServerPosCartId(working.id) ? working.id : null;
    let nextCart = withEditDraftDirty({ ...working, lines: [] });
    const onlinePreviousOrderDraft =
      isPreviousOrderEditSession(working) &&
      isServerPosCartId(working.id) &&
      !working.offline &&
      !(standalone && offlineMode);
    const persistLocal =
      !onlinePreviousOrderDraft &&
      (Boolean(working.offline) ||
        usesLocalPosCartWorkspace(working) ||
        !isServerPosCartId(working.id) ||
        (standalone && offlineMode));

    const paintCleared = (presented = nextCart) => {
      cartRef.current = presented;
      setCart(presented);
      clearLineEntry();
      setSelectedLineId(null);
      setStatusMessage(
        isPreviousOrderEditSession(working)
          ? "Lines cleared — cancelling order on sync…"
          : "Cart cleared.",
      );
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      });
    };

    try {
      await runWithLineSaveOverlay(
        async () => {
          if (onlinePreviousOrderDraft) {
            // Paint empty cart into cartRef before persist so outbox queues cancel
            // (queuePreviousOrderEditOutboxNow reads cartRef / optional cart override).
            paintCleared(nextCart);
            await persistPreviousOrderLocalDraft(nextCart, { immediate: true });
            // Empty previous-order edit must upload cancel — queue alone leaves the
            // sale live until something else flushes Pending sync.
            if ((nextCart.lines?.length ?? 0) === 0 && nextCart.held_order_num) {
              const workspaceGeneration = freshWorkspaceGenerationRef.current;
              flushPreviousOrderEditOutboxInBackground(
                nextCart.held_order_num,
                workspaceGeneration,
              );
            }
            return;
          }

          if (persistLocal || !serverCartId || offlineMode) {
            const saved = await saveLocalPosCart({
              ...nextCart,
              id: "active",
              offline: true,
              lines: [],
            });
            // saveLocalPosCart already awaited this put — skip full-queue drain.
            paintCleared(presentLocalOfflineCart(saved));
            return;
          }

          await apiRequest(`/sales/carts/${serverCartId}/lines`, {
            method: "DELETE",
            ...POS_CART_REQUEST,
          });
          paintCleared(nextCart);
        },
        {
          message: "Clearing cart…",
          detail: "Saving this till so cleared lines do not come back.",
        },
      );
      // Always unlock Scan/Add after Clear — pending-commit races must not leave the gate armed.
      cartLineMutationGateRef.current = false;
      setStatusMessage((prev) =>
        prev === "Please wait — finishing cart update before adding items." ? "Cart cleared." : prev,
      );
    } catch (e) {
      cartLineMutationGateRef.current = false;
      if (
        isPosNetworkDropError(e) ||
        isMissingTemporaryCartError(e) ||
        (e instanceof ApiError && (e.status === 404 || e.status === 410))
      ) {
        if (standalone) {
          try {
            const local = presentLocalOfflineCart(
              await continueOpenCartThroughOutage(nextCart, offlineOutageSeed()),
            );
            await saveLocalPosCart({
              ...local,
              id: "active",
              offline: true,
              lines: [],
            });
            await awaitLocalCartWrites().catch(() => {});
            paintCleared(local);
            return;
          } catch (migrateErr) {
            console.error("Clear cart: continued locally after network drop", migrateErr);
          }
        }
      }
      console.error("Failed to clear cart", e);
      setStatusMessage(
        e instanceof ApiError ? e.message : "Could not clear the cart. Try again.",
      );
      notifyError(
        e instanceof ApiError ? e.message : "Could not clear the cart. Try again.",
      );
    }
  }

  function clearLineEntry() {
    setLineForm(EMPTY_LINE);
    setSelectedProductCode(null);
    setSelectedProduct(null);
    selectedProductRef.current = null;
    entryParkActiveRef.current = false;
    lastAddLineDedupeRef.current = { key: null, at: 0 };
    lastEntryQtyCommitRef.current = { key: null, at: 0 };
    clearSuppressNextEntryQtyEnter();
    resetProductSearchField();
    setUnitPriceTouched(false);
    setEditingLineId(null);
    setEditingLineRef(null);
    clearSwapChrome();
    swapCommitInFlightRef.current = false;
  }

  function completeLeaveNavigation(href) {
    setLeaveGuardOpen(false);
    const target = href ?? pendingLeaveHrefRef.current;
    pendingLeaveHrefRef.current = null;
    if (!target) return;
    router.push(target);
  }

  async function clearCartAndLeave() {
    const href = pendingLeaveHrefRef.current;
    if (!cart?.id || !cart?.lines?.length) {
      completeLeaveNavigation(href);
      return;
    }
    setLeaveGuardBusy(true);
    setStatusMessage(null);
    try {
      await apiRequest(`/sales/carts/${cart.id}/lines`, { method: "DELETE" });
      await refreshCart(cart.id);
      clearLineEntry();
      setSelectedLineId(null);
      completeLeaveNavigation(href);
    } catch (e) {
      setStatusMessage(e instanceof ApiError ? e.message : "Failed to clear cart");
      setLeaveGuardOpen(false);
    } finally {
      setLeaveGuardBusy(false);
    }
  }

  /**
   * After a local hold: unlock the till immediately with an empty workspace,
   * then clear IndexedDB (and the old TemporaryCart when online) so parked lines
   * cannot come back from a late saveLocalPosCart / loadCashierCart race.
   */
  async function clearWorkspaceAfterLocalHold(activeCart) {
    setSaveOrderOpen(false);
    posShortcutStateRef.current = {
      ...posShortcutStateRef.current,
      saveOrderOpen: false,
    };
    setSaveOrderError(null);
    // Hold is blocked while F10 payment is open — do not force-close checkout here.
    setPaymentError(null);
    setHeldOrdersOpen(false);
    setLeaveGuardOpen(false);
    setAutoHeldPrompt(null);
    clearPosUiDraft();
    clearLineEntry();
    setSelectedLineId(null);
    clearClassicLineSelection();
    void clearPreviousOrderEditDraft().catch(() => {});

    invalidateStaleLocalCartWrites();
    cartCommitGenerationRef.current += 1;
    freshWorkspaceGenerationRef.current += 1;

    const serverId = isServerPosCartId(activeCart?.id) ? Number(activeCart.id) : null;
    const quickPeek = resolveImmediateNextPosTicket(
      activeCart,
      sessionPosOrders,
      null,
      {
        localNextHint: offlineNextPosOrderNum,
        editOrderNoHint: editOrderNo,
        floatSessionId,
      },
    );
    applyFreshWorkspacePlaceholder(activeCart, quickPeek);

    if (classicLayout) {
      focusClassicProductSearch();
    } else {
      window.requestAnimationFrame(() => searchInputRef.current?.focus({ preventScroll: true }));
    }

    if (serverId) {
      markServerCartConsumed(serverId);
    }

    const emptyLocal = emptyLocalPosCart({
      branch_id: activeCart?.branch_id ?? user?.branch_id ?? null,
      till_id: activeCart?.till_id ?? tillId ?? null,
      float_session_id: activeCart?.float_session_id ?? floatSessionId ?? null,
      channel: activeCart?.channel ?? channel,
    });
    if (quickPeek != null) {
      emptyLocal.next_pos_order_num = quickPeek;
    }

    try {
      await clearLocalPosCart();
      const saved = await saveLocalPosCart(emptyLocal);
      const presented = presentLocalOfflineCart(saved);
      const live = cartRef.current;
      if (isFreshWorkspacePlaceholder(live) || (live?.lines?.length ?? 0) === 0) {
        const merged = mergeFreshWorkspaceCart(presented, quickPeek);
        cartRef.current = merged;
        setCart(merged);
      }
    } catch {
      /* placeholder already on screen — next scan will ensureCart */
    }

    const generation = freshWorkspaceGenerationRef.current;

    if (serverId == null) {
      return;
    }

    const clearPromise = apiRequest(`/sales/carts/${serverId}/lines`, {
      method: "DELETE",
      loading: false,
      reportIssues: false,
    }).catch(() => null);

    void (async () => {
      try {
        await clearPromise;
        const next = await loadCashierCart({
          skipEditDraftRestore: true,
          applyState: false,
        });
        if (generation !== freshWorkspaceGenerationRef.current) return;
        const live = cartRef.current;
        if (
          !isFreshWorkspacePlaceholder(live) &&
          ((live?.lines?.length ?? 0) > 0 || live?.held_order_num || live?.offline_client_sale_uuid)
        ) {
          return;
        }
        if (!next || !isServerPosCartId(next.id)) return;

        let cleaned = stripOfflineSaleMarkers(next);
        if (
          Number(cleaned?.id) === Number(serverId) ||
          isServerCartConsumed(cleaned.id)
        ) {
          cleaned = {
            ...cleaned,
            lines: [],
            held_order_num: null,
            superseded_sale_id: null,
            order_discount: 0,
            payment_adjustments: undefined,
            _editDraftDirty: undefined,
          };
        }
        if ((cleaned.lines?.length ?? 0) > 0) {
          cleaned = { ...cleaned, lines: [] };
        }

        const merged = mergeFreshWorkspaceCart(cleaned, quickPeek);
        adoptLiveServerCart(merged?.id);
        cartRef.current = merged;
        setCart(merged);
        if (merged.next_pos_order_num != null) {
          setEditOrderNo(String(merged.next_pos_order_num));
        } else if (quickPeek != null) {
          setEditOrderNo(String(quickPeek));
        }
      } catch {
        /* local empty cart already persisted */
      }
    })();
  }

  /** Classic: hold open sale automatically when leaving POS (Light Stores AutomaticHold). */
  async function holdCartAndLeave() {
    const href = pendingLeaveHrefRef.current;
    const activeCart = cartRef.current ?? cart;
    if (!activeCart?.lines?.length) {
      completeLeaveNavigation(href);
      return;
    }
    setLeaveGuardBusy(true);
    setStatusMessage(null);
    let claimedHold = false;
    try {
      if (holdInFlightRef.current) {
        completeLeaveNavigation(href);
        return;
      }
      holdInFlightRef.current = true;
      claimedHold = true;
      const park = await parkCartLocally(activeCart, {
        walkIn: true,
        walkInName: prefilledEditCustomerName.trim() || "Walk-in (auto-held)",
        cashierId: user?.id ?? null,
        branchId: activeCart.branch_id ?? user?.branch_id ?? null,
        tillId: activeCart.till_id ?? null,
        floatSessionId: activeCart.float_session_id ?? floatSessionId ?? null,
      });
      rememberAutoHeldOrder({
        localHeldId: park.id,
        holdLabel: park.hold_label,
      });
      await clearWorkspaceAfterLocalHold(activeCart);
      void loadHeldOrdersCount();
      completeLeaveNavigation(href);
    } catch (e) {
      setStatusMessage(e instanceof ApiError ? e.message : e?.message || "Failed to hold sale before leaving");
      setLeaveGuardOpen(false);
    } finally {
      if (claimedHold) holdInFlightRef.current = false;
      setLeaveGuardBusy(false);
    }
  }

  async function handleAutoHeldRestore() {
    if (!autoHeldPrompt?.localHeldId && !autoHeldPrompt?.saleId) return;
    setAutoHeldBusy(true);
    closeProductSearchDropdown();
    searchInputRef.current?.blur?.();
    try {
      if (autoHeldPrompt.localHeldId && isLocalHeldId(autoHeldPrompt.localHeldId)) {
        const { cart: localCart, park } = await restoreLocalHeldOrder(autoHeldPrompt.localHeldId, {
          branch_id: orderBranchIdValue ?? cart?.branch_id ?? null,
          till_id: cart?.till_id ?? null,
          float_session_id: floatSessionId ?? null,
        });
        if (offlineMode) {
          const saved = await saveLocalPosCart({ ...localCart, offline: true });
          applyRestoredHeldCart(presentLocalOfflineCart(saved), park);
        } else {
          applyRestoredHeldCart(localCart, park);
          scheduleLocalHeldMaterialize(localCart, park);
        }
        setHeldOrdersOpen(false);
        notifySuccess("Held sale restored — complete when ready.");
        return;
      }
      beginPreviousOrderLoading("Restoring held order…");
      try {
        await restoreHeldSaleToNewCart(autoHeldPrompt.saleId, { replace: true });
      } finally {
        endPreviousOrderLoading();
      }
      setHeldOrdersOpen(false);
      notifySuccess("Held sale restored — complete when ready.");
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Could not restore held sale");
    } finally {
      setAutoHeldBusy(false);
    }
  }

  async function handleAutoHeldDelete() {
    if (!autoHeldPrompt?.localHeldId && !autoHeldPrompt?.saleId) return;
    setAutoHeldBusy(true);
    try {
      if (autoHeldPrompt.localHeldId && isLocalHeldId(autoHeldPrompt.localHeldId)) {
        await deleteLocalHeldOrder(autoHeldPrompt.localHeldId);
      } else {
        await apiRequest(`/sales/orders/${autoHeldPrompt.saleId}/cancel-held`, {
          method: "POST",
        });
      }
      clearAutoHeldOrder();
      setAutoHeldPrompt(null);
      await loadHeldOrdersCount();
      notifySuccess("Held sale deleted.");
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Could not delete held sale");
    } finally {
      setAutoHeldBusy(false);
    }
  }

  useEffect(() => {
    // Backoffice POS lives inside AppShell — never block sidebar, topbar, or workspace switching.
    if (!standalone) return undefined;
    // Warn on leave when there are reserved lines, pending outbox uploads, or offline/slow
    // (toolbar reload / close would risk losing sell capability).
    const networkDown =
      offlineMode || networkStatus === "offline" || networkStatus === "slow";
    const blockUnload =
      (cartHasReservedItems || networkDown || posPendingOutboxUploadActive) && !leaveGuardOpen;
    if (!blockUnload && !posPendingOutboxUploadActive) return undefined;

    function onBeforeUnload(e) {
      if (!cartHasReservedItems && !networkDown && !posPendingOutboxUploadActive) return;
      e.preventDefault();
      e.returnValue = "";
    }

    window.addEventListener("beforeunload", onBeforeUnload);

    function shouldIgnoreLeaveIntercept(target) {
      if (!(target instanceof Element)) return true;
      // AppShell chrome is outside `.pos-workspace`; standalone POS fills the viewport.
      if (!target.closest(".pos-workspace")) return true;
      return Boolean(
        target.closest("[data-app-shell-nav]")
        || target.closest("[data-sidebar-subnav-root]")
        || target.closest("[data-pos-leave-ignore]")
        || target.closest("[data-pos-leave-guard]"),
      );
    }

    function isPosRoute(pathname) {
      return (
        pathname === "/sales/pos"
        || pathname.startsWith("/sales/pos/")
        || pathname === "/pos"
        || pathname.startsWith("/pos/")
      );
    }

    function onDocumentClick(e) {
      if (shouldIgnoreLeaveIntercept(e.target)) return;

      const anchor = e.target.closest("a[href]");
      if (!anchor || anchor.dataset.posLeaveIgnore === "true") return;
      if (shouldIgnoreLeaveIntercept(anchor)) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
        return;
      }

      let pathname = href;
      try {
        pathname = new URL(href, window.location.href).pathname;
      } catch {
        return;
      }
      if (isPosRoute(pathname)) return;

      if (posPendingOutboxUploadActive) {
        e.preventDefault();
        e.stopPropagation();
        notifyError(workspaceSwitchBlockedMessage);
        setPendingSyncOpen(true);
        return;
      }

      if (!cartHasReservedItems && !networkDown) return;

      e.preventDefault();
      e.stopPropagation();
      pendingLeaveHrefRef.current = href.startsWith("/") ? href : pathname;
      setLeaveGuardOpen(true);
    }

    document.addEventListener("click", onDocumentClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onDocumentClick, true);
    };
  }, [
    standalone,
    cartHasReservedItems,
    leaveGuardOpen,
    offlineMode,
    networkStatus,
    posPendingOutboxUploadActive,
    workspaceSwitchBlockedMessage,
  ]);

  async function handleEditSelectedLine(lineId = selectedLineId) {
    if (!lineId || !cart?.lines?.length || busy) return;
    const line = cart.lines.find((l) => sameLineId(l.id, lineId));
    if (!line) return;
    if (line.mixture_group_id) {
      setStatusMessage("Remove the whole mixture before editing its components.");
      return;
    }

    setBusy(true);
    setStatusMessage(null);
    try {
      const product = await resolveProductByCode(line.product_code);
      if (!product) {
        setStatusMessage("Could not load product for this line.");
        return;
      }

      const retailPackage = getRetailPackage(line.product_code);
      const isRetailLine = Number(line.on_wholesale_retail) === 1;
      const quantityOptions = retailPackageQuantityOptions(product, retailPackage);
      const retailQuantityUnit = quantityOptions.some(
        (option) => option.unit === line.retail_measure_level,
      )
        ? line.retail_measure_level
        : null;
      setEditingLineId(line.id);
      setEditingLineRef(cartLineRef(line));
      setSelectedLineId(line.id);
      setSellWholesaleMode(!isRetailLine);
      setSelectedProductCode(line.product_code);
      setSelectedProduct(product);
      selectedProductRef.current = product;
      entryParkActiveRef.current = true;
      lastAddLineDedupeRef.current = { key: null, at: 0 };
      lastEntryQtyCommitRef.current = { key: null, at: 0 };
      updateSearchQuery(product.product_name ?? line.product_code);
      productSearchRef.current?.setDraftValue?.(
        product.product_name ?? line.product_code,
      );
      setUnitPriceTouched(true);
      const entryQty = posEntryQtyFromCartLine(line, product, retailPackage);
      const perUnitDiscount = cartLineEnteredDiscountPerUnit(line, product, retailPackage);
      // Retail Price field is wholesale/kg (markup on amount). Prefer stored display;
      // fall back to catalog wholesale so amortized unit_price is never used as override.
      const retailUnit =
        Number(line.display_unit_price) > 0
          ? Number(line.display_unit_price)
          : Number(line.unit_price) > 0
            ? Number(line.unit_price)
            : applyComputedPrice(
              product,
              entryQty,
              String(perUnitDiscount),
              null,
              isRetailLine,
              !isRetailLine,
              line.retail_measure_level ?? "full",
              retailQuantityUnit,
            ).displayUnitPrice;
      setLineForm({
        product_code: line.product_code,
        description:
          saleLineProductName(line) ?? saleLineProductName(product) ?? product.product_name ?? "",
        package: line.uom ?? "",
        quantity: entryQty,
        retail_measure_level: line.retail_measure_level ?? "full",
        retail_quantity_unit: retailQuantityUnit,
        discount: String(perUnitDiscount),
        unit_price: String(
          isRetailLine
            ? retailUnit
            : cartLineDisplayUnitPrice(line, product.uom, isRetailLine, {
                cashRound: enablePosCashRounding,
              }),
        ),
        service_laborer_id: line.service_laborer_id
          ? String(line.service_laborer_id)
          : "",
        service_casuals: Array.isArray(line.service_casuals) && line.service_casuals.length
          ? line.service_casuals
          : Array.isArray(line.service_casual_assignments)
            ? line.service_casual_assignments.map((row) => ({
                service_laborer_id: Number(row.service_laborer_id),
                amount: row.amount != null ? String(row.amount) : "",
              }))
            : line.service_laborer_id
              ? [{ service_laborer_id: Number(line.service_laborer_id), amount: "" }]
              : [],
        service_components_used: serviceUsageForForm(
          product,
          line.service_components_used,
        ),
        service_expenses: serviceExpensesForForm(line.service_expenses),
      });
      setStatusMessage(`Editing line #${line.line_no ?? line.id} (${posCartLineTypeLabel(line)}).`);
      window.requestAnimationFrame(() => {
        qtyInputRef.current?.focus({ preventScroll: true });
        qtyInputRef.current?.select?.();
      });
    } finally {
      setBusy(false);
    }
  }

  function handleCancelEdit() {
    clearLineEntry();
    setStatusMessage("Edit cancelled.");
  }

  async function reloadCartProductMeta(lines, uomMap, vatMap) {
    const codes = [...new Set((lines ?? []).map((l) => l.product_code).filter(Boolean))];
    if (!codes.length) {
      setProductByCode({});
      return {};
    }
    const rows = await mapWithConcurrency(
      codes,
      (code) =>
        apiRequest(`/products/${encodeURIComponent(code)}`, {
          searchParams: productBranchParams,
        }).catch(() => null),
      4,
    );
    const next = {};
    for (const row of rows) {
      if (row?.product_code) {
        next[row.product_code] = enrichProductForLpo(row, uomMap, vatMap);
      }
    }
    setProductByCode((prev) => ({ ...prev, ...next }));
    return next;
  }

  function applyLiveCartCatalogPrices(productMeta, { announce = true } = {}) {
    const activeCart = cartRef.current;
    if (!activeCart?.lines?.length || !productMeta || !Object.keys(productMeta).length) {
      return 0;
    }
    // A cashier F12 + Enter on one edited line must not live-reprice the whole cart.
    if (editingLineId || editingLineRef) {
      return 0;
    }
    // Keep sold prices when revising / appending to an existing order, or while a
    // local-first / offline cart is still open after reconnect.
    if (
      activeCart.held_order_num ||
      activeCart.superseded_sale_id ||
      activeCart.offline ||
      activeCart.offline_client_sale_uuid ||
      activeCart.restored_from_local_held_id
    ) {
      return 0;
    }
    const mergedProducts = { ...productByCodeRef.current, ...productMeta };
    const { cart: pricedCart, updatedCount, changes } = applyCatalogPricesToCart(activeCart, {
      productByCode: mergedProducts,
      retailByCode: retailByCodeRef.current,
      sellWholesale: sellWholesaleRef.current,
      cashRound: enablePosCashRounding,
      routeMarkupPerUnit,
      formulas: pricingFormulas,
    });
    if (updatedCount <= 0) return 0;
    cartRef.current = pricedCart;
    setCart(pricedCart);
    // Keep TemporaryCart in sync so F8 checkout saves the marked-up amounts shown.
    if (
      isServerPosCartId(pricedCart.id) &&
      !usesLocalPosCartWorkspace(pricedCart) &&
      !isServerCartConsumed(pricedCart.id)
    ) {
      const cartId = Number(pricedCart.id);
      void apiRequest(`/sales/carts/${cartId}/lines`, {
        method: "PUT",
        body: {
          lines: (pricedCart.lines ?? []).map((line) => ({
            product_code: line.product_code,
            quantity: Math.max(0.0001, Number(line.quantity) || 0),
            unit_price: Number(line.unit_price ?? 0),
            display_unit_price:
              line.display_unit_price != null ? Number(line.display_unit_price) : undefined,
            amount: line.amount != null ? Number(line.amount) : undefined,
            uom: line.uom ?? undefined,
            on_wholesale_retail: Number(line.on_wholesale_retail ?? 0) ? 1 : 0,
            discount_given: Number(line.discount_given ?? 0) || 0,
            product_vat: line.product_vat != null ? Number(line.product_vat) : undefined,
          })),
          order_discount: Number(pricedCart.order_discount ?? 0) || 0,
        },
        ...POS_CART_REQUEST,
      }).catch(() => {
        /* local cart already shows sold prices; next line edit will retry sync */
      });
    }
    const sample = changes
      .slice(0, 2)
      .map((c) => `${c.product_name}: ${formatSaleKes(c.from)} → ${formatSaleKes(c.to)}`)
      .join("; ");
    const suffix = changes.length > 2 ? ` (+${changes.length - 2} more)` : "";
    const message = `Prices updated — ${updatedCount} cart item${updatedCount === 1 ? "" : "s"}${sample ? `: ${sample}${suffix}` : ""}.`;
    if (announce) {
      setStatusMessage(message);
      posPriceUpdateToast(message);
    }
    return updatedCount;
  }
  applyLiveCartCatalogPricesRef.current = applyLiveCartCatalogPrices;

  // Live toast + IndexedDB catalog refresh when ERP updates product prices/markups.
  // Kept below uom/vat/product refs so the effect does not hit a TDZ crash on mount.
  useEffect(() => {
    if (!standalone || !organizationId) {
      return undefined;
    }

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
      setStatusMessage(message);
    }

    async function applyPricingUpdate(payload = {}, { announce = true } = {}) {
      if (cancelled) return;
      const message =
        typeof payload?.message === "string" && payload.message.trim()
          ? payload.message.trim()
          : "Product prices or markups were updated.";

      // Always refresh local catalogue — do not tie this to toast debounce.
      try {
        if (refreshInFlight) await refreshInFlight;
        refreshInFlight = refreshPosOfflineCatalogPricing(payload)
          .then(async (result) => {
            if (cancelled) return result;
            const uomMap = uomByIdRef.current;
            const vatMap = vatByIdRef.current;
            const updatedProducts = Array.isArray(result?.products) ? result.products : [];
            if (updatedProducts.length && !result?.forcedFull) {
              const nextMeta = {};
              for (const row of updatedProducts) {
                if (!row?.product_code) continue;
                const enriched = enrichProductForLpo(row, uomMap, vatMap);
                nextMeta[row.product_code] = enriched;
                productByCodeRef.current[row.product_code] = enriched;
                delete retailByCodeRef.current[row.product_code];
              }
              setProductByCode((prev) => ({ ...prev, ...nextMeta }));
              setRetailByCode({ ...retailByCodeRef.current });
              applyLiveCartCatalogPricesRef.current?.(nextMeta, { announce: false });
            } else if (result?.forcedFull || updatedProducts.length) {
              // Full warm — refresh in-memory productByCode for open cart lines.
              const codes = [
                ...new Set(
                  (cartRef.current?.lines ?? []).map((l) => l.product_code).filter(Boolean),
                ),
              ];
              const nextMeta = {};
              const rows = await getPosOfflineProducts(codes);
              for (const row of rows) {
                if (!row?.product_code) continue;
                const enriched = enrichProductForLpo(row, uomMap, vatMap);
                nextMeta[row.product_code] = enriched;
                productByCodeRef.current[row.product_code] = enriched;
                delete retailByCodeRef.current[row.product_code];
              }
              if (Object.keys(nextMeta).length) {
                setProductByCode((prev) => ({ ...prev, ...nextMeta }));
                setRetailByCode({ ...retailByCodeRef.current });
                applyLiveCartCatalogPricesRef.current?.(nextMeta, { announce: false });
              }
            }
            return result;
          })
          .finally(() => {
            refreshInFlight = null;
          });
        await refreshInFlight;
      } catch (e) {
        console.warn("[pos] catalog pricing refresh failed", e);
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
      const intervalMs =
        document.visibilityState === "visible" ? 12_000 : 24_000;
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

    // Quiet catalogue warm on focus — toast comes from Reverb or notification poll.
    function onWindowFocus() {
      if (document.visibilityState && document.visibilityState !== "visible") return;
      if (offlineModeRef.current) return;
      void applyPricingUpdate({ forceFull: true }, { announce: false });
    }

    const focusHandler = () => onWindowFocus();
    let catalogWarmPoll = null;

    // Always poll org pricing revision — Reverb gives instant toasts when configured.
    startPricingNoticePollFallback();
    window.addEventListener("focus", focusHandler);
    document.addEventListener("visibilitychange", focusHandler);
    document.addEventListener("visibilitychange", onPricingPollVisibility);
    catalogWarmPoll = window.setInterval(() => {
      if (offlineModeRef.current) return;
      void refreshPosOfflineCatalogPricing({ forceFull: true }).catch(() => {});
    }, 3 * 60 * 1000);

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
              console.warn("[pos] organization pricing channel error — notification poll continues");
            }
          });
        } catch (error) {
          if (process.env.NODE_ENV === "development") {
            console.warn("[pos] pricing realtime unavailable", error);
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
      disconnectNotificationEcho(echo);
      window.removeEventListener("focus", focusHandler);
      document.removeEventListener("visibilitychange", focusHandler);
      document.removeEventListener("visibilitychange", onPricingPollVisibility);
      if (pricingNoticePollTimer) window.clearInterval(pricingNoticePollTimer);
      if (catalogWarmPoll) window.clearInterval(catalogWarmPoll);
    };
  }, [standalone, organizationId]);

  async function handleRefresh() {
    setBusy(true);
    try {
      // Unlock Scan/Add if a prior cart save left the mutation gate armed.
      cartCommitGenerationRef.current += 1;
      cartLineMutationGateRef.current = false;
      // Clear search, refresh live branch stock, and reload product prices.
      clearLineEntry();
      clearSwapChrome();
      swapCommitInFlightRef.current = false;
      const branchId = productBranchParams?.branch_id ?? user?.branch_id ?? null;
      const stockRefresh = await refreshPosOfflineCatalogStock({
        force: true,
        branchId,
      });
      const codes = [
        ...new Set((cart?.lines ?? []).map((l) => l.product_code).filter(Boolean)),
      ];
      for (const code of codes) {
        delete retailByCodeRef.current[code];
      }
      setRetailByCode({ ...retailByCodeRef.current });

      if (codes.length) {
        const { uomMap, vatMap } = await loadPosReferenceData();
        const productMeta = await reloadCartProductMeta(
          codes.map((product_code) => ({ product_code })),
          uomMap,
          vatMap,
        );
        await ensureRetailPackages(codes);
        const updatedCount = applyLiveCartCatalogPrices(productMeta, { announce: false });
        setStatusMessage(
          updatedCount > 0
            ? `Refreshed — ${updatedCount} cart price${updatedCount === 1 ? "" : "s"} updated${stockRefresh?.failed ? "; stock refresh failed." : "; stock refreshed."}`
            : `Refreshed — search cleared and prices updated${stockRefresh?.failed ? "; stock refresh failed." : "; stock refreshed."}`,
        );
        if (updatedCount > 0) {
          posPriceUpdateToast(
            `${updatedCount} cart price${updatedCount === 1 ? "" : "s"} updated.`,
          );
        }
      } else {
        setStatusMessage(
          `Refreshed — search cleared and prices updated${stockRefresh?.failed ? "; stock refresh failed." : "; stock refreshed."}`,
        );
      }
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      });
    } catch (e) {
      setStatusMessage(e instanceof ApiError ? e.message : "Refresh failed");
    } finally {
      cartLineMutationGateRef.current = false;
      setBusy(false);
    }
  }

  async function handleStockSourceChange(fromShop) {
    if (sellFromShop === fromShop) return;
    if (cart?.lines?.length) {
      const ok = await confirm({
        title: "Change stock source",
        message: "Changing stock source will clear the current cart. Continue?",
        confirmLabel: "Continue",
        destructive: true,
      });
      if (!ok) return;
      await clearAllLines();
      setCart(null);
    }
    setSellFromShop(fromShop);
  }

  function promptTillFloatSession(message) {
    setPaymentError(message);
    setSessionError(null);
    setFloatModalOpen(true);
    loadPosTillMeta();
  }

  const preparingNextOrderRef = useRef(false);
  const prepareNextOrderInFlightRef = useRef(null);
  /** Guards overlapping F8 clears so a stale background cart load cannot overwrite a newer session. */
  const freshWorkspaceGenerationRef = useRef(0);
  /** Prevents a second F8 while confirm / bootstrap from the first press is still running. */
  const freshWorkspaceInFlightRef = useRef(false);
  /** One local hold at a time — Enter repeat / Alt+H must not park the same cart twice. */
  const holdInFlightRef = useRef(false);
  /** Shared TemporaryCart create after optimistic F8 clear (first scan reuses this). */
  const freshCartBootstrapRef = useRef(null);

  /** Clear workspace and load the next reserved POS ticket # (post-checkout / F8). */
  const prepareNextPosOrderAfterSale = useCallback(
    async ({
      focusScan = true,
      force = false,
      pendingSale = null,
      keepPaymentOpen = false,
      onProgress = null,
    } = {}) => {
      const report = (pct) => {
        if (typeof onProgress === "function") onProgress(pct);
      };
      if (!standalone) return;
      if (preparingNextOrderRef.current) {
        if (!force) return;
        if (prepareNextOrderInFlightRef.current) {
          await prepareNextOrderInFlightRef.current.catch(() => {});
        }
      }
      preparingNextOrderRef.current = true;
      report(8);
      closeProductSearchDropdown();
      searchInputRef.current?.blur?.();
      // Do NOT close F10 here. A slow prepare-next after the prior sale used to
      // dismiss a newly opened payment dialog while the cashier typed amounts.
      // handleContinueNextOrder already closed checkout with reason sale-finished.
      setPaymentError(null);
      setEditSourceSale(null);
      orderNoUserEditedRef.current = false;
      setEditBrowseIndex(0);
      setSelectedLineId(null);
      clearLineEntry();
      void clearPreviousOrderEditDraft().catch(() => {});

      const saleForPeek = pendingSale ?? completedSaleRef.current;
      const checkoutCart = cartRef.current;
      const checkoutCartId =
        isServerPosCartId(checkoutCart?.id) && !isServerCartConsumed(checkoutCart.id)
          ? Number(checkoutCart.id)
          : null;

      // Drop to an empty shell immediately — local seq first while outbox still drains.
      const immediateNext = resolveImmediateNextPosTicket(
        checkoutCart,
        sessionPosOrders,
        saleForPeek,
        {
          localNextHint: offlineNextPosOrderNum,
          editOrderNoHint: editOrderNo,
          floatSessionId,
        },
      );
      applyFreshWorkspacePlaceholder(checkoutCart, immediateNext);
      setStatusMessage("New order — scan or search a product.");
      report(28);

      if (checkoutCartId) {
        markServerCartConsumed(checkoutCartId);
        void apiRequest(`/sales/carts/${checkoutCartId}/lines`, {
          method: "DELETE",
          loading: false,
          reportIssues: false,
        }).catch(() => {});
      }
      if (standalone) {
        await clearLocalPosCart().catch(() => {});
      }

      const generation = ++freshWorkspaceGenerationRef.current;
      const cartPromise = loadCashierCart({
        skipEditDraftRestore: true,
        forceEmpty: true,
        applyState: false,
      });

      const peekNextPos = await resolveNextPosTicketForWorkspace(
        cartRef.current,
        sessionPosOrders,
        saleForPeek,
        { skipServerReseed: true, floatSessionId },
      );
      if (
        peekNextPos != null &&
        Number(peekNextPos) !== Number(cartRef.current?.next_pos_order_num ?? immediateNext)
      ) {
        applyFreshWorkspacePlaceholder(cartRef.current, peekNextPos);
      }
      report(45);

      const task = (async () => {
        try {
          if (generation !== freshWorkspaceGenerationRef.current) return cartRef.current;

          const next = await cartPromise;
          report(78);
          if (generation !== freshWorkspaceGenerationRef.current) return next;

          const live = cartRef.current;
          const liveIsStaleCheckout =
            isStalePostCheckoutWorkspace(live, saleForPeek) ||
            (isServerPosCartId(live?.id) && isServerCartConsumed(live.id));
          // Cashier already scanned into the next cart while bootstrap ran — keep their work.
          // Never restore the consumed checkout cart or the sale that just completed.
          if (
            live &&
            !liveIsStaleCheckout &&
            isServerPosCartId(live.id) &&
            (live.lines?.length ?? 0) > 0 &&
            !live?.held_order_num &&
            !live?.superseded_sale_id
          ) {
            const nextLen = next?.lines?.length ?? 0;
            const liveLen = live.lines?.length ?? 0;
            if (
              live.id !== next?.id ||
              liveLen > nextLen ||
              cartHasOptimisticLines(live)
            ) {
              report(100);
              return live;
            }
          }

          let merged = mergeFreshWorkspaceCart(
            stripOfflineSaleMarkers(stripPreviousOrderEditSession(next)),
            peekNextPos,
          );
          merged = {
            ...merged,
            lines: filterServerCartLines(merged.lines),
          };
          // First scan often lands on pending-fresh before TemporaryCart id exists —
          // adopt the server cart id without dropping the optimistic row.
          if (
            live &&
            !liveIsStaleCheckout &&
            cartHasOptimisticLines(live) &&
            !live?.held_order_num &&
            !live?.superseded_sale_id
          ) {
            merged = {
              ...merged,
              lines: mergePreservedOptimisticLines(merged.lines, live.lines, cartMergeOptions()),
            };
          }
          adoptLiveServerCart(merged?.id);
          cartRef.current = merged;
          setCart(merged);
          const displayPos =
            raisePosNextTicketNumber(
              resolvePosNextBrowseNumber(merged),
              peekNextPos,
              editOrderNo,
              offlineNextPosOrderNum,
            ) ?? resolvePosNextBrowseNumber(merged) ?? peekNextPos ?? null;
          setEditOrderNo(displayPos != null ? String(displayPos) : "");
          if (enablePosOrderEdit) {
            void loadCompletedPosOrders();
          }
          report(100);
          if (focusScan) {
            if (classicLayout) {
              focusClassicProductSearch();
            } else {
              window.requestAnimationFrame(() =>
                searchInputRef.current?.focus({ preventScroll: true }),
              );
            }
          }
          return merged;
        } catch (e) {
          if (generation !== freshWorkspaceGenerationRef.current) return cartRef.current;
          const message = e instanceof ApiError ? e.message : "Failed to start next order";
          setStatusMessage(message);
          notifyError(message);
          if (isMissingTemporaryCartError(e)) {
            try {
              const recovered = await recoverMissingServerCart();
              if (generation === freshWorkspaceGenerationRef.current && recovered) {
                const merged = mergeFreshWorkspaceCart(
                  stripOfflineSaleMarkers(stripPreviousOrderEditSession(recovered)),
                  peekNextPos,
                );
                adoptLiveServerCart(merged?.id);
                cartRef.current = merged;
                setCart(merged);
                report(100);
                return merged;
              }
            } catch {
              /* keep placeholder — next scan will ensureCart */
            }
          }
          throw e;
        } finally {
          if (freshCartBootstrapRef.current === task) {
            freshCartBootstrapRef.current = null;
          }
        }
      })();
      // Share with ensureCart so the first scan awaits this POST, not a second cart create.
      freshCartBootstrapRef.current = task;
      prepareNextOrderInFlightRef.current = task;
      try {
        return await task;
      } finally {
        if (prepareNextOrderInFlightRef.current === task) {
          prepareNextOrderInFlightRef.current = null;
        }
        preparingNextOrderRef.current = false;
      }
    },
    [
      standalone,
      channel,
      user?.branch_id,
      tillId,
      floatSessionId,
      loadCashierCart,
      classicLayout,
      enablePosOrderEdit,
      loadCompletedPosOrders,
      focusClassicProductSearch,
      sessionPosOrders,
      editOrderNo,
      offlineNextPosOrderNum,
    ],
  );

  function queuePrepareNextPosOrderAfterSale(options = {}) {
    if (!standalone) return;
    void prepareNextPosOrderAfterSale(options);
  }

  const schedulePosReceiptPrint = useCallback(
    (sale, { onSettled } = {}) => {
      if (!sale?.id || !posSalesConfig.showCheckoutOnCreate) {
        setReceiptPrintStatus(null);
        onSettled?.();
        return;
      }
      setReceiptPrintStatus("pending");
      const documentType =
        resolveOrderPrintDocumentType(capabilities?.module_settings) ?? "receipt";
      const skipKraQr =
        Boolean(sale?._skip_kra_qr) ||
        Boolean(sale?.kra_skipped) ||
        ["failed", "skipped"].includes(
          String(sale?.kra_response?.status ?? sale?.kraResponse?.status ?? "").toLowerCase(),
        );
      void printSaleOrder(
        sale,
        fastPosPrintOptions(sale, {
        capabilities,
        organization,
        organizationName: capabilities?.profile_label,
        uomById,
          productByCode,
        user,
        preparedBy: user?.full_name ?? user?.username ?? null,
        documentType,
          // Checkout returns kra_response for immediate thermal QR print.
          // Soft-failed KRA sales print a normal receipt without waiting for QR.
          kraReceipt: skipKraQr ? null : (sale.kra_response ?? sale.kraResponse ?? null),
          allowKraNetwork: skipKraQr ? false : undefined,
        }),
      )
        .then((result) => {
          if (!result) {
            setReceiptPrintStatus("failed");
            const cashLabel = formatPosBrowseLabel(sale);
            notifyError(
              cashLabel !== "—"
                ? `Cash Sales #${cashLabel} saved. Print was cancelled or no format was selected.`
                : "Order saved. Print was cancelled or no format was selected.",
            );
            return;
          }
          setReceiptPrintStatus("printed");
        })
        .catch((printErr) => {
          console.error("Receipt print failed", printErr);
          setReceiptPrintStatus("failed");
          const cashLabel = formatPosBrowseLabel(sale);
          notifyError(
            cashLabel !== "—"
              ? `Cash Sales #${cashLabel} saved. Receipt did not print — use Reprint on the confirmation screen or Administration → ${LOCAL_PRINTING_ADMIN_LABEL}.`
              : `Order saved. Receipt did not print — use Reprint on the confirmation screen or Administration → ${LOCAL_PRINTING_ADMIN_LABEL}.`,
          );
        })
        .finally(() => {
          onSettled?.();
        });
    },
    [posSalesConfig.showCheckoutOnCreate, capabilities, organization, uomById, productByCode, user],
  );

  function afterSaleCheckoutComplete(sale, options = {}) {
    const shouldPrint =
      !options.skipPrint && sale?.id && posSalesConfig.showCheckoutOnCreate;

    void clearPreviousOrderEditDraft().catch(() => {});

    // Print receipt only — keep payment on ORDER COMPLETE until cashier presses OK.
    // Next workspace is prepared on OK (with progress) so the till never sticks on
    // the completed sale lines.
    if (shouldPrint) {
      schedulePosReceiptPrint(sale);
    } else {
      setReceiptPrintStatus(null);
    }
  }

  async function runPrepareNextOrderOverlay(task) {
    closeProductSearchDropdown();
    searchInputRef.current?.blur?.();
    setPreparingNextProgress(0);
    setPreparingNextOpen(true);
    await new Promise((r) => window.requestAnimationFrame(() => r()));
    try {
      await task(setPreparingNextProgress);
      setPreparingNextProgress(100);
      await new Promise((r) => window.setTimeout(r, 120));
    } finally {
      setPreparingNextOpen(false);
      setPreparingNextProgress(0);
      if (classicLayout) {
        focusClassicProductSearch();
      } else {
        window.requestAnimationFrame(() => searchInputRef.current?.focus({ preventScroll: true }));
      }
    }
  }

  async function handleContinueNextOrder() {
    receiptPrintStatusRef.current = null;
    setReceiptPrintStatus(null);
    if (standalone) {
      clearPosUiDraft();
      closePaymentDialog({ reason: "sale-finished" });
      setPaymentError(null);
      try {
        await runPrepareNextOrderOverlay(async (report) => {
          await prepareNextPosOrderAfterSale({
            force: true,
            focusScan: false,
            keepPaymentOpen: true,
            pendingSale: completedSaleRef.current,
            onProgress: report,
          });
        });
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "Failed to start next order";
        setStatusMessage(message);
      }
      return;
    }
    closePaymentDialog({ reason: "sale-finished" });
    setPaymentError(null);
    clearLineEntry();
    setBusy(true);
    try {
      await loadCashierCart();
      setStatusMessage(
        completedSale?.order_num
          ? `Ready for next order — previous Cash Sales #${formatPosBrowseLabel(completedSale)}.`
          : "Ready for next order.",
      );
    } catch (e) {
      setStatusMessage(e instanceof ApiError ? e.message : "Failed to start next order");
    } finally {
      setBusy(false);
      window.requestAnimationFrame(() => searchInputRef.current?.focus({ preventScroll: true }));
    }
  }

  async function handlePosKraProductUpload() {
    if (!kraUploadPrompt?.productCodes?.length) return;
    setKraUploadBusy(true);
    setKraUploadError(null);
    try {
      await registerProductsOnKraDevice({
        productCodes: kraUploadPrompt.productCodes,
        moduleSettings: capabilities?.module_settings,
        capabilities,
      });
      const retry = kraCheckoutRetryRef.current;
      setKraUploadPrompt(null);
      kraCheckoutRetryRef.current = null;
      setPaymentError(null);
      notifySuccess("Products uploaded to KRA — completing sale…");
      if (retry?.body) {
        await handleCheckout(retry.body, retry.options ?? {});
      }
    } catch (e) {
      setKraUploadError(
        e instanceof ApiError
          ? e.message
          : "KRA upload failed. Try again or contact a supervisor.",
      );
    } finally {
      setKraUploadBusy(false);
    }
  }

  async function handleCheckout(body, options = {}) {
    setPaymentError(null);
    if (mixtureDraft.length > 0) {
      setPaymentError("Finish or cancel the mixture before completing the sale.");
      return null;
    }
    let activeCart = cartRef.current ?? cart;
    const summary = cartSummaryRef.current ?? cartSummary;
    if (!activeCart?.id) {
      setPaymentError("Cart is not ready — scan an item and try again.");
      return null;
    }
    const cartHasLocalWorkspaceId = !isServerPosCartId(activeCart.id);
    if (standalone) {
      const deviceId = getPosDeviceIdentifier();
      if (deviceId) {
        body = { ...body, pos_device_id: deviceId };
      }
    }
    if (requireTillFloat && !activeSession) {
      promptTillFloatSession(
        suspendedSession
          ? "Resume your suspended session before completing sales."
          : "Open a till session and declare your operating float before completing sales.",
      );
      return null;
    }

    const intendedPreviousOrderEdit = Boolean(previousOrderEditSessionRef.current);

    // New-order checkout must never revise a previous receipt — leftover
    // TemporaryCart held_order_num / superseded_sale_id (or a stale editSourceSale)
    // used to re-attach the old sale and overwrite it.
    if (!intendedPreviousOrderEdit) {
      if (
        activeCart.held_order_num ||
        activeCart.superseded_sale_id ||
        activeCart.previous_order_edit ||
        editSourceSale
      ) {
        const cleaned = stripLeakedPreviousOrderEditForNewSale(activeCart);
        activeCart = cleaned;
        cartRef.current = cleaned;
        setCart(cleaned);
        setEditSourceSale(null);
      }
    } else if (
      activeCart.held_order_num &&
      !activeCart.superseded_sale_id &&
      editSourceSale?.id
    ) {
      // Heal markers from the opened receipt if a line wipe dropped them mid-edit.
      activeCart = {
        ...activeCart,
        superseded_sale_id: Number(editSourceSale.id),
      };
      cartRef.current = activeCart;
      setCart(activeCart);
    }

    if (!intendedPreviousOrderEdit && standalone && isServerPosCartId(activeCart.id)) {
      try {
        const abandoned = await ensureServerCartAbandonedForNewSale(activeCart);
        if (abandoned) {
          activeCart = abandoned;
          cartRef.current = abandoned;
          setCart(abandoned);
        }
      } catch (e) {
        setPaymentError(
          e instanceof Error
            ? e.message
            : "Could not start this as a new order. Press New order (F8) and try again.",
        );
        return null;
      }
    }

    const isQueuedOfflineEdit = Boolean(activeCart.offline_client_sale_uuid);
    const isPreviousOrderCashEdit = Boolean(
      intendedPreviousOrderEdit &&
        activeCart.held_order_num &&
        activeCart.superseded_sale_id,
    );

    if (
      standalone &&
      activeCart.held_order_num &&
      offlineMode &&
      !activeCart.offline_client_sale_uuid &&
      !activeCart.superseded_sale_id &&
      !isServerPosCartId(activeCart.id)
    ) {
      setPaymentError(
        "Reconnect to load this previous order for editing, then you can finish offline.",
      );
      return null;
    }

    if (
      activeCart.held_order_num &&
      !activeCart.superseded_sale_id &&
      !activeCart.offline_client_sale_uuid &&
      (editSourceSale || activeCart.previous_order_edit)
    ) {
      setPaymentError(
        "Previous-order edit is missing its sale identity. Cancel and reopen the receipt to edit.",
      );
      return null;
    }

    if (isPreviousOrderCashEdit) {
      const billDelta = computePreviousOrderEditPaymentDelta(editSourceSale, activeCart, {
        cashRound: enablePosCashRounding,
      });
      const hasBillChange = Boolean(billDelta?.type) && Number(billDelta?.amount) > 0;
      if (!editedOrderHasLocalDraftChanges(activeCart) || !hasBillChange) {
        const msg = previousOrderUntouchedCheckoutMessage();
        setPaymentError(msg);
        flashPosShortcutMessage(msg, { error: false });
        closePaymentDialog({ reason: "guard" });
        setPaymentError(null);
        return null;
      }
      try {
        // F10 payment panel already collected the delta as tenders — convert to
        // payment_adjustments and skip the separate breakdown dialog.
        if (body?.__previous_order_edit_adjustment) {
          const delta = billDelta;
          if (delta.type && Number(delta.amount) > 0) {
            const adjustments = buildPaymentAdjustmentsFromCheckoutBody(body, delta);
            if (adjustments.length) {
              const next = withEditDraftDirty({
                ...activeCart,
                payment_adjustments: adjustments,
              });
              cartRef.current = next;
              setCart(next);
              void savePreviousOrderEditDraft(next).catch(() => {});
            }
          }
        } else {
          await ensurePreviousOrderPaymentAdjustment(activeCart);
        }
      } catch (e) {
        setPaymentError(
          e instanceof Error
            ? e.message
            : "Enter how the refund or top-up was paid before completing this edit.",
        );
        return null;
      }
    }

    const pendingPosSlot =
      standalone && !isPreviousOrderCashEdit
        ? await peekNextPosOfflineOrderSlot().catch(() => null)
        : null;

    // External POS / Backoffice Create order: full tender or credit (I) only.
    // Partial installments are backoffice Collect payment on existing orders.
    if (!isPreviousOrderCashEdit && !body?.__previous_order_edit_adjustment) {
      const liveDue = Number(summary?.amountDue ?? summary?.total ?? 0);
      const bodyDue = Number(body?.till_amount_due ?? body?.__checkout_total ?? 0);
      // Never trust a stale confirm total below the live cart (F10 blur-merge race).
      if (liveDue > 0.01 && bodyDue > 0.01 && liveDue - bodyDue > 0.01) {
        setPaymentError(
          "Cart total changed while payment was open. Cancel and press F10 again.",
        );
        return null;
      }
      const paymentErr = validatePosDirectCheckoutPayment({
        isCreditSale: Boolean(body?.is_credit_sale),
        payNow: Number(body?.pay_now ?? 0),
        amountTendered: Number(body?.amount_tendered ?? body?.__cash_tendered ?? 0),
        amountDue: Math.max(liveDue, bodyDue),
        customerNum: body?.customer_num,
      });
      if (paymentErr) {
        setPaymentError(paymentErr);
        return null;
      }
    }

    // Org S# may come from the reserved pool for offline; Cash Sales # is never
    // taken from that pool (assigned per cashier 1,2,3… at sale time).
    const checkoutCartFields = posCheckoutCartFields(activeCart, editSourceSale, {
      editOrderNo,
      pendingSlot: pendingPosSlot
        ? { ...pendingPosSlot, pos_order_num: null }
        : null,
    });
    const checkoutBranchId = isPreviousOrderCashEdit
      ? activeCart.branch_id ?? editSourceSale?.branch_id ?? orderBranchIdValue
      : orderBranchIdValue ?? activeCart.branch_id ?? user?.branch_id ?? null;

    // Local cash + outbox when:
    // - truly offline / slow (offlineMode), or
    // - this workspace continued locally after an outage (cart.offline), or
    // - revising a queued pending-sync sale (offline_client_sale_uuid), or
    // - internet is back but older tickets are still waiting to upload — keep
    //   selling on IndexedDB numbers and append to the same pending queue.
    // Mid-sale outage carts keep offline:true after reconnect (we do not rematerialize),
    // so cart.offline must take this path or F10 would hit TemporaryCart with id "active".
    const queueLocalUntilOutboxDrains =
      standalone && (pendingSync > 0 || failedSyncOrders.length > 0);
    const useLocalCheckoutPath =
      cartHasLocalWorkspaceId ||
      offlineMode ||
      Boolean(activeCart.offline) ||
      Boolean(activeCart.offline_client_sale_uuid) ||
      queueLocalUntilOutboxDrains;
    if (
      standalone &&
      useLocalCheckoutPath &&
      (!activeCart.held_order_num || isQueuedOfflineEdit || isPreviousOrderCashEdit)
    ) {
      const method = String(body?.payment_method_code ?? "").toUpperCase();
      const cashPay = Number(body?.pay_now ?? summary?.amountDue ?? 0);
      const offlineCashTendered = Number(body?.__cash_tendered ?? 0);
      const isOfflineCredit = Boolean(body?.is_credit_sale);
      setBusy(true);
    setPaymentError(null);
    setReceiptPrintStatus(null);
    try {
        const checkoutCart = cartRef.current ?? activeCart;
        const local = {
          id: isServerPosCartId(activeCart.id) ? activeCart.id : "active",
          lines: (checkoutCart.lines ?? []).map((l) => ({
            ...l,
            client_line_id: l.client_line_id ?? l.id,
          })),
          branch_id: checkoutBranchId,
          till_id: tillId ?? checkoutCart.till_id,
          float_session_id: floatSessionId ?? checkoutCart.float_session_id,
          customer_num: body?.customer_num ?? checkoutCart.customer_num,
          customer_name_override:
            body?.customer_name_override ?? checkoutCart.customer_name_override,
          customer_phone: body?.customer_phone ?? checkoutCart.customer_phone,
          ...(String(body?.customer_kra_pin ?? "").trim()
            ? { customer_kra_pin: String(body.customer_kra_pin).trim() }
            : {}),
          held_order_num: checkoutCart.held_order_num ?? null,
          offline_client_sale_uuid: checkoutCart.offline_client_sale_uuid ?? null,
          offline_edit_snapshot:
            checkoutCart.offline_edit_snapshot ?? editSourceSale ?? null,
          superseded_sale_id: checkoutCart.superseded_sale_id ?? null,
          order_discount: Number(checkoutCart.order_discount ?? 0) || 0,
          payment_method_code:
            body?.payment_method_code ??
            checkoutCart.payment_method_code ??
            editSourceSale?.payment_method_code ??
            null,
          is_credit_sale: isOfflineCredit,
          ...(Array.isArray(checkoutCart.payment_adjustments) && checkoutCart.payment_adjustments.length
            ? { payment_adjustments: checkoutCart.payment_adjustments }
            : {}),
          ...checkoutCartFields,
        };
        const { sale: offlineSale } = await completeOfflineCashSale({
          cart: local,
          user,
          organization,
          cashAmount: isOfflineCredit
            ? 0
            : cashPay > 0
              ? cashPay
              : summarizeLocalPosCart(local, {
                  cashRound: enablePosCashRounding,
                }).amountDue,
          paymentMethodCode: method || body?.payment_method_code || "CASH",
          paymentSplits: isOfflineCredit
            ? null
            : Array.isArray(body?.payment_splits)
              ? body.payment_splits
              : null,
          isCreditSale: isOfflineCredit,
          paymentReference: body?.payment_reference ?? null,
          paymentDate: body?.payment_date ?? null,
          workflowStatus: body?.status ?? null,
          floatSessionId,
          cashRound: enablePosCashRounding,
        });
        await assertOutboxSalePersisted(offlineSale.client_sale_uuid);
        const sale = annotateSaleWithReceiptTenders(
          offlineCashTendered > 0
            ? mergeSaleWithCheckoutPosTicket(
                offlineSale,
                activeCart,
                checkoutCartFields,
              )
            : mergeSaleWithCheckoutPosTicket(offlineSale, activeCart, checkoutCartFields),
          isPreviousOrderCashEdit ? null : body?.__receipt_tenders,
          isPreviousOrderCashEdit ? 0 : offlineCashTendered,
        );
        if (sale?.pos_order_num != null) {
          void seedLocalPosTicketSeqFromSale(sale, floatSessionId).catch(() => {});
        }
        markSaleForReprint(sale);
        if (isPreviousOrderCashEdit && standalone) {
          queueOutboxAfterSale(resolvePosBrowseNumber(sale));
          await printRevisedPreviousOrderAndFocusNewOrder(sale);
          return { ...sale, _previous_order_edit_finished: true };
        }
        detachWorkspaceAfterStandaloneCheckout(sale, activeCart);
        {
          const cashLabel = formatPosBrowseLabel(sale);
          setStatusMessage(
            cashLabel !== "—"
              ? `Cash Sales #${cashLabel} saved — printing receipt…`
              : "Sale saved — printing receipt…",
          );
        }
        markServerCartConsumed(activeCart.id);
        afterSaleCheckoutComplete(sale, options);
        queueOutboxAfterSale(resolvePosBrowseNumber(sale));
        return sale;
      } catch (e) {
        setPaymentError(e?.message ?? "Offline checkout failed.");
        return null;
      } finally {
        setBusy(false);
      }
    }

    // Online External POS: sell → print → save local → background sync.
    // New sales with KRA on stay server-first (eTIMS QR). Previous-order edits always
    // use the IndexedDB outbox path below (or the dedicated block after this) so a
    // reprinted receipt cannot outrun the upload.
    const kraFiscalizeOnCheckout = shouldSubmitKraOnCheckout(
      capabilities?.module_settings,
      capabilities,
      summary?.total ?? summary?.amountDue,
    );
    if (
      standalone &&
      !offlineMode &&
      !activeCart.offline &&
      !activeCart.offline_client_sale_uuid &&
      !cartHasLocalWorkspaceId &&
      (!kraFiscalizeOnCheckout || isPreviousOrderCashEdit) &&
      isLocalFirstCashCheckout(body) &&
      (!activeCart.held_order_num || isPreviousOrderCashEdit)
    ) {
      const cashPay = Number(body?.pay_now ?? summary?.amountDue ?? 0);
      const cashTendered = Number(body?.__cash_tendered ?? 0);
      const isLocalFirstCredit = Boolean(body?.is_credit_sale);
      setBusy(true);
      setPaymentError(null);
      setReceiptPrintStatus(null);
      try {
        const checkoutCart = cartRef.current ?? activeCart;
        const local = {
          id: isPreviousOrderCashEdit && isServerPosCartId(checkoutCart.id)
            ? checkoutCart.id
            : "active",
          lines: (checkoutCart.lines ?? []).map((l) => ({
            ...l,
            client_line_id: l.client_line_id ?? l.id,
          })),
          branch_id: checkoutBranchId,
          till_id: tillId ?? checkoutCart.till_id,
          float_session_id: floatSessionId ?? checkoutCart.float_session_id,
          customer_num: body?.customer_num ?? checkoutCart.customer_num,
          customer_name_override:
            body?.customer_name_override ?? checkoutCart.customer_name_override,
          customer_phone: body?.customer_phone ?? checkoutCart.customer_phone,
          ...(String(body?.customer_kra_pin ?? "").trim()
            ? { customer_kra_pin: String(body.customer_kra_pin).trim() }
            : {}),
          held_order_num: checkoutCart.held_order_num ?? null,
          superseded_sale_id: checkoutCart.superseded_sale_id ?? null,
          offline_edit_snapshot:
            checkoutCart.offline_edit_snapshot ?? editSourceSale ?? null,
          order_discount: Number(checkoutCart.order_discount ?? 0) || 0,
          payment_method_code:
            body?.payment_method_code ??
            checkoutCart.payment_method_code ??
            editSourceSale?.payment_method_code ??
            null,
            ...(Array.isArray(checkoutCart.payment_adjustments) && checkoutCart.payment_adjustments.length
              ? { payment_adjustments: checkoutCart.payment_adjustments }
              : {}),
            ...checkoutCartFields,
          };
          const { sale: localSale } = await completeOfflineCashSale({
            cart: local,
            user,
            organization,
            cashAmount: isLocalFirstCredit
              ? 0
              : cashPay > 0
                ? cashPay
                : summarizeLocalPosCart(local, {
                    cashRound: enablePosCashRounding,
                  }).amountDue,
            paymentMethodCode: body?.payment_method_code || "CASH",
            paymentSplits: isLocalFirstCredit
              ? null
              : Array.isArray(body?.payment_splits)
                ? body.payment_splits
                : null,
            isCreditSale: isLocalFirstCredit,
            paymentReference: body?.payment_reference ?? null,
            paymentDate: body?.payment_date ?? null,
            workflowStatus: body?.status ?? null,
            floatSessionId,
            cashRound: enablePosCashRounding,
          });
          await assertOutboxSalePersisted(localSale.client_sale_uuid);
          const sale = annotateSaleWithReceiptTenders(
            mergeSaleWithCheckoutPosTicket(localSale, activeCart, checkoutCartFields),
            isPreviousOrderCashEdit ? null : body?.__receipt_tenders,
            isPreviousOrderCashEdit ? 0 : cashTendered,
          );
          // New sales: release online cart line reservations. Previous-order edits keep
          // the edit cart so sync can PUT lines + checkout under the same order #.
          if (!isPreviousOrderCashEdit && isServerPosCartId(activeCart.id)) {
            markServerCartConsumed(activeCart.id);
            void apiRequest(`/sales/carts/${activeCart.id}/lines`, {
              method: "DELETE",
              loading: false,
              reportIssues: false,
            }).catch(() => {});
          }
          markSaleForReprint(sale);
          if (isPreviousOrderCashEdit && standalone) {
            queueOutboxAfterSale(resolvePosBrowseNumber(sale));
            await printRevisedPreviousOrderAndFocusNewOrder(sale);
            return { ...sale, _previous_order_edit_finished: true };
          }
          detachWorkspaceAfterStandaloneCheckout(sale, activeCart);
          void clearPreviousOrderEditDraft().catch(() => {});
          afterSaleCheckoutComplete(sale, options);
          queueOutboxAfterSale(resolvePosBrowseNumber(sale));
          return sale;
        } catch (e) {
          // Previous-order edits must not fall through to TemporaryCart checkout —
          // that path can print the local draft without writing IndexedDB, so reopen
          // still shows the pre-edit receipt.
          if (isPreviousOrderCashEdit) {
            console.warn("Previous-order local outbox write failed", e);
            setPaymentError(
              e instanceof Error
                ? e.message
                : "Could not save this order edit for sync. Try again.",
            );
            return null;
          }
          // External POS: never print without a local outbox row — the cashier must
          // always find the sale under Pending sync even when upload is delayed.
          if (standalone) {
            setPaymentError(
              e instanceof Error
                ? e.message
                : "Could not save this sale locally for sync. Try checkout again.",
            );
            return null;
          }
          // Backoffice may still fall through to online checkout if local-first fails.
          console.warn("Local-first cash checkout failed; using online checkout", e);
        } finally {
          setBusy(false);
        }
    }

    // Standalone previous-order finish must use IndexedDB outbox (never TemporaryCart).
    if (isPreviousOrderCashEdit && standalone) {
      setBusy(true);
      setPaymentError(null);
      setReceiptPrintStatus(null);
      try {
        const checkoutCart = cartRef.current ?? activeCart;
        const cashPay = Number(body?.pay_now ?? summary?.amountDue ?? 0);
        const isLocalFirstCredit = Boolean(body?.is_credit_sale);
        const local = {
          id: isServerPosCartId(checkoutCart.id) ? checkoutCart.id : "active",
          lines: (checkoutCart.lines ?? []).map((l) => ({
            ...l,
            client_line_id: l.client_line_id ?? l.id,
          })),
          branch_id: checkoutBranchId,
          till_id: tillId ?? checkoutCart.till_id,
          float_session_id: floatSessionId ?? checkoutCart.float_session_id,
          customer_num: body?.customer_num ?? checkoutCart.customer_num,
          customer_name_override:
            body?.customer_name_override ?? checkoutCart.customer_name_override,
          customer_phone: body?.customer_phone ?? checkoutCart.customer_phone,
          ...(String(body?.customer_kra_pin ?? "").trim()
            ? { customer_kra_pin: String(body.customer_kra_pin).trim() }
            : {}),
          held_order_num: checkoutCart.held_order_num ?? null,
          superseded_sale_id: checkoutCart.superseded_sale_id ?? null,
          offline_edit_snapshot:
            checkoutCart.offline_edit_snapshot ?? editSourceSale ?? null,
          order_discount: Number(checkoutCart.order_discount ?? 0) || 0,
          payment_method_code:
            body?.payment_method_code ??
            checkoutCart.payment_method_code ??
            editSourceSale?.payment_method_code ??
            null,
          ...(Array.isArray(checkoutCart.payment_adjustments) &&
          checkoutCart.payment_adjustments.length
            ? { payment_adjustments: checkoutCart.payment_adjustments }
            : {}),
          ...checkoutCartFields,
        };
        const { sale: localSale } = await completeOfflineCashSale({
          cart: local,
          user,
          organization,
          cashAmount: isLocalFirstCredit
            ? 0
            : cashPay > 0
              ? cashPay
              : summarizeLocalPosCart(local, {
                  cashRound: enablePosCashRounding,
                }).amountDue,
          paymentMethodCode: body?.payment_method_code || "CASH",
          paymentSplits: isLocalFirstCredit
            ? null
            : Array.isArray(body?.payment_splits)
              ? body.payment_splits
              : null,
          isCreditSale: isLocalFirstCredit,
          paymentReference: body?.payment_reference ?? null,
          paymentDate: body?.payment_date ?? null,
          workflowStatus: body?.status ?? null,
          floatSessionId,
          cashRound: enablePosCashRounding,
        });
        const sale = annotateSaleWithReceiptTenders(
          mergeSaleWithCheckoutPosTicket(localSale, activeCart, checkoutCartFields),
          null,
          0,
        );
        markSaleForReprint(sale);
        if (!(standalone && !options.skipAutoNextOrder)) {
          setCart(null);
        }
        setSelectedLineId(null);
        clearPosUiDraft();
        clearLineEntry();
        void clearPreviousOrderEditDraft().catch(() => {});
        queueOutboxAfterSale(resolvePosBrowseNumber(sale));
        await printRevisedPreviousOrderAndFocusNewOrder(sale);
        return { ...sale, _previous_order_edit_finished: true };
      } catch (e) {
        setPaymentError(
          e instanceof Error
            ? e.message
            : "Could not save this order edit for sync. Try again.",
        );
        return null;
      } finally {
        setBusy(false);
      }
    }

    setBusy(true);
    setPaymentError(null);
    setReceiptPrintStatus(null);
    try {
      // Previous-order edits stay local until pay — flush once here (one PUT), then checkout.
      if (
        isPreviousOrderEditSession(activeCart) &&
        !activeCart.offline &&
        !activeCart.offline_client_sale_uuid &&
        editedOrderHasLocalDraftChanges(activeCart)
      ) {
        const flushed = await flushEditedOrderDraftToServer();
        if (!flushed?.id) {
          setPaymentError("Could not save order changes before checkout. Try again.");
          return null;
        }
      }

      const liveCart = cartRef.current ?? activeCart;

      // KRA checkout needs a real TemporaryCart id — local held restores and other
      // IndexedDB workspaces use id "active", which 404s as "Cart not found."
      let checkoutCart = liveCart;
      if (
        !isPreviousOrderCashEdit &&
        kraFiscalizeOnCheckout &&
        !isServerPosCartId(checkoutCart.id) &&
        (checkoutCart.lines?.length ?? 0) > 0
      ) {
        const materialized = await materializeOfflineCartOnServer(checkoutCart);
        if (!isServerPosCartId(materialized?.id)) {
          setPaymentError(
            "Could not sync this sale to the server for KRA checkout. Check your connection and try again.",
          );
          return null;
        }
        checkoutCart = materialized;
        cartRef.current = materialized;
        setCart(materialized);
      }

      // Cash Sales #: local counter is source of truth — claim on-device, then send
      // the same # to the server (online KRA path included). Previous-order edits
      // keep the receipt ticket they were opened with.
      let onlinePosFields = checkoutCartFields;
      if (!isPreviousOrderCashEdit) {
        const claimed = await claimNextLocalPosTicketForSale({
          cart: {
            ...checkoutCart,
            ...checkoutCartFields,
            next_pos_order_num:
              checkoutCartFields.next_pos_order_num ??
              checkoutCart?.next_pos_order_num ??
              liveCart?.next_pos_order_num ??
              (String(editOrderNo ?? "").trim()
                ? Number(String(editOrderNo).trim())
                : null),
          },
          floatSessionId,
          displayOrderNo: editOrderNo,
        });
        onlinePosFields = {
          ...checkoutCartFields,
          pos_order_num: claimed.pos_order_num,
          pos_order_date: claimed.pos_order_date ?? checkoutCartFields.pos_order_date,
        };
      }
      const submitKra =
        options.forceSubmitKra != null
          ? Boolean(options.forceSubmitKra)
          : shouldSubmitKraOnCheckout(
              capabilities?.module_settings,
              capabilities,
              summary?.total,
              "pos",
            );
      if (isPreviousOrderCashEdit && checkoutCart?.held_order_num) {
        if (body.customer_num) {
          rememberPosOrderCustomer(checkoutCart.held_order_num, {
            name: body.customer_name_override,
            customerNum: body.customer_num,
          });
        } else if (body.customer_name_override) {
          rememberPosOrderCustomerName(checkoutCart.held_order_num, body.customer_name_override);
        }
      }

      const {
        __force_submit_kra: _ignoredForceKra,
        __cash_tendered: cashTendered,
        __receipt_tenders: receiptTenders,
        __previous_order_edit_adjustment: _editAdjFlag,
        __checkout_total: _checkoutTotalFromPanel,
        ...checkoutInput
      } = body ?? {};
      // Do not send submit_kra:false — stale POS capabilities were skipping server-side
      // "Use KRA device for sales". Omit the field and let the API apply org finance policy;
      // only send true so the KRA wait UI still matches an expected fiscalized checkout.
      let checkoutBody = await attachDiscountApprovalReasonToCheckoutBody({
        ...checkoutInput,
        branch_id: checkoutBranchId,
        sales_workspace: salesWorkspace,
        ...(submitKra ? { submit_kra: true } : {}),
        ...(isPreviousOrderCashEdit && checkoutCart?.held_order_num
          ? { order_num: checkoutCart.held_order_num }
          : {}),
        ...(floatSessionId ? { float_session_id: floatSessionId } : {}),
        ...(onlinePosFields.pos_order_num != null
          ? { pos_order_num: onlinePosFields.pos_order_num }
          : {}),
        ...(onlinePosFields.pos_order_date && onlinePosFields.pos_order_num != null
          ? { pos_order_date: onlinePosFields.pos_order_date }
          : {}),
      });
      if (
        isPreviousOrderCashEdit &&
        kraFiscalizeOnPosCheckout &&
        body?.__previous_order_edit_adjustment
      ) {
        const delta = computePreviousOrderEditPaymentDelta(editSourceSale, checkoutCart, {
          cashRound: enablePosCashRounding,
        });
        checkoutBody = {
          ...checkoutBody,
          pay_now: 0,
          payment_adjustments: buildPaymentAdjustmentsFromCheckoutBody(checkoutBody, delta),
        };
      } else if (
        Array.isArray(checkoutCart?.payment_adjustments) &&
        checkoutCart.payment_adjustments.length
      ) {
        checkoutBody = {
          ...checkoutBody,
          payment_adjustments: checkoutCart.payment_adjustments,
        };
      }
      if (!checkoutBody) {
        setPaymentError("Enter a discount reason to save this order for manager approval.");
        return null;
      }
      const checkoutRequest = () =>
        checkoutApiRequest(`/sales/carts/${checkoutCart.id}/checkout`, checkoutBody);
      // Always use the blocking wait for online checkout. Server fiscalizes when
      // "Use KRA device for sales" is on even if this till's cached capabilities
      // still think KRA is off (previously that raced a short timeout and failed).
      // Client aborts at ~35s so a stuck KRA path cannot freeze POS indefinitely.
      let sale = await runBlockingTask(checkoutRequest, {
        message: submitKra ? "Fiscalizing receipt with KRA…" : "Completing sale…",
        detail: submitKra
          ? "Submitting this receipt to KRA. Please wait — do not close this screen."
          : "Please wait.",
        settleMs: 0,
      });
      sale = mergeSaleWithCheckoutPosTicket(sale, checkoutCart, onlinePosFields);
      if (sale?.pos_order_num != null) {
        void purgeReservedPosTicketsUpTo(sale.pos_order_num, sale.pos_order_date).catch(() => {});
        // Keep local Cash Sales counter aligned with server after online sale.
        void seedLocalPosTicketSeqFromSale(sale, floatSessionId).catch(() => {});
      }
      // Annotate with cashier-entered tenders + change so the receipt is correct
      // even when aligned payment_splits stored net (post-change) cash on the sale.
      // Keep payment_adjustments on the sale so top-up/return change resolves exactly.
      sale = annotateSaleWithReceiptTenders(
        checkoutBody.payment_adjustments?.length
          ? { ...sale, payment_adjustments: checkoutBody.payment_adjustments }
          : sale,
        receiptTenders,
        cashTendered,
      );

      // KRA soft-fail: sale is saved; print without fiscal QR and warn the cashier.
      const kraRow = sale?.kra_response ?? sale?.kraResponse;
      const kraStatus = String(kraRow?.status ?? "").toLowerCase();
      const kraSoftFailed =
        Boolean(sale?.kra_skipped) ||
        Boolean(sale?.kra_warning) ||
        kraStatus === "failed" ||
        kraStatus === "skipped";
      if (kraSoftFailed) {
        sale = { ...sale, _skip_kra_qr: true };
        const kraMsg =
          sale.kra_error_detail ||
          sale.kra_warning ||
          (kraStatus === "skipped"
            ? "Sale created without KRA (skipped)."
            : "Sale created without KRA — confirm Centrix KRA Agent is online and Comstore is running.");
        setStatusMessage(kraMsg);
        notifyError(kraMsg);
      }

      if (sale?.fulfillment_meta?.same_day_customer_append) {
        const label = formatPosBrowseLabel(sale);
        setStatusMessage(`Items added to Cash Sales #${label}.`);
        if (standalone) {
          notifySuccess(`Items added to existing Cash Sales #${label} for this customer.`);
        }
      }
      // Kick print before cart-clear state churn so HTML build starts immediately.
      markServerCartConsumed(checkoutCart?.id);
      if (isPreviousOrderCashEdit && standalone) {
        // Unreachable when the IndexedDB finish path above succeeds; keep as a
        // safety net so TemporaryCart checkout never prints without an outbox row.
        const live = cartRef.current;
        if (live && !editedOrderHasLocalDraftChanges(live)) {
          const dirty = withEditDraftDirty(live);
          cartRef.current = dirty;
          setCart(dirty);
        }
        markSaleForReprint(sale);
        setSelectedLineId(null);
        clearPosUiDraft();
        clearLineEntry();
        void clearPreviousOrderEditDraft().catch(() => {});
        setEditSourceSale(null);
        await printRevisedPreviousOrderAndFocusNewOrder(sale);
        return { ...sale, _previous_order_edit_finished: true };
      }
      afterSaleCheckoutComplete(sale, options);
      markSaleForReprint(sale);
      detachWorkspaceAfterStandaloneCheckout(sale, checkoutCart);
      setSelectedLineId(null);
      clearPosUiDraft();
      clearLineEntry();
      void clearPreviousOrderEditDraft().catch(() => {});
      if (!kraSoftFailed) {
        const cashLabel = formatPosBrowseLabel(sale);
        setStatusMessage(
          cashLabel !== "—"
            ? `Cash Sales #${cashLabel} completed.`
            : "Order completed.",
        );
      }
      if (liveCart?.held_order_num) {
        setEditSourceSale(null);
      }
      return sale;
    } catch (e) {
      if (
        !options._cartRetry &&
        isMissingTemporaryCartError(e) &&
        !isPreviousOrderCashEdit &&
        (cartRef.current ?? activeCart)?.lines?.length > 0
      ) {
        try {
          const materialized = await materializeOfflineCartOnServer(
            cartRef.current ?? activeCart,
          );
          if (isServerPosCartId(materialized?.id)) {
            cartRef.current = materialized;
            setCart(materialized);
            return handleCheckout(body, { ...options, _cartRetry: true });
          }
        } catch {
          /* fall through to user-facing error */
        }
      }
      // Sticky TemporaryCart was wiped mid-payment (background sync) while UI still
      // has lines — rematerialize once so walk-in Continue does not show "Cart is empty."
      if (
        !options._cartRetry &&
        !isPreviousOrderCashEdit &&
        /cart is empty/i.test(String(e?.message ?? "")) &&
        (cartRef.current ?? activeCart)?.lines?.length > 0
      ) {
        try {
          const live = cartRef.current ?? activeCart;
          if (isServerPosCartId(live?.id)) {
            await apiRequest(`/sales/carts/${live.id}/lines`, {
              method: "PUT",
              body: {
                lines: (live.lines ?? []).map((line) => ({
                  product_code: line.product_code,
                  qty: line.qty,
                  unit_price: line.unit_price,
                  discount: line.discount ?? 0,
                  on_wholesale_retail: line.on_wholesale_retail,
                  uom_id: line.uom_id,
                })),
                order_discount: Number(live.order_discount ?? 0) || 0,
              },
              loading: false,
              reportIssues: false,
            });
            return handleCheckout(body, { ...options, _cartRetry: true });
          }
          const materialized = await materializeOfflineCartOnServer(live);
          if (isServerPosCartId(materialized?.id)) {
            cartRef.current = materialized;
            setCart(materialized);
            return handleCheckout(body, { ...options, _cartRetry: true });
          }
        } catch {
          /* fall through */
        }
      }
      const rawMessage = String(e?.message ?? "");
      const timedOutCheckout =
        isAbortError(e) ||
        /took too long|aborted|signal is aborted|The user aborted/i.test(rawMessage);
      // Proxy/client timeouts during KRA wait often surface as generic "internet" ApiErrors.
      const looksLikeConnectivityNoise =
        (e instanceof ApiError && e.body?.code === "network_unavailable") ||
        /please check your internet connection|network_unavailable|failed to fetch/i.test(
          rawMessage,
        );
      const kraComstoreTimeoutMsg =
        "Centrix KRA Agent / Comstore did not respond in time. Start Comstore where CentrixKraAgent runs if it is stopped. If the sale saved, reopen it from Cash Sales.";
      const message =
        submitKra && (timedOutCheckout || looksLikeConnectivityNoise)
          ? kraComstoreTimeoutMsg
          : e instanceof ApiError
            ? e.message
            : e instanceof TypeError && /fetch/i.test(rawMessage)
              ? "Cannot reach the server. Check your connection and that the API is running."
              : timedOutCheckout
                ? rawMessage || "Checkout took too long. Try again."
                : rawMessage || "Checkout failed";
      setPaymentError(message);
      if (standalone) {
        notifyError(message);
      }
      if (
        isKraProductNotRegisteredError(message) &&
        isKraDeviceConfigured(capabilities?.module_settings, capabilities)
      ) {
        const liveCart = cartRef.current ?? activeCart;
        const productCodes = productCodesFromCartLines(liveCart);
        if (productCodes.length) {
          kraCheckoutRetryRef.current = { body, options };
          const productLabels = [
            ...new Set(
              (liveCart?.lines ?? [])
                .filter((line) => line?.product_code)
                .map((line) => {
                  const code = String(line.product_code);
                  const name = String(line.product_name ?? "").trim();
                  return name ? `${code} — ${name}` : code;
                }),
            ),
          ];
          setKraUploadPrompt({ productCodes, productLabels });
          setKraUploadError(null);
        }
      }
      if (
        requireTillFloat &&
        /operating float|till session/i.test(message)
      ) {
        setFloatModalOpen(true);
        loadPosTillMeta();
      }
      return null;
    } finally {
      setBusy(false);
    }
  }

  /**
   * Write the current previous-order edit into the local outbox (awaited).
   * Does not wait for network upload — callers flush in the background.
   * @param {{ force?: boolean }} [options] force — queue even when leaving (F8 / browse)
   *   has set skipEditAutosaveRef (normal autosave stays skipped).
   * @returns {Promise<number|null>} held order num when queued
   */
  async function queuePreviousOrderEditOutboxNow({ force = false, cart: cartOverride = null } = {}) {
    if (!standalone) return null;
    if (!force && skipEditAutosaveRef.current) return null;
    let cartNow = cartOverride ?? cartRef.current;
    if (cartOverride) {
      cartRef.current = cartOverride;
    }
    if (!cartNow?.held_order_num) return null;
    if (isFreshWorkspacePlaceholder(cartNow)) return null;

    // Heal superseded_sale_id from the opened receipt before queuing — otherwise
    // sync can mint a new order_num instead of superseding.
    if (!cartNow.superseded_sale_id && editSourceSale?.id) {
      cartNow = {
        ...cartNow,
        superseded_sale_id: Number(editSourceSale.id),
        held_order_num:
          cartNow.held_order_num ?? editSourceSale.order_num ?? null,
      };
      cartRef.current = cartNow;
      setCart(cartNow);
    }

    const queuedOfflineUuid =
      cartNow.offline_client_sale_uuid != null &&
      String(cartNow.offline_client_sale_uuid).trim()
        ? String(cartNow.offline_client_sale_uuid).trim()
        : null;

    // Mid-sale offline draft (not a reopened pending sale) — nothing to upsert here.
    if (cartNow.offline && !queuedOfflineUuid && !cartNow.superseded_sale_id) {
      return null;
    }
    if (!queuedOfflineUuid && !cartNow.superseded_sale_id) return null;
    if (!editedOrderHasLocalDraftChanges(cartNow) && !queuedOfflineUuid) return null;
    if (!editedOrderHasLocalDraftChanges(cartNow) && queuedOfflineUuid && !force) {
      return null;
    }

    const lines = (cartNow.lines ?? []).filter(
      (l) => Number(l.quantity ?? 0) > 0 && l.product_code,
    );
    const allowEmptyRevision =
      Boolean(cartNow._editDraftDirty) && (cartNow.lines?.length ?? 0) === 0;
    if (!lines.length && !allowEmptyRevision) return null;

    let cartForSync = cartNow;
    if (cartNow.superseded_sale_id) {
      // Background queue — never interrupt qty/swap with the payment breakdown dialog.
      cartForSync = await ensurePreviousOrderPaymentAdjustment(cartNow, {
        provisional: true,
      });
    }

    const local = {
      ...cartForSync,
      id: isServerPosCartId(cartForSync.id) ? cartForSync.id : cartForSync.id,
      lines: (cartForSync.lines ?? [])
        .filter((l) => Number(l.quantity ?? 0) > 0 && l.product_code)
        .map((l) => ({
          ...l,
          client_line_id: l.client_line_id ?? l.id,
        })),
      branch_id: cartForSync.branch_id ?? user?.branch_id,
      till_id: cartForSync.till_id ?? tillId,
      float_session_id: floatSessionId ?? cartForSync.float_session_id,
      order_discount: Number(cartForSync.order_discount ?? 0) || 0,
      offline_client_sale_uuid: queuedOfflineUuid,
      offline_edit_snapshot:
        cartForSync.offline_edit_snapshot ?? editSourceSale ?? null,
      customer_num:
        cartForSync.customer_num ??
        editSourceSale?.customer_num ??
        editSourceSale?.customer?.customer_num ??
        null,
      customer_name_override:
        String(
          cartForSync.customer_name_override ??
            editSourceSale?.customer_name_override ??
            editSourceSale?.customer?.customer_name ??
            "",
        ).trim() || null,
      customer_phone:
        String(
          cartForSync.customer_phone ??
            editSourceSale?.customer_phone ??
            editSourceSale?.customer?.phone_number ??
            "",
        ).trim() || null,
      payment_method_code:
        cartForSync.payment_method_code ??
        editSourceSale?.payment_method_code ??
        null,
      is_credit_sale: Boolean(
        cartForSync.is_credit_sale ??
          editSourceSale?.is_credit_sale ??
          String(
            cartForSync.payment_method_code ??
              editSourceSale?.payment_method_code ??
              "",
          )
            .trim()
            .toUpperCase() === "CREDIT",
      ),
    };

    if (queuedOfflineUuid) {
      // Reopened pending-sync sale: mirror lines and flip editing → pending.
      await finalizeQueuedOfflineSaleEdit(local);
      void refreshOfflineCounts();
      return cartNow.held_order_num;
    }

    await upsertPreviousOrderEditOutbox({
      cart: local,
      user,
      organization,
      floatSessionId,
      // Credit unpaid/partial: preserve prior amount_paid (often 0). Never pass the
      // full revised bill as cashAmount — that coerced unpaid edits to paid.
      cashAmount: (() => {
        const revisedDue = summarizeLocalPosCart(local, {
          cashRound: enablePosCashRounding,
        }).amountDue;
        const creditEdit = Boolean(
          local.is_credit_sale ||
            editSourceSale?.is_credit_sale ||
            String(
              local.payment_method_code ?? editSourceSale?.payment_method_code ?? "",
            )
              .trim()
              .toUpperCase() === "CREDIT",
        );
        if (!creditEdit) return revisedDue;
        const priorPaid = Number(
          editSourceSale?.amount_paid ?? local.amount_paid ?? 0,
        );
        return Math.max(0, Math.min(priorPaid, revisedDue));
      })(),
      cashRound: enablePosCashRounding,
    });
    {
      const live = cartRef.current;
      if (live && isServerPosCartId(live.id)) {
        const detached = detachPreviousOrderEditCartId(live);
        cartRef.current = detached;
        setCart(detached);
        void savePreviousOrderEditDraft(detached).catch(() => {});
      }
    }
    void refreshOfflineCounts();
    return cartNow.held_order_num;
  }

  /**
   * Background outbox flush + optional cart refresh if still on the same edit.
   */
  function flushPreviousOrderEditOutboxInBackground(queuedHeldOrderNum, workspaceGeneration) {
    if (queuedHeldOrderNum == null) return;
    void (async () => {
      try {
        const { results } = await flushOutboxAfterSale();
        for (const row of results ?? []) {
          if (skipEditAutosaveRef.current) break;
          if (
            workspaceGeneration != null &&
            freshWorkspaceGenerationRef.current !== workspaceGeneration
          ) {
            break;
          }
          if (
            row?.ok &&
            row.sync_kind === "previous_order_edit" &&
            row.sale?.id &&
            (Number(row.order_num) === Number(queuedHeldOrderNum) ||
              Number(row.printed_order_num) === Number(queuedHeldOrderNum) ||
              Number(row.sale?.order_num) === Number(queuedHeldOrderNum))
          ) {
            rememberCompletedPosOrder(row.sale);
            await refreshPreviousOrderEditCartAfterSync(row.sale, { workspaceGeneration });
          }
        }
        if ((results ?? []).some((row) => row?.ok && row?.sale?.id)) {
          void loadCompletedPosOrders();
        }
        const afterCart = cartRef.current;
        if (
          skipEditAutosaveRef.current ||
          (workspaceGeneration != null &&
            freshWorkspaceGenerationRef.current !== workspaceGeneration) ||
          isFreshWorkspacePlaceholder(afterCart)
        ) {
          return;
        }
        if (
          afterCart?.held_order_num != null &&
          Number(afterCart.held_order_num) === Number(queuedHeldOrderNum) &&
          !editedOrderHasLocalDraftChanges(afterCart)
        ) {
          const syncedMsg = previousOrderEditModeMessages(
            formatPosBrowseLabel(afterCart),
            {
            kraFiscalize: shouldSubmitKraOnCheckout(
              capabilities?.module_settings,
              capabilities,
              summarizeLocalPosCart(afterCart)?.total ??
                summarizeLocalPosCart(afterCart)?.amountDue,
            ),
            },
          ).synced;
          if (syncedMsg) {
            posSnackbar(syncedMsg);
          }
        }
      } catch (e) {
        console.warn("Previous-order edit background sync failed", e);
      }
    })();
  }

  /**
   * Previous-order edits: debounce local outbox upsert (~30s after last change), then
   * flush in the background. Never blocks the till on network/KRA upload.
   */
  function scheduleEditedOrderAutosave({ immediate = false } = {}) {
    if (!standalone) return;
    if (skipEditAutosaveRef.current) return;
    const activeCart = cartRef.current;
    if (!activeCart?.held_order_num || !activeCart?.superseded_sale_id) return;
    if (activeCart.offline || activeCart.offline_client_sale_uuid) return;

    if (!editedOrderHasLocalDraftChanges(activeCart)) return;
    const hasPositiveLines = (activeCart.lines ?? []).some(
      (l) => Number(l.quantity ?? 0) > 0 && l.product_code,
    );
    const allowEmptyRevision =
      Boolean(activeCart._editDraftDirty) && (activeCart.lines?.length ?? 0) === 0;
    if (!hasPositiveLines && !allowEmptyRevision) return;

    if (editAutosaveTimerRef.current) {
      window.clearTimeout(editAutosaveTimerRef.current);
      editAutosaveTimerRef.current = null;
    }

    if (editAutosaveInFlightRef.current) {
      editAutosaveRerunRef.current = { immediate };
      return;
    }

    const delayMs = immediate ? 0 : PREVIOUS_ORDER_EDIT_SYNC_DEBOUNCE_MS;
    const runEditedOrderAutosave = () => {
      void (async () => {
        const workspaceGeneration = freshWorkspaceGenerationRef.current;
        if (skipEditAutosaveRef.current) return;

        editAutosaveInFlightRef.current = true;
        setEditAutosaveBusy(true);
        let queuedHeldOrderNum = null;
        try {
          queuedHeldOrderNum = await queuePreviousOrderEditOutboxNow();
          if (queuedHeldOrderNum != null) {
            const cartLabel = formatPosBrowseLabel(
              cartRef.current ?? { held_order_num: queuedHeldOrderNum },
            );
            setStatusMessage(
              `Cash Sales #${cartLabel} queued — syncing in background (Alt+P to reprint)`,
            );
          }
        } catch (e) {
          if (!(e instanceof Error && /cancel/i.test(e.message))) {
            console.warn("Previous-order edit autosave failed", e);
            setStatusMessage(
              e?.message
                ? `Could not queue order sync: ${e.message}`
                : "Could not queue order sync.",
            );
          }
        } finally {
          editAutosaveInFlightRef.current = false;
          setEditAutosaveBusy(false);
          const rerun = editAutosaveRerunRef.current;
          editAutosaveRerunRef.current = null;
          if (rerun && !skipEditAutosaveRef.current) {
            scheduleEditedOrderAutosave(rerun);
          }
        }

        flushPreviousOrderEditOutboxInBackground(queuedHeldOrderNum, workspaceGeneration);
      })();
    };

    if (delayMs <= 0) {
      runEditedOrderAutosave();
      return;
    }

    editAutosaveTimerRef.current = window.setTimeout(() => {
      editAutosaveTimerRef.current = null;
      runEditedOrderAutosave();
    }, delayMs);
  }

  /**
   * After previous-order payment methods are chosen: reprint the revised receipt,
   * then clear to a blank new order and focus scan. Sync continues in the background.
   * Callers must already have written the IndexedDB outbox (completeOfflineCashSale /
   * queuePreviousOrderEditOutboxNow) before invoking this — print alone does not persist.
   */
  async function printRevisedPreviousOrderAndFocusNewOrder(saleLike = null) {
    // Capture edit identity up front — queue/detach/sync must not prevent the clear.
    const editCartSnapshot = cartRef.current;
    const wasPreviousOrderEdit = Boolean(
      editCartSnapshot?.held_order_num &&
        (editCartSnapshot?.superseded_sale_id || editCartSnapshot?.offline_client_sale_uuid),
    );
    const finishGeneration = wasPreviousOrderEdit
      ? ++freshWorkspaceGenerationRef.current
      : freshWorkspaceGenerationRef.current;
    if (wasPreviousOrderEdit) {
      skipEditAutosaveRef.current = true;
    }

    // Last-resort: if the workspace is still a dirty previous-order edit, persist
    // before printing/clearing so reopen cannot show the pre-edit receipt.
    if (
      standalone &&
      wasPreviousOrderEdit &&
      editedOrderHasLocalDraftChanges(editCartSnapshot)
    ) {
      try {
        // Allow the forced outbox write even though skipEditAutosaveRef is latched.
        const queuedHeldOrderNum = await queuePreviousOrderEditOutboxNow({ force: true });
        if (queuedHeldOrderNum == null) {
          skipEditAutosaveRef.current = false;
          notifyError(
            "Could not save this order edit for sync. Receipt was not printed.",
          );
          return;
        }
        flushPreviousOrderEditOutboxInBackground(queuedHeldOrderNum, finishGeneration);
      } catch (e) {
        skipEditAutosaveRef.current = false;
        notifyError(
          e instanceof Error
            ? e.message
            : "Could not save this order edit for sync. Receipt was not printed.",
        );
        return;
      }
    }

    const editSnapshot =
      editCartSnapshot?.held_order_num &&
      (editCartSnapshot?.superseded_sale_id || editCartSnapshot?.offline_client_sale_uuid)
        ? buildPreviousOrderEditPrintSale(editCartSnapshot, {
            user,
            organization,
            sourceSale: editSourceSale,
            productByCode: productByCodeRef.current,
          })
        : cartRef.current?.held_order_num &&
            (cartRef.current?.superseded_sale_id || cartRef.current?.offline_client_sale_uuid)
          ? buildPreviousOrderEditPrintSale(cartRef.current, {
              user,
              organization,
              sourceSale: editSourceSale,
              productByCode: productByCodeRef.current,
            })
          : null;
    const sale = editSnapshot ?? saleLike;
    if (standalone && sale?.client_sale_uuid) {
      try {
        await assertOutboxSalePersisted(sale.client_sale_uuid);
      } catch (e) {
        skipEditAutosaveRef.current = false;
        notifyError(
          e instanceof Error
            ? e.message
            : "Could not verify this order was saved locally. Receipt was not printed.",
        );
        return;
      }
    }
    const cashSalesLabel = formatCashSalesNumber(sale);
    const orderLabel = cashSalesLabel !== "—" ? cashSalesLabel : "";

    setReceiptPrintStatus("pending");
    const loadingToastId = toast.loading(
      orderLabel ? `Printing receipt ${orderLabel}…` : "Printing revised receipt…",
    );
    try {
      if (sale?.id || sale?.order_num || sale?.items?.length) {
        const skipKraQr =
          Boolean(sale?._skip_kra_qr) ||
          Boolean(sale?.kra_skipped) ||
          kraEditBackgroundFiscalize;
        const result = await printSaleOrder(
          sale?._skip_kra_qr || kraEditBackgroundFiscalize
            ? { ...sale, _skip_kra_qr: true }
            : sale,
          fastPosPrintOptions(sale, {
            capabilities,
            organization,
            organizationName: capabilities?.profile_label,
            uomById,
            productByCode,
            user,
            preparedBy: user?.full_name ?? user?.username ?? null,
            documentType:
              resolveOrderPrintDocumentType(capabilities?.module_settings) ?? "receipt",
            kraReceipt: skipKraQr ? null : (sale.kra_response ?? sale.kraResponse ?? null),
            allowKraNetwork: false,
          }),
        );
        if (!result) {
          setReceiptPrintStatus("failed");
          toast.error("Print cancelled or no format was selected.", { id: loadingToastId });
        } else {
          setReceiptPrintStatus("printed");
          toast.success(
            orderLabel
              ? `Receipt ${orderLabel} printed. Ready for next order.`
              : "Revised receipt printed. Ready for next order.",
            { id: loadingToastId },
          );
        }
      } else {
        toast.dismiss(loadingToastId);
      }
    } catch (e) {
      setReceiptPrintStatus("failed");
      toast.error(e instanceof Error ? e.message : "Receipt print failed", {
        id: loadingToastId,
      });
    }

    closePaymentDialog({ reason: "sale-finished" });
    setPaymentError(null);
    if (standalone && wasPreviousOrderEdit) {
      await clearWorkspaceAfterPreviousOrderPrint({
        force: true,
        heldOrderNum: editCartSnapshot.held_order_num,
        supersededSaleId: editCartSnapshot.superseded_sale_id,
        workspaceGeneration: finishGeneration,
      });
    } else if (classicLayout) {
      focusClassicProductSearch();
    } else {
      focusProductSearch();
    }
  }

  /**
   * After Alt+P finishes a previous-order edit: clear to a blank new order without
   * another confirm. Sync (already queued) continues in the background.
   */
  async function clearWorkspaceAfterPreviousOrderPrint(options = {}) {
    const {
      force = false,
      heldOrderNum = null,
      supersededSaleId = null,
      workspaceGeneration = null,
    } = options;
    const activeCart = cartRef.current ?? cart;
    const held = activeCart?.held_order_num ?? heldOrderNum;
    const superseded = activeCart?.superseded_sale_id ?? supersededSaleId;
    if (!force && (!held || !superseded)) return;
    if (!held && !superseded && !force) return;

    skipEditAutosaveRef.current = true;
    if (editAutosaveTimerRef.current) {
      window.clearTimeout(editAutosaveTimerRef.current);
      editAutosaveTimerRef.current = null;
    }

    // Same as F8: drop in-flight edit line commits and block restore-to-cart from
    // landing on this till. Reusing the sticky TemporaryCart after Alt+P made the
    // first new-order scan POST a second Sugar 2kg next to the restored edit line.
    cartCommitGenerationRef.current += 1;
    cartLineMutationGateRef.current = false;
    endPreviousOrderEditSession({ holdTillForNewOrder: true });

    const deleteCartId = isServerPosCartId(activeCart?.id) ? Number(activeCart.id) : null;
    if (deleteCartId) markServerCartConsumed(deleteCartId);

    // Refresh today's session tickets before picking the next Cash Sales # — otherwise
    // we land on last issued (e.g. 19) instead of last+1 (20) and cashiers must F8.
    let ordersForSeq = sessionPosOrders;
    try {
      const refreshed = await loadCompletedPosOrders();
      if (Array.isArray(refreshed) && refreshed.length) {
        ordersForSeq = refreshed;
      }
    } catch {
      /* keep current browse list */
    }

    // Sequence as a blank workspace — the edit cart's pos_order_num / TemporaryCart
    // next_pos_order_num must not pin the next ticket to the wrong number.
    const sequencingCart = {
      id: "pending-fresh",
      lines: [],
      channel: activeCart?.channel,
      order_source: activeCart?.order_source,
      branch_id: activeCart?.branch_id,
      till_id: activeCart?.till_id,
      float_session_id: activeCart?.float_session_id ?? floatSessionId,
    };
    const peekNextPos = await resolveNextPosTicketForWorkspace(
      sequencingCart,
      ordersForSeq,
      null,
      { skipServerReseed: true, floatSessionId },
    );
    const contextNext =
      offlineNextPosOrderNum != null && Number(offlineNextPosOrderNum) > 0
        ? Number(offlineNextPosOrderNum)
        : null;
    const nextPos =
      [peekNextPos, contextNext]
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n) && n > 0)
        .reduce((max, n) => (n > max ? n : max), 0) || peekNextPos;
    // Invalidate in-flight previous-order sync refresh so it cannot repaint this edit.
    const generation =
      workspaceGeneration != null &&
      Number(workspaceGeneration) === Number(freshWorkspaceGenerationRef.current)
        ? Number(workspaceGeneration)
        : ++freshWorkspaceGenerationRef.current;

    setEditSourceSale(null);
    setCompletedSale(null);
    setOrderEditError(null);
    setEditBrowseIndex(0);
    clearClassicLineSelection();
    clearLineEntry();
    orderNoUserEditedRef.current = false;
    applyFreshWorkspacePlaceholder(activeCart, nextPos);
    setStatusMessage("New order — previous edits sync in the background.");
    void clearPreviousOrderEditDraft().catch(() => {});
    void clearLocalPosCart().catch(() => {});

    // Wipe the edit TemporaryCart in the background. Do not adopt that cart id
    // onto the new order — first scan bootstraps a clean cart. Outbox already
    // flushing from Alt+P; the fresh-workspace hold defers restore-to-cart.
    const clearPromise =
      deleteCartId != null
        ? apiRequest(`/sales/carts/${deleteCartId}/lines`, {
            method: "DELETE",
            loading: false,
            reportIssues: false,
          }).catch(() => null)
        : Promise.resolve(null);

    void (async () => {
      try {
        await clearPromise;
        if (generation !== freshWorkspaceGenerationRef.current) return;
        const live = cartRef.current;
        if ((live?.lines?.length ?? 0) > 0) return;
        if (
          live &&
          !isFreshWorkspacePlaceholder(live) &&
          (live.held_order_num || live.superseded_sale_id || live.offline_client_sale_uuid)
        ) {
          const stillSameEdit =
            (held != null && Number(live.held_order_num) === Number(held)) ||
            (superseded != null && Number(live.superseded_sale_id) === Number(superseded));
          if (stillSameEdit || isPreviousOrderEditSession(live)) {
            applyFreshWorkspacePlaceholder(live, nextPos);
          }
        }
      } catch {
        /* placeholder remains — next scan will ensureCart */
      } finally {
        if (generation === freshWorkspaceGenerationRef.current) {
          skipEditAutosaveRef.current = false;
        }
      }
    })();

    if (classicLayout) {
      focusClassicProductSearch();
    } else {
      focusProductSearch();
    }
  }

  /**
   * Push draft cart lines to the open edit cart on the server in one PUT.
   * Returns the refreshed cart, or null on failure.
   */
  async function flushEditedOrderDraftToServer() {
    const activeCart = cartRef.current;
    if (!activeCart?.held_order_num || !isPreviousOrderEditSession(activeCart)) return null;
    const draftLines = (activeCart.lines ?? []).filter(
      (line) => Number(line.quantity ?? 0) > 0 && line.product_code,
    );
    if (!draftLines.length && !(activeCart.lines ?? []).some((line) => line.product_code)) {
      flashPosShortcutMessage("Add items before completing this order.");
      return null;
    }

    setLineBusy(true);
    try {
      const targetCartId = await resolvePreviousOrderEditServerCartId(activeCart);
      if (!targetCartId) {
        flashPosShortcutMessage("Could not open the server cart for this edit. Try again.");
        return null;
      }
      const updated = await apiRequest(`/sales/carts/${targetCartId}/lines`, {
        method: "PUT",
        body: {
          lines: draftLines.map((line) => {
            const qty = Math.max(0.0001, Number(line.quantity) || 0);
            const unitPrice = Number(line.unit_price ?? line.price ?? 0);
            return {
              product_code: line.product_code,
              quantity: qty,
              unit_price: Number.isFinite(unitPrice) ? unitPrice : 0,
              display_unit_price:
                line.display_unit_price != null
                  ? Number(line.display_unit_price)
                  : undefined,
              uom: line.uom ?? undefined,
              on_wholesale_retail: Number(line.on_wholesale_retail ?? 0) ? 1 : 0,
              discount_given: Number(line.discount_given ?? 0) || 0,
              product_vat: line.product_vat != null ? Number(line.product_vat) : undefined,
              amount: line.amount != null ? Number(line.amount) : undefined,
            };
          }),
          order_discount: Number(activeCart.order_discount ?? 0) || 0,
        },
        ...POS_CART_REQUEST,
      });
      const nextCart = stripPreviousOrderDraftMarkers({
        ...applyCartMutationResponse(
          { ...activeCart, id: targetCartId },
          updated,
          cartMergeOptions(),
        ),
        held_order_num: activeCart.held_order_num,
        superseded_sale_id: activeCart.superseded_sale_id,
      });
      cartRef.current = nextCart;
      setCart(nextCart);
      void clearPreviousOrderEditDraft().catch(() => {});
      return nextCart;
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Could not save order changes");
      return null;
    } finally {
      setLineBusy(false);
    }
  }

  async function handleMpesaOrderComplete(updatedCart, options = {}) {
    if (standalone && (offlineMode || cartRef.current?.offline)) {
      flashPosShortcutMessage(
        "M-Pesa prompt is unavailable offline. Enter cash amount manually to complete the sale.",
      );
      openPaymentDialog();
      return null;
    }
    const payNow = Number(updatedCart?.mpesa_payment_amount ?? cartRef.current?.mpesa_payment_amount ?? 0);
    if (payNow <= 0) return null;

    const summary = cartSummaryRef.current ?? cartSummary;
    const amountDue = Number(summary?.amountDue ?? summary?.total ?? 0);
    const paymentErr = validatePosDirectCheckoutPayment({
      isCreditSale: false,
      payNow,
      amountDue,
    });
    if (paymentErr) {
      flashPosShortcutMessage(paymentErr);
      openPaymentDialog();
      return null;
    }

    const total =
      Number(summary?.total ?? 0) > 0
        ? Number(summary.total)
        : amountDue + payNow;
    const mpesaCustomerName = String(
      options.customerName ??
        updatedCart?.customer_name_override ??
        cartRef.current?.customer_name_override ??
        "",
    ).trim();
    const mpesaCustomerPhone = String(
      options.customerPhone ??
        updatedCart?.customer_phone ??
        cartRef.current?.customer_phone ??
        updatedCart?.mpesa_phone ??
        cartRef.current?.mpesa_phone ??
        "",
    ).trim();
    if (
      posSalesConfig.enableCheckoutCustomerName &&
      (!mpesaCustomerName ||
        (posSalesConfig.enableCheckoutCustomerPhone &&
          !isValidCustomerPhone(mpesaCustomerPhone)))
    ) {
      const currentCart = cartRef.current ?? cart;
      if (currentCart) {
        const nextCart = {
          ...currentCart,
          ...(mpesaCustomerName ? { customer_name_override: mpesaCustomerName } : {}),
          ...(mpesaCustomerPhone ? { customer_phone: mpesaCustomerPhone } : {}),
        };
        cartRef.current = nextCart;
        setCart(nextCart);
      }
      flashPosShortcutMessage(
        "M-Pesa received. Complete checkout in the payment panel to enter the customer name and phone.",
      );
      openPaymentDialog();
      return null;
    }
    const status = resolveCheckoutStatus({
      channel,
      isCredit: false,
      payNow,
      total: amountDue > 0.01 ? amountDue : total,
      workflow: channelWorkflow,
      paymentMethodCode: "MPESA",
      allowPartialPayment: false,
    });
    const body = {
      pay_now: payNow,
      payment_method_code: "MPESA",
      payment_reference: updatedCart?.mpesa_transaction_code ?? cartRef.current?.mpesa_transaction_code ?? null,
      status,
      is_credit_sale: false,
      deduct_stock: true,
    };

    if (mpesaCustomerName) {
      body.customer_name_override = mpesaCustomerName;
    } else if (posSalesConfig.enableCheckoutCustomerName) {
      body.customer_name_override = "Walk-in";
    }
    if (mpesaCustomerPhone) body.customer_phone = mpesaCustomerPhone;

    const sale = await handleCheckout(body);
    if (sale) {
      if (!standalone) {
        clearLineEntry();
        await loadCashierCart();
        setStatusMessage(
          (() => {
            const cashLabel = formatPosBrowseLabel(sale);
            return cashLabel !== "—"
              ? `Cash Sales #${cashLabel} completed — M-Pesa ${formatSaleKes(payNow)} received. Ready for next order.`
              : `Order completed — M-Pesa ${formatSaleKes(payNow)} received. Ready for next order.`;
          })(),
        );
        window.requestAnimationFrame(() => {
          searchInputRef.current?.focus({ preventScroll: true });
        });
      }
    }
    return sale ?? null;
  }

  async function handleSaveOrder({
    walkIn,
    walkInName,
    customerPhone,
    customer,
    hold = false,
    heldAmountPaid,
    heldPaymentMethodCode,
  } = {}) {
    if (hold && holdInFlightRef.current) {
      return;
    }
    const activeCartEarly = cartRef.current ?? cart;
    if (!(activeCartEarly?.lines?.length > 0)) {
      const message = hold
        ? "Add items before holding this order."
        : "Add items before saving this order.";
      setSaveOrderError(message);
      flashPosShortcutMessage(message);
      return;
    }
    if (hold) {
      holdInFlightRef.current = true;
      setSaveOrderOpen(false);
      posShortcutStateRef.current = {
        ...posShortcutStateRef.current,
        saveOrderOpen: false,
      };
    }
    if (!hold && !activeCartEarly?.id) {
      const message = "Add items before saving this order.";
      setSaveOrderError(message);
      flashPosShortcutMessage(message);
      return;
    }
    if (!hold && posSalesConfig.showCheckoutOnCreate) {
      setSaveOrderError("Save order is disabled while checkout on create order is enabled.");
      return;
    }

    // Hold parks IndexedDB from the live workspace — drain local cart writes first
    // so a just-deleted line cannot sneak into the held park from a stale IDB put.
    if (hold) {
      await awaitLocalCartWrites();
      await waitForCartLineSavesToFinish();
    } else {
      await waitForCartLineSavesToFinish();
    }

    setBusy(true);
    setSaveOrderError(null);
    setStatusMessage(null);
    try {
      const activeCart = cartRef.current ?? cart;
      if (!(activeCart?.lines?.length > 0)) {
        const message = hold
          ? "Add items before holding this order."
          : "Add items before saving this order.";
        setSaveOrderError(message);
        flashPosShortcutMessage(message);
        return;
      }

      // Hold stays on this till (IndexedDB) — offline-safe, no sale order_num.
      if (hold) {
        const holdWalkInName = walkInName?.trim()
          ? walkInName.trim().toUpperCase()
          : "Walk-in";
        const park = await parkCartLocally(activeCart, {
          walkIn: Boolean(walkIn) || !customer,
          walkInName: holdWalkInName,
          customerPhone,
          customer: walkIn ? null : customer,
          cashierId: user?.id ?? null,
          branchId: activeCart.branch_id ?? user?.branch_id ?? null,
          tillId: activeCart.till_id ?? null,
          floatSessionId: activeCart.float_session_id ?? floatSessionId ?? null,
          ...(heldAmountPaid != null
            ? {
                heldAmountPaid,
                heldPaymentMethodCode: heldPaymentMethodCode || "CASH",
              }
            : {}),
        });
        await clearWorkspaceAfterLocalHold(activeCart);
        const who = walkIn
          ? holdWalkInName
          : customer?.customer_name;
        const whoSuffix = who ? ` for ${who}` : "";
        const successText = `Order held${whoSuffix} — ${park.hold_label}. Ready for next sale.`;
        if (standalone) {
          notifySuccess(successText);
        } else {
          setStatusMessage(successText);
        }
        void loadHeldOrdersCount();
        return;
      }

      if (!activeCart?.id) return;

      const body = {
        status: resolveSaveOrderStatus({ channel, workflow: channelWorkflow }),
        pay_now: 0,
        is_credit_sale: false,
        deduct_stock: true,
        save_only: true,
      };
      if (walkIn) {
        body.customer_name_override = walkInName?.trim()
          ? walkInName.trim().toUpperCase()
          : "Walk-in";
      } else if (customer) {
        body.customer_num = customer.customer_num;
        body.customer_name_override = customer.customer_name;
      }
      const resolvedCustomerPhone =
        String(customerPhone ?? "").trim() || customerPhoneFromRecord(customer);
      if (resolvedCustomerPhone) body.customer_phone = resolvedCustomerPhone;
      if (activeCart?.held_order_num) {
        if (walkIn) {
          rememberPosOrderCustomerName(activeCart.held_order_num, body.customer_name_override);
        } else if (customer) {
          rememberPosOrderCustomer(activeCart.held_order_num, {
            name: customer.customer_name,
            customerNum: customer.customer_num,
          });
        }
      }
      const checkoutBody = await attachDiscountApprovalReasonToCheckoutBody({
        ...body,
        sales_workspace: salesWorkspace,
        ...(activeCart?.held_order_num ? { order_num: activeCart.held_order_num } : {}),
        ...(floatSessionId ? { float_session_id: floatSessionId } : {}),
      });
      if (!checkoutBody) {
        setSaveOrderError("Enter a discount reason to save this order for manager approval.");
        return;
      }
      const sale = await apiRequest(`/sales/carts/${activeCart.id}/checkout`, {
        method: "POST",
        body: checkoutBody,
      });
      markSaleForReprint(sale);
      setSaveOrderOpen(false);
      clearPosUiDraft();
      clearLineEntry();
      setSelectedLineId(null);
      setCart(null);
      cartRef.current = null;
      void clearPreviousOrderEditDraft().catch(() => {});

      const who = walkIn
        ? walkInName?.trim()
          ? walkInName.trim().toUpperCase()
          : "Walk-in"
        : customer?.customer_name;
      const whoSuffix = who ? ` for ${who}` : "";
      const cashLabel = formatPosBrowseLabel(sale);
      const successText =
        cashLabel !== "—"
          ? `Order saved${whoSuffix} — Cash Sales #${cashLabel} (${sale.status}). Ready for next sale.`
          : `Order saved${whoSuffix} (${sale.status}). Ready for next sale.`;
      if (standalone) {
        notifySuccess(successText);
      } else {
        setStatusMessage(successText);
      }

      // Unblock the till immediately — refresh next cart in the background.
      void (async () => {
        try {
          await loadCashierCart();
        } catch {
          /* next scan / F8 still works; cart remounts on demand */
        }
      })();
    } catch (e) {
      if (isAbortError(e)) return;
      const message =
        e instanceof ApiError
          ? e.message
          : e instanceof TypeError && /fetch/i.test(e.message)
            ? "Cannot reach the server. Check your connection and that the API is running."
            : hold
              ? "Failed to hold order"
              : "Failed to save order";
      setSaveOrderError(message);
      if (hold) {
        setSaveOrderOpen(true);
        posShortcutStateRef.current = {
          ...posShortcutStateRef.current,
          saveOrderOpen: true,
        };
      }
      if (standalone || !saveOrderOpen) {
        notifyError(message);
      }
    } finally {
      if (hold) holdInFlightRef.current = false;
      setBusy(false);
    }
  }

  function openSaveOrderDialog(mode) {
    if (!assertPaymentDialogClosed(mode === "hold" ? "hold this order" : "save this order")) {
      return;
    }
    if (mode === "hold" && (modernOrderEditLocked || isCartEditSession)) {
      flashPosShortcutMessage("Cannot hold while editing a previous order.");
      return;
    }
    const activeCart = cartRef.current ?? cart;
    if (!(activeCart?.lines?.length > 0)) {
      flashPosShortcutMessage(
        mode === "hold"
          ? "Add items before holding this order."
          : "Add items before saving this order.",
      );
      return;
    }
    setSaveOrderError(null);
    // Drop Alt grace immediately — openSaveOrderDialog is reached via Alt+H and the
    // next keystrokes are often the walk-in name (H/P must not re-fire shortcuts).
    clearPosAltLatch();
    // External POS only: org setting off → hold/save immediately as Walk-in.
    // Backoffice Create order always prompts for walk-in name or existing customer.
    if (standalone && !posSalesConfig.enableCheckoutCustomerName) {
      void handleSaveOrder({
        walkIn: true,
        walkInName: "Walk-in",
        hold: mode === "hold",
      });
      return;
    }
    setOrderDialogMode(mode);
    // Park Scan immediately so product search cannot steal keys or open over the dialog.
    parkScanForOverlay();
    // Sync ref before paint so a latched P/H before re-render cannot fire Alt+P/H.
    posShortcutStateRef.current = {
      ...posShortcutStateRef.current,
      saveOrderOpen: true,
    };
    setSaveOrderOpen(true);
  }

  const focusProductSearchRef = useRef(() => {});
  focusProductSearchRef.current = () => {
    // Keep cart lines; only reset the entry/scan row and focus Scan code.
    clearLineEntry();
    focusClassicProductSearch();
  };
  const focusProductSearch = useCallback(() => {
    focusProductSearchRef.current();
  }, []);

  /**
   * F8 / empty-space double-click: clear workspace and focus scan for a new order.
   * Esc during previous-order edit: `{ discardPreviousOrderEdit: true }` — abandon the
   * draft (no outbox sync), leave the original receipt as sold, open a blank workspace.
   */
  async function startFreshWorkspace(options = {}) {
    const discardPreviousOrderEdit = Boolean(options.discardPreviousOrderEdit);
    if (!assertPaymentDialogClosed("start a new order")) {
      return;
    }
    // Overlapping prepare-next from checkout — wait for it, then this F8 is a no-op on blank cart.
    if (preparingNextOpen) {
      return;
    }
    if (freshWorkspaceInFlightRef.current) return;
    freshWorkspaceInFlightRef.current = true;
    try {
    // New-order workspace immediately — F10 during this clear must not revise the old receipt.
    endPreviousOrderEditSession({ holdTillForNewOrder: true });
    // Same unlock as Clear all / Refresh: drop in-flight adds and force the Scan/Add
    // gate open. Without this, F8 during/after a line save left pickProduct/handleAddLine
    // stuck on "Please wait — finishing cart update…".
    cartCommitGenerationRef.current += 1;
    cartLineMutationGateRef.current = false;
    lineSaveOverlayDepthRef.current = 0;
    if (lineBusyRef.current) {
      lineBusyRef.current = false;
      setLineBusy(false);
    }
    // Finish in-flight line saves first (same as F10). A silent return while lineBusy
    // made F8 look like it needed two presses right after a scan.
    // Discard-Esc skips waiting — TemporaryCart is deleted and autosave is suppressed.
    if (cartCommitPendingRef.current > 0 && !discardPreviousOrderEdit) {
      try {
        await runBlockingTask(waitForCartLineSavesToFinish, {
          message: "Saving cart changes…",
          detail: "Please wait while the current line finishes saving.",
        });
      } catch {
        /* generation bump already invalidated the commit — continue clearing */
      }
      cartLineMutationGateRef.current = false;
      lineSaveOverlayDepthRef.current = 0;
      lineBusyRef.current = false;
      setLineBusy(false);
    }

    const hasLines = (cartRef.current?.lines?.length ?? cart?.lines?.length ?? 0) > 0;
    const activeCart = cartRef.current ?? cart;
    const editingPrevious = isPreviousOrderEditSession(activeCart);
    const activeOfflineEdit = isActiveOfflineEditSession(activeCart);
    const editingQueuedOfflineSale = Boolean(
      activeOfflineEdit &&
        activeCart?.offline_client_sale_uuid &&
        !activeCart?.superseded_sale_id,
    );

    // Don't block "leave previous order / clear lines" on unrelated busy flags — that
    // forced cashiers to press F8 twice. Checkout already gates on paymentOpen above.
    if (
      busy &&
      !editAutosaveInFlightRef.current &&
      !offlineSyncing &&
      !hasLines &&
      !editingPrevious &&
      !activeOfflineEdit
    ) {
      const message = "POS is busy — try New order (F8) again in a moment.";
      setStatusMessage(message);
      if (standalone) notifyError(message);
      return;
    }
    if (editAutosaveTimerRef.current) {
      window.clearTimeout(editAutosaveTimerRef.current);
      editAutosaveTimerRef.current = null;
    }
    skipEditAutosaveRef.current = true;
    setPendingSyncOpen(false);

    const outboxMax = await peekOutboxPosTicketMax(null, floatSessionId).catch(() => null);
    const hasPendingOutbox = pendingSync > 0 || failedSyncOrders.length > 0;

    // Already on a blank new order at last+1 (e.g. after F10) — F8 must not bump again.
    // When outbox still holds a ticket, always run bootstrap so the # advances past it.
    if (!hasLines && !editingPrevious && !activeOfflineEdit && !hasPendingOutbox) {
      const expectedNext = resolveFreshWorkspacePosNum(
        activeCart,
        sessionPosOrders,
        null,
        outboxMax,
        floatSessionId,
      );
      const showing =
        resolvePosNextBrowseNumber(activeCart) ?? resolvePosBrowseNumber(activeCart);
      if (
        expectedNext != null &&
        showing != null &&
        Number(showing) === Number(expectedNext)
      ) {
        skipEditAutosaveRef.current = false;
        endPreviousOrderEditSession({ holdTillForNewOrder: true });
        clearLineEntry();
        focusProductSearch();
        setStatusMessage("New order — scan or search a product.");
        return;
      }
    }

    if (discardPreviousOrderEdit && editingPrevious) {
      // Drop local draft + any queued previous_order_edit so Esc never uploads the revise.
      const orderNum = Number(activeCart.held_order_num);
      const editUuid =
        activeCart.offline_client_sale_uuid != null &&
        String(activeCart.offline_client_sale_uuid).trim()
          ? String(activeCart.offline_client_sale_uuid).trim()
          : null;
      const prevEditUuid =
        Number.isFinite(orderNum) && orderNum > 0 ? `prev-edit-${orderNum}` : null;
      if (editUuid) await idbDeleteOutboxSale(editUuid).catch(() => {});
      if (prevEditUuid && prevEditUuid !== editUuid) {
        await idbDeleteOutboxSale(prevEditUuid).catch(() => {});
      }
      await clearPreviousOrderEditDraft().catch(() => {});
      setReplacingLineId(null);
      replacingLineIdRef.current = null;
    } else if (hasLines || editingPrevious || activeOfflineEdit) {
      // F8 / double-click: clear and start a new order. Do not open Payment Breakdown
      // (that is Alt+P). Queue a real previous-order edit in the background only.
      if (
        editingPrevious &&
        !activeOfflineEdit &&
        editedOrderHasLocalDraftChanges(activeCart)
      ) {
        try {
          await ensurePreviousOrderPaymentAdjustment(cartRef.current ?? activeCart, {
            provisional: true,
          });
          const queuedHeldOrderNum = await queuePreviousOrderEditOutboxNow({ force: true });
          flushPreviousOrderEditOutboxInBackground(
            queuedHeldOrderNum,
            freshWorkspaceGenerationRef.current,
          );
        } catch (e) {
          console.warn("Could not queue previous-order edit before new order", e);
        }
      }
    }

    // Always clear the TemporaryCart when leaving a previous-order / lined workspace.
    // Skipping DELETE while outbox was pending re-loaded the same cart lines and made F8
    // feel like it needed two presses. Outbox already holds the edit payload.
    // Optimistic / detached edit carts use non-server ids — still DELETE the live
    // TemporaryCart when we know its id (server_cart_id) so F8 cannot reopen those lines.
    const leavingLinedWorkspace =
      hasLines ||
      Boolean(activeCart?.held_order_num) ||
      editingPrevious ||
      Boolean(activeCart?.offline_client_sale_uuid);
    const deleteCartId = (() => {
      if (!leavingLinedWorkspace) return null;
      if (isServerPosCartId(activeCart?.id)) return Number(activeCart.id);
      if (isServerPosCartId(activeCart?.server_cart_id)) return Number(activeCart.server_cart_id);
      return null;
    })();
    const abandonCart =
      editingQueuedOfflineSale && activeCart?.offline_edit_snapshot ? activeCart : null;
    // Failed-sync residue often has offline_client_sale_uuid without a snapshot —
    // always clear IndexedDB so F8 cannot leave the failed sale's lines behind.
    const clearOfflineCart = Boolean(
      abandonCart
        ? false
        : activeCart?.offline ||
            activeCart?.offline_client_sale_uuid ||
            editingPrevious ||
            (hasLines && hasPendingOutbox),
    );
    // Mark abandoned before placeholder/bootstrap so late line saves cannot repaint it.
    if (deleteCartId) markServerCartConsumed(deleteCartId);
    const immediateNextPos = resolveFreshWorkspacePosNum(
      activeCart,
      sessionPosOrders,
      null,
      outboxMax,
      floatSessionId,
    );

    const completeFreshWorkspaceBootstrap = async ({
      generation,
      peekNextPos,
      report = () => {},
      cartPromise = null,
    }) => {
      void clearPreviousOrderEditDraft().catch(() => {});
      report(42);
      void clearLocalPosCart().catch(() => {});
      if (abandonCart) {
        await abandonOfflineSaleEdit(abandonCart);
      } else if (clearOfflineCart) {
        await clearLocalPosCart();
      }
      report(58);
      if (standalone) void flushOutboxNow();

      if (generation !== freshWorkspaceGenerationRef.current) return cartRef.current;

      report(72);
      const next = cartPromise
        ? await cartPromise
        : await loadCashierCart({ skipEditDraftRestore: true, applyState: false });
      if (generation !== freshWorkspaceGenerationRef.current) return next;
      // firstOrCreate can still return the TemporaryCart with previous-order lines when
      // DELETE raced or the workspace was an optimistic/edit: id without a deleteCartId.
      if (
        leavingLinedWorkspace &&
        isServerPosCartId(next?.id) &&
        (next.lines?.length ?? 0) > 0
      ) {
        const wipeId = Number(next.id);
        markServerCartConsumed(wipeId);
        await apiRequest(`/sales/carts/${wipeId}/lines`, {
          method: "DELETE",
          loading: false,
          reportIssues: false,
        }).catch(() => {});
      }
      const live = cartRef.current;
      const liveIsAbandoned =
        (deleteCartId != null && Number(live?.id) === Number(deleteCartId)) ||
        (isServerPosCartId(live?.id) && isServerCartConsumed(live.id)) ||
        isFreshWorkspacePlaceholder(live);
      // Cashier already scanned into the *next* cart while bootstrap ran — keep their work.
      // Never restore the TemporaryCart F8 just abandoned (same race as post-checkout prepare).
      // Never keep previous-order residue that lost its edit markers but still has lines.
      if (
        live &&
        !liveIsAbandoned &&
        !leavingLinedWorkspace &&
        isServerPosCartId(live.id) &&
        (live.lines?.length ?? 0) > 0 &&
        !live?.held_order_num &&
        !live?.superseded_sale_id
      ) {
        const nextLen = next?.lines?.length ?? 0;
        const liveLen = live.lines?.length ?? 0;
        if (
          live.id !== next?.id ||
          liveLen > nextLen ||
          cartHasOptimisticLines(live)
        ) {
          report(100);
          return live;
        }
      }
      let cleaned = stripOfflineSaleMarkers(stripPreviousOrderEditSession(next));
      // F8 / Start new order must always land on a blank cart. Previous-order TemporaryCart
      // residue (or optimistic edit: ids that skipped DELETE) previously kept lines under
      // the new Cash Sales # while only the order number advanced.
      if (
        leavingLinedWorkspace ||
        deleteCartId != null ||
        (isServerPosCartId(cleaned?.id) && isServerCartConsumed(cleaned.id))
      ) {
        cleaned = {
          ...cleaned,
          lines: [],
          held_order_num: null,
          superseded_sale_id: null,
          order_discount: 0,
          payment_adjustments: undefined,
          _editDraftDirty: undefined,
          offline_client_sale_uuid: undefined,
          offline: undefined,
          offline_edit_snapshot: undefined,
          server_cart_id: undefined,
        };
      }
      const merged = mergeFreshWorkspaceCart(cleaned, peekNextPos);
      adoptLiveServerCart(merged?.id);
      cartRef.current = merged;
      setCart(merged);
      orderNoUserEditedRef.current = false;
      const displayPos =
        resolvePosNextBrowseNumber(merged) ??
        (peekNextPos != null ? peekNextPos : null);
      setEditOrderNo(displayPos != null ? String(displayPos) : "");
      if (enablePosOrderEdit && standalone) {
        void loadCompletedPosOrders();
      }
      report(100);
      return merged;
    };

    const runFreshWorkspaceBootstrap = async (report) => {
      report(8);
      const generation = ++freshWorkspaceGenerationRef.current;

      closeProductSearchDropdown();
      searchInputRef.current?.blur?.();
      // F8 already refused while payment is open — no force-close here.
      setPaymentError(null);
      // Keep completedSale / last receipt — clearing workspace must not disable Reprint.
      setEditSourceSale(null);
      setCartLineSaveFailed(false);
      setReplacingLineId(null);
      clearClassicLineSelection();
      setEditingLineId(null);
      setEditingLineRef(null);
      orderNoUserEditedRef.current = false;
      setOrderEditError(null);
      setEditBrowseIndex(0);
      clearLineEntry();
      setStatusMessage(
        discardPreviousOrderEdit
          ? "Previous-order edit cancelled — original receipt unchanged. Scan for a new order."
          : editingPrevious && pendingSync > 0
            ? "New order — previous edits keep syncing in the background."
            : "New order — scan or search a product.",
      );
      // Instant blank workspace — do not wait on network before the till looks cleared.
      applyFreshWorkspacePlaceholder(activeCart, immediateNextPos);

      report(18);
      // Clear TemporaryCart (lines + previous-order markers + reinstate) before reloading
      // so firstOrCreate does not hand back the abandoned receipt.
      let clearPromise = Promise.resolve();
      if (deleteCartId) {
        markServerCartConsumed(deleteCartId);
        clearPromise = apiRequest(`/sales/carts/${deleteCartId}/lines`, {
          method: "DELETE",
          loading: false,
          reportIssues: false,
        }).catch(() => {});
      }
      await clearPromise;
      report(28);

      const cartPromise = loadCashierCart({
        skipEditDraftRestore: true,
        forceEmpty: true,
        applyState: false,
      });
      const peekNextPos = await resolveNextPosTicketForWorkspace(
        activeCart,
        sessionPosOrders,
        null,
        { skipServerReseed: true, floatSessionId },
      );
      applyFreshWorkspacePlaceholder(cartRef.current ?? activeCart, peekNextPos);
      report(32);

      return completeFreshWorkspaceBootstrap({
        generation,
        peekNextPos,
        report,
        cartPromise,
      });
    };

    if (standalone) {
      try {
        await runPrepareNextOrderOverlay(async (report) => {
          try {
            await runFreshWorkspaceBootstrap(report);
            notifySuccess(
              discardPreviousOrderEdit
                ? "Edit cancelled — original receipt unchanged. Ready for a new order."
                : editingPrevious && pendingSync > 0
                  ? "Workspace cleared — ready for a new order (sync continues in background)."
                  : "Workspace cleared — ready for a new order.",
            );
          } catch (e) {
            if (freshWorkspaceGenerationRef.current) {
              const message = e instanceof ApiError ? e.message : "Failed to start new order";
              setStatusMessage(message);
              notifyError(message);
              const generation = freshWorkspaceGenerationRef.current;
              if (isMissingTemporaryCartError(e)) {
                try {
                  const recovered = await recoverMissingServerCart();
                  if (recovered) {
                    const peekNextPos = await resolveNextPosTicketForWorkspace(
                      cartRef.current,
                      sessionPosOrders,
                      null,
                      { floatSessionId },
                    );
                    const blank = leavingLinedWorkspace
                      ? {
                          ...stripOfflineSaleMarkers(stripPreviousOrderEditSession(recovered)),
                          lines: [],
                          held_order_num: null,
                          superseded_sale_id: null,
                          order_discount: 0,
                          payment_adjustments: undefined,
                          _editDraftDirty: undefined,
                        }
                      : stripOfflineSaleMarkers(stripPreviousOrderEditSession(recovered));
                    const merged = mergeFreshWorkspaceCart(blank, peekNextPos);
                    adoptLiveServerCart(merged?.id);
                    cartRef.current = merged;
                    setCart(merged);
                    report(100);
                    return merged;
                  }
                } catch {
                  /* placeholder remains — next scan will ensureCart */
                }
              }
            }
            throw e;
          } finally {
            skipEditAutosaveRef.current = false;
            if (freshCartBootstrapRef.current) {
              freshCartBootstrapRef.current = null;
            }
          }
        });
      } catch {
        /* surfaced via notifyError inside bootstrap */
      }
      return;
    }

    const peekNextPos = await resolveNextPosTicketForWorkspace(activeCart, sessionPosOrders, null, {
      floatSessionId,
    });
    const generation = ++freshWorkspaceGenerationRef.current;

    // Payment already blocked at startFreshWorkspace entry.
    setPaymentError(null);
    setEditSourceSale(null);
    setCartLineSaveFailed(false);
    setReplacingLineId(null);
    clearClassicLineSelection();
    setEditingLineId(null);
    setEditingLineRef(null);
    orderNoUserEditedRef.current = false;
    setOrderEditError(null);
    setEditBrowseIndex(0);
    clearLineEntry();
    setStatusMessage(
      discardPreviousOrderEdit
        ? "Previous-order edit cancelled — original receipt unchanged. Scan for a new order."
        : editingPrevious && pendingSync > 0
          ? "New order — previous edits keep syncing in the background."
          : "New order — scan or search a product.",
    );
    applyFreshWorkspacePlaceholder(activeCart, peekNextPos);
    focusProductSearch();

    const bootstrap = (async () => {
      try {
        if (deleteCartId) {
          markServerCartConsumed(deleteCartId);
          await apiRequest(`/sales/carts/${deleteCartId}/lines`, {
            method: "DELETE",
            loading: false,
            reportIssues: false,
          }).catch(() => {});
        }
        await completeFreshWorkspaceBootstrap({ generation, peekNextPos });
      } catch (e) {
        if (generation !== freshWorkspaceGenerationRef.current) return cartRef.current;
        const message = e instanceof ApiError ? e.message : "Failed to start new order";
        setStatusMessage(message);
        if (isMissingTemporaryCartError(e)) {
          try {
            const recovered = await recoverMissingServerCart();
            if (generation === freshWorkspaceGenerationRef.current && recovered) {
              const blank = leavingLinedWorkspace
                ? {
                    ...stripOfflineSaleMarkers(stripPreviousOrderEditSession(recovered)),
                    lines: [],
                    held_order_num: null,
                    superseded_sale_id: null,
                    order_discount: 0,
                    payment_adjustments: undefined,
                    _editDraftDirty: undefined,
                  }
                : stripOfflineSaleMarkers(stripPreviousOrderEditSession(recovered));
              const merged = mergeFreshWorkspaceCart(blank, peekNextPos);
              adoptLiveServerCart(merged?.id);
              cartRef.current = merged;
              setCart(merged);
              return merged;
            }
          } catch {
            /* placeholder remains — next scan will ensureCart */
          }
        }
        return cartRef.current;
      } finally {
        skipEditAutosaveRef.current = false;
        if (freshCartBootstrapRef.current === bootstrap) {
          freshCartBootstrapRef.current = null;
        }
      }
    })();
    freshCartBootstrapRef.current = bootstrap;
    await bootstrap;
    } finally {
      freshWorkspaceInFlightRef.current = false;
    }
  }

  async function handleNewOrder() {
    await startFreshWorkspace();
  }

  async function handlePrintPendingOfflineReceipts(orders) {
    const list = (Array.isArray(orders) ? orders : []).filter(
      (sale) =>
        sale &&
        (sale.items?.length > 0 ||
          sale.order_num != null ||
          sale.pos_order_num != null),
    );
    if (!list.length) {
      notifyError("No pending offline receipts to print.");
      return;
    }

    const total = list.length;
    const loadingToastId = toast.loading(
      total === 1
        ? "Printing pending receipt…"
        : `Printing ${total} pending receipts…`,
    );
    let printed = 0;
    let failed = 0;
    try {
      for (const sale of list) {
        const orderLabel = formatPosBrowseLabel(sale);
        try {
          const result = await printSaleOrder(
            sale,
            offlinePrintOptions(sale, {
              capabilities,
              organization,
              organizationName: capabilities?.profile_label,
              uomById,
              productByCode,
              user,
              preparedBy: user?.full_name ?? user?.username ?? null,
              documentType:
                resolveOrderPrintDocumentType(capabilities?.module_settings) ?? "receipt",
            }),
          );
          if (!result) {
            failed += 1;
            continue;
          }
          printed += 1;
          if (total > 1) {
            toast.loading(
              orderLabel !== "—"
                ? `Printed ${printed} of ${total} (${orderLabel})…`
                : `Printed ${printed} of ${total}…`,
              { id: loadingToastId },
            );
          }
        } catch (e) {
          console.error("Pending offline receipt print failed", e);
          failed += 1;
        }
      }
      if (printed <= 0) {
        toast.error(
          failed > 0
            ? "Could not print pending receipts."
            : "Print cancelled or no format was selected.",
          { id: loadingToastId },
        );
        return;
      }
      toast.success(
        failed > 0
          ? `Printed ${printed} of ${total} pending receipt${total === 1 ? "" : "s"} (${failed} failed).`
          : total === 1
            ? "Printed pending receipt."
            : `Printed all ${printed} pending receipts.`,
        { id: loadingToastId },
      );
    } catch (e) {
      console.error("Pending offline receipt batch print failed", e);
      toast.error(e?.message ?? "Could not print pending receipts.", {
        id: loadingToastId,
      });
    }
  }

  async function handlePrintReceipt() {
    // Finishing a previous-order edit: prep → payment breakdown → print (no KRA wait).
    // With KRA on, fiscalization / credit-note balancing runs on background outbox sync.
    // Untouched browse/reprint of a *completed* sale (not in edit session) must NOT
    // prompt for payment or queue a duplicate sale.
    //
    // Detect edit session from cartRef (not React state) so a stale render cannot
    // skip the print→clear finish path.
    const activeEditCart = cartRef.current;
    const inPreviousOrderEdit = Boolean(
      activeEditCart?.held_order_num &&
        (activeEditCart?.superseded_sale_id || activeEditCart?.offline_client_sale_uuid),
    );
    const dirtyPreviousOrderEdit =
      inPreviousOrderEdit &&
      previousOrderEditNeedsPaymentBreakdown(activeEditCart, editSourceSale, {
        cashRound: enablePosCashRounding,
      });
    // Invalidate stale sync refresh before queuing so background upload cannot
    // repaint this edit after we clear to a new order.
    const finishGeneration = inPreviousOrderEdit
      ? ++freshWorkspaceGenerationRef.current
      : freshWorkspaceGenerationRef.current;
    if (dirtyPreviousOrderEdit) {
      const editSummary = summarizeLocalPosCart(cartRef.current);
      const kraFiscalize = shouldSubmitKraOnCheckout(
        capabilities?.module_settings,
        capabilities,
        editSummary?.total ?? editSummary?.amountDue,
      );

      // Prep wait while queued line saves settle (KRA-on always shows overlay).
      if (kraFiscalize || lineBusyRef.current) {
        await runBlockingTask(waitForCartLineSavesToFinish, {
          message: kraFiscalize ? "Preparing revised receipt…" : "Saving cart changes…",
          detail: kraFiscalize
            ? "Please wait before payment breakdown."
            : "Please wait while the current line finishes saving.",
        });
      } else {
        await waitForCartLineSavesToFinish();
      }

      try {
        await ensurePreviousOrderPaymentAdjustment(cartRef.current, {
          confirmLabel: "Save & reprint",
        });
      } catch (e) {
        if (e instanceof Error && /cancel/i.test(e.message)) return;
        notifyError(
          e instanceof Error
            ? e.message
            : "Enter how the refund or top-up was paid before reprinting.",
        );
        return;
      }

      // Await local outbox write only — network/KRA upload continues in the background.
      try {
        const queuedHeldOrderNum = await queuePreviousOrderEditOutboxNow({ force: true });
        if (queuedHeldOrderNum == null) {
          notifyError(
            "Could not save this order edit for sync. Keep the order open and try Alt+P again.",
          );
          return;
        }
        flushPreviousOrderEditOutboxInBackground(queuedHeldOrderNum, finishGeneration);
      } catch (e) {
        if (e instanceof Error && /cancel/i.test(e.message)) return;
        notifyError(
          e instanceof Error
            ? e.message
            : "Could not queue this order for background sync.",
        );
        return;
      }
    }

    const editSnapshot =
      inPreviousOrderEdit && cartRef.current
        ? buildPreviousOrderEditPrintSale(cartRef.current, {
            user,
            organization,
            sourceSale: editSourceSale,
            productByCode: productByCodeRef.current,
          })
        : null;
    let sale = resolvePosReprintSale({
      isCartEditSession: inPreviousOrderEdit,
      editSourceSale,
      completedSale,
      sessionPosOrders,
      lastReceiptFallback: readPosLastReceipt(user?.id, user?.branch_id),
      editCartSnapshot: editSnapshot,
    });
    if (!sale?.id && !sale?.order_num) {
      const message = inPreviousOrderEdit
        ? "Add items to this order before printing."
        : "No completed order to print. Complete payment first (F10).";
      notifyError(message);
      if (!standalone) setStatusMessage(message);
      return;
    }

    // Session / last-receipt targets are often stubs (id + Cash Sales # only).
    // Load the full sale before printing so lines, date, and tenders appear.
    if (
      sale?.id &&
      !saleHasPrintableItems(sale) &&
      !isOfflinePendingSaleId(sale.id) &&
      !String(sale.id).startsWith("edit:") &&
      !sale.offline_pending_sync
    ) {
      try {
        const loaded = await ensureSaleForPrint(sale);
        if (saleHasPrintableItems(loaded)) {
          sale = loaded;
          completedSaleRef.current = loaded;
          setCompletedSale(loaded);
          rememberPosLastReceipt(user?.id, user?.branch_id, loaded);
        }
      } catch {
        // printSaleOrder will attempt refresh again
      }
    }

    // Any previous-order edit session: print revised receipt then blank new order.
    if (inPreviousOrderEdit && standalone) {
      if (kraEditBackgroundFiscalize) {
        sale = { ...sale, _skip_kra_qr: true };
      }
      await printRevisedPreviousOrderAndFocusNewOrder(sale);
      return;
    }

    if (receiptPrintStatus === "pending") return;

    setReceiptPrintStatus("pending");
    const cashSalesLabel = formatCashSalesNumber(sale);
    const orderLabel = cashSalesLabel !== "—" ? cashSalesLabel : "";
    const loadingToastId = toast.loading(
      orderLabel ? `Printing receipt ${orderLabel}…` : "Printing receipt…",
    );
    if (!standalone) {
      setStatusMessage(
        orderLabel ? `Printing receipt ${orderLabel}…` : "Printing receipt…",
      );
    }

    try {
      const skipKraQr = Boolean(sale?._skip_kra_qr);
      const result = await printSaleOrder(
        sale,
        fastPosPrintOptions(sale, {
        capabilities,
        organization,
        organizationName: capabilities?.profile_label,
        uomById,
          productByCode,
        user,
        preparedBy: user?.full_name ?? user?.username ?? null,
          documentType:
            resolveOrderPrintDocumentType(capabilities?.module_settings) ?? "receipt",
          kraReceipt: skipKraQr ? null : (sale.kra_response ?? sale.kraResponse ?? null),
          allowKraNetwork: skipKraQr ? false : undefined,
        }),
      );
      if (!result) {
        setReceiptPrintStatus("failed");
        toast.error("Print cancelled or no format was selected.", { id: loadingToastId });
        if (!standalone) setStatusMessage("Print cancelled.");
        return;
      }
      setReceiptPrintStatus("printed");
      const message = orderLabel
        ? skipKraQr && kraEditBackgroundFiscalize
          ? `Receipt ${orderLabel} sent to printer. KRA syncs in the background.`
          : `Receipt ${orderLabel} sent to printer.`
        : "Receipt sent to printer.";
      toast.success(message, { id: loadingToastId });
      if (!standalone) setStatusMessage(message);

      if (classicLayout) {
        focusClassicProductSearch();
      }
    } catch (e) {
      setReceiptPrintStatus("failed");
      const message = e instanceof Error ? e.message : "Receipt print failed";
      toast.error(message, { id: loadingToastId });
      if (!standalone) setStatusMessage("Receipt print failed.");
    }
  }

  /**
   * Drop a restored held park from device / prompt memory (idempotent).
   */
  async function forgetRestoredHeldFromMemory({ localHeldId = null } = {}) {
    const localId =
      localHeldId != null && isLocalHeldId(localHeldId) ? String(localHeldId) : null;
    if (localId) {
      try {
        await forgetLocalHeldOrder(localId);
      } catch {
        /* already gone */
      }
    }
    // Any held restore dismisses the classic auto-held prompt so shortcuts work again.
    clearAutoHeldOrder();
    setAutoHeldPrompt(null);
    void loadHeldOrdersCount();
  }

  /**
   * Apply a restored held/draft sale as a normal new cart (not previous-order edit).
   */
  function applyRestoredHeldCart(restoredCart, sourceSale = null) {
    const enrichedSource = resolveRestoredSourceSale(
      restoredCart,
      sourceSale,
      sourceSale?.id ?? restoredCart?.restored_from_sale?.id,
    );
    let cartData =
      stripPreviousOrderDraftMarkers(normalizeCartResponse(restoredCart) ?? restoredCart ?? null);
    if (cartData && enrichedSource) {
      const next = { ...cartData };
      if (next.customer_num == null && enrichedSource.customer_num != null) {
        next.customer_num = Number(enrichedSource.customer_num);
      }
      if (
        !String(next.customer_name_override ?? "").trim() &&
        String(enrichedSource.customer_name_override ?? enrichedSource.customer_display_name ?? "").trim()
      ) {
        next.customer_name_override = String(
          enrichedSource.customer_name_override ?? enrichedSource.customer_display_name,
        ).trim();
      }
      if (
        !String(next.customer_phone ?? "").trim() &&
        String(enrichedSource.customer_phone ?? enrichedSource.customer?.phone_number ?? "").trim()
      ) {
        next.customer_phone = String(
          enrichedSource.customer_phone ?? enrichedSource.customer?.phone_number,
        ).trim();
      }
      cartData = next;
    }
    if (cartData) {
      // Keep partial tenders from the held park (M-Pesa / voucher / points) after restore.
      const paySource = restoredCart ?? sourceSale ?? enrichedSource;
      const payFields = [
        "payment_method_code",
        "cash_payment_amount",
        "mpesa_payment_amount",
        "mpesa_transaction_code",
        "mpesa_phone",
        "voucher_payment_amount",
        "points_payment_amount",
        "equity_payment_amount",
        "kcb_payment_amount",
        "cheque_payment_amount",
        "bank_payment_amount",
        "amount_paid",
      ];
      const withPay = { ...cartData };
      for (const key of payFields) {
        if (
          (withPay[key] == null || withPay[key] === "" || Number(withPay[key]) === 0) &&
          paySource?.[key] != null &&
          paySource[key] !== ""
        ) {
          withPay[key] = paySource[key];
        }
      }
      cartData = withPay;
    }
    cartRef.current = cartData;
    setCart(cartData);
    clearCartLineExclusionState();
    setEditSourceSale(null);
    setSelectedLineId(null);
    setEditingLineId(null);
    setEditingLineRef(null);
    setReplacingLineId(null);
    setPaymentError(null);
    setOrderEditError(null);
    setSaveOrderOpen(false);
    setSaveOrderError(null);
    clearClassicLineSelection();
    clearLineEntry();
    orderNoUserEditedRef.current = false;
    void clearPreviousOrderEditDraft().catch(() => {});
    if (cartData?.next_pos_order_num != null) {
      setEditOrderNo(String(cartData.next_pos_order_num));
    } else {
      setEditOrderNo("");
    }
    const customerMemory = extractSaleCustomerMemory(enrichedSource ?? sourceSale);
    const rememberKey =
      cartData?.next_pos_order_num ?? cartData?.next_order_num ?? sourceSale?.order_num;
    if (rememberKey != null && (customerMemory.name || customerMemory.customerNum != null)) {
      rememberPosOrderCustomer(rememberKey, customerMemory);
    }

    // Restoring consumes the held park — ensure it is gone from local held memory.
    const localHeldId =
      cartData?.restored_from_local_held_id ??
      (isLocalHeldId(sourceSale?.id) ? sourceSale.id : null);
    void forgetRestoredHeldFromMemory({ localHeldId });
  }

  /**
   * Paint held lines immediately, then push onto TemporaryCart in the background.
   * First scan/checkout awaits the shared materialize promise via ensureCart.
   */
  function scheduleLocalHeldMaterialize(localCart, sourceSale) {
    const generation = ++heldRestoreGenerationRef.current;
    const heldId = localCart?.restored_from_local_held_id ?? sourceSale?.id ?? null;
    void (async () => {
      try {
        const serverCart = await materializeOfflineCartOnServer(
          { ...localCart, offline: false },
          { applyToWorkspace: false },
        );
        if (generation !== heldRestoreGenerationRef.current) return;
        const live = cartRef.current;
        const stillOnRestore =
          live &&
          (live.restored_from_local_held_id === heldId ||
            (!isServerPosCartId(live.id) &&
              (live.lines?.length ?? 0) > 0 &&
              !isFreshWorkspacePlaceholder(live)));
        if (!stillOnRestore) return;
        const pendingOptimistic = (live.lines ?? []).filter((line) => line?._optimistic);
        const frozenServerCart = overlayFrozenHeldCartLines(serverCart, localCart) ?? serverCart;
        const enriched = {
          ...frozenServerCart,
          customer_num: localCart.customer_num ?? frozenServerCart.customer_num ?? null,
          customer_name_override:
            localCart.customer_name_override ??
            frozenServerCart.customer_name_override ??
            "Walk-in",
          customer_phone: localCart.customer_phone ?? frozenServerCart.customer_phone ?? null,
          mpesa_payment_amount: localCart.mpesa_payment_amount ?? 0,
          mpesa_transaction_code: localCart.mpesa_transaction_code ?? null,
          mpesa_phone: localCart.mpesa_phone ?? null,
          voucher_payment_amount: localCart.voucher_payment_amount ?? 0,
          points_payment_amount: localCart.points_payment_amount ?? 0,
          amount_paid: localCart.amount_paid ?? 0,
          restored_from_hold_label: localCart.restored_from_hold_label ?? null,
          restored_from_local_held_id: heldId,
        };
        if (pendingOptimistic.length) {
          enriched.lines = mergePreservedOptimisticLines(
            enriched.lines,
            pendingOptimistic,
            cartMergeOptions(),
          );
        }
        applyRestoredHeldCart(enriched, sourceSale);
      } catch {
        if (generation !== heldRestoreGenerationRef.current) return;
        try {
          const saved = await saveLocalPosCart({ ...localCart, offline: false });
          if (generation !== heldRestoreGenerationRef.current) return;
          applyRestoredHeldCart(
            { ...presentLocalOfflineCart(saved), offline: false },
            sourceSale,
          );
        } catch {
          /* keep painted local cart */
        }
      }
    })();
  }

  /**
   * After a failed previous-order load, put Cash Sales # back to the blank next ticket
   * (or the open edit). Never leave the searched receipt # as the "new" order number.
   */
  function restoreEditOrderNoAfterFailedLoad({
    previousCart = cartRef.current,
    previousEditOrderNo = null,
    failedTicket = null,
  } = {}) {
    const live = previousCart;
    const editingPrevious = Boolean(live?.held_order_num && live?.superseded_sale_id);
    if (editingPrevious) {
      const browse = resolvePosBrowseNumber(live);
      if (browse != null) {
        setEditOrderNo(String(browse));
        orderNoUserEditedRef.current = false;
        return;
      }
    }
    const prev = String(previousEditOrderNo ?? "").trim();
    // Searched for the blank next ticket (or a missing receipt with that #) —
    // keep that number. Never advance past a Cash Sales # that does not exist.
    if (prev && failedTicket != null && prev === String(failedTicket)) {
      setEditOrderNo(prev);
      orderNoUserEditedRef.current = false;
      return;
    }
    const activeFloatId =
      floatSessionId != null && Number(floatSessionId) > 0
        ? Number(floatSessionId)
        : null;
    const nextScoped = resolveFreshWorkspacePosNum(
      live,
      sessionPosOrdersRef.current,
      null,
      null,
      activeFloatId,
    );
    const liveNext = resolvePosNextBrowseNumber(live);
    const candidates = [nextScoped, liveNext]
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0);
    // Prefer the prior blank next when it is still the first unused ticket
    // (e.g. stay on #1 after "No POS order found with Cash Sales #1").
    if (prev) {
      const prevNum = Number(prev);
      if (Number.isFinite(prevNum) && prevNum > 0) {
        const floor = candidates.length ? Math.min(...candidates) : 1;
        if (prevNum <= floor) {
          setEditOrderNo(prev);
          orderNoUserEditedRef.current = false;
          return;
        }
      }
    }
    if (candidates.length) {
      setEditOrderNo(String(Math.min(...candidates)));
      orderNoUserEditedRef.current = false;
      return;
    }
    if (prev) {
      setEditOrderNo(prev);
      orderNoUserEditedRef.current = false;
      return;
    }
    // Last resort: never leave a failed receipt search as a jumped blank next.
    setEditOrderNo("1");
    orderNoUserEditedRef.current = false;
  }

  /** Resume a parked held sale into the till as a new in-progress order. */
  async function restoreHeldSaleToNewCart(saleId, { replace = false, saleSnapshot = null } = {}) {
    if (saleId == null || saleId === "") {
      throw new Error("No held order selected.");
    }

    const hasOpenLines = (cart?.lines?.length ?? 0) > 0;
    if (hasOpenLines && !replace) {
      const ok = await confirm({
        title: "Restore held order",
        message: "Your workspace has an open order. Replace it with this held order?",
        confirmLabel: "Replace",
        cancelLabel: "Cancel",
        destructive: true,
      });
      if (!ok) return null;
      replace = true;
    }

    const restoreDeviceId = posDeviceIdForRestoreRequest(saleSnapshot);
    const restoredRaw = await apiRequest(`/sales/orders/${saleId}/restore-to-cart`, {
      method: "POST",
      body: {
        replace,
        ...(restoreDeviceId ? { pos_device_id: restoreDeviceId } : {}),
      },
    });
    applyRestoredHeldCart(
      restoredRaw,
      resolveRestoredSourceSale(restoredRaw, saleSnapshot, saleId),
    );
    return restoredRaw;
  }

  /** Block reopening this receipt while its previous-order edit is still uploading. */
  async function blockIfPreviousOrderEditUploading(saleId) {
    if (!standalone) return null;

    const current = cartRef.current ?? cart;
    const openingSameActiveEdit =
      Boolean(current?.held_order_num && current?.superseded_sale_id) &&
      Number(current.superseded_sale_id) === Number(saleId);
    if (openingSameActiveEdit) return null;

    const row = await findInFlightPreviousOrderEditOutbox({ saleId });
    if (!row) return null;
    return formatPreviousOrderEditUploadBlockMessage(row, {
      uploading: row.sync_status === "syncing",
      sameReceipt: true,
    });
  }

  async function restoreOrderForEdit(saleId, { replace = false, saleSnapshot = null, keepEditing = false } = {}) {
    if (!assertPaymentDialogClosed("open another receipt")) {
      return;
    }
    if (saleId == null || saleId === "") {
      const message = "No order selected to edit.";
      setOrderEditError(message);
      setStatusMessage(message);
      return;
    }

    const uploadBlockMessage = await blockIfPreviousOrderEditUploading(saleId);
    if (uploadBlockMessage) {
      setOrderEditError(uploadBlockMessage);
      setStatusMessage(uploadBlockMessage);
      if (standalone) notifyError(uploadBlockMessage);
      return;
    }

    // Leaving a dirty previous-order edit (←/→ / open another receipt) without Alt+P:
    // still queue + background-sync so the online order matches what was edited.
    const outgoing = cartRef.current ?? cart;
    const leavingDirtyPrevious =
      Boolean(outgoing?.held_order_num && outgoing?.superseded_sale_id) &&
      Number(outgoing.superseded_sale_id) !== Number(saleId) &&
      !outgoing?.offline &&
      !outgoing?.offline_client_sale_uuid &&
      previousOrderEditNeedsPaymentBreakdown(outgoing, editSourceSale, {
        cashRound: enablePosCashRounding,
      });
    if (leavingDirtyPrevious) {
      try {
        if (lineBusyRef.current) {
          await waitForCartLineSavesToFinish();
        }
        await ensurePreviousOrderPaymentAdjustment(cartRef.current ?? outgoing);
        const queuedHeldOrderNum = await queuePreviousOrderEditOutboxNow({ force: true });
        const uploadLabel = formatPosBrowseLabel(
          cartRef.current ?? outgoing ?? { held_order_num: queuedHeldOrderNum },
        );
        try {
          await runBlockingTask(
            async () => {
              await pushOutboxAfterSale(uploadLabel, {
                syncingLabel: "uploading",
              });
              const outgoingSaleId = Number(
                (cartRef.current ?? outgoing)?.superseded_sale_id ?? 0,
              );
              const still = await findInFlightPreviousOrderEditOutbox(
                outgoingSaleId > 0 ? { saleId: outgoingSaleId } : {},
              );
              if (still) {
                throw new Error(
                  formatPreviousOrderEditUploadBlockMessage(still, { sameReceipt: true }),
                );
              }
            },
            {
              message:
                uploadLabel !== "—"
                  ? `Uploading Cash Sales #${uploadLabel}…`
                  : "Uploading previous order edit…",
              detail: "Please wait before opening another receipt for edit.",
            },
          );
        } catch (uploadErr) {
          if (uploadErr instanceof Error && /cancel/i.test(uploadErr.message)) return;
          const message =
            uploadErr instanceof Error
              ? uploadErr.message
              : "Could not upload the previous order edit. Retry from Pending sync, then open the next receipt.";
          setOrderEditError(message);
          setStatusMessage(message);
          if (standalone) notifyError(message);
          return;
        }
      } catch (e) {
        if (e instanceof Error && /cancel/i.test(e.message)) return;
        const message =
          e instanceof Error
            ? e.message
            : "Enter how the refund or top-up was paid before opening another order.";
        setOrderEditError(message);
        setStatusMessage(message);
        if (standalone) notifyError(message);
        return;
      }
    }

    // Held/draft parks are unfinished sales — restore as a new cart, not previous-order edit.
    const snapshotStatus = String(saleSnapshot?.status ?? "").toLowerCase();
    if (snapshotStatus === "held" || snapshotStatus === "draft") {
      setBusy(true);
      beginPreviousOrderLoading();
      setOrderEditError(null);
      try {
        await restoreHeldSaleToNewCart(saleId, { replace, saleSnapshot });
        setStatusMessage("Held order restored — ready to complete as a new sale.");
        if (standalone) notifySuccess("Held order restored — complete when ready.");
      } catch (e) {
        const message = e instanceof Error ? e.message : "Could not restore held order";
        setOrderEditError(message);
        setStatusMessage(message);
        if (standalone) notifyError(message);
      } finally {
        setBusy(false);
        endPreviousOrderLoading();
      }
      return;
    }

    if (isOfflinePendingSaleId(saleId)) {
    const hasOpenLines = (cart?.lines?.length ?? 0) > 0;
    if (hasOpenLines && !replace) {
      const ok = await confirm({
        title: "Load previous order",
        message:
          "Your workspace has an open order. Clear it and load the previous order?",
        confirmLabel: "Continue",
        cancelLabel: "Cancel",
        destructive: true,
      });
      if (!ok) return;
      replace = true;
    }

    setBusy(true);
      beginPreviousOrderLoading();
    setOrderEditError(null);
    let handoffToServerSale = false;
    try {
        if (replace && cart?.offline_client_sale_uuid && cart.offline_client_sale_uuid !== parseOfflineSaleUuid(saleId)) {
          await abandonOfflineSaleEdit(cart);
        }
        const { cart: localCart, sale } = await beginOfflineSaleEdit(saleId, {
          seed: {
            branch_id: saleSnapshot?.branch_id ?? orderBranchIdValue,
            till_id: tillId,
            float_session_id: floatSessionId,
          },
        });
        const restoredCart = presentLocalOfflineCart(localCart);
        beginPreviousOrderEditSession();
        cartRef.current = restoredCart;
        setCart(restoredCart);
        setSelectedLineId(null);
        setEditingLineId(null);
        setEditingLineRef(null);
        setReplacingLineId(null);
        setEditSourceSale(saleSnapshot?.id ? saleSnapshot : sale);
        orderNoUserEditedRef.current = false;
        const browseNum = resolvePosBrowseNumber({
          ...restoredCart,
          pos_order_num: restoredCart.pos_order_num ?? sale?.pos_order_num ?? saleSnapshot?.pos_order_num,
        });
        const orderNum = restoredCart?.held_order_num ?? sale?.order_num ?? saleSnapshot?.order_num;
        if (browseNum != null) {
          setEditOrderNo(String(browseNum));
          setSessionPosOrders((prev) => {
            const entry = {
              id: saleId,
              order_num: orderNum,
              pos_order_num:
                restoredCart.pos_order_num ?? sale?.pos_order_num ?? saleSnapshot?.pos_order_num ?? null,
              pos_order_date:
                restoredCart.pos_order_date ??
                sale?.pos_order_date ??
                saleSnapshot?.pos_order_date ??
                null,
              float_session_id:
                restoredCart.float_session_id ??
                sale?.float_session_id ??
                saleSnapshot?.float_session_id ??
                floatSessionId ??
                null,
              status: sale?.status ?? saleSnapshot?.status,
              offline_pending_sync: true,
            };
            const next = sortPosOrdersByNumberDesc([
              entry,
              ...prev.filter(
                (row) =>
                  String(row.id) !== String(saleId) &&
                  !sessionOrderMatchesBrowseNum(row, browseNum),
              ),
            ]);
            setEditBrowseIndex(
              Math.max(
                0,
                next.findIndex((row) => sessionOrderMatchesBrowseNum(row, browseNum)),
              ),
            );
            return next;
          });
        }
        const customerMemory = extractSaleCustomerMemory(saleSnapshot ?? sale);
        if (customerMemory.name || customerMemory.customerNum != null) {
          rememberPosOrderCustomer(browseNum ?? orderNum, customerMemory);
        }
        const displayNum = browseNum;
        setStatusMessage(
          keepEditing
            ? displayNum != null
              ? `Editing offline Cash Sales #${displayNum} — ${previousOrderEditWorkspaceHint({ offline: true })}`
              : `Editing offline order — ${previousOrderEditWorkspaceHint({ offline: true })}`
            : displayNum != null
              ? `Loaded offline Cash Sales #${displayNum} — ${previousOrderEditWorkspaceHint({ offline: true })}`
              : `Loaded offline order — ${previousOrderEditWorkspaceHint({ offline: true })}`,
        );
        if (standalone && displayNum != null) {
          notifySuccess(
            previousOrderEditModeMessages(displayNum, { offline: true }).loaded,
          );
        }
        void refreshOfflineCounts();
      } catch (e) {
        const message = e instanceof Error ? e.message : "Could not load offline order";
        // Outbox already uploaded (or removed after sync) — reopen the live server sale
        // instead of stranding the till on a blank workspace.
        const shouldHandoffToServer =
          /already synced/i.test(message) || /no longer in the local queue/i.test(message);
        if (shouldHandoffToServer) {
          const uuid = parseOfflineSaleUuid(saleId);
          let serverSaleId = null;
          try {
            const row = uuid ? await idbGetOutboxSale(uuid) : null;
            serverSaleId =
              row?.server_sale_id != null && Number(row.server_sale_id) > 0
                ? Number(row.server_sale_id)
                : null;
            if (!serverSaleId) {
              const ticket =
                saleSnapshot?.pos_order_num ??
                row?.sale_payload?.pos_order_num ??
                row?.checkout_body?.pos_order_num ??
                null;
              if (ticket != null) {
                serverSaleId = await idbFindSyncedServerSaleIdByPosTicket(
                  ticket,
                  floatSessionId,
                );
              }
            }
            // Last resort: browse ticket from the offline: id session entry.
            if (!serverSaleId) {
              const sessionRow = sessionPosOrders.find((r) => String(r.id) === String(saleId));
              const sessionTicket = sessionRow?.pos_order_num;
              if (sessionTicket != null) {
                serverSaleId = await idbFindSyncedServerSaleIdByPosTicket(
                  sessionTicket,
                  floatSessionId,
                );
              }
            }
          } catch {
            serverSaleId = null;
          }
          if (serverSaleId) {
            handoffToServerSale = true;
            await restoreOrderForEdit(serverSaleId, {
              replace: true,
              saleSnapshot: saleSnapshot?.id ? saleSnapshot : null,
            });
            return;
          }
        }
        setOrderEditError(message);
        setStatusMessage(message);
        if (standalone) notifyError(message);
      } finally {
        if (!handoffToServerSale) {
          setBusy(false);
          endPreviousOrderLoading();
        }
      }
      return;
    }

    // External POS TemporaryCart is sticky. An empty on-screen workspace can still
    // have leftover server lines — restore without replace then fails the FIND/Edit.
    const workspaceCart = cartRef.current ?? cart;
    const workspaceLineCount = workspaceCart?.lines?.length ?? 0;
    if (workspaceLineCount === 0) {
      replace = true;
    }

    // Already editing this sale on the till — skip KRA/network round-trip.
    const liveCart = cartRef.current ?? cart;
    const snapshotTicket = Number(
      saleSnapshot?.pos_order_num ?? resolvePosBrowseNumber(saleSnapshot) ?? 0,
    );
    const liveEditTicket = Number(
      liveCart?.pos_order_num ?? liveCart?.held_order_num ?? 0,
    );
    const alreadyEditingSameSale =
      (liveCart?.lines?.length ?? 0) > 0 &&
      !liveCart?._optimistic_restore &&
      (Number(liveCart?.superseded_sale_id) === Number(saleId) ||
        (isPreviousOrderEditSession(liveCart) &&
          snapshotTicket > 0 &&
          liveEditTicket > 0 &&
          snapshotTicket === liveEditTicket));
    if (alreadyEditingSameSale) {
      beginPreviousOrderEditSession();
      const sourceSale = saleSnapshot?.id ? saleSnapshot : editSourceSale;
      if (sourceSale) setEditSourceSale(sourceSale);
      const browseNum = resolvePosBrowseNumber(liveCart);
      const label = browseNum;
      const kraFiscalize = shouldSubmitKraOnCheckout(
        capabilities?.module_settings,
        capabilities,
        summarizeLocalPosCart(liveCart)?.total,
      );
      const editHint = previousOrderEditWorkspaceHint({ kraFiscalize });
      setOrderEditError(null);
      setStatusMessage(
        label != null
          ? `Cash Sales #${label} already open for editing — ${editHint}`
          : `Order already open for editing — ${editHint}`,
      );
      return;
    }

    const hasOpenLines = workspaceLineCount > 0;
    if (hasOpenLines && !replace) {
      const ok = await confirm({
        title: "Load previous order",
        message:
          "Your workspace has an open order. Clear it and load the previous order?",
        confirmLabel: "Continue",
        cancelLabel: "Cancel",
        destructive: true,
      });
      if (!ok) return;
      replace = true;
    }

    const previousCartSnapshot = cartRef.current;
    const previousEditSource = editSourceSale;
    const previousEditOrderNo = editOrderNo;
    let paintedOptimistic = false;
    let restoreActive = true;
    let handoffToReplaceRetry = false;
    let unlockedEarly = false;
    let loadingBegun = false;
    const restoreGen = ++previousOrderRestoreGenRef.current;

    const restoreFailedTicketField = () => {
      restoreEditOrderNoAfterFailedLoad({
        previousCart: previousCartSnapshot,
        previousEditOrderNo,
        failedTicket:
          saleSnapshot?.pos_order_num ??
          resolvePosBrowseNumber({
            pos_order_num: saleSnapshot?.pos_order_num,
            held_order_num: saleSnapshot?.order_num,
          }),
      });
    };

    const beginLoadingIfNeeded = () => {
      if (loadingBegun) return;
      loadingBegun = true;
      setBusy(true);
      beginPreviousOrderLoading("Loading previous order…", {
        detail: "Painting lines — stock and KRA finish in the background…",
        soft: true,
      });
    };

    const unlockTillEarly = (labelForStatus) => {
      if (unlockedEarly) return;
      unlockedEarly = true;
      setBusy(false);
      if (loadingBegun) endPreviousOrderLoading();
      if (labelForStatus != null && labelForStatus !== "—") {
        const kraFiscalize = shouldSubmitKraOnCheckout(
          capabilities?.module_settings,
          capabilities,
          summarizeLocalPosCart(cartRef.current)?.total,
        );
        setStatusMessage(
          `Cash Sales #${labelForStatus} loaded — ${previousOrderEditWorkspaceHint({ kraFiscalize })}`,
        );
      }
    };

    const paintOptimisticFromSale = (source) => {
      if (!restoreActive) return false;
      const optimistic = buildOptimisticPreviousOrderCart(saleId, source, cartRef.current);
      if (!optimistic || (optimistic.lines?.length ?? 0) === 0) return false;
      beginPreviousOrderEditSession();
      cartRef.current = optimistic;
      setCart(optimistic);
      setEditSourceSale(source);
      setSelectedLineId(null);
      setEditingLineId(null);
      setEditingLineRef(null);
      setReplacingLineId(null);
      orderNoUserEditedRef.current = false;
      const browseNum = resolvePosBrowseNumber(optimistic);
      if (browseNum != null) setEditOrderNo(String(browseNum));
      paintedOptimistic = true;
      persistPreviousOrderLocalDraft(optimistic, { immediate: false });
      // Lines are on screen — drop the loader. restore-to-cart / KRA continue
      // in the background; applyAuthoritativeRestoredCart keeps cashier edits.
      unlockTillEarly(browseNum);
      return true;
    };

    const applyLocalPreviousOrderEditCart = (sourceSale) => {
      const optimistic = buildOptimisticPreviousOrderCart(saleId, sourceSale, cartRef.current);
      if (!optimistic || (optimistic.lines?.length ?? 0) === 0) return null;
      const held =
        Number(optimistic.held_order_num ?? sourceSale?.order_num ?? 0) || null;
      const { _optimistic_restore: _omitOptimistic, ...cleanBase } = optimistic;
      const clean = {
        ...cleanBase,
        id: held != null ? `edit:${held}` : `edit:${saleId}`,
        superseded_sale_id: Number(saleId),
        // Stay on the local workspace while offline — never paint a TemporaryCart id.
        ...(offlineMode
          ? {
              offline: true,
              id: "active",
            }
          : {}),
      };
      beginPreviousOrderEditSession();
      cartRef.current = clean;
      setCart(clean);
      persistPreviousOrderLocalDraft(clean, { immediate: false });
      if (!offlineMode) {
        void savePreviousOrderEditDraft(clean).catch(() => {});
      }
      setEditSourceSale(sourceSale);
      setSelectedLineId(null);
      setEditingLineId(null);
      setEditingLineRef(null);
      setReplacingLineId(null);
      orderNoUserEditedRef.current = false;
      const browseNum = resolvePosBrowseNumber(clean);
      const orderNum = clean?.held_order_num ?? sourceSale?.order_num ?? null;
      if (browseNum != null) setEditOrderNo(String(browseNum));
      setSessionPosOrders((prev) => {
        const entry = {
          id: saleId,
          order_num: orderNum,
          pos_order_num: clean.pos_order_num ?? sourceSale?.pos_order_num ?? null,
          pos_order_date: clean.pos_order_date ?? sourceSale?.pos_order_date ?? null,
          float_session_id:
            clean.float_session_id ??
            sourceSale?.float_session_id ??
            floatSessionId ??
            null,
          status: sourceSale?.status ?? "paid",
        };
        const next = sortPosOrdersByNumberDesc([
          entry,
          ...prev.filter(
            (row) =>
              String(row.id) !== String(saleId) &&
              (browseNum == null || !sessionOrderMatchesBrowseNum(row, browseNum)),
          ),
        ]);
        setEditBrowseIndex(
          Math.max(
            0,
            next.findIndex(
              (row) =>
                String(row.id) === String(saleId) ||
                (browseNum != null && sessionOrderMatchesBrowseNum(row, browseNum)),
            ),
          ),
        );
        return next;
      });
      return { clean, browseNum, orderNum };
    };

    const hydrateOfflineProductsForEditCart = (editCart) => {
      const codes = [
        ...new Set(
          (editCart?.lines ?? [])
            .map((l) => l.product_code)
            .filter((code) => code && !productByCodeRef.current[code]),
        ),
      ];
      if (!codes.length) return;
      void (async () => {
        const found = {};
        try {
          const rows = await getPosOfflineProducts(codes);
          for (const row of rows) {
            if (row?.product_code && isSellableCatalogProduct(row)) {
              found[row.product_code] = enrichProductForLpo(row, uomById, vatById);
            }
          }
        } catch {
          /* ignore */
        }
        if (!Object.keys(found).length) return;
        for (const [code, product] of Object.entries(found)) {
          productByCodeRef.current[code] = productByCodeRef.current[code] ?? product;
        }
        setProductByCode((prev) => ({ ...found, ...prev }));
        void ensureRetailPackages(Object.keys(found));
      })();
    };

    const applyAuthoritativeRestoredCart = (restoredRaw) => {
      if (restoreGen !== previousOrderRestoreGenRef.current) {
        return null;
      }
      const sourceSale = resolveRestoredSourceSale(restoredRaw, saleSnapshot, saleId);
      const restoredCart = presentRestoredEditCart(restoredRaw, sourceSale);
      const live = cartRef.current;
      const sameEdit =
        live &&
        Number(live.superseded_sale_id) === Number(saleId) &&
        Boolean(live.held_order_num);
      const dirty = sameEdit && editedOrderHasLocalDraftChanges(live);
      // Swap/replace can be mid-flight before the draft is marked dirty — keep the
      // optimistic sale-item lines so the swap target id still resolves.
      const swapActive = Boolean(replacingLineIdRef.current || swapDraftRef.current);
      // Cashier may have edited before `_editDraftDirty` flipped — keep live lines.
      const liveChanged =
        sameEdit &&
        previousOrderEditContentSignatureFromCart(live) !==
          previousOrderEditContentSignatureFromCart(restoredCart);

      let nextCart = restoredCart;
      if (live && (dirty || swapActive || liveChanged)) {
        // Keep cashier edits / in-progress swap; bind to the real server cart id for sync.
        nextCart = {
          ...restoredCart,
          customer_num: live.customer_num ?? restoredCart.customer_num,
          customer_name_override:
            live.customer_name_override ?? restoredCart.customer_name_override,
          customer_phone: live.customer_phone ?? restoredCart.customer_phone,
          order_discount: live.order_discount ?? restoredCart.order_discount,
          lines: live.lines,
          ...(dirty || liveChanged ? { _editDraftDirty: true } : {}),
        };
      }
      const { _optimistic_restore: _omitOptimistic, ...clean } = nextCart;
      beginPreviousOrderEditSession();
      cartRef.current = clean;
      setCart(clean);
      persistPreviousOrderLocalDraft(clean, { immediate: dirty || liveChanged });
      setSelectedLineId(null);
      setEditingLineId(null);
      setEditingLineRef(null);
      if (!swapActive) {
        setReplacingLineId(null);
        replacingLineIdRef.current = null;
        swapDraftRef.current = null;
        setSwapDraft(null);
      }
      setEditSourceSale(sourceSale);
      orderNoUserEditedRef.current = false;
      const browseNum = resolvePosBrowseNumber(clean);
      const orderNum = clean?.held_order_num ?? clean?.next_order_num;
      if (browseNum != null || orderNum != null) {
        if (browseNum != null) setEditOrderNo(String(browseNum));
        // Keep this ticket in the browse list while editing. Removing it made the
        // order look "deleted locally"; after sync the old sale id is superseded and
        // Cash Sales # lookup failed until the list refreshed with the new id.
        setSessionPosOrders((prev) => {
          const entry = {
            id: saleId,
            order_num: orderNum ?? sourceSale?.order_num ?? null,
            pos_order_num:
              clean.pos_order_num ?? sourceSale?.pos_order_num ?? null,
            pos_order_date:
              clean.pos_order_date ?? sourceSale?.pos_order_date ?? null,
            float_session_id:
              clean.float_session_id ??
              sourceSale?.float_session_id ??
              floatSessionId ??
              null,
            status: sourceSale?.status ?? "paid",
          };
          const next = sortPosOrdersByNumberDesc([
            entry,
            ...prev.filter(
              (row) =>
                String(row.id) !== String(saleId) &&
                (browseNum == null || !sessionOrderMatchesBrowseNum(row, browseNum)),
            ),
          ]);
          setEditBrowseIndex(
            Math.max(
              0,
              next.findIndex(
                (row) =>
                  String(row.id) === String(saleId) ||
                  (browseNum != null && sessionOrderMatchesBrowseNum(row, browseNum)),
              ),
            ),
          );
          return next;
        });

        const customerMemory = extractSaleCustomerMemory(sourceSale);
        if (customerMemory.name || customerMemory.customerNum != null) {
          rememberPosOrderCustomer(browseNum ?? orderNum, customerMemory);
        }
      }
      return { clean, sourceSale, browseNum, orderNum, restoredRaw };
    };

    setOrderEditError(null);

    // Offline / slow: never call restore-to-cart. Open from local synced outbox lines
    // when present; otherwise fail without stealing the Cash Sales # as the next ticket.
    if (offlineMode) {
      beginLoadingIfNeeded();
      try {
        let localSale =
          saleSnapshot?.items?.length > 0 ? saleSnapshot : null;
        if (!localSale?.items?.length) {
          localSale = await findLocalSyncedSaleForOfflineEdit({
            saleId,
            ticketNum: saleSnapshot?.pos_order_num ?? null,
          });
        }
        if (!localSale?.items?.length) {
          restoreFailedTicketField();
          const message =
            "Reconnect to edit this receipt — it isn’t cached on this till.";
          setOrderEditError(message);
          setStatusMessage(message);
          if (standalone) notifyError(message);
          return;
        }
        const applied = applyLocalPreviousOrderEditCart(localSale);
        if (!applied) {
          restoreFailedTicketField();
          const message =
            "Reconnect to edit this receipt — it isn’t cached on this till.";
          setOrderEditError(message);
          setStatusMessage(message);
          if (standalone) notifyError(message);
          return;
        }
        hydrateOfflineProductsForEditCart(applied.clean);
        const label = applied.browseNum;
        const kraFiscalize = shouldSubmitKraOnCheckout(
          capabilities?.module_settings,
          capabilities,
          summarizeLocalPosCart(applied.clean)?.total,
        );
        const editHint = previousOrderEditWorkspaceHint({ kraFiscalize, offline: true });
        setStatusMessage(
          keepEditing
            ? label != null
              ? `Cash Sales #${label} updated — ${editHint}`
              : `Order updated — ${editHint}`
            : label != null
              ? `Cash Sales #${label} loaded — ${editHint}`
              : `Order loaded — ${editHint}`,
        );
        if (standalone) {
          notifySuccess(
            previousOrderEditModeMessages(label, { kraFiscalize, offline: true }).loaded,
          );
        }
      } catch (e) {
        restoreFailedTicketField();
        const message = previousOrderLoadErrorMessage(e);
        setOrderEditError(message);
        setStatusMessage(message);
        if (standalone) notifyError(message);
      } finally {
        if (loadingBegun && !unlockedEarly) {
          setBusy(false);
          endPreviousOrderLoading();
        }
      }
      return;
    }

    try {
      // Always hydrate full sale tenders (browse rows omit cash/mpesa columns).
      // Paint lines ASAP from snapshot when present; merge payment columns when GET returns.
      const hydrateSaleTenders = (sale) => {
        if (!sale || typeof sale !== "object") return;
        // GET often finishes after restore-to-cart; still merge tenders if this edit is open.
        setEditSourceSale((prev) => {
          const live = cartRef.current;
          if (live && Number(live.superseded_sale_id) !== Number(saleId)) {
            return prev;
          }
          const merged = { ...(prev ?? {}), ...sale };
          const priorTotal = resolvePreviousOrderEditPriorTotal(merged, live);
          if (live && Number(live.superseded_sale_id) === Number(saleId)) {
            const next = {
              ...live,
              original_order_total:
                live.original_order_total != null && Number(live.original_order_total) > 0.009
                  ? live.original_order_total
                  : priorTotal > 0.009
                    ? priorTotal
                    : live.original_order_total,
              offline_edit_snapshot: {
                ...(live.offline_edit_snapshot && typeof live.offline_edit_snapshot === "object"
                  ? live.offline_edit_snapshot
                  : {}),
                ...merged,
              },
              ...(merged.payment_method_code && !live.payment_method_code
                ? { payment_method_code: String(merged.payment_method_code).toUpperCase() }
                : {}),
            };
            cartRef.current = next;
            setCart(next);
            persistPreviousOrderLocalDraft(next, { immediate: false });
          }
          return merged;
        });
      };

      if (saleSnapshot?.items?.length) {
        paintOptimisticFromSale(saleSnapshot);
      } else {
        beginLoadingIfNeeded();
      }

      // Fast cart restore (stock + KRA finish afterResponse on the API).
      // Start immediately — do not wait on live-id search / GET.
      const restoreDeviceId = posDeviceIdForRestoreRequest(saleSnapshot);
      const postRestoreToCart = (id) =>
        apiRequest(`/sales/orders/${id}/restore-to-cart`, {
          method: "POST",
          body: {
            replace,
            ...(restoreDeviceId ? { pos_device_id: restoreDeviceId } : {}),
          },
          loading: false,
          reportIssues: false,
        });
      const restoreToCartWithLiveRetry = async () => {
        try {
          return await postRestoreToCart(saleId);
        } catch (restoreErr) {
          const liveId = await resolveLivePosSaleIdForEdit({
            saleId,
            orderNum: Number(saleSnapshot?.order_num ?? 0) || 0,
            posOrderNum: saleSnapshot?.pos_order_num ?? null,
            posOrderDate: saleSnapshot?.pos_order_date ?? null,
          }).catch(() => null);
          if (liveId && Number(liveId) !== Number(saleId)) {
            saleId = liveId;
            return await postRestoreToCart(liveId);
          }
          throw restoreErr;
        }
      };
      const restorePromise = restoreToCartWithLiveRetry();

      // Live revision + tenders in parallel — do not block the till or restore-to-cart.
      void (async () => {
        try {
          const liveId = await resolveLivePosSaleIdForEdit({
            saleId,
            orderNum: Number(saleSnapshot?.order_num ?? 0) || 0,
            posOrderNum:
              saleSnapshot?.pos_order_num ??
              resolvePosBrowseNumber(saleSnapshot) ??
              null,
            posOrderDate: saleSnapshot?.pos_order_date ?? null,
          });
          if (liveId && Number(liveId) !== Number(saleId)) {
            saleId = liveId;
          }
          const liveSale = await fetchPosSaleForEditRequest(saleId);
          if (!isRestorablePosSaleForEdit(liveSale)) return;
          if (liveSale.id) saleId = liveSale.id;
          void cacheServerSaleForOfflineEdit(liveSale);
          if (liveSale.items?.length) {
            saleSnapshot = { ...(saleSnapshot ?? {}), ...liveSale };
            if (restoreActive && !paintedOptimistic) {
              paintOptimisticFromSale(liveSale);
            }
            hydrateSaleTenders(liveSale);
          }
        } catch {
          /* restore-to-cart still provides the authoritative cart */
        }
      })();

      if (!paintedOptimistic) beginLoadingIfNeeded();
      let restoredRaw;
      try {
        restoredRaw = await Promise.race([
          restorePromise,
          new Promise((_, reject) => {
            window.setTimeout(() => {
              reject(
                Object.assign(new Error("restore-to-cart timed out"), {
                  code: "RESTORE_TIMEOUT",
                }),
              );
            }, 8_000);
          }),
        ]);
      } catch (restoreErr) {
        if (restoreErr?.code === "RESTORE_TIMEOUT") {
          // Till stays usable on painted lines; bind TemporaryCart when the API returns.
          void restorePromise
            .then((raw) => {
              if (restoreGen !== previousOrderRestoreGenRef.current) return;
              applyAuthoritativeRestoredCart(raw);
            })
            .catch(() => {});
          if (paintedOptimistic) {
            restoreActive = false;
            const live = cartRef.current;
            if (live?._optimistic_restore) {
              const { _optimistic_restore: _omit, ...clean } = live;
              beginPreviousOrderEditSession();
              cartRef.current = clean;
              setCart(clean);
            }
            return;
          }
        }
        throw restoreErr;
      }
      restoreActive = false;
      if (restoreGen !== previousOrderRestoreGenRef.current) {
        return;
      }
      const applied = applyAuthoritativeRestoredCart(restoredRaw);
      if (!applied) {
        return;
      }
      // Cache lines from the restored cart so this receipt stays editable offline.
      void cacheServerSaleForOfflineEdit({
        ...(applied.sourceSale && typeof applied.sourceSale === "object"
          ? applied.sourceSale
          : {}),
        id: saleId,
        order_num: applied.orderNum ?? applied.sourceSale?.order_num ?? null,
        pos_order_num: applied.clean?.pos_order_num ?? applied.sourceSale?.pos_order_num ?? null,
        pos_order_date: applied.clean?.pos_order_date ?? applied.sourceSale?.pos_order_date ?? null,
        float_session_id:
          applied.clean?.float_session_id ??
          applied.sourceSale?.float_session_id ??
          floatSessionId ??
          null,
        payment_method_code:
          applied.clean?.payment_method_code ?? applied.sourceSale?.payment_method_code ?? null,
        order_total:
          applied.sourceSale?.order_total ??
          applied.clean?.original_order_total ??
          null,
        items: (applied.clean?.lines ?? []).map((line) => ({
          product_code: line.product_code,
          product_name: line.product_name ?? line.product_code,
          quantity: line.quantity,
          unit_price: line.unit_price,
          display_unit_price: line.display_unit_price,
          amount: line.amount,
          uom: line.uom,
          unit: line.unit,
          unit_id: line.unit_id,
          on_wholesale_retail: line.on_wholesale_retail,
          discount_given: line.discount_given,
          product_vat: line.product_vat,
        })),
      });
      const label = applied.browseNum;
      const restoredSummary = summarizeLocalPosCart(applied.clean);
      const kraFiscalize = shouldSubmitKraOnCheckout(
        capabilities?.module_settings,
        capabilities,
        restoredSummary?.total ?? restoredSummary?.amountDue,
      );
      const editMsgs = previousOrderEditModeMessages(label, { kraFiscalize });
      const editHint = previousOrderEditWorkspaceHint({ kraFiscalize });
      const kraVoidPending = Boolean(restoredRaw?.kra_void_pending);
      if (!unlockedEarly) {
        setStatusMessage(
          keepEditing
            ? label != null
              ? `Cash Sales #${label} updated — ${editHint}`
              : `Order updated — ${editHint}`
            : kraVoidPending
              ? label != null
                ? `Cash Sales #${label} loaded — ${editHint} KRA void runs in the background.`
                : `Order loaded — ${editHint} KRA void runs in the background.`
              : label != null
                ? `Cash Sales #${label} loaded — ${editHint}`
                : `Order loaded — ${editHint}`,
        );
        if (standalone) {
          notifySuccess(editMsgs.loaded);
        }
      } else if (kraVoidPending || restoredRaw?.stock_reverse_pending) {
        setStatusMessage(
          label != null
            ? `Cash Sales #${label} ready — ${editHint}`
            : `Order ready — ${editHint}`,
        );
      }
    } catch (e) {
      restoreActive = false;
      // A newer ←/→/FIND owns the till — do not apply fallback or revert onto it.
      if (restoreGen !== previousOrderRestoreGenRef.current) {
        return;
      }
      // API failed (drop / timeout) — still open from the on-device mirror when present.
      try {
        const localFallback = await findLocalSyncedSaleForOfflineEdit({
          saleId,
          ticketNum: saleSnapshot?.pos_order_num ?? null,
        });
        if (restoreGen !== previousOrderRestoreGenRef.current) {
          return;
        }
        if (localFallback?.items?.length) {
          const applied = applyLocalPreviousOrderEditCart(localFallback);
          if (applied) {
            hydrateOfflineProductsForEditCart(applied.clean);
            const label = applied.browseNum;
            const kraFiscalize = shouldSubmitKraOnCheckout(
              capabilities?.module_settings,
              capabilities,
              summarizeLocalPosCart(applied.clean)?.total,
            );
            const editHint = previousOrderEditWorkspaceHint({
              kraFiscalize,
              offline: true,
            });
            setOrderEditError(null);
            setStatusMessage(
              label != null
                ? `Cash Sales #${label} loaded from this till — ${editHint}`
                : `Order loaded from this till — ${editHint}`,
            );
            if (standalone) {
              notifySuccess(
                previousOrderEditModeMessages(label, {
                  kraFiscalize,
                  offline: true,
                }).loaded,
              );
            }
            return;
          }
        }
      } catch {
        /* keep original error */
      }
      // Online FIND: open from GET /sales/{id} lines when restore-to-cart rejected a
      // stale id and the till has no synced mirror yet.
      try {
        let remoteSale = null;
        try {
          remoteSale = await fetchPosSaleForEditRequest(saleId);
        } catch {
          remoteSale = null;
        }
        if (!isRestorablePosSaleForEdit(remoteSale)) {
          const liveId = await resolveLivePosSaleIdForEdit({
            saleId,
            orderNum: Number(saleSnapshot?.order_num ?? remoteSale?.order_num ?? 0) || 0,
            posOrderNum:
              saleSnapshot?.pos_order_num ?? remoteSale?.pos_order_num ?? null,
            posOrderDate:
              saleSnapshot?.pos_order_date ?? remoteSale?.pos_order_date ?? null,
          }).catch(() => null);
          if (liveId && Number(liveId) !== Number(saleId)) {
            saleId = liveId;
            remoteSale = await fetchPosSaleForEditRequest(liveId).catch(() => null);
          }
        }
        if (restoreGen !== previousOrderRestoreGenRef.current) {
          return;
        }
        if (isRestorablePosSaleForEdit(remoteSale) && remoteSale?.items?.length) {
          const applied = applyLocalPreviousOrderEditCart(remoteSale);
          if (applied) {
            hydrateOfflineProductsForEditCart(applied.clean);
            void cacheServerSaleForOfflineEdit(remoteSale);
            const label = applied.browseNum;
            const kraFiscalize = shouldSubmitKraOnCheckout(
              capabilities?.module_settings,
              capabilities,
              summarizeLocalPosCart(applied.clean)?.total,
            );
            const editHint = previousOrderEditWorkspaceHint({ kraFiscalize });
            setOrderEditError(null);
            setStatusMessage(
              label != null
                ? `Cash Sales #${label} loaded — ${editHint}`
                : `Order loaded — ${editHint}`,
            );
            if (standalone) {
              notifySuccess(
                previousOrderEditModeMessages(label, { kraFiscalize }).loaded,
              );
            }
            return;
          }
        }
      } catch {
        /* keep original error */
      }
      if (restoreGen !== previousOrderRestoreGenRef.current) {
        return;
      }
      // Keep soft-load edits if the cashier already changed lines on this receipt.
      const liveNow = cartRef.current;
      const keepSoftEdits =
        paintedOptimistic &&
        liveNow &&
        Number(liveNow.superseded_sale_id) === Number(saleId) &&
        (editedOrderHasLocalDraftChanges(liveNow) ||
          previousOrderEditContentSignatureFromCart(liveNow) !==
            previousOrderEditContentSignatureFromCart(previousCartSnapshot));
      if (paintedOptimistic && !keepSoftEdits) {
        cartRef.current = previousCartSnapshot;
        setCart(previousCartSnapshot);
        setEditSourceSale(previousEditSource);
        if (isPreviousOrderEditSession(previousCartSnapshot)) {
          beginPreviousOrderEditSession();
        } else {
          endPreviousOrderEditSession({ holdTillForNewOrder: true });
        }
      } else if (keepSoftEdits) {
        markPreviousOrderDraftDirtyNow();
      }
      let message = previousOrderLoadErrorMessage(e);
      if (
        !replace &&
        (message.toLowerCase().includes("already has items") ||
          message.toLowerCase().includes("clear it first") ||
          message.toLowerCase().includes("confirm replace"))
      ) {
        const ok = await confirm({
          title: "Load previous order",
          message:
            "Your workspace has an open order. Clear it and load the previous order?",
          confirmLabel: "Continue",
          cancelLabel: "Cancel",
          destructive: true,
        });
        if (ok) {
          handoffToReplaceRetry = true;
          return restoreOrderForEdit(saleId, { replace: true, saleSnapshot });
        }
        restoreFailedTicketField();
        return;
      }
      // Rare: restore itself should not wait on KRA anymore; keep clear copy if device errors surface.
      if (/kra device rejected|not on the kra device|not registered on the kra|plu/i.test(message)) {
        message =
          `Could not complete KRA void for this receipt. ${message} ` +
          `Upload the order’s products to the device, then try again.`;
      }
      restoreFailedTicketField();
      setOrderEditError(message);
      setStatusMessage(message);
      if (standalone) notifyError(message);
    } finally {
      // Only the latest restore may clear busy/loading.
      if (restoreGen !== previousOrderRestoreGenRef.current) {
        if (handoffToReplaceRetry && loadingBegun && !unlockedEarly) {
          endPreviousOrderLoading();
        }
        return;
      }
      if (handoffToReplaceRetry) {
        // Balance this attempt's begin*; the retry owns busy/loading.
        if (loadingBegun && !unlockedEarly) endPreviousOrderLoading();
      } else if (loadingBegun && !unlockedEarly) {
        setBusy(false);
        endPreviousOrderLoading();
      }
    }
  }

  async function handleEditByOrderNumber(orderNum) {
    const trimmed = String(orderNum ?? "").trim();
    if (!trimmed) return;

    setOrderEditError(null);
    const previousEditOrderNoBeforeLookup = editOrderNo;
    const compact = trimmed.replace(/[\s#\-]+/g, "");
    const isCashSalesTicket = /^\d+$/.test(compact);
    const orgOrderMatch = compact.match(/^S0*(\d+)$/i);
    // External POS: cashiers think in Cash Sales #. "12" and "S0012" both try
    // pos_order_num first — S-prefix used to load the wrong org S00xx sale.
    const ticketNum = isCashSalesTicket
      ? compact
      : orgOrderMatch
        ? orgOrderMatch[1]
        : null;
    const orgOrderNum = orgOrderMatch ? orgOrderMatch[1] : null;
    const cashierId = user?.id != null ? Number(user.id) : null;
    const activeFloatId =
      floatSessionId != null && Number(floatSessionId) > 0
        ? Number(floatSessionId)
        : null;

    const failLookupKeepNextTicket = (message) => {
      restoreEditOrderNoAfterFailedLoad({
        previousCart: cartRef.current,
        previousEditOrderNo: previousEditOrderNoBeforeLookup,
        failedTicket: ticketNum,
      });
      setOrderEditError(message);
      setStatusMessage(message);
      if (standalone) notifyError(message);
    };

    try {
      try {
        const offlineOrders = (await listOfflinePendingSalesForEdit()).filter((row) => {
          if (activeFloatId == null) return true;
          return Number(row.float_session_id ?? 0) === activeFloatId;
        });
        const offlineMatch =
          offlineOrders.find(
            (row) =>
              (ticketNum != null && String(row.pos_order_num) === ticketNum) ||
              sessionOrderMatchesBrowseNum(row, trimmed) ||
              (ticketNum != null && sessionOrderMatchesBrowseNum(row, ticketNum)),
          ) ??
          (orgOrderNum != null
            ? offlineOrders.find((row) => String(row.order_num) === orgOrderNum)
            : null);
        if (offlineMatch?.id) {
          await restoreOrderForEdit(offlineMatch.id, { saleSnapshot: offlineMatch });
          return;
        }
      } catch {
        /* fall through to server lookup */
      }

      // Synced previous-order edits leave a local outbox row with the new server sale id.
      // Prefer that over a blind Cash Sales # search (old sale is cancelled / ticket moved).
      // While offline, open from cached line items — never hit restore-to-cart.
      if (ticketNum != null) {
        try {
          const localSynced = await findLocalSyncedSaleForOfflineEdit({
            ticketNum,
          });
          if (
            localSynced?.id &&
            localSynced.items?.length &&
            (activeFloatId == null || Number(localSynced.float_session_id ?? 0) === activeFloatId)
          ) {
            await restoreOrderForEdit(localSynced.id, { saleSnapshot: localSynced });
            return;
          }
        } catch {
          /* fall through */
        }
        try {
          const syncedSaleId = await idbFindSyncedServerSaleIdByPosTicket(
            ticketNum,
            activeFloatId,
          );
          if (syncedSaleId) {
            if (offlineMode) {
              failLookupKeepNextTicket(
                "Reconnect to edit this receipt — it isn’t cached on this till.",
              );
              return;
            }
            await restoreOrderForEdit(syncedSaleId);
            return;
          }
        } catch {
          /* fall through */
        }
      }

      // Prefer today's Cash Sales # from the in-memory browse list (same as ← / →).
      if (ticketNum != null) {
        const sessionMatch = sessionPosOrders.find(
          (row) =>
            String(row.pos_order_num) === ticketNum &&
            !row?.fulfillment_meta?.superseded_by_edit &&
            !isOfflinePendingSaleId(row.id) &&
            !isHiddenFromPosOrderBrowse(row),
        );
        if (sessionMatch?.id) {
          if (offlineMode) {
            const localSynced = await findLocalSyncedSaleForOfflineEdit({
              saleId: sessionMatch.id,
              ticketNum,
            }).catch(() => null);
            if (localSynced?.items?.length) {
              await restoreOrderForEdit(localSynced.id, { saleSnapshot: localSynced });
              return;
            }
            failLookupKeepNextTicket(
              "Reconnect to edit this receipt — it isn’t cached on this till.",
            );
            return;
          }
          await restoreOrderForEdit(sessionMatch.id, { saleSnapshot: sessionMatch });
          return;
        }
      }

      if (offlineMode) {
        failLookupKeepNextTicket(
          ticketNum != null
            ? `No cached POS order with Cash Sales #${ticketNum}. Reconnect to look it up.`
            : `No cached POS order for “${trimmed}”. Reconnect to look it up.`,
        );
        return;
      }

      const today = todayPosOrderDate();
      const TOMBSTONE_MIN = 9_000_000;

      async function fetchPosEditRows(extra = {}, { q = "" } = {}) {
        const res = await apiRequest("/sales", {
          searchParams: buildPageParams({
            page: 1,
            perPage: 25,
            // Never send digit `q` for Cash Sales # — it also matches org order_num.
            q: q || undefined,
            extra: {
              for_pos_order_edit: 1,
              channel: "pos",
              order_source: "pos",
              with_items: 1,
              sort: "-created_at",
              ...(cashierId != null ? { cashier_id: cashierId } : {}),
              ...(activeFloatId != null ? { float_session_id: activeFloatId } : {}),
              ...extra,
            },
          }),
        });
        return Array.isArray(res?.data) ? res.data : [];
      }

      function pickEditableRow(rows, { matchPos = false, matchOrg = false } = {}) {
        const eligible = rows.filter(
          (row) =>
            row?.id != null &&
            Number(row.order_num) < TOMBSTONE_MIN &&
            !row?.fulfillment_meta?.superseded_by_edit &&
            isRestorablePosSaleForEdit(row),
        );
        if (matchPos && ticketNum != null) {
          return (
            eligible.find((row) => String(row.pos_order_num) === ticketNum) ?? null
          );
        }
        if (matchOrg && orgOrderNum != null) {
          return eligible.find((row) => String(row.order_num) === orgOrderNum) ?? null;
        }
        return eligible.find((row) => sessionOrderMatchesBrowseNum(row, trimmed)) ?? null;
      }

      let match = null;
      if (ticketNum != null) {
        // Cash Sales # resets daily — search today first, then widen.
        match = pickEditableRow(
          await fetchPosEditRows({
            filter_pos_order: ticketNum,
            from_date: today,
            to_date: today,
            date_field: "placed",
          }),
          { matchPos: true },
        );
        if (!match) {
          match = pickEditableRow(
            await fetchPosEditRows({
              filter_pos_order: ticketNum,
            }),
            { matchPos: true },
          );
        }
        // S0012 typed but meant org S# (rare) — only after Cash Sales miss.
        if (!match && orgOrderNum != null && !isCashSalesTicket) {
          match = pickEditableRow(
            await fetchPosEditRows({}, { q: `S${orgOrderNum}` }),
            { matchOrg: true },
          );
        }
      } else {
        match = pickEditableRow(await fetchPosEditRows({}));
      }

      if (!match?.id) {
        failLookupKeepNextTicket(
          `No POS order found with Cash Sales #${ticketNum ?? trimmed}.`,
        );
        return;
      }
      await restoreOrderForEdit(match.id, { saleSnapshot: match });
    } catch (e) {
      const message = e instanceof ApiError ? dedupeErrorMessage(e.message) : "Order lookup failed";
      failLookupKeepNextTicket(message);
    }
  }

  async function handleEditSelectedOrder() {
    const trimmed = editOrderNo.trim();
    if (!trimmed) {
      const message = "Enter an order number or customer name to load.";
      setOrderEditError(message);
      setStatusMessage(message);
      return;
    }

    // Customer name search — pick from matches (or run a fresh lookup on Enter).
    if (!looksLikePosOrderNumberLookup(trimmed)) {
      if (trimmed.length < 2) {
        const message = "Type at least 2 letters of the customer name.";
        setOrderEditError(message);
        setStatusMessage(message);
        return;
      }
      let matches = Array.isArray(orderNameResults) ? orderNameResults : null;
      if (!matches) {
        setOrderNameLoading(true);
        try {
          matches = await searchPosOrdersByCustomerName(trimmed);
          setOrderNameResults(matches);
          setOrderNameHighlight(0);
        } catch (e) {
          const message =
            e instanceof ApiError ? dedupeErrorMessage(e.message) : "Customer name lookup failed";
          setOrderEditError(message);
          setStatusMessage(message);
          if (standalone) notifyError(message);
          return;
        } finally {
          setOrderNameLoading(false);
        }
      }
      if (!matches.length) {
        const message = `No POS orders found for “${trimmed}”.`;
        setOrderEditError(message);
        setStatusMessage(message);
        return;
      }
      if (matches.length === 1) {
        clearOrderNameSearch();
        orderNoUserEditedRef.current = false;
        await restoreOrderForEdit(matches[0].id, { saleSnapshot: matches[0] });
        return;
      }
      setOrderNameResults(matches);
      setOrderNameHighlight(0);
      setStatusMessage(
        `${matches.length} orders match “${trimmed}”. Select one from the list.`,
      );
      return;
    }

    // Placeholder next ticket # (user has not typed): Enter opens the latest completed receipt.
    // If the cashier typed the same digits, look that Cash Sales # up instead of skipping to "current".
    if (
      !isCartEditSession &&
      !orderNoUserEditedRef.current &&
      (() => {
        const nextBrowse = resolvePosNextBrowseNumber(cart);
        return nextBrowse != null && String(nextBrowse) === trimmed;
      })()
    ) {
      await classicOpenCurrentOrder();
      return;
    }
    const fromSession = sessionPosOrders.find((row) => sessionOrderMatchesBrowseNum(row, trimmed));
    // Offline pending rows are restored from IndexedDB via restoreOrderForEdit.
    if (fromSession?.id != null && isOfflinePendingSaleId(fromSession.id)) {
      orderNoUserEditedRef.current = false;
      await restoreOrderForEdit(fromSession.id, { saleSnapshot: fromSession });
      return;
    }
    orderNoUserEditedRef.current = false;
    clearOrderNameSearch();
    await handleEditByOrderNumber(trimmed);
  }

  async function handleSelectOrderNameResult(row) {
    if (!row?.id || orderEditBusy) return;
    clearOrderNameSearch();
    orderNoUserEditedRef.current = false;
    setOrderEditError(null);
    setEditOrderNoFromSaleOrCart(row);
    await restoreOrderForEdit(row.id, { saleSnapshot: row });
  }

  /** Click the order # (while it shows the next number) → load the latest completed (“current”) order. */
  async function classicOpenCurrentOrder() {
    if (!enablePosOrderEdit || orderEditBusy) return;
    if (isCartEditSession) return;

    let orders = sessionPosOrders;
    if (!orders.length) {
      setStatusMessage("Loading completed POS orders…");
      orders = await loadCompletedPosOrders();
    }
    if (!orders.length) {
      const message =
        "No completed POS order to open yet. Complete a sale first, then click the order # to reopen it.";
      setOrderEditError(message);
      setStatusMessage(message);
      return;
    }

    const row = orders[0];
    orderNoUserEditedRef.current = false;
    setEditBrowseIndex(0);
    setEditOrderNoFromSaleOrCart(row);
    setOrderEditError(null);
    await restoreOrderForEdit(row.id, { saleSnapshot: row });
  }

  async function goPreviousOrder() {
    if (!canGoPreviousOrder || orderEditBusy) return;
    const nextIndex = editBrowseIndex + 1;
    const row = sessionPosOrders[nextIndex];
    if (!row?.id) return;
    orderNoUserEditedRef.current = false;
    setEditBrowseIndex(nextIndex);
    setEditOrderNoFromSaleOrCart(row);
    setOrderEditError(null);
    await restoreOrderForEdit(row.id, { replace: true, saleSnapshot: row });
  }

  async function goNextOrder() {
    if (!canGoNextOrder || orderEditBusy) return;
    const nextIndex = editBrowseIndex - 1;
    const row = sessionPosOrders[nextIndex];
    if (!row?.id) return;
    orderNoUserEditedRef.current = false;
    setEditBrowseIndex(nextIndex);
    setEditOrderNoFromSaleOrCart(row);
    setOrderEditError(null);
    await restoreOrderForEdit(row.id, { replace: true, saleSnapshot: row });
  }

  /** Classic caption arrows: load previous completed receipt / return toward new order. */
  const classicCanGoPrevious = Boolean(enablePosOrderEdit);
  const classicCanGoNext = enablePosOrderEdit && isCartEditSession;

  function setEditOrderNoFromSaleOrCart(saleOrCart) {
    const browse = resolvePosBrowseNumber(saleOrCart);
    if (browse != null) setEditOrderNo(String(browse));
  }

  async function classicGoPreviousOrder() {
    if (!enablePosOrderEdit || orderEditBusy) return;

    if (!isCartEditSession) {
      // ← from new order (next #) opens the current completed receipt.
      await classicOpenCurrentOrder();
      return;
    }

    let orders = sessionPosOrders;
    if (!orders.length) {
      setStatusMessage("Loading completed POS orders…");
      orders = await loadCompletedPosOrders();
    }
    const browseNum = resolvePosBrowseNumber(cartRef.current ?? cart);
    // Walk older than the order currently being edited (list is newest-first by POS ticket).
    let startIndex = 0;
    if (browseNum != null) {
      const heldIdx = orders.findIndex((row) => sessionOrderMatchesBrowseNum(row, browseNum));
      startIndex = heldIdx >= 0 ? heldIdx + 1 : editBrowseIndex + 1;
    } else {
      startIndex = editBrowseIndex + 1;
    }
    const row = orders[startIndex];
    if (!row) {
      const message =
        "No older completed POS orders found. Save or finish this edit, then use ←.";
      setOrderEditError(message);
      setStatusMessage(message);
      return;
    }

    orderNoUserEditedRef.current = false;
    setSessionPosOrders(orders);
    setEditBrowseIndex(startIndex);
    setEditOrderNoFromSaleOrCart(row);
    await restoreOrderForEdit(row.id, { replace: true, saleSnapshot: row });
  }

  async function classicGoNextOrder() {
    if (!classicCanGoNext || orderEditBusy) return;
    if (editBrowseIndex > 0) {
      const nextIndex = editBrowseIndex - 1;
      const orders =
        sessionPosOrders.length > 0 ? sessionPosOrders : await loadCompletedPosOrders();
      const row = orders[nextIndex];
      if (!row) return;
      setEditBrowseIndex(nextIndex);
      setEditOrderNoFromSaleOrCart(row);
      await restoreOrderForEdit(row.id, { replace: true, saleSnapshot: row });
      return;
    }
    await handleNewOrder();
    orderNoUserEditedRef.current = false;
  }

  const classicOrderCaption = useMemo(() => {
    if (isCartEditSession) {
      const orderLabel = formatPosBrowseLabel(cart);
      const customer = prefilledEditCustomerName.trim();
      return customer
        ? `Previous Order, ${orderLabel} - ${customer}`
        : `Previous Order, ${orderLabel}`;
    }
    const rawNum =
      activeOrderNum ??
      (editOrderNo.trim() ? editOrderNo.trim() : null);
    const orderLabel = rawNum != null ? String(rawNum) : "—";
    return `New Order - ${orderLabel}`;
  }, [
    isCartEditSession,
    cart?.held_order_num,
    cart?.pos_order_num,
    prefilledEditCustomerName,
    activeOrderNum,
    editOrderNo,
  ]);

  function toggleRetailWholesaleMode() {
    if (!posSalesConfig.enableRetailPricing) {
      flashPosShortcutMessage(
        "Retail pricing is not enabled for this organization (Platform → Sales behaviour).",
      );
      return false;
    }
    const nextWholesale = !sellWholesaleRef.current;
    setSellWholesaleMode(nextWholesale);
    setUnitPriceTouched(false);

    const nextLabel = isPosRetailSession(nextWholesale)
      ? "RETAIL (kg / pieces)"
      : "WHOLESALE (bags / packages)";
    const active = typeof document !== "undefined" ? document.activeElement : null;
    const onCartLineQty =
      active instanceof HTMLElement &&
      active.classList.contains("classic-pos-line-qty-input");
    const onEntryQty =
      active instanceof HTMLElement &&
      (active.classList.contains("classic-pos-cart-qty-input") ||
        active === qtyInputRef.current);

    if (onCartLineQty) {
      setStatusMessage(
        `Mode: ${nextLabel} — press Enter on this qty to update the line.`,
      );
      // Keep focus on the qty the cashier is editing.
      window.requestAnimationFrame(() => {
        active.focus?.({ preventScroll: true });
        active.select?.();
      });
    } else if (onEntryQty) {
      setStatusMessage(
        `Mode: ${nextLabel} — press Enter to add the line in this mode.`,
      );
      window.requestAnimationFrame(() => {
        active.focus?.({ preventScroll: true });
        active.select?.();
      });
    } else {
      setStatusMessage(
        `Mode: ${nextLabel} — click a line qty, then Enter to apply, or add a new item.`,
      );
    }
    return true;
  }

  function flashPosShortcutMessage(message, { error = true } = {}) {
    setStatusMessage(message);
    if (standalone) {
      if (error) notifyError(message);
      else notifySuccess(message);
    }
  }

  async function openCompletePayment() {
    // F10 is inert while checkout is already open — never auto-dismiss or
    // "continue next order" from a second F10 (that closed payment mid-tender).
    if (paymentOpenRef.current || openCompletePaymentInFlightRef.current) return;
    if (busy) {
      flashPosShortcutMessage("Checkout is still in progress — please wait.");
      return;
    }

    openCompletePaymentInFlightRef.current = true;
    const run = (async () => {
      // Wait only when a line save is in flight — never soft-fail F10 afterward.
      const savesPending =
        cartCommitPendingRef.current > 0 || Boolean(lineBusyRef.current);
      if (savesPending) {
        flashPosShortcutMessage("Saving last item… opening payment.", { error: false });
        await waitForCartLineSavesToFinish().catch(() => {});
      }

      // Clear stuck paint/busy that used to flash "Still saving cart lines" forever.
      if (lineBusyRef.current && cartCommitPendingRef.current === 0) {
        lineBusyRef.current = false;
        setLineBusy(false);
      }
      let activeCart = healPreviousOrderEditMarkers(cartRef.current ?? cart);
      if (cartHasOptimisticLines(activeCart)) {
        activeCart = adoptCartWithoutOptimisticFlags(activeCart);
      }
      if (activeCart !== (cartRef.current ?? cart)) {
        cartRef.current = activeCart;
        setCart(activeCart);
      }

      const isPreviousOrderEdit = isPreviousOrderEditSession(activeCart);
      if (showBranchFilter && !selectedOrderBranchId && !isPreviousOrderEdit) {
        notifyError(
          standalone
            ? "Select the branch where this order should be saved."
            : "Choose a branch in the global branch selector before saving this order.",
        );
        return;
      }

      if (isPreviousOrderEdit) {
        const isOfflineEdit = Boolean(
          offlineMode || activeCart.offline || activeCart.offline_client_sale_uuid,
        );

        // Online previous-order edit: payment methods → reprint → new order (same as offline).
        // KRA fiscalization still runs on background sync after the outbox upload.
        if (!isOfflineEdit) {
          if (isUntouchedPreviousOrderCheckout(activeCart)) {
            // Soft nudge only — never wait on or mention pending outbox.
            void flushOutboxAfterSale();
            flashPosShortcutMessage(previousOrderUntouchedCheckoutMessage(), {
              error: false,
            });
            return;
          }
          if (!activeCart?.lines?.length) {
            flashPosShortcutMessage("Add items before completing this edit.");
            return;
          }
          if (cartStockBlocked) {
            flashPosShortcutMessage("Fix stock issues before completing this edit.");
            return;
          }
          // C/M payment only when the bill actually changed (top-up or return).
          const billDelta = computePreviousOrderEditSignedDelta(editSourceSale, activeCart, {
            cashRound: enablePosCashRounding,
          });
          if (!billDelta.type || !(Number(billDelta.amount) > 0)) {
            flashPosShortcutMessage(
              "Order updated — no payment change. Printing revised receipt…",
              { error: false },
            );
            void handlePrintReceipt();
            return;
          }
          setPaymentError(null);
          openPaymentDialog({ allowPreviousOrderAdjustment: true });
          return;
        }

        // Offline / pending-sync previous-order F10: only when the bill changed.
        if (isUntouchedPreviousOrderCheckout(activeCart)) {
          flashPosShortcutMessage(previousOrderUntouchedCheckoutMessage(), {
            error: false,
          });
          return;
        }

        {
          const billDelta = computePreviousOrderEditSignedDelta(editSourceSale, activeCart, {
            cashRound: enablePosCashRounding,
          });
          if (!billDelta.type || !(Number(billDelta.amount) > 0)) {
            flashPosShortcutMessage(
              "Order updated — no payment change. Printing revised receipt…",
              { error: false },
            );
            void handlePrintReceipt();
            return;
          }
        }

        try {
          await ensurePreviousOrderPaymentAdjustment(activeCart, {
            confirmLabel: "Save & continue",
          });
        } catch (e) {
          if (e instanceof Error && /cancel/i.test(e.message)) return;
          flashPosShortcutMessage(
            e instanceof Error
              ? e.message
              : "Enter how the refund or top-up was paid before completing this edit.",
          );
          return;
        }
        void handlePrintReceipt();
        return;
      }

      // Held park (not a previous-order edit) — complete like a normal sale.
      // Never treat a loaded previous receipt (editSourceSale / previous_order_edit) as a new sale.
      if (
        activeCart?.held_order_num &&
        (editSourceSale?.id || activeCart.previous_order_edit) &&
        !activeCart.offline_client_sale_uuid
      ) {
        flashPosShortcutMessage(previousOrderUntouchedCheckoutMessage(), {
          error: false,
        });
        return;
      }
      if (!activeCart?.id) {
        flashPosShortcutMessage("Cart is not ready — scan an item and try F10 again.");
        return;
      }
      if (!activeCart?.lines?.length) {
        flashPosShortcutMessage("Add items before completing payment (F10).");
        return;
      }
      if (cartStockBlocked) {
        flashPosShortcutMessage("Fix stock issues before completing payment.");
        return;
      }
      setPaymentError(null);
      openPaymentDialog();
    })();

    openCompletePaymentTaskRef.current = run;
    try {
      await run;
    } finally {
      openCompletePaymentInFlightRef.current = false;
      if (openCompletePaymentTaskRef.current === run) {
        openCompletePaymentTaskRef.current = null;
      }
    }
  }

  /** Latest POS shortcut state/actions — single capture listener, no stale closures. */
  const posShortcutStateRef = useRef({});
  const posShortcutActionsRef = useRef({});
  posShortcutStateRef.current = {
    classicLayout,
    standalone,
    paymentOpen,
    receiptPrintStatus,
    saveOrderOpen,
    heldOrdersOpen,
    pendingSyncOpen,
    leaveGuardOpen,
    priceCheckerOpen,
    floatModalOpen: floatDeclareDialogOpen,
    floatDetailsOpen,
    xReportOpen,
    closeSessionOpen,
    zReportOpen,
    autoHeldPrompt: Boolean(autoHeldPrompt),
    discountReasonDialogOpen,
    preparingNextOpen,
    previousOrderLoading,
    autoHeldBusy: Boolean(autoHeldBusy),
    editAdjustmentDialogOpen: Boolean(editAdjustmentDialog),
    orderNameDropdownOpen: orderNameLoading || Array.isArray(orderNameResults),
    replacingLineId,
    selectedLineId,
    selectedLineCount,
    enableRetailPricing: posSalesConfig.enableRetailPricing,
    showCheckoutOnCreate: posSalesConfig.showCheckoutOnCreate,
    isCartEditSession: Boolean(
      cart?.held_order_num &&
        (cart?.superseded_sale_id || cart?.offline_client_sale_uuid),
    ),
    hasPendingLineEntry: Boolean(selectedProduct && lineForm.product_code),
    modernOrderEditLocked,
    lineCount: cart?.lines?.length ?? 0,
    cartStockBlocked,
    checkoutBlocked,
    activeSession: Boolean(activeSession),
    cartLineSaveWaitBusy,
    getCartLineSaveBlocking: () => isCartLineSaveBlocking(),
  };
  posShortcutActionsRef.current = {
    flashPosShortcutMessage,
    toggleRetailWholesaleMode,
    cancelReplaceCartLine,
    focusProductSearch,
    focusScanCode,
    closeProductSearchDropdown,
    closePayment: () => {
      if (closePaymentDialog({ reason: "user-cancel" })) {
        setReceiptPrintStatus(null);
        setPaymentError(null);
      }
    },
    handleNewOrder,
    startFreshWorkspace,
    handleRefresh,
    openSaveOrderDialog,
    openCompletePayment,
    handleContinueNextOrder,
    handlePrintReceipt,
    removeSelectedLine,
    removeSelectedLines,
    armCartLineMutationGate,
    confirm,
  };

  // External POS (/pos) only — not Backoffice Create order. Blocks DevTools chords +
  // browser right-click Inspect; does not affect Sales orders / LPO context menus.
  useEffect(() => {
    if (!standalone) return undefined;
    return installPosDevToolsLockdown();
  }, [standalone]);

  // Offline External POS: refuse Ctrl+R / F5 so a reload cannot wipe the live cart
  // or break local-first selling until the connection returns.
  const networkStatusRef = useRef(networkStatus);
  networkStatusRef.current = networkStatus;

  useEffect(() => {
    if (!standalone) return undefined;
    return installPosOfflineReloadGuard({
      getShouldBlock: () => {
        const status = networkStatusRef.current;
        return status === "offline" || status === "slow" || Boolean(offlineModeRef.current);
      },
      onBlocked: () => {
        const message =
          "Reload is blocked while offline. Keep selling — sync when the connection returns.";
        flashPosShortcutMessage(message);
        setStatusMessage(message);
      },
    });
  }, [standalone]);

  useEffect(() => {
    function isConfirmDialogOpen() {
      // Only the app ConfirmDialog — not licence warnings / other alertdialogs.
      return Boolean(
        typeof document !== "undefined"
        && document.querySelector(
          '[role="alertdialog"][aria-modal="true"][aria-labelledby="confirm-dialog-title"]',
        ),
      );
    }

    function isModalOpen(state) {
      return (
        state.paymentOpen
        || state.saveOrderOpen
        || state.heldOrdersOpen
        || state.pendingSyncOpen
        || state.leaveGuardOpen
        || state.priceCheckerOpen
        || state.floatModalOpen
        || state.floatDetailsOpen
        || state.xReportOpen
        || state.closeSessionOpen
        || state.zReportOpen
        || state.autoHeldPrompt
        || state.discountReasonDialogOpen
        || state.preparingNextOpen
        || state.previousOrderLoading
        || state.autoHeldBusy
        || state.editAdjustmentDialogOpen
        || state.cartLineSaveWaitBusy
        || Boolean(state.getCartLineSaveBlocking?.())
        || isConfirmDialogOpen()
      );
    }

    /** Human label for whichever dialog is blocking Alt shortcuts (null if clear). */
    function altShortcutBlockerLabel(state) {
      if (state.paymentOpen || paymentOpenRef.current) return "payment";
      if (state.saveOrderOpen) return "hold/save order";
      if (state.heldOrdersOpen) return "held orders";
      if (state.leaveGuardOpen) return "leave confirmation";
      if (state.priceCheckerOpen) return "price checker";
      if (state.floatModalOpen) return "till float";
      if (state.floatDetailsOpen) return "float details";
      if (state.xReportOpen) return "X-report";
      if (state.closeSessionOpen) return "close session";
      if (state.zReportOpen) return "Z-report";
      if (state.autoHeldPrompt) return "auto-held order";
      if (state.discountReasonDialogOpen) return "discount reason";
      if (state.preparingNextOpen) return "preparing next order";
      if (state.previousOrderLoading) return "loading order";
      if (state.autoHeldBusy) return "auto-held order";
      if (state.editAdjustmentDialogOpen) return "payment breakdown";
      if (isConfirmDialogOpen()) return "confirmation";
      return null;
    }

    function isTypingTarget(el) {
      if (!el || !(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      return el.isContentEditable;
    }

    /** Keys handled on keydown — keyup only runs the action if the browser ate keydown. */
    const handledOnKeyDownAt = {
      F2: 0,
      F8: 0,
      F10: 0,
      F12: 0,
      AltH: 0,
      AltF: 0,
      AltP: 0,
    };

    /** Tracks Alt/Option physically down — some shells clear e.altKey on the letter key. */
    let altHeld = false;

    function runPosFunctionAction(key, state, actions) {
      actions.closeProductSearchDropdown?.();
      if (key === "F2") {
        // Classic: F2 = find/focus search. Retail/wholesale is F12.
        // Modern standalone: F2 can also toggle when retail pricing is on.
        if (state.enableRetailPricing && !state.classicLayout) {
          actions.toggleRetailWholesaleMode();
        } else {
          actions.focusProductSearch();
        }
        return;
      }
      if (key === "F8") {
        void (async () => {
          await actions.startFreshWorkspace();
          actions.focusProductSearch();
        })();
        return;
      }
      if (key === "F10") {
        if (isConfirmDialogOpen()) {
          actions.flashPosShortcutMessage?.(
            "Answer the open dialog first, then press F10.",
          );
          return;
        }
        void actions.openCompletePayment();
        return;
      }
      if (key === "F12") {
        if (state.paymentOpen || paymentOpenRef.current) {
          actions.flashPosShortcutMessage?.(
            "Cancel payment first, then press F12 to switch kg/bags.",
          );
          return;
        }
        actions.toggleRetailWholesaleMode();
      }
    }

    function focusScanAfterEsc(actions) {
      const attempt = () => {
        if (isModalOpen(posShortcutStateRef.current)) return false;
        actions.focusScanCode();
        return true;
      };
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (attempt()) return;
          // Confirm dialog / slow unmount — one more try after the overlay is gone.
          window.setTimeout(() => {
            attempt();
          }, 50);
        });
      });
    }

    function onPosKeyEvent(e, phase) {
      const state = posShortcutStateRef.current;
      const actions = posShortcutActionsRef.current;

      // Same event can hit multiple capture targets — only handle once.
      if (e.__centrixPosShortcutHandled) return;

      if (isPosAltKeyEvent(e)) {
        altHeld = phase === "keydown";
        notePosAltKeyEvent(e, phase);
        // Claim Alt on keydown so Windows/Chrome menu mnemonics (Alt then H/P)
        // cannot steal the chord before our letter handler runs.
        if (phase === "keydown") {
          e.preventDefault();
        }
        return;
      }

      const key = resolvePosShortcutKey(e);
      const isFn = isPosFunctionShortcutKey(key);

      if (isFn) {
        // Claim immediately so Chromium/PWA shells cannot open DevTools (F12) or menu (F10).
        claimPosFunctionKeyEvent(e);
        e.__centrixPosShortcutHandled = true;

        if (phase === "keyup") {
          // Bare F10/F12 sometimes only surface on keyup in PWAs after the shell ate keydown.
          if (Date.now() - (handledOnKeyDownAt[key] || 0) < 900) return;
        } else if (e.repeat) {
          // Holding F10 must not open then immediately "next order" / close (flicker).
          return;
        } else {
          handledOnKeyDownAt[key] = Date.now();
        }

        // Prefer live ref — React state lags and let a second F10 reopen/flicker the dialog.
        if ((state.paymentOpen || paymentOpenRef.current) && key === "F10") {
          // Key release must never continue/close. While checkout is open, F10 is
          // locked — only Esc / Cancel Payment dismiss; Page Down completes payment.
          if (phase === "keyup") return;
          return;
        }

        // Function keys always run — never block behind modal/dialog guards.
        // F10: open on keydown only when possible; keyup is a PWA fallback above.
        if (key === "F10" && phase === "keyup" && paymentOpenRef.current) {
          return;
        }
        if (key === "F10" && (openCompletePaymentInFlightRef.current || paymentOpenRef.current)) {
          return;
        }
        runPosFunctionAction(key, state, actions);
        return;
      }

      // Alt+H/F/P: claim immediately (like F-keys) so the browser menu / scan field
      // cannot swallow them. Right Alt is often AltGr (ctrl+alt). Works on all PosScreen
      // mounts (external /pos and in-app), classic + modern.
      const altOpts = { altHeld };
      const altLetter = resolvePosAltShortcutLetter(e, altOpts);
      if (altLetter) {
        const realAlt = isPosRealAltActive(e, altOpts);
        const blocker = altShortcutBlockerLabel(state);

        // After Alt+H opens Hold, the release-grace latch still matches bare H/P for a
        // moment. Claiming those keystrokes steals letters from the name field and
        // flashes a false "close the open dialog" error. Only block real Alt chords.
        if (blocker && !realAlt) {
          return;
        }

        claimPosFunctionKeyEvent(e);
        e.__centrixPosShortcutHandled = true;

        const altStampKey =
          altLetter === "h" ? "AltH" : altLetter === "f" ? "AltF" : "AltP";

        if (phase === "keyup") {
          // Some shells eat Alt+letter on keydown (browser Help / menu) — run on keyup once.
          if (Date.now() - (handledOnKeyDownAt[altStampKey] || 0) < 900) return;
        } else {
          handledOnKeyDownAt[altStampKey] = Date.now();
        }

        if (blocker) {
          // Alt+H while hold/save is already open — tell the cashier what to do.
          if (altLetter === "h" && state.saveOrderOpen) {
            actions.flashPosShortcutMessage?.(
              "Hold dialog is already open — enter the customer name, or press Esc to cancel.",
            );
            return;
          }
          if (altLetter === "p" && state.saveOrderOpen) {
            actions.flashPosShortcutMessage?.(
              "Finish or cancel the Hold dialog (Esc) before reprinting (Alt+P).",
            );
            return;
          }
          actions.flashPosShortcutMessage?.(
            blocker === "payment"
              ? "Cancel payment first (Esc or Cancel Payment), then try again."
              : `Close the ${blocker} dialog first (Esc), then try Alt+${altLetter.toUpperCase()} again.`,
          );
          return;
        }

        // Chord consumed — drop grace latch so the next typed H/P is not a shortcut.
        altHeld = false;
        clearPosAltLatch();

        actions.closeProductSearchDropdown?.();
        if (altLetter === "h") {
          // Same path as the Hold button — no extra confirm gate.
          actions.openSaveOrderDialog("hold");
          return;
        }
        if (altLetter === "f") {
          if (state.activeSession) setFloatDetailsOpen(true);
          else {
            actions.flashPosShortcutMessage?.(
              "Open a till session (declare float) before viewing float details.",
            );
          }
          return;
        }
        if (altLetter === "p") {
          if (!state.isCartEditSession) {
            actions.flashPosShortcutMessage?.(
              "Alt+P is only for revising a previous receipt. Complete this order with F10 first.",
            );
            return;
          }
          void actions.handlePrintReceipt();
        }
        return;
      }

      if (e.key === "Escape") {
        const wasPaymentOpen = Boolean(state.paymentOpen || paymentOpenRef.current);
        const modalOpen = isModalOpen(state) || wasPaymentOpen;

        // Do not claim Esc while a non-payment dialog is open — our capture
        // listeners (window/document) otherwise stopImmediatePropagation and the
        // Hold / confirm / float dialogs never receive Esc, so their flags stay
        // true and Alt+H keeps saying "close the open dialog".
        if (modalOpen && !wasPaymentOpen) {
          return;
        }

        const escTarget = e.target;
        const onLineQtyInput =
          escTarget instanceof HTMLElement &&
          escTarget.classList.contains("classic-pos-line-qty-input");
        const onEntryQtyInput =
          escTarget instanceof HTMLElement &&
          (escTarget.classList.contains("classic-pos-cart-qty-input") ||
            escTarget === qtyInputRef.current);

        // Line qty Esc: restore the typed draft to the committed qty only —
        // do not claim (cell handler runs) and do not abandon previous-order edit.
        if (onLineQtyInput && !modalOpen) {
          return;
        }

        claimPosFunctionKeyEvent(e);
        e.__centrixPosShortcutHandled = true;
        // Mid-swap: Esc cancels the swap only (stay in previous-order edit if any).
        if (state.replacingLineId && !modalOpen) {
          actions.cancelReplaceCartLine();
          focusScanAfterEsc(actions);
          return;
        }
        // Payment owns Esc: confirm → payment amounts → close (PosDialogShell capture).
        // Do not hard-close here — that dismissed checkout while cashiers typed tenders
        // or pressed Page Down into the confirm step.
        if (wasPaymentOpen) {
          return;
        }
        // Pending add (product selected, focus on qty): Esc cancels the entry row only.
        // The real previous-order edit is committed by Enter on qty — until then stay
        // on the loaded receipt.
        if ((onEntryQtyInput || state.hasPendingLineEntry) && !modalOpen) {
          actions.cancelPendingLineEntry?.();
          return;
        }
        // External POS: Esc clears to a new order — same workspace reset as F8 / double-click.
        // Previous-order: discard the draft (original receipt stays sold). New order: wipe lines.
        if (state.standalone && !modalOpen) {
          void (async () => {
            await actions.startFreshWorkspace?.(
              state.isCartEditSession ? { discardPreviousOrderEdit: true } : {},
            );
            actions.focusProductSearch();
          })();
          return;
        }
        // Backoffice Create Order: reset entry row and focus Scan.
        actions.focusProductSearch();
        return;
      }

      if (isModalOpen(state)) {
        return;
      }

      const classicDelete =
        state.classicLayout &&
        e.key === "Delete" &&
        (state.selectedLineId || state.selectedLineCount > 0);

      if (!classicDelete && isTypingTarget(e.target)) return;

      if (phase === "keyup") return;

      if (classicDelete) {
        claimPosFunctionKeyEvent(e);
        e.__centrixPosShortcutHandled = true;
        actions.closeProductSearchDropdown?.();
        // Arm before the async remove starts — Delete→Enter used to twin the next add.
        actions.armCartLineMutationGate?.();
        void actions.removeSelectedLines();
      }
    }

    function onKeyDown(e) {
      onPosKeyEvent(e, "keydown");
    }
    function onKeyUp(e) {
      onPosKeyEvent(e, "keyup");
    }
    function onWindowBlur() {
      // Always drop Alt state on focus loss — a missed Alt keyup otherwise leaves
      // posAltPhysicallyDown stuck and every H/P becomes a false shortcut.
      altHeld = false;
      clearPosAltLatch();
    }
    function onVisibilityChange() {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        altHeld = false;
        clearPosAltLatch();
      }
    }

    // passive: false is required — otherwise preventDefault is ignored and F12 opens DevTools.
    const opts = { capture: true, passive: false };
    const captureTargets = [document.documentElement, window, document];
    for (const target of captureTargets) {
      target.addEventListener("keydown", onKeyDown, opts);
      target.addEventListener("keyup", onKeyUp, opts);
    }
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      for (const target of captureTargets) {
        target.removeEventListener("keydown", onKeyDown, opts);
        target.removeEventListener("keyup", onKeyUp, opts);
      }
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearPosAltLatch();
    };
  }, []);

  const branchSelector = showBranchFilter ? (
    <div className="relative inline-flex min-w-0 shrink-0 items-center">
      <span
        className="app-topbar-app-switcher-icon pointer-events-none absolute left-1 z-[1] text-[var(--theme-primary)]"
        aria-hidden
      >
        <MapPin className="h-4 w-4" strokeWidth={2.25} />
      </span>
      <select
        id="pos-order-branch"
        className="app-topbar-app-switcher min-w-0 cursor-pointer appearance-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-primary)] focus-visible:ring-offset-2"
        aria-label="Branch for this order"
        title="Branch for this order"
        value={selectedOrderBranchId}
        style={{
          width: "11rem",
          maxWidth: "11rem",
          paddingLeft: "2.25rem",
          paddingRight: "2rem",
        }}
        disabled={
          busy ||
          Boolean(cart?.lines?.length) ||
          Boolean(cart?.held_order_num) ||
          Boolean(cart?.branch_id != null && isServerPosCartId(cart?.id))
        }
        onChange={(event) => {
          setSelectedOrderBranchId(event.target.value);
          void loadPosTillMeta(event.target.value);
        }}
      >
        <option value="">Select branch</option>
        {branchScopeBranches.map((branch) => (
          <option key={branch.id} value={String(branch.id)}>
            {branch.branch_name ?? `Branch #${branch.id}`}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 h-4 w-4 text-[var(--theme-subtext)]"
        aria-hidden
      />
      {branchLoadError ? (
        <span role="alert" className="ml-2 max-w-40 text-xs text-red-700">
          Could not load branches
        </span>
      ) : null}
    </div>
  ) : null;

  return (
    <div
      className={`pos-workspace relative flex min-h-0 flex-1 flex-col${
        standalone ? " h-full pos-workspace-standalone" : " h-full pos-workspace-backoffice p-4 md:p-6 lg:p-8"
      }${classicLayout ? " pos-workspace-classic" : ""}`}
      data-pos-layout={classicLayout ? "classic" : "modern"}
      data-classic-pos-theme={classicLayout ? posThemeTemplate : undefined}
      data-external-pos-theme={standalone ? posThemeTemplate : undefined}
      style={posThemeVars ?? undefined}
    >
      {standalone ? (
        <>
          <div className="pos-header shrink-0 shadow-sm">
            <div className="pos-header-bar flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 lg:px-5">
              <div className="pos-header-brand-wrap shrink-0">
                <CentrixLogoHeader
                  markSize={28}
                  title={PRODUCT_NAME}
                  orgSubtitle={organization?.org_name ?? organizationName}
                />
              </div>
              <div className="pos-header-actions flex min-w-0 flex-1 items-center justify-center gap-2 px-1">
                <button
                  type="button"
                  disabled={busy}
                  title="Held orders"
                  onClick={() => {
                    parkScanForOverlay();
                    setHeldOrdersOpen(true);
                  }}
                  className={posHeaderBtnClassName}
                >
                  <span className="pos-header-btn-label" data-short="Held">
                  Held orders
                  </span>
                  {heldOrdersCount > 0 ? (
                    <span className="pos-header-action-badge">
                      {heldOrdersCount > 99 ? "99+" : heldOrdersCount}
                    </span>
                  ) : null}
                </button>
                {standalone && (pendingSync > 0 || failedSyncOrders.length > 0) ? (
                  <button
                    type="button"
                    disabled={busy}
                    title={
                      failedSyncOrders.length > 0
                        ? `${failedSyncOrders.length} offline order(s) failed to sync — open to retry`
                        : `${pendingSync} offline order(s) waiting to sync`
                    }
                    onClick={() => setPendingSyncOpen(true)}
                    className={posHeaderBtnClassName}
                  >
                    <span className="pos-header-btn-label" data-short="Sync">
                      {failedSyncOrders.length > 0 ? "Sync failed" : "Pending sync"}
                    </span>
                    <span
                      className={`pos-header-action-badge${
                        failedSyncOrders.length > 0 ? " bg-amber-500" : ""
                      }`}
                    >
                      {(failedSyncOrders.length > 0
                        ? failedSyncOrders.length
                        : pendingSync) > 99
                        ? "99+"
                        : failedSyncOrders.length > 0
                          ? failedSyncOrders.length
                          : pendingSync}
                    </span>
                  </button>
                ) : null}
                {requireTillFloat && activeSession ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      title="Float details"
                      onClick={() => {
                        setSessionError(null);
                        setFloatDetailsOpen(true);
                      }}
                      className={posHeaderBtnClassName}
                    >
                      <span className="pos-header-btn-label" data-short="Float">
                      Float details
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={busy || sessionBusy}
                      title="Record expense"
                      onClick={() => {
                        setSessionError(null);
                        setRecordExpenseOpen(true);
                      }}
                      className={posHeaderBtnClassName}
                    >
                      <span className="pos-header-btn-label" data-short="Expense">
                      Record expense
                      </span>
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  disabled={busy || !reprintSale?.id || receiptPrintStatus === "pending"}
                  title={
                    receiptPrintStatus === "pending"
                      ? "Printing receipt…"
                      : (() => {
                          const cashLabel = formatPosBrowseLabel(reprintSale);
                          if (cashLabel !== "—") return `Reprint Cash Sales #${cashLabel}`;
                          if (isCartEditSession) {
                            return instantAutoEditSync
                              ? "Reprint revised receipt (Alt+P)"
                              : "Reprint this order";
                          }
                          return "Complete an order first";
                        })()
                  }
                  onClick={() => void handlePrintReceipt()}
                  className={posHeaderBtnClassName}
                  aria-busy={receiptPrintStatus === "pending"}
                >
                  <span
                    className="pos-header-btn-label"
                    data-short={
                      receiptPrintStatus === "pending"
                        ? "Printing…"
                        : (() => {
                            const cashLabel = formatPosBrowseLabel(reprintSale);
                            return cashLabel !== "—" ? `Reprint #${cashLabel}` : "Reprint";
                          })()
                    }
                  >
                    {receiptPrintStatus === "pending"
                      ? "Printing receipt…"
                      : reprintReceiptLabel}
                  </span>
                </button>
                {showStandaloneTillActions && requireTillFloat ? (
                  <>
                    <button
                      type="button"
                      disabled={busy || sessionBusy}
                      title={
                        canUseSessionReports
                          ? "Interim session report (session stays open)"
                          : "Declare your operating float to print an X report"
                      }
                      onClick={handleStandaloneXReport}
                      className={posHeaderBtnClassName}
                    >
                      X report
                    </button>
                    <button
                      type="button"
                      disabled={busy || sessionBusy}
                      onClick={handleStandaloneZReport}
                      title={
                        canUseSessionReports
                          ? "Close session and print Z report"
                          : "Declare your operating float to print a Z report"
                      }
                      className={posHeaderBtnClassName}
                    >
                      Z report
                    </button>
                    <button
                      type="button"
                      disabled={busy || sessionBusy || !canUseSessionReports}
                      onClick={() => void handleSuspendSession()}
                      className={posHeaderBtnClassName}
                    >
                      Suspend
                    </button>
                  </>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                {standalone && canPay && renew ? (
                  <Link
                    href="/subscribe?for=pos&renew=1"
                    onClick={() => rememberLicenceReturn("/pos")}
                    className="pos-header-action-btn normal-case"
                  >
                    Renew
                  </Link>
                ) : null}
                {standalone && canPay && (!yearly || expired) ? (
                  <Link
                    href="/subscribe?for=pos"
                    onClick={() => rememberLicenceReturn("/pos")}
                    className={`pos-header-action-btn normal-case ${
                      onPackageOne || trial || expired
                        ? "border-[var(--theme-primary)] bg-[var(--theme-primary)] text-white"
                        : ""
                    }`}
                  >
                    {trial || expired ? "Upgrade Now" : onPackageOne ? "Choose Plan" : "Change plan"}
                  </Link>
                ) : null}
                {branchSelector}
                <WorkspaceSwitcher
                  switchBlocked={blocksWorkspaceSwitch}
                  switchBlockedMessage={workspaceSwitchBlockedMessage}
                />
                {classicLayout ? null : (
                  <ThemeToggle showLabel className="pos-header-theme-btn hidden sm:inline-flex" />
                )}
                <UserAccountMenu
                  showName={false}
                  triggerClassName="pos-header-action-btn inline-flex items-center rounded-md p-1"
                  showPosThemeOption={standalone}
                  onOpenPosTheme={() => setPosUserThemeOpen(true)}
                />
              </div>
            </div>
          </div>
        </>
      ) : null}

      {!requireTillFloat || activeSession ? null : suspendedSession ? (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-3 py-2">
          <p className="text-xs text-amber-900">
            Session #{suspendedSession.id} is suspended — resume to continue selling.
          </p>
          <button
            type="button"
            disabled={sessionBusy}
            onClick={() => void handleResumeSession()}
            className="rounded-lg bg-amber-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-900 disabled:opacity-50"
          >
            Resume session
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          <span>Declare your operating float to start selling on this till.</span>
          <button
            type="button"
            onClick={() => {
              setFloatModalOpen(true);
              loadPosTillMeta();
            }}
            className="shrink-0 rounded-lg bg-amber-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-900"
          >
            Declare float
          </button>
        </div>
      )}

      <OpenSessionModal
        open={floatDeclareDialogOpen}
        onClose={() => {
          setSessionError(null);
          floatModalDismissedRef.current = true;
          setFloatModalOpen(false);
        }}
        embedded={!standalone}
        tills={posTills}
        branches={posBranches}
        user={user}
        openByTill={openByTill}
        preferredTillId={preferredTillId}
        pendingTillLabel={pendingTillSuggestion?.till_name ?? pendingTillSuggestion?.till_number ?? null}
        autoAssignTill
        requireTillFloat={requireTillFloat}
        onOpen={handlePosOpenSession}
        busy={sessionBusy || posTillMetaLoading}
        error={sessionError}
        title={requireTillFloat ? "Declare operating float" : "Open till session"}
        subtitle={
          requireTillFloat
            ? "Your till is assigned automatically (Till01, Till02, …). Each till belongs to one cashier. Enter the cash you are starting with."
            : "Start a till session without operating float."
        }
      />

      <FloatBreakdownModal
        open={floatDetailsOpen}
        onClose={() => {
          setSessionError(null);
          setFloatDetailsOpen(false);
        }}
        embedded={!standalone}
        session={activeSession}
        tillName={activeTill ? tillDisplayName(activeTill) : null}
        cashierName={user?.full_name ?? user?.username ?? null}
        canAddFloat={requireTillFloat}
        onAddFloat={handlePosAddFloat}
        addFloatBusy={sessionBusy}
        addFloatError={sessionError}
        onCashMovement={recordCashMovement}
        cashMovementBusy={sessionBusy}
        cashMovementError={sessionError}
      />

      <RecordSessionExpenseModal
        open={recordExpenseOpen}
        onClose={() => {
          setSessionError(null);
          setRecordExpenseOpen(false);
        }}
        embedded={!standalone}
        session={activeSession}
        tillName={activeTill ? tillDisplayName(activeTill) : null}
        cashierName={user?.full_name ?? user?.username ?? null}
        onRecordExpense={activeSession ? recordSessionExpense : null}
        busy={sessionBusy}
        error={sessionError}
      />

      <XReportModal
        open={xReportOpen}
        onClose={() => {
          setSessionError(null);
          setXReportOpen(false);
        }}
        session={activeSession}
        report={sessionReport}
        tillName={reportTillNo !== "—" ? reportTillNo : null}
        cashierName={posCashierName}
        showFloatBreakdown={requireTillFloat}
        organizationName={organizationName}
        moduleSettings={capabilities?.module_settings}
        loading={xReportLoading}
        error={sessionError}
        embedded={!standalone}
      />

      <CloseSessionModal
        open={closeSessionOpen}
        onClose={() => {
          setSessionError(null);
          setCloseSessionOpen(false);
        }}
        session={activeSession}
        sessionReport={sessionReport}
        closeSession={closeSession}
        busy={sessionBusy}
        error={sessionError}
        requireTillFloat={requireTillFloat}
        blindTillClose={blindTillClose}
        onClosed={handleSessionClosed}
        embedded={!standalone}
      />

      <ZReportModal
        open={zReportOpen}
        onClose={handleZReportSignOut}
        onPrinted={handleZReportPrinted}
        payload={zReportPayload}
        organizationName={organizationName}
        showFloatBreakdown={requireTillFloat}
        fallbackCashierName={posCashierName}
        fallbackTillName={zReportTillName}
        moduleSettings={capabilities?.module_settings}
        embedded={!standalone}
        closeLabel="Close session"
        signOutAfterFinish
      />

      <div
        className={`relative flex min-h-0 flex-1 flex-col lg:flex-row overflow-hidden${
          standalone ? " pos-standalone-frame" : " pos-backoffice-frame"
        }`}
      >
        <PosTicketSyncConflictOverlay
          open={Boolean(
            standalone && ticketSyncConflict && !closeSessionOpen && !zReportOpen,
          )}
          localHighWater={ticketSyncConflict?.localHighWater ?? 0}
          serverLastIssued={ticketSyncConflict?.serverLastIssued ?? 0}
          busy={sessionBusy}
          syncing={ticketSyncBusy}
          onSyncSales={() => void handleSyncTicketSeqFromOnline()}
          onPrintZ={() => void handleOpenCloseSession()}
        />
        {/* Left — line entry + payment options */}
        <div className="pos-left-panel flex min-h-0 w-full flex-col self-stretch border-b border-[var(--theme-border)] bg-[var(--theme-page-bg)] lg:w-[min(100%,28rem)] lg:shrink-0 lg:border-b-0 lg:border-r xl:w-[32rem]">
          <div className="pos-search-panel shrink-0 border-b border-[var(--theme-border)] px-4 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-left text-sm font-bold uppercase tracking-wide text-[var(--theme-accent-text)]">
                Scan or search items
              </p>
              {activeOrderNum ? (
                <span className="shrink-0 rounded-md border border-[var(--theme-border)] bg-[var(--theme-page-bg)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--theme-text)]">
                  Cash Sales #{activeOrderNum}
                </span>
              ) : null}
            </div>
            {standalone && cartBridgeStatus ? (
              <p
                className="mt-2 rounded-md border border-sky-300 bg-sky-100 px-2.5 py-2 text-xs font-semibold text-sky-950"
                role="status"
                aria-live="polite"
              >
                {cartBridgeStatus}
              </p>
            ) : null}
            {standalone && (offlineMode || failedSyncOrders.length > 0 || pendingSync > 0) ? (
              <div
                className={`mt-2 rounded-md border px-2.5 py-2 text-xs font-medium ${
                  offlineMode || failedSyncOrders.length > 0
                    ? "border-amber-200 bg-amber-50 text-amber-950"
                    : "border-sky-200 bg-sky-50 text-sky-950"
                }`}
              >
                {offlineMode ? (
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0">
                      {networkStatus === "slow"
                        ? "Slow connection — selling from local cache. Cash Sales # continues on this till."
                        : "Connection dropped — selling from local cache. Cash Sales # continues on this till."}
                      {pendingSync > 0 ? (
                        <>
                          {" "}
                          <button
                            type="button"
                            className="font-semibold underline"
                            onClick={() => setPendingSyncOpen(true)}
                          >
                            {pendingSync} pending sync
                            {pendingSync === 1 ? "" : "s"}
                          </button>
                          .
                        </>
                      ) : null}
                    </p>
                    <OfflineSellingDurationLabel
                      sinceMs={offlineSellingSinceMs}
                      show={pendingSync > 0}
                      className="text-amber-900"
                    />
                  </div>
                ) : failedSyncOrders.length > 0 ? (
                  <p>
                    Sync failed for {failedSyncOrders.length} offline order
                    {failedSyncOrders.length === 1 ? "" : "s"}. Open{" "}
                    <button
                      type="button"
                      className="font-semibold underline"
                      onClick={() => setPendingSyncOpen(true)}
                    >
                      Pending sync
                    </button>{" "}
                    to retry or reprint.
                  </p>
                ) : (
                  <p>
                    {pendingSync} offline order{pendingSync === 1 ? "" : "s"} waiting to
                    sync. Open{" "}
                    <button
                      type="button"
                      className="font-semibold underline"
                      onClick={() => setPendingSyncOpen(true)}
                    >
                      Pending sync
                    </button>
                    .
                  </p>
                )}
              </div>
            ) : null}
            {!standalone && statusMessage ? (
              <p className="theme-subtext mt-2 truncate text-xs">{statusMessage}</p>
            ) : null}
            <div className="mt-3 flex flex-col gap-2 text-sm">
              {posSalesConfig.perLineStockRouting ? (
                <span className="text-[var(--theme-text-muted)]">
                  Stock routing:{" "}
                  <strong>{posSalesConfig.stockSourceLabel}</strong>
                </span>
              ) : posSalesConfig.canChooseStockSource ? (
                <>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="pos-stock-source"
                      checked={sellFromShop}
                      onChange={() => handleStockSourceChange(true)}
                    />
                    Sell from shop stock
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="pos-stock-source"
                      checked={!sellFromShop}
                      onChange={() => handleStockSourceChange(false)}
                    />
                    Sell from store stock
                  </label>
                </>
              ) : posSalesConfig.stockSourceLabel ? (
                <span className="text-[var(--theme-text-muted)]">
                  Stock source: <strong>{posSalesConfig.stockSourceLabel}</strong>
                </span>
              ) : null}
              {posSalesConfig.enableRetailPricing && !classicLayout ? (
                <label className="flex cursor-pointer items-center gap-1.5 font-medium text-[var(--theme-accent-text)]">
                  <input
                    type="checkbox"
                    checked={!sellWholesale}
                    onChange={() => toggleRetailWholesaleMode()}
                  />
                  Sell at retail prices
                  <span className="theme-subtext text-[10px] font-normal">(F12 — qty Enter applies per line)</span>
                  {retailPricingSession ? (
                    <span className="rounded bg-[var(--theme-primary-subtle)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--theme-text)]">
                      Retail
                    </span>
                  ) : null}
                </label>
              ) : null}
              {showRouteOrderUi ? (
                <div className="flex w-full flex-wrap items-center gap-3">
                  {canChooseOrderType ? (
                    <>
                      <label className="flex cursor-pointer items-center gap-1.5">
                        <input
                          type="radio"
                          name="pos-order-type"
                          checked={!isRouteOrder}
                          disabled={busy}
                          onChange={() => void handleOrderTypeChange(false)}
                        />
                        Normal order
                      </label>
                      <label className="flex cursor-pointer items-center gap-1.5">
                        <input
                          type="radio"
                          name="pos-order-type"
                          checked={isRouteOrder}
                          disabled={busy}
                          onChange={() => void handleOrderTypeChange(true)}
                        />
                        Select Route to Apply Markup
                      </label>
                    </>
                  ) : lockedToRouteOrder ? (
                    <span className="text-xs font-medium text-[var(--theme-accent-text)]">
                      Select Route to Apply Markup
                    </span>
                  ) : null}
                  {lockedToRouteOrder || isRouteOrder ? (
                    <SearchableSelect
                      className={`${SELECT_CLASS} min-w-[10rem] px-2 py-1 text-xs`}
                      value={selectedRouteId}
                      disabled={busy}
                      onChange={(value) => void handleRouteChange(value)}
                      placeholder="Select route…"
                      options={routes.map((route) => ({
                        value: String(route.id),
                        label:
                          route.route_name +
                          (Number(route.route_markup_price ?? 0) > 0
                            ? ` (+${Number(route.route_markup_price).toLocaleString()} markup)`
                            : ""),
                      }))}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          <div className="pos-left-body min-h-0 flex-1 overflow-y-auto">
          {/* Line entry form */}
          <div className="pos-line-entry grid shrink-0 grid-cols-2 gap-x-4 gap-y-4 p-4 text-sm">
            {enablePosOrderEdit ? (
              <div className="col-span-2">
                <PosOrderEditBar
                  enabled
                  busy={orderEditBusy}
                  loading={previousOrderLoading}
                  orderNo={editOrderNo}
                  onOrderNoChange={(value) => {
                    orderNoUserEditedRef.current = true;
                    setEditOrderNo(value);
                  }}
                  onSubmit={() => void handleEditSelectedOrder()}
                  onPrevious={() => void goPreviousOrder()}
                  onNext={() => void goNextOrder()}
                  canGoPrevious={canGoPreviousOrder}
                  canGoNext={canGoNextOrder}
                  hasOrders={hasSessionOrders}
                  error={orderEditError}
                />
              </div>
            ) : null}
            <div className="col-span-2 space-y-4">
              {classicLayout ? null : (
                serializedInventoryEnabled ? (
                  <ImeiOnlyPosSearch
                    query={searchQuery}
                    inputRef={searchInputRef}
                    onQueryChange={updateSearchQuery}
                    products={searchResults}
                    serializedUnits={serializedSearchResults}
                    productSearching={searching}
                    serializedSearching={serializedSearching}
                    serializedSearchError={serializedSearchError}
                    onSerializedUnitSelect={addSerializedUnitFromSearch}
                    onProductSelect={pickProduct}
                    canSellSerializedUnits={standalone}
                  />
                ) : (
                  <PosProductSearch
                    ref={productSearchRef}
                    inputRef={searchInputRef}
                    query={searchQuery}
                    persistedDraftRef={searchQueryRef}
                    onQueryChange={updateSearchQuery}
                    results={searchResults}
                    searching={searching}
                    selectedCode={selectedProductCode}
                    sellWholesale={sellWholesale}
                    retailByCode={retailByCode}
                    routeMarkupPerUnit={routeMarkupPerUnit}
                    onSelect={pickProduct}
                    onBarcodeEnter={handleBarcodeEnter}
                    barcodeEnabled={enableBarcodeScanner}
                    stockDisplayMode={stockDisplayMode}
                    posSalesConfig={posSalesConfig}
                    picksDisabled={posSearchSuspended}
                    dropdownSuppressed={suppressProductSearchDropdown}
                  />
                )
              )}
              <div className="space-y-1">
                <PosLabel>Description</PosLabel>
                <input
                  className={fieldInput}
                  value={lineForm.description}
                  readOnly
                  placeholder="Select from search"
                />
                {selectedProductStockLabel ? (
                  <p className="mt-0.5 text-[10px] font-medium text-[var(--theme-accent-text)]">
                    {selectedProductStockLabel}
                  </p>
                ) : null}
              </div>
            </div>
            {isConfiguredService(selectedProduct) ? (
              <div className="col-span-2 space-y-1">
                <PosLabel>Casuals who did the job</PosLabel>
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-[var(--theme-border)] p-2">
                  {serviceLaborers.map((laborer) => {
                    const selected = (lineForm.service_casuals || []).some(
                      (row) => Number(row.service_laborer_id) === Number(laborer.id),
                    );
                    const current = (lineForm.service_casuals || []).find(
                      (row) => Number(row.service_laborer_id) === Number(laborer.id),
                    );
                    return (
                      <label key={laborer.id} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={busy}
                          onChange={(event) => {
                            setLineForm((previous) => {
                              const existing = Array.isArray(previous.service_casuals) ? previous.service_casuals : [];
                              const next = event.target.checked
                                ? [...existing, { service_laborer_id: Number(laborer.id), amount: "" }]
                                : existing.filter((row) => Number(row.service_laborer_id) !== Number(laborer.id));
                              return {
                                ...previous,
                                service_casuals: next,
                                service_laborer_id: next[0] ? String(next[0].service_laborer_id) : "",
                              };
                            });
                          }}
                        />
                        <span className="min-w-0 flex-1">
                          {laborer.full_name}
                          {laborer.level_name ? ` · ${laborer.level_name}` : ""}
                        </span>
                        {selected ? (
                          <input
                            className={`${fieldInput} w-20`}
                            type="number"
                            min="0.01"
                            step="0.01"
                            placeholder="Pay"
                            value={current?.amount ?? ""}
                            onChange={(event) => {
                              const amount = event.target.value;
                              setLineForm((previous) => ({
                                ...previous,
                                service_casuals: (previous.service_casuals || []).map((row) =>
                                  Number(row.service_laborer_id) === Number(laborer.id)
                                    ? { ...row, amount }
                                    : row,
                                ),
                              }));
                            }}
                          />
                        ) : null}
                      </label>
                    );
                  })}
                </div>
                {serviceLaborersError ? (
                  <p className="text-[10px] text-red-700">{serviceLaborersError}</p>
                ) : null}
                {!serviceLaborersLoading && !serviceLaborersError && serviceLaborers.length === 0 ? (
                  <p className="theme-subtext text-[10px]">
                    Add an active casual before selling a service.
                  </p>
                ) : null}
              </div>
            ) : null}
            {isConfiguredService(selectedProduct) &&
            serviceComponentRecipe(selectedProduct).length ? (
              <div className="col-span-2 space-y-1">
                <PosLabel>Actual materials used</PosLabel>
                <div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border border-[var(--theme-border)] p-2">
                  {serviceComponentRecipe(selectedProduct).map((component) => {
                    const code = String(component.product_code);
                    const usage = Array.isArray(lineForm.service_components_used)
                      ? lineForm.service_components_used
                      : serviceUsageForForm(selectedProduct);
                    const current = usage.find(
                      (row) =>
                        String(row.product_code).toLowerCase() === code.toLowerCase(),
                    );
                    const material = productByCode[code];
                    return (
                      <div
                        key={code}
                        className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold">
                            {material?.product_name ?? component.product_name ?? code}
                          </p>
                          {material?.product_name || component.product_name ? (
                            <p className="theme-subtext truncate text-[10px]">{code}</p>
                          ) : null}
                        </div>
                        <input
                          className={`${fieldInput} px-2 py-1.5 text-right`}
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          aria-label={`Actual quantity used for ${code}`}
                          value={current?.quantity ?? "0"}
                          disabled={busy}
                          onChange={(event) =>
                            setLineForm((previous) => ({
                              ...previous,
                              service_components_used: serviceUsageForForm(
                                selectedProduct,
                                previous.service_components_used,
                              ).map((row) =>
                                String(row.product_code).toLowerCase() ===
                                code.toLowerCase()
                                  ? { ...row, quantity: event.target.value }
                                  : row,
                              ),
                            }))
                          }
                        />
                      </div>
                    );
                  })}
                </div>
                <p className="theme-subtext text-[10px]">
                  Quantities are per service; enter zero for materials not used.
                </p>
              </div>
            ) : null}
            {isConfiguredService(selectedProduct) &&
            productUsesExpenses(selectedProduct) ? (
              <div className="col-span-2 space-y-1">
                <PosLabel>Outside items (optional)</PosLabel>
                <div className="space-y-2 rounded-lg border border-[var(--theme-border)] p-2">
                  {(Array.isArray(lineForm.service_expenses)
                    ? lineForm.service_expenses
                    : []
                  ).map((expense, index) => {
                    const hasCasuals = Array.isArray(lineForm.service_casuals) && lineForm.service_casuals.length > 0;
                    return (
                    <div
                      key={`service-expense-${index}`}
                      className="space-y-2 rounded border border-[var(--theme-border)] p-2"
                    >
                      <div className="grid grid-cols-[minmax(0,1fr)_5rem_6rem_auto] items-center gap-2">
                      <input
                        className={`${fieldInput} px-2 py-1.5`}
                        type="text"
                        maxLength={200}
                        aria-label={`Expense description ${index + 1}`}
                        placeholder="Item"
                        value={expense.description ?? ""}
                        disabled={busy}
                        onChange={(event) =>
                          setLineForm((previous) => ({
                            ...previous,
                            service_expenses: serviceExpensesForForm(
                              previous.service_expenses,
                            ).map((row, rowIndex) =>
                              rowIndex === index
                                ? { ...row, description: event.target.value }
                                : row,
                            ),
                          }))
                        }
                      />
                      <input
                        className={`${fieldInput} px-2 py-1.5 text-right`}
                        type="number"
                        min="0.01"
                        step="any"
                        inputMode="decimal"
                        aria-label={`Expense quantity ${index + 1}`}
                        placeholder="Qty"
                        value={expense.quantity ?? "1"}
                        disabled={busy}
                        onChange={(event) =>
                          setLineForm((previous) => ({
                            ...previous,
                            service_expenses: serviceExpensesForForm(
                              previous.service_expenses,
                            ).map((row, rowIndex) =>
                              rowIndex === index
                                ? { ...row, quantity: event.target.value }
                                : row,
                            ),
                          }))
                        }
                      />
                      <input
                        className={`${fieldInput} px-2 py-1.5 text-right`}
                        type="number"
                        min="0.01"
                        max="1000000000"
                        step="any"
                        inputMode="decimal"
                        aria-label={`Expense amount ${index + 1}`}
                        placeholder="Amount"
                        value={expense.amount ?? ""}
                        disabled={busy}
                        onChange={(event) =>
                          setLineForm((previous) => ({
                            ...previous,
                            service_expenses: serviceExpensesForForm(
                              previous.service_expenses,
                            ).map((row, rowIndex) =>
                              rowIndex === index
                                ? { ...row, amount: event.target.value }
                                : row,
                            ),
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="rounded border border-[var(--theme-border)] px-2 py-1.5 text-xs"
                        aria-label={`Remove expense ${index + 1}`}
                        disabled={busy}
                        onClick={() =>
                          setLineForm((previous) => ({
                            ...previous,
                            service_expenses: serviceExpensesForForm(
                              previous.service_expenses,
                            ).filter((_, rowIndex) => rowIndex !== index),
                          }))
                        }
                      >
                        Remove
                      </button>
                      </div>
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={expense.is_paid === false}
                          disabled={busy}
                          onChange={(event) =>
                            setLineForm((previous) => ({
                              ...previous,
                              service_expenses: serviceExpensesForForm(
                                previous.service_expenses,
                              ).map((row, rowIndex) =>
                                rowIndex === index
                                  ? { ...row, is_paid: !event.target.checked }
                                  : row,
                              ),
                            }))
                          }
                        />
                        Unpaid, taken from supplier
                      </label>
                      {expense.is_paid === false ? (
                        <select
                          className={`${fieldInput} px-2 py-1.5`}
                          aria-label={`Supplier ${index + 1}`}
                          value={expense.supplier_id ?? ""}
                          disabled={busy}
                          onChange={(event) =>
                            setLineForm((previous) => ({
                              ...previous,
                              service_expenses: serviceExpensesForForm(
                                previous.service_expenses,
                              ).map((row, rowIndex) =>
                                rowIndex === index
                                  ? { ...row, supplier_id: event.target.value }
                                  : row,
                              ),
                            }))
                          }
                        >
                          <option value="">Taken from supplier</option>
                          {serviceSuppliers.map((supplier) => (
                            <option key={supplier.id} value={supplier.id}>
                              {supplier.supplier_name || supplier.name}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      {hasCasuals ? (
                        <label className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={expense.taken_by_casuals === true}
                            disabled={busy}
                            onChange={(event) =>
                              setLineForm((previous) => ({
                                ...previous,
                                service_expenses: serviceExpensesForForm(
                                  previous.service_expenses,
                                ).map((row, rowIndex) =>
                                  rowIndex === index
                                    ? { ...row, taken_by_casuals: event.target.checked }
                                    : row,
                                ),
                              }))
                            }
                          />
                          Taken by casuals
                        </label>
                      ) : null}
                      {expense.taken_by_casuals === true ? null : (
                        <input
                          className={`${fieldInput} px-2 py-1.5`}
                          type="text"
                          maxLength={120}
                          aria-label={`Taken by ${index + 1}`}
                          placeholder="Who took it"
                          value={expense.taken_by_name ?? ""}
                          disabled={busy}
                          onChange={(event) =>
                            setLineForm((previous) => ({
                              ...previous,
                              service_expenses: serviceExpensesForForm(
                                previous.service_expenses,
                              ).map((row, rowIndex) =>
                                rowIndex === index
                                  ? { ...row, taken_by_name: event.target.value }
                                  : row,
                              ),
                            }))
                          }
                        />
                      )}
                    </div>
                    );
                  })}
                  <button
                    type="button"
                    className="rounded border border-[var(--theme-border)] px-2 py-1.5 text-xs font-medium"
                    disabled={
                      busy ||
                      (Array.isArray(lineForm.service_expenses) &&
                        lineForm.service_expenses.length >= 50)
                    }
                    onClick={() =>
                      setLineForm((previous) => ({
                        ...previous,
                        service_expenses: [
                          ...serviceExpensesForForm(previous.service_expenses),
                          {
                            description: "",
                            amount: "",
                            quantity: "1",
                            is_paid: true,
                            supplier_id: "",
                            taken_by_casuals: Array.isArray(previous.service_casuals) && previous.service_casuals.length > 0,
                            taken_by_name: "",
                          },
                        ],
                      }))
                    }
                  >
                    Add outside item
                  </button>
                </div>
              </div>
            ) : null}
            <div className="col-span-2 space-y-1">
              <PosLabel>Package</PosLabel>
              <input
                className={`${INPUT_READONLY_CLASS} px-2 py-1.5`}
                value={lineForm.package}
                readOnly
                placeholder="Set from product UOM"
              />
              {selectedProduct && lineForm.package ? (
                <p className="theme-subtext mt-0.5 text-[10px]">
                  Set automatically from UOM and retail package tiers
                </p>
              ) : null}
            </div>
            <div className="col-span-2 space-y-1">
              {(!editingLineId || lineForm.retail_quantity_unit) &&
              qtyFieldMeta?.quantityOptions?.length > 1 ? (
                <>
                  <PosLabel>Quantity unit</PosLabel>
                  <select
                    className={fieldInput}
                    value={activeRetailQuantityUnit ?? ""}
                    disabled={busy || !selectedProduct}
                    onChange={(event) =>
                      setLineForm((previous) => ({
                        ...previous,
                        retail_quantity_unit: event.target.value,
                      }))
                    }
                  >
                    {qtyFieldMeta.quantityOptions.map((option) => (
                      <option key={option.unit} value={option.unit}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
              {qtyFieldMeta?.packageOptions?.length > 1 ? (
                <>
                  <PosLabel>Retail package</PosLabel>
                  <select
                    className={fieldInput}
                    value={lineForm.retail_measure_level}
                    disabled={busy || !selectedProduct}
                    onChange={(event) => {
                      const option = qtyFieldMeta.packageOptions.find(
                        (candidate) => candidate.level === event.target.value,
                      );
                      setLineForm((previous) => ({
                        ...previous,
                        retail_measure_level: event.target.value,
                        package: option?.label ?? previous.package,
                      }));
                    }}
                  >
                    {qtyFieldMeta.packageOptions.map((option) => (
                      <option key={option.level} value={option.level}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
              <PosLabel>{qtyFieldMeta?.label ?? "Quantity"}</PosLabel>
              <input
                ref={qtyInputRef}
                type="number"
                min={qtyFieldMeta?.min ?? "0"}
                step={qtyFieldMeta?.step ?? "any"}
                className={fieldInput}
                value={lineForm.quantity}
                disabled={busy || !selectedProduct}
                onChange={(e) =>
                  setLineForm((p) => ({ ...p, quantity: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    if (e.repeat) return;
                    e.preventDefault();
                    lineFormQtyCommitRef.current = e.currentTarget.value;
                    handleQuantityEnter();
                  }
                }}
              />
              {selectedProduct && qtyFieldMeta?.hint ? (
                <p className="theme-subtext mt-0.5 text-[10px]">{qtyFieldMeta.hint}</p>
              ) : null}
              {stockDeductionHint ? (
                <p className="mt-0.5 text-[10px] font-medium text-[var(--theme-accent-text)]">
                  {stockDeductionHint}
                </p>
              ) : null}
              {lineStockMessage ? (
                <p className="mt-0.5 text-[10px] font-medium text-red-700">{lineStockMessage}</p>
              ) : null}
            </div>
            {showLineDiscountField &&
            !productSellsByAmount(selectedProduct) &&
            !productIsService(selectedProduct) ? (
              <div className="col-span-2 space-y-1">
                <PosLabel>{lineDiscountInputLabel(capabilities?.module_settings, { canAutoApprove: canAutoApproveDiscount })}</PosLabel>
                <input
                  ref={discountInputRef}
                  className={`${fieldInput} font-semibold text-[var(--theme-primary)] disabled:cursor-not-allowed theme-input-readonly`}
                  type="number"
                  min="0"
                  step="any"
                  value={lineForm.discount}
                  readOnly={!canEditManualLineDiscount()}
                  disabled={busy || !selectedProduct || !canEditManualLineDiscount()}
                  onChange={(e) => setLineForm((p) => ({ ...p, discount: e.target.value }))}
                  onKeyDown={canEditManualLineDiscount() ? handleDiscountEnter : undefined}
                />
                {productHasConfiguredDiscount(selectedProduct) ? (
                  <p className="theme-subtext mt-0.5 text-[10px]">
                    From product: {formatProductDiscountLabel(selectedProduct)}
                  </p>
                ) : discountApprovalActive || allowEditLineDiscount ? (
                  <p className="theme-subtext mt-0.5 text-[10px]">
                    Discount is saved on this line; manager approval is requested when you save the order.
                  </p>
                ) : (
                  <p className="theme-subtext mt-0.5 text-[10px]">
                    Applied automatically from product settings.
                  </p>
                )}
              </div>
            ) : null}
            <div className="col-span-2 space-y-1">
              <PosLabel>{unitPriceLabel}</PosLabel>
              <input
                ref={unitPriceRef}
                className={`${fieldInput} ${!allowEditSelectedUnitPrice ? "theme-input-readonly cursor-not-allowed" : ""} ${unitPriceAdjustmentError ? "border-red-500" : ""}`}
                type="number"
                min={productIsService(selectedProduct) ? servicePriceMinimum : "0"}
                step="any"
                value={lineForm.unit_price}
                aria-invalid={Boolean(unitPriceAdjustmentError)}
                readOnly={!allowEditSelectedUnitPrice || productSellsByAmount(selectedProduct)}
                disabled={!allowEditSelectedUnitPrice || productSellsByAmount(selectedProduct) || busy || !selectedProduct}
                onChange={(e) => {
                  if (!allowEditSelectedUnitPrice || productSellsByAmount(selectedProduct)) return;
                  setUnitPriceTouched(true);
                  setLineForm((p) => ({ ...p, unit_price: e.target.value }));
                }}
                onKeyDown={allowEditSelectedUnitPrice && !productSellsByAmount(selectedProduct) ? handleUnitPriceEnter : undefined}
              />
              {productIsService(selectedProduct) ? (
                <p
                  className={`text-[10px] ${unitPriceAdjustmentError ? "text-red-600" : "theme-subtext"}`}
                  role={unitPriceAdjustmentError ? "alert" : undefined}
                >
                  {unitPriceAdjustmentError ??
                    `You may enter a higher agreed price; minimum is ${formatSaleKes(servicePriceMinimum)}.`}
                </p>
              ) : sellingPriceAdjustmentMode && selectedProduct ? (
                <p
                  className={`text-[10px] ${unitPriceAdjustmentError ? "text-red-600" : "theme-subtext"}`}
                  role={unitPriceAdjustmentError ? "alert" : undefined}
                >
                  {unitPriceAdjustmentError ??
                    (priceAdjustmentRange?.max != null
                      ? `Allowed: ${formatSaleKes(priceAdjustmentRange.min)} - ${formatSaleKes(priceAdjustmentRange.max)}.`
                      : sellingPriceAdjustmentPolicy.decreaseAllowed
                        ? "No percentage cap is configured."
                        : `Price must be at least ${formatSaleKes(priceAdjustmentBase)}.`)}
                </p>
              ) : null}
              {!productIsService(selectedProduct) &&
              !standalone &&
              posSalesConfig.allowEditUnitPrice &&
              sellingPriceAdjustmentPolicy.enabled &&
              !canUpdateSellingPrice ? (
                <p className="theme-subtext text-[10px]">
                  Your role needs the selling-price update permission to change this price.
                </p>
              ) : null}
            </div>
            <div className="col-span-2 flex flex-wrap gap-3 pt-1">
              {productMixturesEnabled && mixtureDraft.length > 0 ? (
                <div className="w-full rounded-lg border border-violet-200 bg-violet-50 p-3 text-xs text-violet-900">
                  <p className="font-semibold">Mixture in progress</p>
                  <p className="mt-1">
                    {mixtureDraft.map((component) => `${component.product_name}: KES ${component.amount.toFixed(2)}`).join(" + ")}
                  </p>
                  <p className="mt-1">
                    Total KES {mixtureDraft.reduce((sum, component) => sum + component.amount, 0).toFixed(2)} · minimum total KES {mixtureDraft[0].minimum_amount.toFixed(2)}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={mixtureBusy || !productSellsByAmount(selectedProduct) || !selectedProduct || editingLineId}
                      onClick={addSelectedProductToMixture}
                      className="theme-secondary-btn rounded px-3 py-1.5 font-semibold disabled:opacity-50"
                    >
                      Add selected amount to mixture
                    </button>
                    <button
                      type="button"
                      disabled={mixtureBusy || mixtureDraft.length < 2}
                      onClick={() => void finishMixture()}
                      className="theme-primary-btn rounded px-3 py-1.5 font-semibold disabled:opacity-50"
                    >
                      {mixtureBusy ? "Adding…" : "Add mixture to cart"}
                    </button>
                    <button
                      type="button"
                      disabled={mixtureBusy}
                      onClick={() => {
                        setMixtureDraft([]);
                        setMixtureDraftId(null);
                      }}
                      className="theme-secondary-btn rounded px-3 py-1.5 font-semibold disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : productMixturesEnabled &&
                productSellsByAmount(selectedProduct) &&
                !selectedProduct?.track_imei &&
                !editingLineId ? (
                <button
                  type="button"
                  disabled={busy || lineBusy || addLineBlocked}
                  onClick={addSelectedProductToMixture}
                  className="theme-secondary-btn w-full rounded-lg px-4 py-2 text-sm font-bold"
                >
                  Start mixture with this item
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy || lineBusy || addLineBlocked || mixtureDraft.length > 0}
                onMouseDown={(e) => {
                  // Keep focus from jumping to qty mid-click (search park schedules qty focus).
                  e.preventDefault();
                }}
                onClick={() => void handleAddLine()}
                className="theme-primary-btn pos-add-line-btn flex min-w-[8rem] flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-bold uppercase shadow-sm disabled:opacity-50"
              >
                <span className="text-base">{editingLineId ? "✓" : "+"}</span>
                {lineBusy ? (editingLineId ? "Updating…" : "Adding…") : editingLineId ? "Update" : "Add"}
              </button>
              {editingLineId ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancelEdit}
                  className="theme-secondary-btn flex min-w-[7rem] flex-1 items-center justify-center gap-1 rounded py-2 text-xs font-bold uppercase disabled:opacity-50"
                >
                  Cancel
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy}
                onClick={(e) => {
                  e.preventDefault();
                  void handleRefresh();
                }}
                className="theme-secondary-btn pos-refresh-btn flex min-w-[7rem] flex-1 items-center justify-center gap-1 rounded-lg py-2 text-xs font-bold uppercase shadow-sm disabled:opacity-50"
              >
                <span className="text-base leading-none" aria-hidden>
                  ↻
                </span>{" "}
                Refresh
              </button>
            </div>
            {showCartPaymentPrompts ? (
              <div className="col-span-2 -mx-4">
                <PosCartPaymentOptions
                  cart={cart}
                  busy={busy}
                  amountDue={cartSummary.amountDue}
                  allowPartialPayment={false}
                  enableVouchers={enableVouchers}
                  enablePoints={enableRedeemablePoints}
                  enableMpesa={enableMpesaOnPos}
                  enableStkPush={enableStkPushOnPos}
                  embedded={!standalone}
                  onCartUpdated={setCart}
                  onMessage={setStatusMessage}
                  onPaymentApplied={() => {
                    openPaymentDialog();
                  }}
                  onCompleteOrder={(updatedCart, options) =>
                    void handleMpesaOrderComplete(updatedCart, options)
                  }
                  kraFiscalize={kraFiscalizeOnPosCheckout}
                />
              </div>
            ) : null}
          </div>
          </div>
        </div>

        {/* Right — cart grid */}
        <div className="pos-cart-panel flex min-h-0 flex-1 flex-col self-stretch bg-[var(--theme-page-bg)]">
          {showCartToolbar ? (
          <div className="pos-cart-toolbar flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--theme-border)] px-4 py-2.5">
            {!standalone ? (
              <>
                {heldOrdersCount > 0 ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      parkScanForOverlay();
                      setHeldOrdersOpen(true);
                    }}
                    className={cartToolbarBtnClassName}
                  >
                    Held orders
                    <span className="inline-flex min-w-[1rem] items-center justify-center rounded-full bg-[var(--theme-primary)] px-1.5 py-0.5 text-[9px] font-bold leading-none text-white">
                      {heldOrdersCount > 99 ? "99+" : heldOrdersCount}
                    </span>
                  </button>
                ) : null}
                {requireTillFloat && activeSession ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setSessionError(null);
                        setFloatDetailsOpen(true);
                      }}
                      className={cartToolbarBtnClassName}
                    >
                      Float details
                    </button>
                    <button
                      type="button"
                      disabled={busy || sessionBusy}
                      onClick={() => {
                        setSessionError(null);
                        setRecordExpenseOpen(true);
                      }}
                      className={cartToolbarBtnClassName}
                    >
                      Record expense
                    </button>
                  </>
                ) : null}
                <Link
                  href={buildExpensesHref()}
                  data-pos-leave-ignore="true"
                  className={cartToolbarBtnClassName}
                >
                  Expenses
                </Link>
              </>
            ) : null}
            {!standalone && requireTillFloat && activeSession && hasPosTill ? (
              <>
                <button
                  type="button"
                  disabled={busy || sessionBusy}
                  onClick={() => void handleOpenXReport()}
                  className={cartToolbarBtnClassName}
                >
                  X report
                </button>
                <button
                  type="button"
                  disabled={busy || sessionBusy}
                  onClick={() => void handleOpenCloseSession()}
                  className={cartToolbarBtnClassName}
                >
                  Close session
                </button>
                <button
                  type="button"
                  disabled={busy || sessionBusy}
                  onClick={() => void handleSuspendSession()}
                  className={cartToolbarBtnClassName}
                >
                  Suspend
                </button>
              </>
            ) : null}
          </div>
          ) : null}
          {instantAutoEditSync && isCartEditSession && !cartResubmitMessage ? (
            <div className={showCartToolbar ? "px-3 pt-3" : "px-3 pt-2"}>
              <div
                className={`mb-3 rounded-lg border px-3 py-2.5 text-sm ${
                  previousOrderEditReadyToPrint
                    ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                    : kraEditBackgroundFiscalize
                      ? "border-amber-200 bg-amber-50 text-amber-950"
                      : "border-sky-200 bg-sky-50 text-sky-950"
                }`}
              >
                <p className="text-xs leading-relaxed">
                  {previousOrderEditReadyToPrint ? (
                    <>
                      Cash Sales #{formatPosBrowseLabel(cart)} saved on server.{" "}
                      <strong>Print the revised receipt</strong> — Alt+P or Reprint
                      {kraEditBackgroundFiscalize
                        ? " (without waiting for the fiscal QR)."
                        : "."}
                    </>
                  ) : kraEditBackgroundFiscalize ? (
                    <>
                      Revising Cash Sales #{formatPosBrowseLabel(cart)}. Edits sync in the
                      background — KRA credit notes balance when the order syncs online.{" "}
                      <strong>Alt+P</strong> (or Reprint): if the bill changed, enter the
                      top-up/return method, then print without the fiscal QR. F10 is not
                      required.
                      {editAutosaveBusy
                        ? syncProgress?.message
                          ? ` ${syncProgress.message}`
                          : " Saving…"
                        : null}
                    </>
                  ) : (
                    <>
                      Revising Cash Sales #{formatPosBrowseLabel(cart)}. Edits save instantly.
                      When finished, print with Alt+P or Reprint.
                      {editAutosaveBusy
                        ? syncProgress?.message
                          ? ` ${syncProgress.message}`
                          : " Saving…"
                        : null}
                    </>
                  )}
                </p>
              </div>
            </div>
          ) : null}
          {isEditableResubmit || cartResubmitMessage ? (
            <div className={showCartToolbar ? "px-3 pt-3" : "px-3 pt-2"}>
              {cartResubmitMessage ? (
                <div
                  className={`mb-3 rounded-lg border px-3 py-2.5 text-sm ${
                    advisedDiscountReady && matchesAdvisedDiscounts
                      ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                      : "border-amber-300 bg-amber-50 text-amber-950"
                  }`}
                >
                  <p className="text-xs leading-relaxed">{cartResubmitMessage}</p>
                </div>
              ) : null}
              {isEditableResubmit && advisedDiscountLines.length > 0 && !advisedDiscountReady ? (
                <PosAdvisedDiscountPanel
                  lines={advisedDiscountLines}
                  applying={applyingAdvisedDiscounts}
                  onApply={() => void applyAdvisedDiscountsToCart()}
                />
              ) : null}
            </div>
          ) : null}
          <div
            ref={cartLinesScrollRef}
            className={`pos-cart-table-wrap min-h-0 flex-1${
              classicLayout ? " overflow-hidden" : " overflow-auto"
            }${
              showCartToolbar ? " p-3" : " pos-cart-table-wrap--flush"
            }`}
            onDoubleClick={
              standalone && !classicLayout
                ? (e) => {
                    const t = e.target;
                    if (!(t instanceof Element)) return;
                    if (t.closest("button, input, a, select, textarea, label, table")) return;
                    void startFreshWorkspace();
                  }
                : undefined
            }
          >
            {classicLayout ? (
              <ClassicPosCartTable
                tableScrollRef={classicCartTableScrollRef}
                lines={cart?.lines ?? []}
                productByCode={productByCode}
                selectedLineId={selectedLineId}
                onSelectLine={(lineId) => handleClassicSelectLine(lineId)}
                orderCaption={classicOrderCaption}
                showOrderNav
                orderNavLocked={!enablePosOrderEdit}
                orderNavHint={
                  enablePosOrderEdit
                    ? null
                    : "← previous orders require Platform → Sales behaviour → Allow editing completed POS orders"
                }
                canGoPrevious={classicCanGoPrevious}
                canGoNext={classicCanGoNext}
                onPreviousOrder={() => void classicGoPreviousOrder()}
                onNextOrder={() => void classicGoNextOrder()}
                orderNo={editOrderNo}
                onOrderNoChange={(value) => {
                  orderNoUserEditedRef.current = true;
                  setEditOrderNo(value);
                  setOrderEditError(null);
                  if (!String(value ?? "").trim() || looksLikePosOrderNumberLookup(value)) {
                    clearOrderNameSearch();
                  }
                }}
                onOrderNoSubmit={() => {
                  if (!enablePosOrderEdit) {
                    setStatusMessage(
                      "Enable “Allow editing completed POS orders” under Platform → Sales behaviour. Loading a previous receipt restores stock immediately; a KRA credit note is issued in the background when the original sale was fiscalized.",
                    );
                    return;
                  }
                  void handleEditSelectedOrder();
                }}
                orderNameResults={orderNameResults}
                orderNameLoading={orderNameLoading}
                orderNameHighlight={orderNameHighlight}
                onOrderNameHighlightChange={setOrderNameHighlight}
                onOrderNameSelect={(row) => void handleSelectOrderNameResult(row)}
                onOrderNameDismiss={() => {
                  if (!orderNameLoading) clearOrderNameSearch();
                }}
                orderNavError={orderEditError}
                showRetailModeHint={posSalesConfig.enableRetailPricing}
                sellAtRetail={retailPricingSession}
                onToggleRetailMode={() => toggleRetailWholesaleMode()}
                replacingLineId={replacingLineId}
                swapDraftLineId={swapDraft?.lineId ?? null}
                swapDraftQty={swapDraft?.quantity ?? ""}
                swapLinePreview={swapLinePreview}
                swapLineQtyRef={swapLineQtyRef}
                onScanCodeClick={(lineId) => beginReplaceCartLine(lineId)}
                selectionEnabled
                selectedLineIds={selectedLineIds}
                allLinesSelected={allCartLinesSelected((cart?.lines ?? []).map((l) => l.id))}
                someLinesSelected={someCartLinesSelected((cart?.lines ?? []).map((l) => l.id))}
                onToggleAllLines={(checked) =>
                  toggleAllCartLinesOnPage(checked, (cart?.lines ?? []).map((l) => l.id))
                }
                onToggleLineSelect={(lineId) => toggleCartLineSelect(lineId)}
                busy={cartInteractionBusy}
                lineBusy={lineBusy}
                showLineDiscount={showLineDiscountField}
                formatQty={(line) => {
                  const productMeta = productByCode[line.product_code];
                  const uom = productMeta?.uom;
                  return uom
                    ? formatSaleLineQtyDisplay(line.quantity, uom, {
                        isRetailLine: Number(line.on_wholesale_retail) === 1,
                        retailMeasureLevel: line.retail_measure_level,
                      })
                    : formatMixedStockDisplay(line.quantity, 1).text;
                }}
                lineEntryQty={(line) => {
                  const productMeta = productByCode[line.product_code];
                  if (!productMeta) return String(line.quantity ?? "");
                  return posEntryQtyFromCartLine(
                    line,
                    productMeta,
                    getRetailPackage(line.product_code),
                  );
                }}
                lineQtyUnit={(line) => {
                  const productMeta = productByCode[line.product_code];
                  // F12 only previews the session unit on the focused qty line —
                  // never flash kg/bags across the whole cart.
                  const lineKey = cartLineRef(line) ?? line.id;
                  const isFocusedQtyLine =
                    focusedCartQtyLineId != null &&
                    (sameLineId(focusedCartQtyLineId, lineKey) ||
                      cartLineMatchesRef(line, focusedCartQtyLineId));
                  const sessionIsRetail = isPosRetailSession(sellWholesale);
                  const sessionDiffers =
                    isFocusedQtyLine &&
                    posSalesConfig.enableRetailPricing &&
                    cartLineRetailStockFlag(line) !== sessionIsRetail;
                  const previewLine = sessionDiffers
                    ? {
                        ...line,
                        on_wholesale_retail: sessionIsRetail ? 1 : 0,
                      }
                    : line;
                  return (
                    posCartLineEntryUnitLabel(
                      previewLine,
                      productMeta ?? null,
                      getRetailPackage(line.product_code),
                    ) || "pcs"
                  );
                }}
                onSetQty={(line, value) => void setCartLineEntryQuantity(line, value)}
                onQtyFocus={(line) => {
                  // Incomplete swap (code clicked, no replacement yet) blocks qty
                  // Enter with "finish swap first". Drop it when the cashier focuses
                  // qty — they want to edit quantity, not swap.
                  if (
                    (replacingLineIdRef.current || replaceTargetSnapshotRef.current) &&
                    !swapDraftRef.current?.product
                  ) {
                    clearSwapChrome();
                  }
                  const id = cartLineRef(line) ?? line.id;
                  focusedCartQtyLineIdRef.current = id;
                  setFocusedCartQtyLineId(id);
                  setSelectedLineId(id);
                }}
                onQtyBlur={(line) => {
                  window.setTimeout(() => {
                    const active =
                      typeof document !== "undefined" ? document.activeElement : null;
                    if (
                      active instanceof HTMLElement &&
                      active.classList.contains("classic-pos-line-qty-input")
                    ) {
                      return;
                    }
                    const id = cartLineRef(line) ?? line.id;
                    if (
                      focusedCartQtyLineIdRef.current != null &&
                      (sameLineId(focusedCartQtyLineIdRef.current, id) ||
                        cartLineMatchesRef(line, focusedCartQtyLineIdRef.current))
                    ) {
                      focusedCartQtyLineIdRef.current = null;
                      setFocusedCartQtyLineId(null);
                    }
                  }, 0);
                }}
                lineForceSameQtyCommit={(line) => {
                  const lineKey = cartLineRef(line) ?? line.id;
                  const isFocusedQtyLine =
                    focusedCartQtyLineId != null &&
                    (sameLineId(focusedCartQtyLineId, lineKey) ||
                      cartLineMatchesRef(line, focusedCartQtyLineId));
                  return Boolean(
                    isFocusedQtyLine &&
                      posSalesConfig.enableRetailPricing &&
                      cartLineRetailStockFlag(line) !==
                        isPosRetailSession(sellWholesale),
                  );
                }}
                onSwapDraftQtyChange={(line, value) => handleSwapDraftQtyChange(line, value)}
                linePackage={(line) => {
                  const productMeta = productByCode[line.product_code];
                  const uom = productMeta?.uom;
                  return uom
                    ? uomCompactPackageLabel(uom)
                    : (line.uom ?? productMeta?.packaging_label ?? "—");
                }}
                formatMoney={(value) =>
                  formatOrgNumber(value || 0)
                }
                lineUnitPrice={(line) => {
                  const productMeta = productByCode[line.product_code];
                  const uom = productMeta?.uom;
                  const isRetailLine = Number(line.on_wholesale_retail) === 1;
                  return formatOrgNumber(
                    cartLineDisplayUnitPrice(line, uom, isRetailLine, {
                      cashRound: enablePosCashRounding,
                    }),
                  );
                }}
                lineDiscount={(line) => {
                  const productMeta = productByCode[line.product_code];
                  return (
                    productMeta
                      ? cartLineEnteredDiscountPerUnit(
                          line,
                          productMeta,
                          getRetailPackage(line.product_code),
                        )
                      : lineDiscountPerUnit(line.discount_given, line.quantity)
                  ).toLocaleString();
                }}
                lineAmount={(line) =>
                  posDisplayCartLineAmount(
                    line.amount,
                    (cart?.lines ?? []).map((l) => l.amount),
                    {
                      cashRound: enablePosCashRounding,
                      orderDiscount: cartSummary.orderDiscount,
                    },
                  ).toLocaleString()
                }
                scanSearch={
                  serializedInventoryEnabled ? (
                    <ImeiOnlyPosSearch
                      query={searchQuery}
                      inputRef={searchInputRef}
                      onQueryChange={updateSearchQuery}
                      products={searchResults}
                      serializedUnits={serializedSearchResults}
                      productSearching={searching}
                      serializedSearching={serializedSearching}
                      serializedSearchError={serializedSearchError}
                      onSerializedUnitSelect={addSerializedUnitFromSearch}
                      onProductSelect={pickProduct}
                      canSellSerializedUnits={standalone}
                    />
                  ) : (
                    <PosProductSearch
                      ref={productSearchRef}
                      variant="classic"
                      inputRef={searchInputRef}
                      query={searchQuery}
                      persistedDraftRef={searchQueryRef}
                      onQueryChange={(value) => {
                        const next = String(value ?? "");
                        const parked = selectedProductRef.current;
                        if (
                          parked &&
                          next.trim() !== "" &&
                          next.trim().toLowerCase() !== String(parked.product_code ?? "").trim().toLowerCase()
                        ) {
                          setSelectedProduct(null);
                          selectedProductRef.current = null;
                          setSelectedProductCode(null);
                          setLineForm((p) => ({
                            ...p,
                            product_code: "",
                            description: "",
                            package: "",
                            unit_price: "",
                          }));
                        }
                        updateSearchQuery(next);
                      }}
                      results={searchResults}
                      searching={searching}
                      selectedCode={selectedProductCode}
                      sellWholesale={sellWholesale}
                      retailByCode={retailByCode}
                      routeMarkupPerUnit={routeMarkupPerUnit}
                      sellFromShop={sellFromShop}
                      onSelect={pickProduct}
                      onBarcodeEnter={handleBarcodeEnter}
                      onEscapeKey={replacingLineId ? cancelReplaceCartLine : null}
                      barcodeEnabled={enableBarcodeScanner}
                      stockDisplayMode={stockDisplayMode}
                      posSalesConfig={posSalesConfig}
                      picksDisabled={posSearchSuspended}
                      dropdownSuppressed={suppressProductSearchDropdown}
                    />
                  )
                }
                qtyRef={qtyInputRef}
                entryDescription={lineForm.description}
                entryPackage={lineForm.package}
                entryQty={lineForm.quantity}
                entryQtyUnit={qtyFieldMeta?.unit ?? ""}
                entryUnitPrice={lineForm.unit_price}
                entryAmount={
                  entryRowComputed
                    ? (enablePosCashRounding
                        ? roundLightStoresAmount(entryRowComputed.lineAmount)
                        : entryRowComputed.lineAmount)
                    : 0
                }
                entryReady={Boolean(selectedProduct && lineForm.product_code && !replacingLineId)}
                onEntryQtyChange={(value) =>
                  setLineForm((p) => ({ ...p, quantity: value }))
                }
                onEntryQtyCommit={() => {
                  if (qtyInputRef.current?.value != null) {
                    lineFormQtyCommitRef.current = qtyInputRef.current.value;
                  }
                  handleQuantityEnter();
                }}
                onEntryQtyKeyDown={(e) => {
                  if (isPosFunctionKeyEvent(e)) return;
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    focusProductSearch();
                    return;
                  }
                  if (e.key === "Enter") {
                    if (e.repeat) return;
                    e.preventDefault();
                    lineFormQtyCommitRef.current = e.currentTarget.value;
                    handleQuantityEnter();
                  }
                }}
                onEmptyDoubleClick={
                  standalone ? () => void startFreshWorkspace() : null
                }
                clearCartLabel={
                  (cart?.lines?.length ?? 0) > 0
                    ? isCartEditSession
                      ? "Cancel order"
                      : "Clear all"
                    : null
                }
                clearCartTitle={
                  isCartEditSession
                    ? "Clear all lines and cancel this Cash Sales order on sync"
                    : "Clear all lines from cart"
                }
                onClearCart={() => void clearAllLines()}
                clearCartDisabled={busy || !(cart?.lines?.length > 0)}
              />
            ) : (
            <table
              className="w-full border-collapse text-sm"
              onDoubleClick={(e) => {
                if (!standalone) return;
                const t = e.target;
                if (!(t instanceof Element)) return;
                if (t.closest("button, input, a, select, textarea, label")) return;
                const row = t.closest("tbody tr");
                if (row && !row.querySelector("td[colspan]")) return;
                void startFreshWorkspace();
              }}
            >              <thead className="sticky top-0 z-10 bg-[var(--theme-page-bg)]">
                <tr className="theme-table-head-row border-b border-[var(--theme-border)] text-left text-xs font-bold uppercase tracking-wide">
                  <th className="px-3 py-2.5">Scan code</th>
                  <th className="px-3 py-2.5">Description</th>
                  {showCartLineType ? (
                    <th className="px-3 py-2.5">Type</th>
                  ) : null}
                  <th className="px-3 py-2.5">Package</th>
                  <th className="px-3 py-2.5 text-center">Qty</th>
                  <th className="px-3 py-2.5 text-right">Unit price</th>
                  {showLineDiscountField ? (
                    <th className="px-3 py-2.5 text-right">Discount</th>
                  ) : null}
                  <th className="px-3 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {!cart?.lines?.length ? (
                  <tr>
                    <td colSpan={cartTableColSpan} className="theme-subtext py-12 text-center">
                      No items in cart
                    </td>
                  </tr>
                ) : (
                  cartDisplayGroups.map((group) => {
                    const line = group[0];
                    const isMixture = Boolean(line.mixture_group_id);
                    const selected = group.some((component) =>
                      sameLineId(selectedLineId, component.id),
                    );
                    const editing =
                      !isMixture && sameLineId(editingLineId, line.id);
                    const productMeta = productByCode[line.product_code];
                    const uom = productMeta?.uom;
                    const isRetailLine = Number(line.on_wholesale_retail) === 1;
                    const qtyAdjust = productMeta
                      ? cartLineQtyAdjustState(line, productMeta, 0)
                      : { canDecrease: false, canIncrease: false };
                    const displayedAmount = isMixture
                      ? group.reduce(
                          (sum, component) =>
                            sum +
                            posDisplayCartLineAmount(
                              component.amount,
                              (cart?.lines ?? []).map((item) => item.amount),
                              {
                                cashRound: enablePosCashRounding,
                                orderDiscount: cartSummary.orderDiscount,
                              },
                            ),
                          0,
                        )
                      : posDisplayCartLineAmount(
                          line.amount,
                          (cart?.lines ?? []).map((item) => item.amount),
                          {
                            cashRound: enablePosCashRounding,
                            orderDiscount: cartSummary.orderDiscount,
                          },
                        );
                    return (
                      <tr
                        key={isMixture ? `mixture-${line.mixture_group_id}` : line.id}
                        onClick={() => setSelectedLineId(line.id)}
                        onDoubleClick={() => {
                          if (!isMixture) handleEditSelectedLine(line.id);
                        }}
                        className={`cursor-pointer border-b border-[var(--theme-border)] ${
                          editing
                            ? "bg-amber-50 ring-1 ring-inset ring-amber-300"
                            : selected
                              ? "bg-[var(--theme-primary-subtle)]"
                              : "hover:bg-[var(--theme-hover)]"
                        }`}
                      >
                        <td className="px-3 py-2 font-mono text-xs">
                          {isMixture ? "MIXTURE" : line.product_code}
                          <span className="theme-subtext mt-0.5 block text-[10px] font-normal">
                            {isMixture
                              ? `${group.length} products`
                              : `#${line.line_no ?? line.id}`}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          {isMixture ? (
                            <>
                              <span className="relative -top-px mb-1 inline-block rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                                Mixture
                              </span>
                              {group.map((component) => (
                                <span
                                  key={component.id}
                                  className="block"
                                >
                                  {saleLineProductLabel(component, productByCode)}
                                </span>
                              ))}
                            </>
                          ) : (
                            <>
                              <div>{saleLineProductLabel(line, productByCode)}</div>
                              {line.serial_unit?.imei ? (
                                <small className="theme-subtext">
                                  IMEI: {line.serial_unit.imei}
                                  {line.serial_unit.imei_2
                                    ? ` · IMEI 2: ${line.serial_unit.imei_2}`
                                    : ""}
                                </small>
                              ) : null}
                            </>
                          )}
                        </td>
                        {showCartLineType ? (
                          <td className="px-3 py-2 text-xs">
                            <span
                              className={`rounded px-1.5 py-0.5 font-semibold ${
                                isRetailLine
                                  ? "bg-violet-100 text-violet-800"
                                  : "bg-sky-100 text-sky-800"
                              }`}
                            >
                              {isMixture ? "Mixture" : posCartLineTypeLabel(line)}
                            </span>
                          </td>
                        ) : null}
                        <td className="px-3 py-2 text-xs">
                          {isMixture
                            ? "—"
                            : uom
                            ? uomCompactPackageLabel(uom)
                            : (line.uom ?? productMeta?.packaging_label ?? "—")}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {isMixture ? (
                            <span className="text-xs font-medium">
                              {group.length} products
                            </span>
                          ) : (
                            <div
                              className="flex items-center justify-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                            <button
                              type="button"
                              disabled={busy || lineBusy || !qtyAdjust.canDecrease}
                              onClick={() => void adjustCartLineQuantity(line, -1)}
                              className="theme-secondary-btn flex h-6 w-6 items-center justify-center rounded text-sm font-bold disabled:opacity-40"
                              aria-label="Decrease quantity"
                            >
                              −
                            </button>
                            <span className="theme-heading min-w-[3.5rem] text-center text-[11px] font-medium">
                              {uom
                                ? formatSaleLineQtyDisplay(line.quantity, uom, {
                                    isRetailLine: Number(line.on_wholesale_retail) === 1,
                                    retailMeasureLevel: line.retail_measure_level,
                                  })
                                : formatMixedStockDisplay(line.quantity, 1).text}
                            </span>
                            <button
                              type="button"
                              disabled={busy || lineBusy || !qtyAdjust.canIncrease}
                              onClick={() => void adjustCartLineQuantity(line, 1)}
                              className="theme-secondary-btn flex h-6 w-6 items-center justify-center rounded text-sm font-bold disabled:opacity-40"
                              aria-label="Increase quantity"
                              title={
                                !qtyAdjust.canIncrease && !allowNegativeStock
                                  ? "Not enough stock"
                                  : undefined
                              }
                            >
                              +
                            </button>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {isMixture
                            ? "—"
                            : Number(cartLineDisplayUnitPrice(line, uom, isRetailLine, {
                              cashRound: enablePosCashRounding,
                            })).toLocaleString()}
                        </td>
                        {showLineDiscountField ? (
                          <td className="px-3 py-2 text-right">
                            {isMixture ? "—" : (
                              productMeta
                                ? cartLineEnteredDiscountPerUnit(
                                    line,
                                    productMeta,
                                    getRetailPackage(line.product_code),
                                  )
                                : lineDiscountPerUnit(line.discount_given, line.quantity)
                            ).toLocaleString()}
                          </td>
                        ) : null}
                        <td className="px-3 py-2 text-right font-medium">
                          {displayedAmount.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            )}
          </div>

          {classicLayout ? null : (
          <div className="pos-cart-footer mt-auto shrink-0">
          <div className="pos-cart-summary shrink-0 border-t border-[var(--theme-border)] px-4 py-4">
            {discountFeaturesEnabled && cart?.discount_approval_pending ? (
              <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
                <p className="font-semibold">Discount pending manager approval</p>
                <p className="mt-1 text-xs text-amber-900">
                  {cart.discount_approval_request?.scope === "line"
                    ? "A line discount request is awaiting approval."
                    : `Order discount of ${formatSaleKes(cart.discount_approval_request?.discount_amount ?? 0)} is awaiting approval.`}
                  {" "}You can still save this order — it will be listed under Pending approval orders until approved.
                  If rejected, edit the order from Editable orders.
                </p>
              </div>
            ) : discountFeaturesEnabled &&
              cartNeedsDiscountApprovalAtCheckout(cart, {
                discountApprovalActive,
                canAutoApproveDiscount,
                moduleSettings: capabilities?.module_settings,
              }) ? (
              <div className="mb-3 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2.5 text-sm text-sky-950">
                <p className="font-semibold">Discount on this order</p>
                <p className="mt-1 text-xs text-sky-900">
                  This order has discounts that need manager approval when you save or complete it.
                </p>
              </div>
            ) : null}
            <div className="mb-3 border-b border-[var(--theme-border)] pb-3 text-sm">
              {showOrderDiscountInput ? (
                <div className="theme-panel mb-2.5 rounded-lg border border-[var(--theme-primary)]/20 px-3 py-2.5">
                  <div className="grid grid-cols-12 items-center gap-3">
                    <label
                      htmlFor="pos-order-discount"
                      className="col-span-8 flex items-center gap-2.5"
                    >
                      <span
                        className="theme-secondary-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--theme-primary)]/20 text-[var(--theme-primary)] shadow-sm"
                        aria-hidden="true"
                      >
                        <svg
                          width="17"
                          height="17"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.25"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
                          <circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />
                        </svg>
                      </span>
                      <span className="theme-heading text-sm font-bold leading-tight tracking-tight">
                        Give Full Order Discount
                      </span>
                    </label>
                    <div className="col-span-4">
                      <input
                        id="pos-order-discount"
                        type="number"
                        min="0"
                        step="any"
                        disabled={busy || !cart?.lines?.length}
                        value={orderDiscountDraft}
                        onChange={(e) => setOrderDiscountDraft(e.target.value)}
                        onBlur={() => void commitOrderDiscount()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void commitOrderDiscount();
                          }
                        }}
                        placeholder="0.00"
                        aria-label="Full order discount amount"
                        className={`${compactAmountInput} theme-heading font-bold placeholder:font-medium disabled:cursor-not-allowed theme-input-readonly`}
                      />
                    </div>
                  </div>
                </div>
              ) : null}
              <div className="space-y-3 pt-1">
                <div className="theme-text-muted flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatSaleKes(cartSummary.subtotal)}</span>
                </div>
                {showLineDiscountField || showOrderDiscountInput ? (
                  <div className="theme-text-muted flex justify-between">
                    <span>Line discounts</span>
                    <span>
                      {cartSummary.lineDiscounts > 0
                        ? `−${formatSaleKes(cartSummary.lineDiscounts)}`
                        : formatSaleKes(0)}
                    </span>
                  </div>
                ) : null}
                {((showOrderDiscountInput || enableVouchers) && cartSummary.orderDiscount > 0) ? (
                  <div className="theme-text-muted flex justify-between">
                    <span>Order discount</span>
                    <span>−{formatSaleKes(cartSummary.orderDiscount)}</span>
                  </div>
                ) : null}
                {cartSummary.voucherPayment > 0 ? (
                  <div className="theme-text-muted flex justify-between">
                    <span>Voucher payment</span>
                    <span>−{formatSaleKes(cartSummary.voucherPayment)}</span>
                  </div>
                ) : null}
                {cartSummary.pointsPayment > 0 ? (
                  <div className="theme-text-muted flex justify-between">
                    <span>Points redeemed</span>
                    <span>−{formatSaleKes(cartSummary.pointsPayment)}</span>
                  </div>
                ) : null}
                {cartSummary.mpesaPayment > 0 ? (
                  <div className="theme-text-muted flex justify-between">
                    <span>M-Pesa payment</span>
                    <span>−{formatSaleKes(cartSummary.mpesaPayment)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-[var(--theme-border)] pt-3 text-base font-bold text-[var(--theme-accent-text)]">
                  <span>{cartSummary.amountDue < cartSummary.total ? "Amount due" : "Total"}</span>
                  <span>
                    {formatSaleKes(
                      cartSummary.amountDue < cartSummary.total
                        ? cartSummary.amountDue
                        : cartSummary.total,
                    )}
                  </span>
                </div>
              </div>
              {cartSummary.amountDue < cartSummary.total ? (
                <div className="theme-subtext flex justify-between text-xs">
                  <span>Order total</span>
                  <span>{formatSaleKes(cartSummary.total)}</span>
                </div>
              ) : null}
            </div>
            <div className="pos-cart-actions grid grid-cols-3 gap-2 pt-2 sm:grid-cols-6">
              <PosActionButton
                label="Edit"
                title="Edit selected line"
                icon="✎"
                disabled={busy || !selectedLineId}
                onClick={() => handleEditSelectedLine()}
              />
              <PosActionButton
                label="Remove"
                title="Void selected line (Delete)"
                icon="−"
                disabled={busy || !selectedLineId}
                onClick={removeSelectedLine}
              />
              <PosActionButton
                label={isCartEditSession ? "Cancel order" : "Clear all"}
                title={
                  isCartEditSession
                    ? "Clear all lines and cancel this Cash Sales order on sync"
                    : "Clear all lines from cart"
                }
                icon="⌫"
                iconClass="pos-cart-action-icon--warn"
                disabled={busy || !cart?.lines?.length}
                onClick={clearAllLines}
              />
              <PosActionButton
                label="Hold"
                title={
                  modernOrderEditLocked || isCartEditSession
                    ? "Cannot hold while editing a previous order"
                    : "Hold order (Alt+H)"
                }
                icon="⏸"
                iconClass="pos-cart-action-icon--warn"
                disabled={
                  busy
                  || !cart?.lines?.length
                  || cartStockBlocked
                  || modernOrderEditLocked
                  || isCartEditSession
                }
                onClick={() => openSaveOrderDialog("hold")}
              />
              {posSalesConfig.showCheckoutOnCreate || modernOrderEditLocked ? (
                instantAutoEditSync && modernOrderEditLocked ? (
                  <PosActionButton
                    label={previousOrderEditReadyToPrint ? "Print receipt" : "Reprint"}
                    title={
                      previousOrderEditReadyToPrint
                        ? "Order saved — print the revised receipt (Alt+P)"
                        : "Reprint revised receipt (Alt+P)"
                    }
                    icon="🖨"
                    iconClass="pos-cart-action-icon--complete"
                    disabled={busy || !cart?.lines?.length || receiptPrintStatus === "pending"}
                    onClick={() => void handlePrintReceipt()}
                  />
                ) : (
                <PosActionButton
                  label="Complete"
                  title={
                      modernOrderEditLocked
                        ? "Complete payment and save this order (F10) — works even if lines are unchanged"
                        : checkoutBlocked
                      ? "Wait for the line to finish saving"
                      : "Complete payment (F10)"
                  }
                  icon="🛒"
                  iconClass="pos-cart-action-icon--complete"
                    disabled={
                      busy
                      || !cart?.lines?.length
                      || cartStockBlocked
                      || (!modernOrderEditLocked && (lineBusy || checkoutBlocked))
                    }
                  onClick={() => void openCompletePayment()}
                />
                )
              ) : (
                <PosActionButton
                  label="Save"
                  title="Save order"
                  icon="💾"
                  disabled={busy || !cart?.lines?.length || cartStockBlocked}
                  onClick={() => openSaveOrderDialog("save")}
                />
              )}
            </div>
            {cartLineSaveFailed ? (
              <p className="mt-2 text-right text-xs font-medium text-amber-800">
                That line did not save and was removed. Other lines are unchanged — you can retry
                Add or complete payment (F10) with the rest of the cart.
              </p>
            ) : null}
            {cartStockBlocked ? (
              <p className="mt-2 text-right text-xs font-medium text-red-700">
                Cart exceeds available stock — reduce quantities or enable negative stock in admin.
              </p>
            ) : null}
          </div>
          </div>
          )}
        </div>
      </div>

      <PosEditPaymentAdjustmentDialog
        open={Boolean(editAdjustmentDialog)}
        delta={editAdjustmentDialog?.delta ?? null}
        orderNum={editAdjustmentDialog?.orderNum ?? null}
        confirmLabel={editAdjustmentDialog?.confirmLabel ?? "Save & continue"}
        onConfirm={(adjustments) => {
          resolveEditAdjustmentRef.current?.resolve(adjustments);
          resolveEditAdjustmentRef.current = null;
          setEditAdjustmentDialog(null);
        }}
        onCancel={() => {
          resolveEditAdjustmentRef.current?.reject(new Error("cancelled"));
          resolveEditAdjustmentRef.current = null;
          setEditAdjustmentDialog(null);
        }}
      />

      <PosKraProductUploadDialog
        open={Boolean(kraUploadPrompt)}
        productCodes={kraUploadPrompt?.productCodes ?? []}
        productLabels={kraUploadPrompt?.productLabels ?? []}
        busy={kraUploadBusy || busy}
        error={kraUploadError}
        onUpload={() => void handlePosKraProductUpload()}
        onClose={() => {
          if (kraUploadBusy) return;
          setKraUploadPrompt(null);
          setKraUploadError(null);
          kraCheckoutRetryRef.current = null;
        }}
      />

      <PosPaymentPanel
        key={paymentDialogSession}
        open={paymentOpen}
        onClose={(opts) => {
          const reason = opts?.reason === "guard" ? "guard" : "user-cancel";
          // Only Esc / Cancel Payment may dismiss mid-checkout (or sync/previous-order guard).
          if (!closePaymentDialog({ reason })) return;
          setReceiptPrintStatus(null);
          setKraUploadPrompt(null);
          setKraUploadError(null);
          kraCheckoutRetryRef.current = null;
          setPaymentError(null);
          setBusy(false);
          if (reason === "guard") {
            window.requestAnimationFrame(() => focusScanCode());
            return;
          }
          setStatusMessage(
            "Payment cancelled — edit qty (F12 for kg/bags), swap items, then press F10 again.",
          );
          // Esc / Cancel — return keyboard to Scan so the cashier can click a line qty next.
          window.requestAnimationFrame(() => focusScanCode());
        }}
        billTotal={paymentPanelBillTotal}
        previousOrderEditAdjustment={previousOrderEditAdjustment}
        isPreviousOrderSession={Boolean(isCartEditSession)}
        channel={channel}
        workflow={channelWorkflow}
        paymentConfig={checkoutPaymentConfig}
        prefillMpesaAmount={cart?.mpesa_payment_amount}
        prefillMpesaCode={cart?.mpesa_transaction_code}
        prefillMpesaPhone={cart?.mpesa_phone}
        prefillCashAmount={cart?.cash_payment_amount}
        prefillEquityAmount={cart?.equity_payment_amount}
        prefillKcbAmount={cart?.kcb_payment_amount}
        prefillChequeAmount={cart?.cheque_payment_amount}
        prefillBankAmount={cart?.bank_payment_amount}
        prefillBankType={
          ["BANK", "OTHER", "ECOBANK", "CARD"].includes(
            String(cart?.payment_method_code ?? "").toUpperCase(),
          )
            ? String(cart.payment_method_code).toUpperCase()
            : ""
        }
        prefillWalkInCustomerName={prefilledEditCustomerName}
        prefillCustomerPhone={cart?.customer_phone ?? ""}
        lockMpesaFields={Number(cart?.mpesa_payment_amount ?? 0) > 0}
        cartId={cart?.id ?? null}
        enableStkPush={enableStkPushOnPos && !posNetworkPaymentsBlocked}
        onCartUpdated={(nextCart) => {
          if (!nextCart) return;
          cartRef.current = nextCart;
          setCart(nextCart);
        }}
        onStkFullyPaid={(updatedCart, options) => handleMpesaOrderComplete(updatedCart, options)}
        saving={busy}
        error={paymentError}
        onComplete={handleCheckout}
        onContinueNextOrder={handleContinueNextOrder}
        receiptPrintStatus={receiptPrintStatus}
        autoContinueAfterPrint={
          Boolean(standalone && posSalesConfig.enablePosAutoContinueAfterPrint)
        }
        onReprintReceipt={() => void handlePrintReceipt()}
        embedded={!standalone}
        cashOnlyOffline={posNetworkPaymentsBlocked}
        kraFiscalize={kraFiscalizeOnPosCheckout}
      />

      <PosSaveOrderDialog
        open={saveOrderOpen}
        mode={orderDialogMode}
        onClose={() => {
          posShortcutStateRef.current = {
            ...posShortcutStateRef.current,
            saveOrderOpen: false,
          };
          setSaveOrderOpen(false);
          setSaveOrderError(null);
        }}
        prefillWalkInName={prefilledEditCustomerName}
        prefillWalkInPhone={cart?.customer_phone ?? ""}
        prefillCustomerNum={prefilledEditCustomerNum}
        saving={busy}
        error={saveOrderError}
        onSave={handleSaveOrder}
        enableHeldAmountPaid={Boolean(posSalesConfig.enableHeldOrderAmountPaid)}
        requireCustomerPhone={Boolean(posSalesConfig.enableCheckoutCustomerPhone)}
        saveStatusLabel={resolveSaveOrderStatusLabel({
          channel,
          workflow: channelWorkflow,
          hold: orderDialogMode === "hold",
        })}
        workflowPipeline={workflowPipelineSteps(channelWorkflow)}
        embedded={!standalone}
      />

      <PosHeldOrdersOverlay
        open={heldOrdersOpen}
        onClose={() => setHeldOrdersOpen(false)}
        onCountChange={setHeldOrdersCount}
        workspaceHasLines={(cartRef.current?.lines?.length ?? cart?.lines?.length ?? 0) > 0}
        cartSeed={{
          branch_id: cart?.branch_id ?? user?.branch_id ?? null,
          till_id: cart?.till_id ?? null,
          float_session_id: cart?.float_session_id ?? floatSessionId ?? null,
        }}
        classicTheme={classicLayout}
        themeStyle={classicThemeBridgeVars}
        showHeldAmountPaid={Boolean(posSalesConfig.enableHeldOrderAmountPaid)}
        onRestored={async (restoredCart, sourceSale, meta = {}) => {
          if (!assertPaymentDialogClosed("restore a held order")) {
            return;
          }
          setHeldOrdersOpen(false);
          setSaveOrderOpen(false);
          // restore-to-cart already used replace:true on the same TemporaryCart — do not
          // DELETE /lines afterward (that wiped the just-restored cart and added latency).
          const prior = cartRef.current ?? cart;
          const restoredSameCart =
            isServerPosCartId(prior?.id) &&
            isServerPosCartId(restoredCart?.id) &&
            String(prior.id) === String(restoredCart.id);
          const clearPriorWorkspace = () => {
            if (
              restoredSameCart ||
              !isServerPosCartId(prior?.id) ||
              (prior?.lines?.length ?? 0) === 0
            ) {
              return;
            }
            markServerCartConsumed(prior.id);
            void apiRequest(`/sales/carts/${prior.id}/lines`, {
              method: "DELETE",
              loading: false,
              reportIssues: false,
            }).catch(() => {});
          };

          if (meta?.local || restoredCart?.offline || isLocalHeldId(sourceSale?.id)) {
            if (offlineMode) {
              const saved = await saveLocalPosCart({ ...restoredCart, offline: true });
              applyRestoredHeldCart(presentLocalOfflineCart(saved), sourceSale);
            } else {
              // Paint held lines immediately; TemporaryCart create runs in background.
              applyRestoredHeldCart(restoredCart, sourceSale);
              clearPriorWorkspace();
              scheduleLocalHeldMaterialize(restoredCart, sourceSale);
            }
          } else {
            clearPriorWorkspace();
            const enrichedSource = resolveRestoredSourceSale(
              restoredCart,
              sourceSale,
              sourceSale?.id,
            );
            applyRestoredHeldCart(restoredCart, enrichedSource);
          }
          setStatusMessage("Held order restored — ready to complete as a new sale.");
          if (standalone) {
            notifySuccess("Held order restored — complete when ready.");
          }
          if (classicLayout) {
            focusClassicProductSearch();
          }
        }}
        onRestoreFailed={(message) => {
          setHeldOrdersOpen(true);
          notifyError(message || "Failed to restore held order");
        }}
        embedded={!standalone}
      />

      {standalone ? (
        <PosUserThemeDialog
          open={posUserThemeOpen}
          onClose={() => setPosUserThemeOpen(false)}
          orgTemplate={orgPosThemeTemplate}
          userTemplate={
            posUserThemePreference && !posUserThemePreference.useOrgDefault
              ? posUserThemePreference.template
              : null
          }
          userColors={
            posUserThemePreference && !posUserThemePreference.useOrgDefault
              ? posUserThemePreference.colors
              : {}
          }
          onSave={(next) => savePosUserThemePreference(next)}
          embedded
        />
      ) : null}

      <PosPendingSyncOverlay
        open={pendingSyncOpen}
        onClose={closePendingSyncOverlay}
        onCountChange={handlePendingSyncCountChange}
        pendingSyncCount={pendingSync}
        syncing={offlineSyncing}
        canFlush={canFlushOutbox}
        syncProgress={syncProgress}
        lastSyncMessage={lastSyncMessage}
        onSyncAll={syncOfflineOrders}
        onSyncOrder={syncSingleOfflineOrder}
        offlineMode={offlineMode}
        offlineSellingSinceMs={offlineSellingSinceMs}
        onPrintAll={handlePrintPendingOfflineReceipts}
        onPrintOrder={handlePrintPendingOfflineReceipts}
        onDiscarded={() => {
          // Count already applied via onCountChange; refresh in case ticket seq changed.
          void refreshOfflineCounts();
          const current = cartRef.current;
          if (
            current?.offline_client_sale_uuid ||
            (current?.offline && !(current?.lines?.length > 0))
          ) {
            void startFreshWorkspace();
          }
        }}
        embedded={!standalone}
      />

      {standalone ? (
        <PosLeaveGuardDialog
          open={leaveGuardOpen}
          lineCount={cartLineCount}
          busy={leaveGuardBusy}
          classicAutoHold={classicLayout}
          onStay={() => {
            pendingLeaveHrefRef.current = null;
            setLeaveGuardOpen(false);
          }}
          onLeaveKeepReservation={() => completeLeaveNavigation()}
          onClearAndLeave={() => void clearCartAndLeave()}
          onHoldAndLeave={() => void holdCartAndLeave()}
        />
      ) : null}

      <ClassicPosAutoHeldDialog
        open={Boolean(classicLayout && autoHeldPrompt)}
        orderNum={autoHeldPrompt?.orderNum}
        holdLabel={autoHeldPrompt?.holdLabel}
        busy={autoHeldBusy}
        onRestore={() => void handleAutoHeldRestore()}
        onDelete={() => void handleAutoHeldDelete()}
        onDismiss={() => {
          // Keep the marker so the next POS open asks again.
          setAutoHeldPrompt(null);
        }}
      />

      <DiscountApprovalReasonDialog
        open={discountReasonDialogOpen}
        onSubmit={closeDiscountReasonDialog}
        onCancel={() => closeDiscountReasonDialog(null)}
      />

      <PosPriceCheckerModal
        open={priceCheckerOpen}
        onClose={() => setPriceCheckerOpen(false)}
        sellWholesale={sellWholesale}
        retailByCode={retailByCode}
        routeMarkupPerUnit={routeMarkupPerUnit}
        uomById={uomById}
        vatById={vatById}
        branchId={user?.branch_id}
        embedded={!standalone}
      />

      <PosPreviousOrderLoadingOverlay
        open={previousOrderLoading}
        message={previousOrderLoadingMessage}
        detail={previousOrderLoadingDetail}
        soft={previousOrderLoadingSoft}
      />
      <PosPrepareNextOrderOverlay
        open={preparingNextOpen}
        progress={preparingNextProgress}
      />

      {standalone ? (
        classicLayout ? (
          <>
            {(offlineSyncing && pendingSync > 0) ||
            failedSyncOrders.length > 0 ||
            (offlineMode && pendingSync > 0) ? (
              <div className="classic-pos-offline-sync-strip shrink-0 border-t border-[var(--theme-border)] bg-sky-50 px-3 py-1.5 text-sky-950">
                {failedSyncOrders.length > 0 ? (
                  <p className="text-xs font-medium text-amber-950">
                    {failedSyncOrders.length} offline order
                    {failedSyncOrders.length === 1 ? "" : "s"} failed to sync.{" "}
                    <button
                      type="button"
                      className="font-semibold underline"
                      onClick={() => setPendingSyncOpen(true)}
                    >
                      Open Pending sync
                    </button>{" "}
                    to retry.
                  </p>
                ) : offlineSyncing && pendingSync > 0 ? (
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 text-xs font-medium text-sky-950">
                      {syncProgress?.message
                        ? `${String(syncProgress.message).replace(/\s*…\s*$/, "")} · ${syncProgressPercent(syncProgress)}%`
                        : `Syncing offline orders · ${syncProgressPercent(syncProgress)}%`}
                    </p>
                    <OfflineSellingDurationLabel
                      sinceMs={offlineSellingSinceMs}
                      show={offlineMode && pendingSync > 0}
                      className="text-sky-900"
                    />
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 text-xs font-medium text-sky-950">
                      {pendingSync} offline order{pendingSync === 1 ? "" : "s"} waiting to
                      sync.{" "}
                      <button
                        type="button"
                        className="font-semibold underline"
                        onClick={() => setPendingSyncOpen(true)}
                      >
                        Open Pending sync
                      </button>
                    </p>
                    <OfflineSellingDurationLabel
                      sinceMs={offlineSellingSinceMs}
                      show={offlineMode && pendingSync > 0}
                      className="text-sky-900"
                    />
                  </div>
                )}
              </div>
            ) : null}
            <ClassicPosStatusFooter
              user={user}
              totals={cartSummary?.total ?? 0}
              heldCount={heldOrdersCount}
              pendingSync={pendingSync}
              version={capabilities?.centrix_version_label || "—"}
              currencySettings={classicCurrencySettings}
              statusMessage={
                offlineSyncing && pendingSync > 0
                  ? syncProgress?.message
                    ? `${String(syncProgress.message).replace(/\s*…\s*$/, "")} · ${syncProgressPercent(syncProgress)}%`
                    : `Syncing offline orders · ${syncProgressPercent(syncProgress)}%`
                  : cartBridgeStatus || statusMessage
              }
              connectionStatus={networkStatus}
            />
          </>
        ) : (
          <PosStatusFooter
            user={user}
            organization={organization ?? capabilities?.organization}
            version={capabilities?.centrix_version_label || "—"}
          />
        )
      ) : null}

      {checkoutWaitOverlay}

      <SerializedUnitPickerDialog
        open={Boolean(serializedUnitPicker)}
        product={serializedUnitPicker?.product}
        branchId={serializedUnitPicker?.branchId}
        stockLocation={serializedUnitPicker?.stockLocation}
        excludeIds={serializedUnitPicker?.excludeIds ?? []}
        onSelect={resolveSerializedUnitPicker}
        onCancel={() => resolveSerializedUnitPicker(null)}
      />

      <StyleSizePickerModal
        open={Boolean(styleSizePicker)}
        styleCode={styleSizePicker?.styleCode}
        branchId={productBranchParams?.branch_id ?? user?.branch_id ?? null}
        styleName={styleSizePicker?.styleName}
        onClose={() => setStyleSizePicker(null)}
        onSelect={(sizeSku) => {
          const resumeOpts = { ...(styleSizePicker?.opts || {}), sizeResolved: true };
          setStyleSizePicker(null);
          void pickProduct(
            {
              ...sizeSku,
              product_name: sizeSku.product_name || styleSizePicker?.styleName,
              style_code: sizeSku.style_code || styleSizePicker?.styleCode,
              size_label: sizeSku.size_label,
            },
            resumeOpts,
          );
        }}
      />

      {classicLayout && standalone ? (
        <BatchActionBar count={selectedLineCount} onClear={clearClassicLineSelection}>
          <BatchDeleteButton
            count={selectedLineCount}
            busy={busy || lineBusy}
            onClick={() => void removeSelectedLines()}
          />
        </BatchActionBar>
      ) : null}
    </div>
  );
}

export default PosScreen;
