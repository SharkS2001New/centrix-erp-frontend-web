"use client";

import { formatOrgCurrency } from "@/lib/format";
import { formatOrgNumber } from "@/lib/format";
import { GENERAL_DEFAULTS } from "@/lib/general-settings";
import {
  formatLpoPackagingLabel,
  formatPackQtyString,
  orderCountsObjectFromPackQty,
} from "./lpo-product-utils";
import {
  formatPoNumber,
  lpoOrderDate,
  lpoRowDisplayNumber,
} from "@/lib/lpo-display";
import { vatFromInclusiveGross } from "@/lib/sales-vat";

export { formatPoNumber, lpoOrderDate, lpoRowDisplayNumber };

export function formatLpoKes(value, settings = GENERAL_DEFAULTS) {
  return formatOrgCurrency(value, settings);
}

/** Cost per pack supports cents while retaining incomplete decimals during typing. */
export function sanitizeLpoCostPrice(raw) {
  const s = String(raw ?? "").trim().replace(/,/g, "");
  if (s === "") return "";
  if (/^\d+(?:\.\d{0,2})?$/.test(s)) return s;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return "";
  return String(Math.round(n * 100) / 100);
}

/** Qty in packs — allows decimals (e.g. 1.5 cartons). Up to 3 decimal places while typing. */
export function sanitizeLpoOrderQty(raw) {
  let s = String(raw ?? "").trim().replace(/,/g, "");
  if (s === "") return "";
  if (s.startsWith(".")) s = `0${s}`;
  if (/^\d+\.$/.test(s) || /^\d+\.\d{0,3}$/.test(s) || /^\d+$/.test(s)) {
    return s;
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return "";
  return String(Math.round(n * 1000) / 1000);
}

/** Line amounts in order table — number only, no currency prefix. */
export function formatLpoAmount(value) {
  return formatOrgNumber(value ?? 0);
}

export function lpoCanDelete(lpo) {
  return Boolean(lpo?.can_delete ?? lpoCanEdit(lpo));
}

/** Printed / linked PO number — custom reference overrides generated LPO-YYYY-####. */
export function lpoDisplayNumber(lpo) {
  return lpoRowDisplayNumber(lpo);
}

export function isLpoHeaderComplete(form) {
  return Boolean(
    form?.supplier_id &&
      String(form.due_date ?? "").trim() &&
      String(form.delivery_address ?? "").trim(),
  );
}

export const LPO_STATUS = {
  AWAITING_CHECK: 0,
  AWAITING_APPROVAL: 1,
  AWAITING_SEND: 2,
  AWAITING_RECEIVE: 3,
  AWAITING_LAST_RECEIVE: 4,
  FULLY_RECEIVED: 5,
  CLEARED: 6,
  CANCELLED_RETURNED: 7,
};

/** Fallback labels when API omits status_name. */
export const LPO_STATUS_LABELS = {
  [LPO_STATUS.AWAITING_CHECK]: "Awaiting check",
  [LPO_STATUS.AWAITING_APPROVAL]: "Awaiting approval",
  [LPO_STATUS.AWAITING_SEND]: "Awaiting send",
  [LPO_STATUS.AWAITING_RECEIVE]: "Awaiting receive",
  [LPO_STATUS.AWAITING_LAST_RECEIVE]: "Partially received",
  [LPO_STATUS.FULLY_RECEIVED]: "Fully received",
  [LPO_STATUS.CLEARED]: "Cleared",
  [LPO_STATUS.CANCELLED_RETURNED]: "Cancelled / returned",
};

export function lpoStatusDisplayName(statusCode, statusName, clearedFlag = 0) {
  if (Number(clearedFlag) === 1) {
    const named = String(statusName ?? "").trim();
    if (named && /clear|paid/i.test(named)) return named;
    return LPO_STATUS_LABELS[LPO_STATUS.CLEARED];
  }
  const named = String(statusName ?? "").trim();
  if (named) return named;
  const code = Number(statusCode);
  return LPO_STATUS_LABELS[code] ?? (Number.isFinite(code) ? `Status ${code}` : "—");
}

export function lpoIsCancelledReturned(lpo) {
  return (
    Number(lpo?.lpo_status_code) === LPO_STATUS.CANCELLED_RETURNED ||
    Boolean(lpo?.items_fully_returned_to_supplier)
  );
}

export function lpoCanEdit(lpo) {
  return Boolean(lpo?.can_edit ?? (Number(lpo?.lpo_status_code) < LPO_STATUS.AWAITING_RECEIVE));
}

/** Admins may skip check/approval/send and mark an LPO ready for receiving. */
export function lpoCanForceMarkSent(lpo, isAdmin = false) {
  if (!isAdmin || lpoIsCancelledReturned(lpo)) return false;
  const code = Number(lpo?.lpo_status_code ?? -1);
  return code >= LPO_STATUS.AWAITING_CHECK && code < LPO_STATUS.AWAITING_RECEIVE;
}

/** LPO lines that still have quantity available to return (ordered minus prior returns). */
export function lpoHasSupplierReturns(lines = [], supplierReturns = []) {
  if (supplierReturns.length > 0) return true;
  return lines.some(
    (line) => Number(line.returned_qty ?? line.committed_return_qty ?? 0) > 0,
  );
}

export function lpoLineReturnedQty(line) {
  return Number(line?.returned_qty ?? line?.committed_return_qty ?? 0);
}

export function lpoReturnableLines(lines = []) {
  return (lines ?? []).filter((l) => {
    const ordered = Number(l.ordered_qty ?? 0);
    const returned = Number(l.returned_qty ?? 0);
    const maxReturn = Number(
      l.max_return_qty ?? Math.max(0, ordered - returned),
    );
    return maxReturn > 0;
  });
}

/** Qty that will be deducted from branch stock for a return on this line. */
export function lpoStockDeductQty(line, returnQty) {
  const received = Number(line.received_qty ?? 0);
  const returned = Number(line.returned_qty ?? 0);
  const qty = Number(returnQty);
  if (!qty || qty <= 0) return 0;
  return Math.min(qty, Math.max(0, received - returned));
}

export function lpoLineReturnedLabel(line) {
  const ordered = Number(line?.ordered_qty ?? 0);
  const returned = Number(line?.returned_qty ?? line?.committed_return_qty ?? 0);
  if (returned <= 0) return "—";
  if (returned + 0.0001 >= ordered) return "Fully returned";
  return `${returned} returned`;
}

export function lpoLineStatusLabel(line) {
  const status = line?.receive_status;
  const offer = Number(line?.offer_qty ?? 0);
  const hasOffer = offer > 0.0001;
  if (status === "fully_returned") return "Fully returned";
  if (status === "complete") return hasOffer ? "Received (+ offer)" : "Received";
  if (status === "partial") return hasOffer ? "Partial (+ offer)" : "Partially received";
  return "Open";
}

export function lpoCanRecordReturn(lpo, lines = []) {
  if (Number(lpo?.lpo_status_code ?? 0) < LPO_STATUS.AWAITING_RECEIVE) {
    return false;
  }
  if (lpo?.can_create_return != null) {
    return Boolean(lpo.can_create_return);
  }
  return lpoReturnableLines(lines).length > 0;
}

export function LpoStatusBadge({ statusName, clearedFlag, statusCode, paymentStatus }) {
  const label = lpoStatusDisplayName(statusCode, statusName, clearedFlag);
  const name = label.toLowerCase();
  let className = "bg-slate-100 text-slate-700";
  const code = Number(statusCode);
  const pay = paymentStatus ?? "";

  if (code === LPO_STATUS.CLEARED || name.includes("cleared") || Number(clearedFlag) === 1) {
    className =
      pay === "partial" || name.includes("partially paid")
        ? "bg-amber-50 text-amber-900"
        : "bg-emerald-50 text-emerald-800";
  } else if (code === LPO_STATUS.FULLY_RECEIVED || name.includes("fully received")) {
    className = "bg-emerald-50 text-emerald-800";
  } else if (
    code === LPO_STATUS.AWAITING_LAST_RECEIVE ||
    name.includes("partially received") ||
    name.includes("last items")
  ) {
    className = "bg-amber-50 text-amber-800";
  } else if (code === LPO_STATUS.AWAITING_RECEIVE || name.includes("awaiting receive") || name.includes("items to be received")) {
    className = "bg-blue-50 text-blue-800";
  } else if (code === LPO_STATUS.AWAITING_SEND || name.includes("awaiting send") || name.includes("sent to supplier")) {
    className = "bg-indigo-50 text-indigo-800";
  } else if (code === LPO_STATUS.AWAITING_APPROVAL || name.includes("approval")) {
    className = "bg-violet-50 text-violet-800";
  } else if (code === LPO_STATUS.AWAITING_CHECK || name.includes("checked") || name.includes("awaiting check")) {
    className = "bg-slate-100 text-slate-600";
  } else if (
    code === LPO_STATUS.CANCELLED_RETURNED ||
    name.includes("returned")
  ) {
    className = "bg-orange-50 text-orange-900";
  }

  return (
    <span
      className={`inline-flex max-w-[min(100%,20rem)] rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-snug ${className}`}
      title={label}
    >
      {label}
    </span>
  );
}

export const EMPTY_LPO_LINE = {
  product_code: "",
  product_name: "",
  packaging_label: "",
  conversion_factor: 1,
  package_name: "",
  measure_unit: "",
  uom: "",
  unit_id: null,
  vat_rate: 0,
  ordered_qty: "",
  order_counts: null,
  cost_price: "",
};

export const EMPTY_LPO_FORM = {
  supplier_id: "",
  branch_id: "",
  reference_number: "",
  due_date: "",
  delivery_address: "",
  terms: "Net 30 Days",
  instructions: "",
  lpo_status_code: "0",
  lines: [],
};

export function lpoHeaderToForm(lpo, lines = [], uomById) {
  return {
    cost_price_includes_vat: lpo?.cost_price_includes_vat !== false,
    supplier_id: String(lpo.supplier_id ?? ""),
    branch_id: lpo.branch_id != null ? String(lpo.branch_id) : "",
    reference_number: lpo.reference_number ?? "",
    due_date: lpo.due_date ?? "",
    delivery_address: lpo.delivery_address ?? "",
    terms: lpo.terms ?? "",
    instructions: lpo.instructions ?? "",
    lpo_status_code: String(lpo.lpo_status_code ?? 1),
    lines:
      lines.length > 0
        ? lines.map((l) => {
            const uom = uomById?.get(l.unit_id);
            const packQty = Number(l.ordered_qty) || 0;
            const order_counts = uom ? orderCountsObjectFromPackQty(packQty, uom) : null;
            return {
              product_code: l.product_code,
              product_name: l.product_name ?? l.product_code,
              style_code: l.style_code ?? null,
              size_label: l.size_label ?? null,
              packaging_label: uom
                ? formatLpoPackagingLabel(uom)
                : (l.packaging_label ?? l.uom ?? ""),
              conversion_factor: Number(l.conversion_factor ?? uom?.conversion_factor ?? 1),
              package_name: l.package_name ?? l.uom ?? "",
              measure_unit: l.measure_unit ?? "",
              uom: l.uom ?? "",
              unit_id: l.unit_id ?? null,
              vat_rate: Number(l.vat_rate ?? 0),
              order_counts,
              ordered_qty: formatPackQtyString(packQty),
              cost_price:
                l.cost_price != null && l.cost_price !== ""
                  ? sanitizeLpoCostPrice(l.cost_price)
                  : "",
            };
          })
        : [],
  };
}

/** Per-line totals for either VAT-inclusive or VAT-exclusive entered prices. */
export function computeLpoLineTotals(
  line,
  { costPriceIncludesVat = true, vatEnabled = true } = {},
) {
  const qty = Number(line.ordered_qty) || 0;
  const cost = Number(line.cost_price) || 0;
  const rate = vatEnabled ? Math.max(0, Number(line.vat_rate ?? 0)) : 0;
  const amount = Math.round(qty * cost * 100) / 100;
  const vat = costPriceIncludesVat
    ? vatFromInclusiveGross(amount, rate)
    : Math.round(amount * Math.max(0, rate) / 100 * 100) / 100;
  const net = costPriceIncludesVat ? Math.round((amount - vat) * 100) / 100 : amount;
  const gross = costPriceIncludesVat ? amount : Math.round((net + vat) * 100) / 100;
  return {
    net,
    vat,
    gross,
    rate,
  };
}

/** Totals use each line's VAT rate and preserve the entered price mode. */
export function computeLpoTotals(lines, options = {}) {
  let subtotal = 0;
  let vat = 0;
  let total = 0;
  const costPriceIncludesVat = options.costPriceIncludesVat !== false;
  const taxableSubtotals = new Map();
  for (const line of lines) {
    const lineTotals = computeLpoLineTotals(line, options);
    subtotal += lineTotals.net;
    if (costPriceIncludesVat) {
      vat += lineTotals.vat;
      total += lineTotals.gross;
      continue;
    }

    const rateKey = lineTotals.rate.toFixed(4);
    taxableSubtotals.set(rateKey, (taxableSubtotals.get(rateKey) ?? 0) + lineTotals.net);
  }
  if (!costPriceIncludesVat) {
    for (const [rateKey, taxableSubtotal] of taxableSubtotals) {
      vat += Math.round(taxableSubtotal * Number(rateKey)) / 100;
    }
    total = subtotal + vat;
  }
  return {
    subtotal: Math.round(subtotal * 100) / 100,
    vat: Math.round(vat * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}

export function buildLpoFullBody(form, statusCode) {
  return {
    supplier_id: Number(form.supplier_id),
    branch_id: form.branch_id ? Number(form.branch_id) : null,
    reference_number: form.reference_number.trim() || null,
    due_date: form.due_date || null,
    delivery_address: form.delivery_address.trim() || null,
    lpo_status_code:
      statusCode != null ? Number(statusCode) : Number(form.lpo_status_code) || LPO_STATUS.AWAITING_CHECK,
    terms: form.terms.trim() || null,
    instructions: form.instructions.trim() || null,
    lines: form.lines
      .filter((l) => l.product_code && Number(l.ordered_qty) > 0)
      .map((l) => ({
        product_code: l.product_code,
        ordered_qty: Math.round((Number(l.ordered_qty) || 0) * 1000) / 1000,
        cost_price: Math.round((Number(l.cost_price) || 0) * 100) / 100,
        uom: (l.package_name || l.uom || "").trim() || null,
      })),
  };
}
