"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTabPaneActive } from "@/contexts/tab-pane-activity-context";
import {
  formatShortDate,
  getSaleTimestamp,
  StatCard,
  SortableColumnHeader,
  TABLE_HEAD_ROW_CLASS,
  SearchableSelect,
} from "@/components/catalog/catalog-shared";
import {
  TableRowSelectCell,
  TableSelectAllHeader,
} from "@/components/catalog/table-row-selection";
import { formatCustomerKes } from "@/components/customers/customer-form";
import {
  groupMixtureSaleLinesForDisplay,
  isLegacySale,
  saleLineSoldUnitPrice,
  saleLineDisplayDiscountPerUnit,
  saleLineListRowAmount,
  saleLineQtyLabel,
  isServiceSaleLine,
} from "@/lib/sale-line-items";
import { SaleLineProductName } from "@/components/sales/sale-line-product-name";
import {
  discountRevisionConfirmationMessage,
  isDiscountRevisionSubmitted,
} from "@/lib/discount-approval-messages";
import { ApprovalReminderButton } from "@/components/approval-reminder-button";
import {
  alignStatusToWorkflow,
  pipelineStatusIndex,
  resolveOrderWorkflowActions,
  canCancelOrder,
  canRestoreExpiredOrder,
  expiredOrderRestoreTarget,
  canRestoreCancelledOrder,
  cancelledOrderRestoreTarget,
  saleBalanceDue,
  shouldShowPaymentStatusBadge,
  workflowPipelineSteps,
  isPrintInvoiceVisible,
  isPrintProformaVisible,
  workflowStatusLabel,
} from "@/lib/order-workflow";
import {
  PAYMENT_STATUS_LABELS,
  formatReceiptNumber,
  formatOrderNumber,
  formatOrderPosLabel,
  formatSaleKes,
  formatSalePlacedDateTime,
  orderSourceLabel,
  saleCustomerDisplayLabel,
  saleHasRecordedPayment,
  salePaymentMethodDisplay,
  saleStatusLabel,
} from "@/lib/sales";
import { getSaleDriverId, getSaleVehicleId } from "@/components/fulfillment/fulfillment-shared";
import {
  saleRouteCell,
  saleDeliveryDateCell,
  saleConnectivityCell,
  saleVatCell,
  salePaymentReferenceLabel,
  SaleCreatedByCell,
  saleCreatedByLabel,
} from "@/components/sales/sales-orders-columns";
import {
  OrderSourceBadge,
  PaymentStatusBadge,
  SaleStatusBadge,
} from "./sales-shared";

export const PAYMENT_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All payments" },
  { value: "unpaid", label: PAYMENT_STATUS_LABELS.unpaid },
  { value: "partial", label: PAYMENT_STATUS_LABELS.partial },
  { value: "paid", label: PAYMENT_STATUS_LABELS.paid },
];

/** Minimum order total presets for order list filters (value = amount in KES). */
export const ORDER_MIN_TOTAL_OPTIONS = [
  { value: "", label: "All totals" },
  { value: "10000", label: "Above KES 10,000" },
  { value: "25000", label: "Above KES 25,000" },
  { value: "50000", label: "Above KES 50,000" },
  { value: "100000", label: "Above KES 100,000" },
  { value: "250000", label: "Above KES 250,000" },
  { value: "500000", label: "Above KES 500,000" },
];

export const ORDER_SOURCE_FILTER_OPTIONS = [
  { value: "all", label: "All sources" },
  { value: "backoffice", label: "Backoffice" },
  { value: "pos", label: "Point of sale" },
  { value: "mobile", label: "Mobile" },
  { value: "whatsapp", label: "WhatsApp" },
];

export function orderSourceFilterOptions(includeMobile = true, includePos = true, includeWhatsapp = false) {
  return ORDER_SOURCE_FILTER_OPTIONS.filter((o) => {
    if (o.value === "mobile" && !includeMobile) return false;
    if (o.value === "pos" && !includePos) return false;
    if (o.value === "whatsapp" && !includeWhatsapp) return false;
    return true;
  });
}

export function saleBranchLabel(sale, branchById) {
  if (sale?.branch?.branch_name) return sale.branch.branch_name;
  const id = sale?.branch_id;
  if (id != null && branchById?.has(id)) {
    return branchById.get(id).branch_name ?? "—";
  }
  return "—";
}

export function resolvePaymentStatus(sale) {
  const status = String(sale?.status ?? "").toLowerCase();
  if (status === "cancelled" || status === "expired") return "unpaid";
  const total = Number(sale?.order_total ?? 0);
  const amountPaid = Number(sale?.amount_paid ?? 0);
  const eps = 0.01;
  if (total <= eps || amountPaid + eps >= total) return "paid";
  if (amountPaid > eps) return "partial";
  return "unpaid";
}

export function summarizeOrders(rows) {
  const list = rows ?? [];
  let unpaid = 0;
  let partial = 0;
  let paid = 0;
  let cancelled = 0;
  let expired = 0;
  let revenue = 0;
  let activeCount = 0;

  for (const sale of list) {
    const status = String(sale.status ?? "").toLowerCase();
    if (status === "cancelled") {
      cancelled += 1;
      continue;
    }
    if (status === "expired") {
      expired += 1;
      continue;
    }

    activeCount += 1;
    const total = Number(sale.order_total ?? 0);
    revenue += total;
    // Match API summary: amounts win over stale payment_status labels.
    const bucket = resolvePaymentStatus(sale);
    if (bucket === "paid") paid += 1;
    else if (bucket === "partial") partial += 1;
    else unpaid += 1;
  }

  return {
    total: activeCount,
    revenue,
    unpaid,
    partial,
    paid,
    cancelled,
    expired,
  };
}

/** Normalize list summary from GET /sales (aggregate across all filtered rows). */
export function normalizeOrdersListSummary(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    total: Number(raw.total ?? 0),
    revenue: Number(raw.revenue ?? 0),
    unpaid: Number(raw.unpaid ?? 0),
    partial: Number(raw.partial ?? 0),
    paid: Number(raw.paid ?? 0),
    cancelled: Number(raw.cancelled ?? 0),
    expired: Number(raw.expired ?? 0),
    expense_total: Number(raw.expense_total ?? 0),
    gross_revenue:
      raw.gross_revenue != null ? Number(raw.gross_revenue) : Number(raw.revenue ?? 0),
  };
}

export function saleDateKey(sale) {
  const d = getSaleTimestamp(sale);
  if (!d || Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function shouldGroupOrdersByDate(dateFilter) {
  return dateFilter !== "today";
}

export function formatOrderGroupDate(sale) {
  const d = getSaleTimestamp(sale);
  if (!d || Number.isNaN(d.getTime())) return "Unknown date";
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function OrderSummaryStats({
  summary,
  hint = "Today",
  showExpensesCard = false,
}) {
  const cancelled = Number(summary.cancelled ?? 0);
  const expired = Number(summary.expired ?? 0);
  const expenseTotal = Number(summary.expense_total ?? 0);
  const grossRevenue = Number(summary.gross_revenue ?? summary.revenue ?? 0);
  const netRevenue = Number(summary.revenue ?? 0);
  const ordersHintParts = [hint];
  // Terminal counts only when the current result set still includes them
  // (e.g. Status = Cancelled). All browse excludes them from the query.
  if (cancelled > 0) ordersHintParts.push(`${cancelled} cancelled`);
  if (expired > 0) ordersHintParts.push(`${expired} expired`);

  const hasExpenses = expenseTotal > 0.009;
  const revenueHint = hasExpenses
    ? `${hint} · before expenses ${formatSaleKes(grossRevenue)}`
    : hint;
  const showExpenseStat = showExpensesCard;
  const gridClass = showExpenseStat
    ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
    : "grid gap-3 sm:grid-cols-2 lg:grid-cols-4";

  return (
    <div className={gridClass}>
      <StatCard label="Orders" value={String(summary.total)} hint={ordersHintParts.join(" · ")} />
      <StatCard label="Revenue" value={formatSaleKes(netRevenue)} hint={revenueHint} />
      {showExpenseStat ? (
        <StatCard
          label="Expenses"
          value={formatSaleKes(expenseTotal)}
          hint={hasExpenses ? hint : `${hint} · none approved`}
        />
      ) : null}
      <StatCard
        label="Unpaid / partial"
        value={String(summary.unpaid + summary.partial)}
        hint={`${summary.unpaid} unpaid · ${summary.partial} partial`}
      />
      <StatCard label="Paid" value={String(summary.paid)} hint={hint} />
    </div>
  );
}

export function OrderDateGroupRow({ dateLabel, colSpan = 8 }) {
  return (
    <tr className="border-b border-[var(--theme-border)] bg-[var(--theme-surface-muted)]">
      <td colSpan={colSpan} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--theme-text-subtle)]">
        {dateLabel}
      </td>
    </tr>
  );
}

export function matchesOrderSourceFilter(sale, sourceFilter, capabilities = null) {
  if (sourceFilter === "all") return true;
  const key = resolveOrderSourceKey(sale.order_source, sale.channel, capabilities);
  if (sourceFilter === "backoffice") return key === "backoffice";
  return key === sourceFilter;
}

export function matchesPaymentFilter(sale, paymentFilter) {
  if (paymentFilter === "all") return true;
  return resolvePaymentStatus(sale) === String(paymentFilter).toLowerCase();
}

export { shouldShowPaymentStatusBadge };

/** Compact pipeline position for list rows. */
export function OrderMiniPipeline({ status, workflow, workflowStatus = null, showLabel = true }) {
  const steps = workflowPipelineSteps(workflow);
  if (!steps.length) return null;
  const displayStatus = workflowStatus ?? alignStatusToWorkflow(status, workflow);
  const idx = pipelineStatusIndex(displayStatus, workflow);
  const activeIdx = idx >= 0 ? idx : 0;
  const label = workflowStatusLabel(workflow, status);

  return (
    <div className="min-w-[7rem]" title={label}>
      {showLabel ? (
        <p className="truncate text-[10px] font-medium text-slate-600">{label}</p>
      ) : null}
      <div className={`flex items-center gap-0.5 ${showLabel ? "mt-1" : ""}`}>
        {steps.map((step, stepIdx) => (
          <span
            key={step.key}
            className={`h-1.5 flex-1 rounded-full ${
              stepIdx <= activeIdx ? "bg-[var(--theme-primary)]" : "bg-slate-200"
            }`}
            title={step.label}
          />
        ))}
      </div>
    </div>
  );
}

export function OrderExpandButton({ expanded, onClick, label = "Toggle line items" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      aria-label={label}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--theme-primary-muted)] text-[var(--theme-primary)] hover:bg-[#d4e8f9]"
    >
      {expanded ? (
        <svg
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M3 8h10" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M8 3v10M3 8h10" />
        </svg>
      )}
    </button>
  );
}

export function OrderExpandIcon() {
  return (
    <span
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--theme-primary-muted)] text-[var(--theme-primary)]"
      aria-hidden
    >
      <svg
        viewBox="0 0 16 16"
        className="h-3.5 w-3.5 group-open:hidden"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <path d="M8 3v10M3 8h10" />
      </svg>
      <svg
        viewBox="0 0 16 16"
        className="hidden h-3.5 w-3.5 group-open:block"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <path d="M3 8h10" />
      </svg>
    </span>
  );
}

export function ServiceSaleLineDetails({ line }) {
  const expenses = Array.isArray(line?.service_expenses)
    ? line.service_expenses.filter(
        (expense) =>
          expense &&
          typeof expense.description === "string" &&
          expense.description.trim(),
      )
    : [];
  const laborerName = String(line?.service_laborer_name ?? "").trim();
  const inventoryCost = Number(line?.service_inventory_cost ?? 0);
  const expenseTotal = Number(line?.service_expense_total ?? 0);

  if (!isServiceSaleLine(line)) return null;

  return (
    <div className="mt-1 space-y-0.5 text-xs text-slate-500">
      {laborerName ? (
        <p>
          <span className="font-medium text-slate-700">Service labourer:</span>{" "}
          {laborerName}
        </p>
      ) : null}
      {expenses.length || inventoryCost > 0 || expenseTotal > 0 ? (
        <div className="mt-1">
          <p className="font-medium text-slate-700">Service expenses (internal)</p>
          {expenses.map((expense, index) => (
            <p key={`${expense.description}-${index}`}>
              {expense.description}: {formatSaleKes(expense.amount)}
            </p>
          ))}
          {inventoryCost > 0 ? (
            <p>Stock materials used: {formatSaleKes(inventoryCost)}</p>
          ) : null}
          {expenseTotal > 0 ? (
            <p className="font-medium text-slate-700">
              Total recorded expenses: {formatSaleKes(expenseTotal)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function OrderInlineItems({ items, loading, uomById, legacyPrint = false, showDiscountColumn = false }) {
  if (loading) {
    return <p className="px-4 py-3 text-xs text-slate-500">Loading items…</p>;
  }
  const displayItems = groupMixtureSaleLinesForDisplay(items);
  if (!displayItems.length) {
    return <p className="px-4 py-3 text-xs text-slate-500">No line items on this order.</p>;
  }

  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className={`${TABLE_HEAD_ROW_CLASS} text-[10px] font-semibold`}>
          <th className="px-4 py-2">Product</th>
          <th className="px-4 py-2 text-center">Qty</th>
          <th className="px-4 py-2 text-right">Price</th>
          {showDiscountColumn ? <th className="px-4 py-2 text-right">Discount</th> : null}
          <th className="px-4 py-2 text-right">Amount</th>
        </tr>
      </thead>
      <tbody>
        {displayItems.map((line) => {
          const isService = isServiceSaleLine(line);
          const discount = saleLineDisplayDiscountPerUnit(line, uomById);

          return (
            <tr
              key={line.id ?? `${line.product_code}-${line.line_no}`}
              className="border-b border-slate-100 last:border-b-0"
            >
              <td className="px-4 py-2.5 text-slate-800">
                <SaleLineProductName line={line} />
                <ServiceSaleLineDetails line={line} />
                {line.on_wholesale_retail ? (
                  <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-violet-800">
                    Retail
                  </span>
                ) : null}
              </td>
              <td className="px-4 py-2.5 text-center text-slate-700">
                {isService ? "" : saleLineQtyLabel(line, uomById, { legacyPrint })}
              </td>
              <td className="px-4 py-2.5 text-right text-slate-700">
                {isService ? "" : formatSaleKes(saleLineSoldUnitPrice(line, uomById))}
              </td>
              {showDiscountColumn ? (
                <td className="px-4 py-2.5 text-right text-slate-700">
                  {isService ? "" : discount > 0 ? formatSaleKes(discount) : "—"}
                </td>
              ) : null}
              <td className="px-4 py-2.5 text-right font-medium text-slate-900">
                {isService ? "" : formatSaleKes(saleLineListRowAmount(line, uomById, { legacyPrint }))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function buildOrderContextMenuItems({
  sale,
  workflow,
  capabilities,
  busy,
  onView,
  onEdit,
  canEdit = false,
  onReturn,
  canReturn = false,
  onPrintThermal,
  onPrintA4,
  onPrintProforma,
  onAdvance,
  onCancel,
  onCollectPayment,
  onConvertToPaid,
  onConvertToUnpaid,
  includePrint = true,
  orderDocumentType = "receipt",
  disableWorkflowActions = false,
}) {
  const items = [
    {
      key: "view",
      label: "View Order Summary",
      processingLabel: "Opening…",
      icon: "view",
      disabled: busy,
      onClick: onView,
    },
  ];
  if (canEdit && onEdit && sale?.status !== "cancelled" && sale?.status !== "expired") {
    items.push({
      key: "edit",
      label: "Edit Order",
      processingLabel: "Opening editor…",
      icon: "edit",
      disabled: busy,
      onClick: onEdit,
    });
  }
  if (canReturn && onReturn && sale?.status !== "cancelled" && sale?.status !== "expired") {
    items.push({
      key: "return",
      label: "Return items",
      processingLabel: "Opening return…",
      icon: "return",
      disabled: busy,
      onClick: onReturn,
    });
  }

  const workflowActions =
    sale && workflow
      ? resolveOrderWorkflowActions(sale, workflow, null, capabilities, { disableWorkflowActions })
      : { showCollectPayment: false, advanceStatus: null };

  const canCollect =
    !disableWorkflowActions && sale && onCollectPayment && workflowActions.showCollectPayment;
  if (canCollect) {
    items.push({
      key: "collect-payment",
      label: "Collect payment",
      processingLabel: "Opening payment…",
      icon: "advance",
      disabled: busy,
      onClick: onCollectPayment,
    });
  }
  if (!disableWorkflowActions && sale && onConvertToPaid) {
    items.push({
      key: "convert-to-paid",
      label: "Convert to paid",
      processingLabel: "Converting…",
      icon: "advance",
      disabled: busy,
      onClick: onConvertToPaid,
    });
  }
  if (!disableWorkflowActions && sale && onConvertToUnpaid) {
    items.push({
      key: "convert-to-unpaid",
      label: "Convert to unpaid",
      processingLabel: "Converting…",
      icon: "advance",
      disabled: busy,
      onClick: onConvertToUnpaid,
    });
  }
  if (includePrint && isPrintInvoiceVisible(sale, capabilities)) {
    if (orderDocumentType === "receipt" || orderDocumentType === "both") {
      items.push({
        key: "print-thermal",
        label: "Print (Thermal)",
        processingLabel: "Printing…",
        icon: "print",
        disabled: busy,
        detach: true,
        onClick: onPrintThermal,
      });
    }
    if (orderDocumentType === "invoice" || orderDocumentType === "both") {
      items.push({
        key: "print-a4",
        label: "Print A4 Invoice",
        processingLabel: "Printing…",
        icon: "print",
        disabled: busy,
        detach: true,
        onClick: onPrintA4,
      });
    }
  }
  if (includePrint && isPrintProformaVisible(sale, null, capabilities) && onPrintProforma) {
    items.push({
      key: "print-proforma",
      label: "Print Proforma Invoice",
      processingLabel: "Printing…",
      icon: "print",
      disabled: busy,
      detach: true,
      onClick: onPrintProforma,
    });
  }

  if (sale?.status === "expired" && !disableWorkflowActions && onAdvance) {
    const restoreTarget = expiredOrderRestoreTarget(sale, workflow, capabilities);
    if (restoreTarget && canRestoreExpiredOrder(sale, workflow, capabilities)) {
      items.push({ type: "separator" });
      items.push({
        key: "restore-expired",
        label: `Restore to ${workflowStatusLabel(workflow, restoreTarget)}`,
        processingLabel: "Restoring…",
        icon: "advance",
        disabled: busy,
        onClick: () => onAdvance?.(restoreTarget),
      });
    }
    return items;
  }

  if (sale?.status === "cancelled" && !disableWorkflowActions && onAdvance) {
    const restoreTarget = cancelledOrderRestoreTarget(sale, workflow, capabilities);
    if (restoreTarget && canRestoreCancelledOrder(sale, workflow, capabilities)) {
      items.push({ type: "separator" });
      items.push({
        key: "restore-cancelled",
        label: `Restore to ${workflowStatusLabel(workflow, restoreTarget)}`,
        processingLabel: "Restoring…",
        icon: "advance",
        disabled: busy,
        onClick: () => onAdvance?.(restoreTarget),
      });
    }
    return items;
  }

  if (disableWorkflowActions || !sale || sale.status === "cancelled") {
    return items;
  }

  const forward = workflowActions.advanceStatus;
  const canCancel = canCancelOrder(sale, workflow, capabilities);

  // Terminal / completed receipts can still expose Cancel when platform stages allow it.
  if (forward || canCancel) {
    items.push({ type: "separator" });
    if (forward) {
      items.push({
        key: "advance",
        label: `Confirm → ${workflowStatusLabel(workflow, forward)}`,
        processingLabel: "Updating…",
        icon: "advance",
        disabled: busy,
        onClick: () => onAdvance?.(forward),
      });
    }
    if (canCancel) {
      items.push({
        key: "cancel",
        label: "Cancel order",
        processingLabel: "Cancelling…",
        icon: "cancel",
        disabled: busy,
        destructive: true,
        onClick: onCancel,
      });
    }
  }

  return items;
}

function ContextMenuIcon({ name }) {
  if (name === "view") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  if (name === "print") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <path d="M6 14h12v8H6z" />
      </svg>
    );
  }
  if (name === "edit") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
      </svg>
    );
  }
  if (name === "return") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 14 4 9l5-5" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 9h10.5a5.5 5.5 0 0 1 0 11H12" />
      </svg>
    );
  }
  if (name === "advance") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    );
  }
  if (name === "cancel") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="12" cy="12" r="9" />
        <path d="M15 9l-6 6M9 9l6 6" />
      </svg>
    );
  }
  return null;
}

function ContextMenuActionSpinner({ className = "" }) {
  return (
    <span
      className={`inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`.trim()}
      aria-hidden
    />
  );
}

export function OrderContextMenu({ open, x, y, items, onClose }) {
  const [mounted, setMounted] = useState(false);
  const [processingKey, setProcessingKey] = useState(null);
  const processingRef = useRef(false);
  const { isActive } = useTabPaneActive();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isActive && open) onClose();
  }, [isActive, open, onClose]);

  useEffect(() => {
    if (!open) {
      setProcessingKey(null);
      processingRef.current = false;
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    function handleDismiss(event) {
      if (processingRef.current) return;
      if (event.type === "keydown" && event.key !== "Escape") return;
      onClose();
    }
    const timer = window.setTimeout(() => {
      window.addEventListener("click", handleDismiss);
      window.addEventListener("scroll", handleDismiss, true);
      window.addEventListener("keydown", handleDismiss);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("click", handleDismiss);
      window.removeEventListener("scroll", handleDismiss, true);
      window.removeEventListener("keydown", handleDismiss);
    };
  }, [open, onClose]);

  if (!open || !mounted || !items?.length) return null;

  const menuWidth = 260;
  const left = Math.min(x, window.innerWidth - menuWidth - 8);
  const top = Math.min(y, window.innerHeight - items.length * 40 - 16);
  const isProcessing = Boolean(processingKey);

  async function runMenuAction(item) {
    if (!item || item.disabled || processingRef.current) return;
    // Print / background jobs: close immediately so the menu doesn't sit on
    // "Printing…" while detail + settings + logo prep runs.
    if (item.detach) {
      onClose?.();
      try {
        void Promise.resolve(item.onClick?.()).catch(() => {});
      } catch {
        /* handlers surface errors themselves */
      }
      return;
    }
    processingRef.current = true;
    setProcessingKey(item.key);
    try {
      // Let the spinner paint before sync work / confirm dialogs open.
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
      await Promise.resolve(item.onClick?.());
    } catch {
      // Action handlers surface errors inline; never bubble as unhandledrejection.
    } finally {
      processingRef.current = false;
      setProcessingKey(null);
      onClose?.();
    }
  }

  return createPortal(
    <>
      <button
        type="button"
        className="fixed inset-0 z-[9998] cursor-default bg-slate-900/30"
        aria-label="Close menu"
        disabled={isProcessing}
        onClick={() => {
          if (processingRef.current) return;
          onClose();
        }}
      />
      <div
        role="menu"
        aria-busy={isProcessing || undefined}
        className="fixed z-[9999] min-w-[14rem] overflow-hidden theme-panel rounded-xl border py-1.5 text-slate-900 shadow-2xl ring-1 ring-black/5"
        style={{ top, left }}
        onClick={(event) => event.stopPropagation()}
        onContextMenu={(event) => event.preventDefault()}
      >
        {items.map((item, index) => {
          if (item.type === "separator") {
            return <div key={`sep-${index}`} className="my-1 border-t border-slate-200" role="separator" />;
          }
          const active = processingKey === item.key;
          const disabled = Boolean(item.disabled) || isProcessing;
          return (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              disabled={disabled}
              aria-busy={active || undefined}
              onClick={() => void runMenuAction(item)}
              className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                item.destructive
                  ? "text-red-700 hover:bg-red-50"
                  : "text-slate-900 hover:bg-slate-100"
              } ${active ? "bg-slate-50" : ""}`}
            >
              {active ? (
                <ContextMenuActionSpinner
                  className={item.destructive ? "text-red-700" : "text-[var(--theme-primary)]"}
                />
              ) : item.icon ? (
                <ContextMenuIcon name={item.icon} />
              ) : null}
              <span>{active ? item.processingLabel || "Working…" : item.label}</span>
            </button>
          );
        })}
      </div>
    </>,
    document.body,
  );
}

const PAYMENT_REF_METHODS = new Set(["M-Pesa", "Equity", "KCB", "Bank transfer", "Cheque"]);

function shouldShowPaymentReference(label, methods, isMixed) {
  if (isMixed) return methods.some((m) => PAYMENT_REF_METHODS.has(m));
  return PAYMENT_REF_METHODS.has(label);
}

export function OrderPaymentMethodCell({ sale, paymentRefsBySaleId }) {
  const { label, methods, isMixed } = salePaymentMethodDisplay(sale);
  const refs = paymentRefsBySaleId?.get(sale.id) ?? [];
  const refText = salePaymentReferenceLabel(refs);
  const showRef = refText && shouldShowPaymentReference(label, methods, isMixed);
  const unpaid = label === "Not paid";

  return (
    <div className="min-w-[5.5rem]">
      <p className={`text-sm ${unpaid ? "text-slate-400" : "text-slate-700"}`}>{label}</p>
      {isMixed ? (
        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{methods.join(" · ")}</p>
      ) : null}
      {showRef ? (
        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{refText}</p>
      ) : null}
    </div>
  );
}

function ViewIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function PrintIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <path d="M6 14h12v8H6z" />
    </svg>
  );
}

function RestoreIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 3-6.7" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 4v5h5" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
}

function EditRowIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function ReturnRowIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 14 4 9l5-5" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 9h10.5a5.5 5.5 0 0 1 0 11H12" />
    </svg>
  );
}

function CollectPaymentIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path strokeLinecap="round" d="M2 10h20" />
      <path strokeLinecap="round" d="M6 15h4" />
    </svg>
  );
}

const ROW_QUICK_BTN_CLASS =
  "inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50";

export function OrderRowActions({
  onView,
  onPrint,
  onCollectPayment,
  onRestore = null,
  restoreLabel = "Restore order",
  onEdit = null,
  onReturn = null,
  onOpenMenu,
  busy = false,
  printAriaLabel = "Print",
}) {
  const [quickBusyKey, setQuickBusyKey] = useState(null);
  const quickBusyRef = useRef(false);
  const rowBusy = busy || Boolean(quickBusyKey);

  async function runQuickAction(key, action) {
    if (!action || quickBusyRef.current || busy) return;
    quickBusyRef.current = true;
    setQuickBusyKey(key);
    try {
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
      await Promise.resolve(action());
    } catch {
      // Action handlers surface errors inline; never bubble as unhandledrejection.
    } finally {
      quickBusyRef.current = false;
      setQuickBusyKey(null);
    }
  }

  return (
    <div className="flex items-center justify-end gap-0.5">
      {onReturn ? (
        <button
          type="button"
          disabled={rowBusy}
          aria-busy={quickBusyKey === "return" || undefined}
          onClick={(event) => {
            event.stopPropagation();
            void runQuickAction("return", onReturn);
          }}
          className={`${ROW_QUICK_BTN_CLASS} text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40`}
          aria-label="Return items"
          title="Return items from this order"
        >
          {quickBusyKey === "return" ? (
            <ContextMenuActionSpinner className="text-amber-800" />
          ) : (
            <ReturnRowIcon />
          )}
          <span>{quickBusyKey === "return" ? "Opening…" : "Return"}</span>
        </button>
      ) : null}
      {onEdit ? (
        <button
          type="button"
          disabled={rowBusy}
          aria-busy={quickBusyKey === "edit" || undefined}
          onClick={(event) => {
            event.stopPropagation();
            void runQuickAction("edit", onEdit);
          }}
          className={`${ROW_QUICK_BTN_CLASS} text-[var(--theme-primary)] hover:bg-[color-mix(in_srgb,var(--theme-primary)_12%,transparent)]`}
          aria-label="Edit order"
          title="Edit order"
        >
          {quickBusyKey === "edit" ? (
            <ContextMenuActionSpinner className="text-[var(--theme-primary)]" />
          ) : (
            <EditRowIcon />
          )}
          <span>{quickBusyKey === "edit" ? "Opening…" : "Edit"}</span>
        </button>
      ) : null}
      {onCollectPayment ? (
        <button
          type="button"
          disabled={rowBusy}
          aria-busy={quickBusyKey === "collect" || undefined}
          onClick={(event) => {
            event.stopPropagation();
            void runQuickAction("collect", onCollectPayment);
          }}
          className="flex h-8 w-8 items-center justify-center rounded-md text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
          aria-label="Collect payment"
          title="Collect payment"
        >
          {quickBusyKey === "collect" ? (
            <ContextMenuActionSpinner className="text-emerald-600" />
          ) : (
            <CollectPaymentIcon />
          )}
        </button>
      ) : null}
      {onRestore ? (
        <button
          type="button"
          disabled={rowBusy}
          aria-busy={quickBusyKey === "restore" || undefined}
          onClick={(event) => {
            event.stopPropagation();
            void runQuickAction("restore", onRestore);
          }}
          className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--theme-primary)] hover:bg-[color-mix(in_srgb,var(--theme-primary)_12%,transparent)] disabled:opacity-50"
          aria-label={restoreLabel}
          title={restoreLabel}
        >
          {quickBusyKey === "restore" ? (
            <ContextMenuActionSpinner className="text-[var(--theme-primary)]" />
          ) : (
            <RestoreIcon />
          )}
        </button>
      ) : null}
      <button
        type="button"
        disabled={rowBusy}
        aria-busy={quickBusyKey === "view" || undefined}
        onClick={(event) => {
          event.stopPropagation();
          void runQuickAction("view", onView);
        }}
        className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
        aria-label="View order summary"
      >
        {quickBusyKey === "view" ? (
          <ContextMenuActionSpinner className="text-slate-600" />
        ) : (
          <ViewIcon />
        )}
      </button>
      <button
        type="button"
        disabled={rowBusy}
        aria-busy={quickBusyKey === "print" || undefined}
        onClick={(event) => {
          event.stopPropagation();
          void runQuickAction("print", onPrint);
        }}
        className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
        aria-label={printAriaLabel}
      >
        {quickBusyKey === "print" ? (
          <ContextMenuActionSpinner className="text-slate-600" />
        ) : (
          <PrintIcon />
        )}
      </button>
      <button
        type="button"
        disabled={rowBusy}
        onClick={(event) => {
          event.stopPropagation();
          onOpenMenu?.(event);
        }}
        className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
        aria-label="More actions"
      >
        <MoreIcon />
      </button>
    </div>
  );
}

const COLUMN_FILTER_INPUT_CLASS =
  "w-full min-w-0 rounded border border-[var(--theme-border)] bg-[var(--theme-surface)] px-2 py-1 text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-subtle)] focus:border-[var(--theme-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--theme-primary)]";

export function OrderListTableHead({
  showOrderColumn = true,
  showCustomerColumn = true,
  showBranchColumn,
  showRouteColumn = false,
  showDeliveryDateColumn = false,
  showConnectivityColumn = false,
  showAmountColumn = true,
  showAmountPaidColumn = false,
  showBalanceColumn = false,
  showVatColumn = true,
  showStatusColumn = true,
  showMethodColumn = true,
  showSourceColumn = true,
  showPlacedByColumn = true,
  showDiscountColumn = false,
  showActionsColumn = true,
  sort = null,
  sortDir = "desc",
  onSort,
  columnFilters = {},
  onColumnFilterChange,
  statusOptions = [],
  sourceOptions = [],
  selection = null,
}) {
  const filtersEnabled = typeof onColumnFilterChange === "function";
  const sortable = typeof onSort === "function";

  function header(label, columnId, align = "left") {
    if (!sortable || !columnId) {
      return label;
    }
    return (
      <SortableColumnHeader
        label={label}
        columnId={columnId}
        sort={sort}
        sortDir={sortDir}
        onSort={onSort}
        align={align}
      />
    );
  }

  function filterCell(key, placeholder = "Filter…", type = "text", options = null) {
    if (!filtersEnabled) return null;
    if (options) {
      return (
        <SearchableSelect
          className={COLUMN_FILTER_INPUT_CLASS}
          value={columnFilters[key] ?? ""}
          onChange={(value) => onColumnFilterChange(key, value)}
          options={options}
          placeholder="All"
        />
      );
    }
    return (
      <input
        type={type}
        className={COLUMN_FILTER_INPUT_CLASS}
        value={columnFilters[key] ?? ""}
        onChange={(e) => onColumnFilterChange(key, e.target.value)}
        placeholder={placeholder}
        aria-label={`Filter ${placeholder}`}
      />
    );
  }

  return (
    <>
      <tr className={TABLE_HEAD_ROW_CLASS}>
        {selection ? (
          <TableSelectAllHeader
            checked={selection.checked}
            indeterminate={selection.indeterminate}
            onChange={selection.onChange}
            label={selection.label}
          />
        ) : null}
        <th className="w-12 px-4 py-2.5" aria-label="Expand" />
        {showOrderColumn ? <th className="px-4 py-2.5">{header("Order", "order_num")}</th> : null}
        {showCustomerColumn ? <th className="px-4 py-2.5">{header("Customer", "customer_name")}</th> : null}
        {showBranchColumn ? <th className="px-4 py-2.5">Branch</th> : null}
        {showRouteColumn ? <th className="px-4 py-2.5">Route</th> : null}
        {showDeliveryDateColumn ? <th className="px-4 py-2.5">Delivery date</th> : null}
        {showConnectivityColumn ? <th className="px-4 py-2.5">Connectivity</th> : null}
        {showAmountColumn ? (
          <th className="px-4 py-2.5 text-right">{header("Amount", "order_total", "right")}</th>
        ) : null}
        {showAmountPaidColumn ? <th className="px-4 py-2.5 text-right">Amount paid</th> : null}
        {showBalanceColumn ? <th className="px-4 py-2.5 text-right">Balance</th> : null}
        {showDiscountColumn ? <th className="px-4 py-2.5 text-right">Discount</th> : null}
        {showVatColumn ? <th className="px-4 py-2.5 text-right">VAT</th> : null}
        {showStatusColumn ? <th className="px-4 py-2.5">{header("Status", "status")}</th> : null}
        {showMethodColumn ? <th className="px-4 py-2.5">Method</th> : null}
        {showSourceColumn ? <th className="px-4 py-2.5">{header("Source", "channel")}</th> : null}
        {showPlacedByColumn ? <th className="px-4 py-2.5">{header("Placed by", "created_at")}</th> : null}
        {showActionsColumn ? <th className="px-4 py-2.5 w-28 text-right">Actions</th> : null}
      </tr>
      {filtersEnabled ? (
        <tr className="border-b border-[var(--theme-border)] bg-[color-mix(in_srgb,var(--theme-surface-muted)_70%,transparent)]">
          {selection ? <th className="w-10 px-2 py-1.5" /> : null}
          <th className="w-12 px-2 py-1.5" />
          {showOrderColumn ? <th className="px-2 py-1.5 font-normal">{filterCell("order", "Order / POS #")}</th> : null}
          {showCustomerColumn ? <th className="px-2 py-1.5 font-normal">{filterCell("customer", "Customer")}</th> : null}
          {showBranchColumn ? <th className="px-2 py-1.5" /> : null}
          {showRouteColumn ? <th className="px-2 py-1.5" /> : null}
          {showDeliveryDateColumn ? <th className="px-2 py-1.5" /> : null}
          {showConnectivityColumn ? <th className="px-2 py-1.5" /> : null}
          {showAmountColumn ? <th className="px-2 py-1.5 font-normal">{filterCell("amount", "Amount")}</th> : null}
          {showAmountPaidColumn ? <th className="px-2 py-1.5" /> : null}
          {showBalanceColumn ? <th className="px-2 py-1.5" /> : null}
          {showDiscountColumn ? <th className="px-2 py-1.5" /> : null}
          {showVatColumn ? <th className="px-2 py-1.5" /> : null}
          {showStatusColumn ? (
            <th className="px-2 py-1.5 font-normal">
              {filterCell(
                "status",
                "Status",
                "text",
                statusOptions.filter((o) => o.value && o.value !== "all"),
              )}
            </th>
          ) : null}
          {showMethodColumn ? <th className="px-2 py-1.5 font-normal">{filterCell("method", "Method")}</th> : null}
          {showSourceColumn ? (
            <th className="px-2 py-1.5 font-normal">
              {filterCell(
                "source",
                "Source",
                "text",
                sourceOptions.filter((o) => o.value && o.value !== "all"),
              )}
            </th>
          ) : null}
          {showPlacedByColumn ? <th className="px-2 py-1.5 font-normal">{filterCell("placed_by", "Name")}</th> : null}
          {showActionsColumn ? <th className="px-2 py-1.5" /> : null}
        </tr>
      ) : null}
    </>
  );
}

export function OrderListTableRow({
  sale,
  workflow,
  detail,
  itemsLoading,
  uomById,
  expanded,
  onToggleExpand,
  onContextMenu,
  onPrint,
  onView,
  onOpenActionsMenu,
  onCollectPayment = null,
  onEdit = null,
  onReturn = null,
  actionBusy = false,
  printAriaLabel = "Print",
  showOrderColumn = true,
  showCustomerColumn = true,
  showBranchColumn = false,
  branchName = "—",
  showRouteColumn = false,
  showDeliveryDateColumn = false,
  showConnectivityColumn = false,
  showAmountColumn = true,
  showAmountPaidColumn = false,
  showBalanceColumn = false,
  showVatColumn = true,
  showStatusColumn = true,
  showMethodColumn = true,
  showSourceColumn = true,
  showPlacedByColumn = true,
  routeById,
  paymentRefsBySaleId,
  columnCount = 10,
  capabilities = null,
  showDiscountColumn = false,
  showApprovalColumn = false,
  showRejectionStrip = false,
  canApproveDiscounts = false,
  queueSlug = null,
  onApproveActionRequest = null,
  onRejectActionRequest = null,
  selection = null,
  onRestore = null,
  restoreLabel = null,
  showActionsColumn = true,
}) {
  const href = `/sales/orders/${sale.id}`;
  const items = detail?.items ?? sale.items ?? [];
  const amountPaid = Number(sale?.amount_paid ?? 0);
  const balanceDue = saleBalanceDue(sale);
  const approvalReason =
    sale?.action_request?.reason ?? sale?.discount_approval_reason ?? null;
  const discountRevisionSubmitted = isDiscountRevisionSubmitted(sale);
  const revisionConfirmationMessage = discountRevisionConfirmationMessage(sale);
  const requestId = sale?.action_request?.id ?? null;
  const canResolveRequest =
    Boolean(requestId) &&
    canApproveDiscounts &&
    sale?.action_request?.can_approve &&
    sale?.action_request?.status === "pending";
  const rejection = sale?.discount_rejection;
  const rejectionReason = rejection?.rejection_reason?.trim() || null;
  const rejectionGuidance = rejection?.guidance_message?.trim() || null;

  return (
    <>
      {showRejectionStrip && rejection?.rejected ? (
        <tr className="border-b border-[var(--theme-border)] bg-[color-mix(in_srgb,#f59e0b_12%,var(--theme-surface-muted))] theme-table-body-row">
          <td colSpan={columnCount} className="px-4 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-left text-sm text-[var(--theme-text-muted)]">
                <span className="font-medium text-[var(--theme-text)]">Reason for discount rejection: </span>
                {rejectionReason || "No reason provided"}
              </p>
              <p className="ml-auto shrink-0 text-right text-sm font-medium text-[color-mix(in_srgb,#f59e0b_70%,var(--theme-text))]">
                {rejectionGuidance || "Remove all discounts from this order"}
              </p>
            </div>
          </td>
        </tr>
      ) : null}
      {showApprovalColumn ? (
        <tr
          className={`border-b border-[var(--theme-border)] theme-table-body-row ${
            discountRevisionSubmitted
              ? "bg-[color-mix(in_srgb,#10b981_12%,var(--theme-surface-muted))]"
              : sale?.discount_rejected
                ? "bg-[color-mix(in_srgb,#f59e0b_12%,var(--theme-surface-muted))]"
                : "bg-[var(--theme-surface-muted)]"
          }`}
        >
          <td colSpan={columnCount} className="px-4 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {discountRevisionSubmitted ? (
                <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                  <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-600/20 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-500/30">
                    Revision submitted
                  </span>
                  <p className="text-emerald-800 dark:text-emerald-200">
                    {revisionConfirmationMessage}
                  </p>
                </div>
              ) : (
                <p className="min-w-0 text-left text-sm text-[var(--theme-text-muted)]">
                  <span className="font-medium text-[var(--theme-text)]">Reason for approval: </span>
                  {approvalReason?.trim() ? approvalReason : "No reason provided"}
                </p>
              )}
              {canResolveRequest ? (
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onApproveActionRequest?.(requestId);
                    }}
                    disabled={actionBusy}
                    className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRejectActionRequest?.(
                        requestId,
                        sale?.action_request?.payload?.lines ?? [],
                      );
                    }}
                    disabled={actionBusy}
                    className="rounded-md border border-[color-mix(in_srgb,#ef4444_35%,var(--theme-border))] px-2.5 py-1 text-xs font-medium text-[color-mix(in_srgb,#ef4444_75%,var(--theme-text))] hover:bg-[var(--theme-hover)] disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              ) : sale?.action_request?.can_remind ? (
                <ApprovalReminderButton
                  actionRequestId={requestId}
                  canRemind={sale.action_request.can_remind}
                  className="ml-auto shrink-0"
                />
              ) : requestId ? (
                <span className="ml-auto shrink-0 text-xs text-[var(--theme-text-subtle)]">Awaiting approver</span>
              ) : (
                <span className="ml-auto shrink-0 text-xs text-[color-mix(in_srgb,#f59e0b_70%,var(--theme-text))]">
                  Approval request missing
                </span>
              )}
            </div>
          </td>
        </tr>
      ) : null}
      <tr
        className={`border-b border-[var(--theme-border)] theme-table-body-row${
          sale?.discount_rejected ? " bg-[color-mix(in_srgb,#f59e0b_12%,var(--theme-surface-muted))]" : ""
        }`}
        onContextMenu={(event) => {
          event.preventDefault();
          onContextMenu?.(event);
        }}
        title="Right-click for actions"
      >
        {selection ? (
          <TableRowSelectCell
            checked={selection.checked}
            onChange={selection.onChange}
            label={selection.label ?? `Select order ${formatOrderNumber(sale)}`}
          />
        ) : null}
        <td className="w-12 px-4 py-3">
          <OrderExpandButton
            expanded={expanded}
            onClick={onToggleExpand}
            label={`${expanded ? "Hide" : "Show"} items for ${formatReceiptNumber(sale)}`}
          />
        </td>
        {showOrderColumn ? (
          <td className="px-4 py-3">
            <Link href={href} className="font-medium text-[var(--theme-primary)] hover:underline">
              {formatOrderPosLabel(sale)}
            </Link>
          </td>
        ) : null}
        {showCustomerColumn ? (
          <td className="px-4 py-3 text-slate-700">
            {saleCustomerDisplayLabel(
              sale,
              Boolean(capabilities?.module_settings?.sales?.enable_checkout_customer_phone),
            )}
          </td>
        ) : null}
        {showBranchColumn ? (
          <td className="px-4 py-3 text-slate-600">{branchName}</td>
        ) : null}
        {showRouteColumn ? (
          <td className="px-4 py-3 text-slate-700">{saleRouteCell(sale, routeById)}</td>
        ) : null}
        {showDeliveryDateColumn ? (
          <td className="px-4 py-3 text-slate-700">{saleDeliveryDateCell(sale)}</td>
        ) : null}
        {showConnectivityColumn ? (
          <td className="px-4 py-3">{saleConnectivityCell(sale)}</td>
        ) : null}
        {showAmountColumn ? (
          <td className="px-4 py-3 text-right font-medium text-slate-900">
            {formatSaleKes(sale.order_total)}
          </td>
        ) : null}
        {showAmountPaidColumn ? (
          <td className="px-4 py-3 text-right tabular-nums text-slate-700">
            {formatSaleKes(amountPaid)}
          </td>
        ) : null}
        {showBalanceColumn ? (
          <td
            className={`px-4 py-3 text-right tabular-nums font-medium ${
              balanceDue > 0.01 ? "text-amber-800" : "text-slate-700"
            }`}
          >
            {formatSaleKes(balanceDue)}
          </td>
        ) : null}
        {showDiscountColumn ? (
          <td className="px-4 py-3 text-right text-slate-700">
            {Number(sale.total_discount ?? sale.order_discount ?? 0) > 0
              ? formatSaleKes(sale.total_discount ?? sale.order_discount)
              : "—"}
          </td>
        ) : null}
        {showVatColumn ? (
          <td className="px-4 py-3 text-right text-slate-700">{saleVatCell(sale)}</td>
        ) : null}
        {showStatusColumn ? (
          <td className="px-4 py-3">
            <SaleStatusBadge status={sale.status} workflow={workflow} workflowStatus={sale.workflow_status} />
            {sale?.discount_rejected ? (
              <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">Discount rejected</p>
            ) : null}
            {shouldShowPaymentStatusBadge(sale, null, capabilities) ? (
              <div className="mt-1.5">
                <PaymentStatusBadge status={resolvePaymentStatus(sale)} />
              </div>
            ) : null}
            <div className="mt-1.5">
              <OrderMiniPipeline status={sale.status} workflow={workflow} workflowStatus={sale.workflow_status} showLabel={false} />
            </div>
          </td>
        ) : null}
        {showMethodColumn ? (
          <td className="px-4 py-3">
            <OrderPaymentMethodCell sale={sale} paymentRefsBySaleId={paymentRefsBySaleId} />
          </td>
        ) : null}
        {showSourceColumn ? (
          <td className="px-4 py-3">
            <OrderSourceBadge
              source={sale.order_source}
              channel={sale.channel}
              capabilities={capabilities}
            />
          </td>
        ) : null}
        {showPlacedByColumn ? (
          <td className="px-4 py-3 text-slate-700">
            <SaleCreatedByCell sale={sale} />
          </td>
        ) : null}
        {showActionsColumn ? (
          <td className="px-4 py-3">
            <OrderRowActions
              busy={actionBusy}
              onView={onView}
              onPrint={onPrint}
              onCollectPayment={onCollectPayment}
              onEdit={onEdit}
              onReturn={onReturn}
              onRestore={onRestore}
              restoreLabel={restoreLabel ?? "Restore order"}
              onOpenMenu={onOpenActionsMenu}
              printAriaLabel={printAriaLabel}
            />
          </td>
        ) : null}
      </tr>
      {expanded ? (
        <tr className="border-b border-[var(--theme-border)] bg-[var(--theme-surface-muted)]">
          <td colSpan={columnCount} className="p-0">
            <OrderInlineItems
              items={items}
              loading={itemsLoading}
              uomById={uomById}
              legacyPrint={isLegacySale(sale)}
              showDiscountColumn={showDiscountColumn}
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}

export function indexSalesWithItems(list) {
  const map = {};
  for (const sale of list ?? []) {
    if (sale?.items !== undefined) {
      map[String(sale.id)] = sale;
    }
  }
  return map;
}

export function OrderDetailHeader({ sale, workflow, capabilities = null }) {
  if (!sale) return null;
  const isCredit = Boolean(sale.is_credit_sale);
  const isCancelled = sale.status === "cancelled";
  const isExpired = sale.status === "expired";

  return (
    <div className="theme-panel rounded-xl border p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Sales order</p>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">
            {formatOrderNumber(sale)}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {orderSourceLabel(sale.order_source, sale.channel, capabilities)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <SaleStatusBadge status={sale.status} workflow={workflow} />
          {shouldShowPaymentStatusBadge(sale, null, capabilities) ? (
            <PaymentStatusBadge status={resolvePaymentStatus(sale)} />
          ) : null}
          <OrderSourceBadge
            source={sale.order_source}
            channel={sale.channel}
            capabilities={capabilities}
          />
          {isCredit ? (
            <span className="inline-flex rounded-full bg-purple-50 px-2.5 py-0.5 text-xs font-medium text-purple-800 ring-1 ring-purple-600/20">
              Credit sale
            </span>
          ) : null}
          {isCancelled ? (
            <span className="inline-flex rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700 ring-1 ring-red-600/20">
              Cancelled
            </span>
          ) : null}
          {isExpired ? (
            <span className="inline-flex rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-medium text-orange-800 ring-1 ring-orange-600/20">
              Expired
            </span>
          ) : null}
        </div>
      </div>

      <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <DetailMeta
          label="Customer"
          value={saleCustomerDisplayLabel(
            sale,
            Boolean(capabilities?.module_settings?.sales?.enable_checkout_customer_phone),
          )}
        />
        <DetailMeta
          label="Created via"
          value={orderSourceLabel(sale.order_source, sale.channel, capabilities)}
        />
        <DetailMeta label="Placed by" value={saleCreatedByLabel(sale)} />
        <DetailMeta label="Placed on" value={formatSalePlacedDateTime(sale)} />
        <DetailMeta label="Order total" value={formatSaleKes(sale.order_total)} highlight />
      </dl>
    </div>
  );
}

export function OrderFinancialSummary({ sale, payments, totalPaid, balanceDue, showDiscountColumn = true }) {
  if (!sale) return null;

  const voucher = Number(sale.voucher_payment_amount ?? 0);
  const points = Number(sale.points_payment_amount ?? 0);
  const cash = Number(sale.cash ?? 0);
  const mpesa = Number(sale.mpesa_amount ?? 0);
  const equity = Number(sale.equity_amount ?? 0);
  const kcb = Number(sale.kcb_amount ?? 0);
  const orderDiscount = Number(sale.order_discount ?? 0);

  return (
    <div className="theme-panel rounded-xl border p-5 shadow-sm">
      <h2 className="text-sm font-medium text-slate-900">Financial summary</h2>
      <dl className="mt-4 space-y-2 text-sm">
        <SummaryRow label="Order total" value={formatSaleKes(sale.order_total)} bold />
        <SummaryRow label="VAT" value={formatSaleKes(sale.total_vat)} />
        {showDiscountColumn && orderDiscount > 0 ? (
          <SummaryRow label="Order discount" value={`−${formatSaleKes(orderDiscount)}`} />
        ) : null}
        {voucher > 0 ? <SummaryRow label="Voucher applied" value={formatSaleKes(voucher)} /> : null}
        {points > 0 ? <SummaryRow label="Points redeemed" value={formatSaleKes(points)} /> : null}
        <SummaryRow label="Recorded payments" value={formatSaleKes(totalPaid)} />
        <SummaryRow label="Amount paid (order)" value={formatSaleKes(sale.amount_paid ?? totalPaid)} />
        <SummaryRow
          label="Balance due"
          value={formatSaleKes(balanceDue)}
          bold={balanceDue > 0}
          accent={balanceDue > 0}
        />
      </dl>

      {(cash > 0 || mpesa > 0 || equity > 0 || kcb > 0) ? (
        <div className="mt-4 border-t border-slate-100 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Checkout breakdown
          </p>
          <dl className="mt-2 space-y-1.5 text-sm">
            {cash > 0 ? <SummaryRow label="Cash" value={formatSaleKes(cash)} /> : null}
            {mpesa > 0 ? <SummaryRow label="M-Pesa" value={formatSaleKes(mpesa)} /> : null}
            {equity > 0 ? <SummaryRow label="Equity" value={formatSaleKes(equity)} /> : null}
            {kcb > 0 ? <SummaryRow label="KCB" value={formatSaleKes(kcb)} /> : null}
          </dl>
        </div>
      ) : null}

      {saleHasRecordedPayment(sale) && sale.payment_method_code ? (
        <p className="mt-4 text-xs text-slate-500">
          Primary method: <span className="font-medium text-slate-700">{sale.payment_method_code}</span>
        </p>
      ) : null}
    </div>
  );
}

export function OrderLineItemsTable({ items, uomById, legacyPrint = false, showDiscountColumn = false }) {
  const rows = groupMixtureSaleLinesForDisplay(items);

  return (
    <div className="theme-panel theme-table-shell overflow-hidden rounded-xl shadow-sm">
      <div className="border-b border-slate-200 px-5 py-4">
        <h2 className="text-sm font-medium text-slate-900">Line items</h2>
        <p className="mt-0.5 text-xs text-slate-500">{rows.length} product(s)</p>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">No line items on this order.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className={TABLE_HEAD_ROW_CLASS}>
                <th className="px-4 py-2.5">Product</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Unit price</th>
                {showDiscountColumn ? <th className="px-4 py-2.5 text-right">Discount</th> : null}
                <th className="px-4 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((line) => {
                const isService = isServiceSaleLine(line);
                const discount = saleLineDisplayDiscountPerUnit(line, uomById);

                return (
                  <tr key={line.id ?? `${line.line_no}-${line.product_code}`} className="border-b border-slate-100">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">
                        <SaleLineProductName line={line} />
                      </p>
                      <ServiceSaleLineDetails line={line} />
                      {line.product_code ? (
                        <p className="mt-0.5 text-xs text-slate-500">{line.product_code}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {isService ? "" : saleLineQtyLabel(line, uomById, { legacyPrint })}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {isService ? "" : formatCustomerKes(saleLineSoldUnitPrice(line, uomById))}
                    </td>
                    {showDiscountColumn ? (
                      <td className="px-4 py-3 text-right text-slate-700">
                        {isService ? "" : discount > 0 ? formatCustomerKes(discount) : "—"}
                      </td>
                    ) : null}
                    <td className="px-4 py-3 text-right font-medium text-slate-900">
                      {isService ? "" : formatCustomerKes(saleLineListRowAmount(line, uomById, { legacyPrint }))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function OrderPaymentsSection({
  payments,
  methodNameById,
  totalPaid,
  balanceDue,
  onRecordPayment,
}) {
  return (
    <div className="theme-panel rounded-xl border p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-slate-900">Payments</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Recording a payment updates order status per your workflow rules
          </p>
        </div>
        {balanceDue > 0 && onRecordPayment ? (
          <button
            type="button"
            onClick={onRecordPayment}
            className="shrink-0 rounded-lg bg-[var(--theme-primary)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--theme-primary-hover)]"
          >
            + Record payment
          </button>
        ) : null}
      </div>

      {payments.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">No payments recorded yet.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100">
          {payments.map((p) => (
            <li key={p.id} className="flex justify-between gap-3 py-3 text-sm">
              <div>
                <p className="font-medium text-slate-800">
                  {methodNameById[p.payment_method_id] ?? "Payment"}
                </p>
                {p.reference_number ? (
                  <p className="text-xs text-slate-500">Ref: {p.reference_number}</p>
                ) : null}
                {p.paid_at ? (
                  <p className="text-xs text-slate-500">{formatShortDate(p.paid_at)}</p>
                ) : null}
              </div>
              <span className="font-semibold text-slate-900">{formatSaleKes(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-sm">
        <SummaryRow label="Total paid" value={formatSaleKes(totalPaid)} bold />
        {balanceDue > 0 ? (
          <SummaryRow label="Balance due" value={formatSaleKes(balanceDue)} accent />
        ) : (
          <p className="text-xs font-medium text-emerald-700">Fully paid</p>
        )}
      </div>
    </div>
  );
}

export function OrderMetaPanel({ sale, workflow, routeById, driverById, vehicleById, capabilities = null }) {
  if (!sale) return null;

  const driverId = getSaleDriverId(sale);
  const vehicleId = getSaleVehicleId(sale);
  const routeName = sale.route_id != null ? routeById?.get?.(sale.route_id)?.route_name : null;
  const driverName = driverId != null ? driverById?.get?.(driverId)?.full_name : null;
  const vehicleLabel =
    vehicleId != null
      ? vehicleById?.get?.(vehicleId)?.plate_number ?? vehicleById?.get?.(vehicleId)?.vehicle_name
      : null;
  const meta = sale.fulfillment_meta;

  return (
    <div className="theme-panel rounded-xl border p-5 shadow-sm">
      <h2 className="text-sm font-medium text-slate-900">Order details</h2>
      <dl className="mt-4 space-y-2 text-sm">
        <SummaryRow label="Workflow status" value={saleStatusLabel(sale.status, workflow)} />
        <SummaryRow label="Payment status" value={PAYMENT_STATUS_LABELS[sale.payment_status] ?? sale.payment_status ?? "—"} />
        <SummaryRow
          label="Channel"
          value={orderSourceLabel(sale.channel, sale.order_source, capabilities)}
        />
        <SummaryRow
          label="Created via"
          value={orderSourceLabel(sale.order_source, sale.channel, capabilities)}
        />
        {routeName ? <SummaryRow label="Route" value={routeName} /> : null}
        {driverName ? <SummaryRow label="Driver" value={driverName} /> : null}
        {vehicleLabel ? <SummaryRow label="Vehicle" value={vehicleLabel} /> : null}
        {sale.required_date ? (
          <SummaryRow label="Required date" value={formatShortDate(sale.required_date)} />
        ) : null}
        {sale.delivery_date ? (
          <SummaryRow label="Delivery date" value={formatShortDate(sale.delivery_date)} />
        ) : null}
        {meta?.pod_signer_name ? (
          <SummaryRow label="Received by" value={meta.pod_signer_name} />
        ) : null}
        {sale.completed_at ? (
          <SummaryRow label="Completed" value={formatShortDate(sale.completed_at)} />
        ) : null}
        {sale.cancelled_at ? (
          <SummaryRow label="Cancelled" value={formatShortDate(sale.cancelled_at)} />
        ) : null}
        {sale.expired_at ? (
          <SummaryRow label="Expired" value={formatShortDate(sale.expired_at)} />
        ) : null}
        <SummaryRow
          label="Stock deducted"
          value={sale.stock_balanced ? "Yes" : "Pending"}
        />
      </dl>
      {sale.comments ? (
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">{sale.comments}</p>
      ) : null}
    </div>
  );
}

function DetailMeta({ label, value, highlight = false }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className={highlight ? "font-semibold text-slate-900" : "text-slate-800"}>{value}</dd>
    </div>
  );
}

function SummaryRow({ label, value, bold = false, accent = false }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd
        className={
          accent
            ? "font-semibold text-amber-700"
            : bold
              ? "font-semibold text-slate-900"
              : "text-slate-800"
        }
      >
        {value}
      </dd>
    </div>
  );
}
