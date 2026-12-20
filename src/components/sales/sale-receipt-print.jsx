import { DEFAULT_PRINT_ORG_NAME } from "@/lib/branding";
import {
  buildKraFiscalBlockHtml,
  buildKraThermalQrHtml,
  resolveBuyerKraPinForReceipt,
} from "@/lib/kra-receipt-qr";
import { dispatchPrintJob, printSecondCopyIfConfigured } from "@/lib/print-dispatch";
import { RECEIPT_POWERED_BY_LINE } from "@/lib/print-footer-settings";
import {
  buildSalesDocumentBodyFooterHtml,
  resolveSalesDocumentBodyFooterLines,
  salesDocumentFooterSettings,
} from "@/lib/sales-document-footer";
import {
  buildSaleDocumentLineRows,
  buildSaleDocumentOrgHeaderHtml,
  buildSaleDocumentTableHead,
  escapeHtml,
  formatThermalPrintAmount,
  resolveSaleDocumentStoreContact,
  saleReceiptDocumentTitle,
  saleDocumentDiscountTotals,
  shouldShowPrintDiscountColumn,
} from "@/lib/sale-document-print-shared";
import {
  brandingWithDocumentLogo,
  DOCUMENT_LOGO_THERMAL_SIZE_PX,
} from "@/lib/document-logo-settings";
import { buildReceiptPaymentDetailsHtml } from "@/lib/receipt-payment-details";
import { formatOrderNumber, formatCashSalesNumber, isPosChannelSale, saleCustomerLabel } from "@/lib/sales";
import { isLegacySale } from "@/lib/sale-line-items";
import { buildThermalVatChargeGroups } from "@/lib/sales-vat";
import {
  createOrgPrintPx,
  orgPrintFontFamilyFromSettings,
} from "@/lib/print-typography";
import { normalizeOrgPrintFontSizePx } from "@/lib/print-font-normalize";
import { formatThermalReceiptDateTime, resolveSaleReceiptTimestamp } from "@/lib/datetime";
import { buildThermalReceiptCss } from "@/lib/thermal-receipt-layout";
import { combineIdenticalSaleItemsForPrint } from "@/lib/sale-receipt-line-combine";
import { resolveSaleReceiptChangeGiven, resolveSaleReceiptTopupAmount } from "@/lib/checkout-payment-splits";
import { orgDocumentTemplateCss } from "@/lib/document-print-templates";
import { resolveEnablePosCashRounding } from "@/lib/sales-settings";
import { listActiveOrgPaymentMethods } from "@/lib/org-payment-methods";

function normalizePaymentCode(value) {
  return String(value ?? "").trim().toUpperCase();
}

function paymentMethodDetails(row) {
  const method = row?.payment_method ?? row?.paymentMethod ?? null;
  const methodCode = normalizePaymentCode(
    method?.method_code ?? row?.method_code ?? row?.payment_method_code,
  );
  const methodName = String(
    method?.method_name ?? method?.name ?? row?.payment_method_name ?? "",
  ).trim();
  const methodId = method?.id ?? row?.payment_method_id ?? row?.paymentMethodId ?? null;
  return {
    code: methodCode,
    label: methodName || methodCode || (methodId != null ? `Payment ${methodId}` : "Payment"),
    id: methodId == null ? null : String(methodId),
  };
}

function tenderKind(code) {
  const value = normalizePaymentCode(code);
  if (value.includes("CASH")) return "cash";
  if (value.includes("MPESA") || value.includes("M-PESA") || value.includes("AIRTEL")) {
    return "mpesa";
  }
  if (value.includes("EQUITY")) return "equity";
  if (value.includes("KCB")) return "kcb";
  if (value.includes("VOUCHER")) return "voucher";
  if (value.includes("POINT")) return "points";
  if (value.includes("CREDIT")) return "credit";
  return value ? "custom" : null;
}

function tendersFromSalePayments(sale) {
  const payments = Array.isArray(sale?.payments) ? sale.payments : [];
  const totals = { cash: 0, mpesa: 0, equity: 0, kcb: 0, voucher: 0, points: 0 };
  const customAmounts = new Map();
  for (const row of payments) {
    const amount = Number(row?.amount ?? 0);
    if (!(amount > 0)) continue;

    const method = paymentMethodDetails(row);
    const kind = tenderKind(method.code || method.label);
    if (kind && Object.prototype.hasOwnProperty.call(totals, kind)) {
      totals[kind] += amount;
    } else if (kind === "custom") {
      const key = method.id ? `id:${method.id}` : `code:${method.code || method.label.toUpperCase()}`;
      const existing = customAmounts.get(key);
      customAmounts.set(key, {
        ...method,
        value: roundMoney((existing?.value ?? 0) + amount),
      });
    }
  }
  return { ...totals, customAmounts: [...customAmounts.values()] };
}

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function primaryTenderAmounts(sale, amount) {
  const method = paymentMethodDetails({
    payment_method: sale?.payment_method,
    payment_method_id: sale?.payment_method_id,
    payment_method_code: sale?.payment_method_code ?? "CASH",
    payment_method_name: sale?.payment_method_name,
  });
  const kind = tenderKind(method.code);
  const result = {
    cashAmount: 0,
    mpesaAmount: 0,
    equityAmount: 0,
    kcbAmount: 0,
    voucherAmount: 0,
    pointsAmount: 0,
    customAmounts: [],
  };

  if (kind === "cash") result.cashAmount = amount;
  else if (kind === "mpesa") result.mpesaAmount = amount;
  else if (kind === "equity") result.equityAmount = amount;
  else if (kind === "kcb") result.kcbAmount = amount;
  else if (kind === "voucher") result.voucherAmount = amount;
  else if (kind === "points") result.pointsAmount = amount;
  else if (kind === "custom") {
    result.customAmounts.push({ ...method, value: amount });
  }

  return result;
}

/**
 * Resolve tender amounts for thermal receipts.
 * amount_paid is the paid truth — unpaid orders must not invent Cash from payment_method_code
 * or stale tender columns.
 */
export function resolveSaleReceiptTenders(sale, orderTotal) {
  const total = roundMoney(orderTotal ?? sale?.order_total ?? 0);
  const amountPaid = Math.max(0, roundMoney(sale?.amount_paid ?? 0));
  const fromPayments = tendersFromSalePayments(sale);

  let cashAmount = Math.max(0, roundMoney(sale?.cash ?? 0));
  let mpesaAmount = Math.max(0, roundMoney(sale?.mpesa_amount ?? 0));
  let equityAmount = Math.max(0, roundMoney(sale?.equity_amount ?? 0));
  let kcbAmount = Math.max(0, roundMoney(sale?.kcb_amount ?? 0));

  // If tender columns are empty but sale_payments exist, rebuild from payments.
  const columnTotal = cashAmount + mpesaAmount + equityAmount + kcbAmount;
  if (columnTotal <= 0.009) {
    cashAmount = fromPayments.cash;
    mpesaAmount = fromPayments.mpesa;
    equityAmount = fromPayments.equity;
    kcbAmount = fromPayments.kcb;
  }

  let voucherAmount = Math.max(
    0,
    roundMoney(sale?.voucher_payment_amount ?? 0) || fromPayments.voucher,
  );
  let pointsAmount = Math.max(
    0,
    roundMoney(sale?.points_payment_amount ?? 0) || fromPayments.points,
  );
  let customAmounts = fromPayments.customAmounts;

  // Fully unpaid: ignore stale cash/mpesa columns and never invent a full-bill tender.
  if (amountPaid <= 0.009) {
    return {
      cashAmount: 0,
      mpesaAmount: 0,
      equityAmount: 0,
      kcbAmount: 0,
      voucherAmount: 0,
      pointsAmount: 0,
      customAmounts: [],
      amountPaid: 0,
      tenderPaid: 0,
      balanceDue: Math.max(0, total),
    };
  }

  let tenderPaid = roundMoney(
    cashAmount +
      mpesaAmount +
      equityAmount +
      kcbAmount +
      voucherAmount +
      pointsAmount +
      customAmounts.reduce((sum, method) => sum + method.value, 0),
  );

  // Columns empty but amount_paid is set — only attribute to a method when payment
  // rows exist (or tenders will be rebuilt). Never invent Cash from a stale amount_paid
  // alone (mobile save-only same-day append bug printed phantom Cash).
  if (tenderPaid <= 0.009) {
    const hasPaymentRows =
      Array.isArray(sale?.payments) &&
      sale.payments.some((p) => Math.abs(Number(p?.amount ?? 0)) > 0.009);
    if (!hasPaymentRows) {
      return {
        cashAmount: 0,
        mpesaAmount: 0,
        equityAmount: 0,
        kcbAmount: 0,
        voucherAmount: 0,
        pointsAmount: 0,
        customAmounts: [],
        amountPaid: 0,
        tenderPaid: 0,
        balanceDue: Math.max(0, total),
      };
    }
    const fallback = primaryTenderAmounts(sale, amountPaid);
    cashAmount = fallback.cashAmount;
    mpesaAmount = fallback.mpesaAmount;
    equityAmount = fallback.equityAmount;
    kcbAmount = fallback.kcbAmount;
    voucherAmount = fallback.voucherAmount;
    pointsAmount = fallback.pointsAmount;
    customAmounts = fallback.customAmounts;
    tenderPaid = amountPaid;
  } else if (tenderPaid > amountPaid + 0.02) {
    // Cashier may have tendered more than the bill (change). Keep those method amounts
    // when the excess matches recorded change / cash tendered — do not clamp to order total.
    const knownChange = Math.max(
      0,
      roundMoney(sale?._change_given ?? 0),
      roundMoney(sale?.order_change ?? 0),
    );
    const cashTendered = Math.max(0, roundMoney(sale?._cash_tendered ?? 0));
    const excess = roundMoney(tenderPaid - amountPaid);
    const matchesKnownChange =
      knownChange > 0.009 && Math.abs(excess - knownChange) <= 0.05;
    const matchesCashTendered =
      cashTendered > amountPaid + 0.02 && Math.abs(tenderPaid - cashTendered) <= 0.05;
    const matchesBillPlusChange =
      total > 0.01 &&
      knownChange > 0.009 &&
      Math.abs(tenderPaid - (total + knownChange)) <= 0.05;

    if (!matchesKnownChange && !matchesCashTendered && !matchesBillPlusChange) {
      // Stale tender columns above amount_paid — trust amount_paid and rebuild from method.
      cashAmount = 0;
      mpesaAmount = 0;
      equityAmount = 0;
      kcbAmount = 0;
      voucherAmount = 0;
      pointsAmount = 0;
      const fallback = primaryTenderAmounts(sale, amountPaid);
      cashAmount = fallback.cashAmount;
      mpesaAmount = fallback.mpesaAmount;
      equityAmount = fallback.equityAmount;
      kcbAmount = fallback.kcbAmount;
      voucherAmount = fallback.voucherAmount;
      pointsAmount = fallback.pointsAmount;
      customAmounts = fallback.customAmounts;
      tenderPaid = amountPaid;
    }
  }

  return {
    cashAmount,
    mpesaAmount,
    equityAmount,
    kcbAmount,
    voucherAmount,
    pointsAmount,
    customAmounts,
    amountPaid,
    tenderPaid,
    balanceDue: Math.max(0, roundMoney(total - amountPaid)),
  };
}

function actualTenderRows(tenders) {
  const rows = [];
  const knownMethods = [
    ["cash", "Cash", tenders.cashAmount],
    ["mpesa", "M-Pesa", tenders.mpesaAmount],
    ["kcb", "KCB", tenders.kcbAmount],
    ["equity", "Equity", tenders.equityAmount],
    ["voucher", "Voucher", tenders.voucherAmount],
    ["points", "Points", tenders.pointsAmount],
  ];

  for (const [kind, label, value] of knownMethods) {
    if (value > 0) rows.push({ key: kind, label, value });
  }
  for (const method of tenders.customAmounts) {
    if (method.value > 0) {
      rows.push({
        key: method.id ? `id:${method.id}` : `code:${method.code || method.label.toUpperCase()}`,
        code: method.code,
        id: method.id,
        label: method.label,
        value: method.value,
      });
    }
  }

  return rows;
}

function configuredMethodValue(method, tenders) {
  const code = normalizePaymentCode(method?.method_code);
  const kind = tenderKind(code);
  if (kind === "cash") return tenders.cashAmount;
  if (kind === "mpesa") return tenders.mpesaAmount;
  if (kind === "equity") return tenders.equityAmount;
  if (kind === "kcb") return tenders.kcbAmount;
  if (kind === "voucher") return tenders.voucherAmount;
  if (kind === "points") return tenders.pointsAmount;

  const id = method?.id == null ? null : String(method.id);
  const label = String(method?.method_name ?? method?.name ?? method?.method_code ?? "").trim();
  const matched = tenders.customAmounts.find(
    (payment) =>
      (id != null && payment.id === id) ||
      (code && payment.code === code) ||
      (label && payment.label.toUpperCase() === label.toUpperCase()),
  );
  return matched?.value ?? 0;
}

function configuredMethodMatchesTender(method, tender) {
  const code = normalizePaymentCode(method?.method_code);
  const kind = tenderKind(code);
  if (kind && kind !== "custom") return tender.key === kind;

  const id = method?.id == null ? null : String(method.id);
  const label = String(method?.method_name ?? method?.name ?? method?.method_code ?? "").trim();
  return (
    (id != null && tender.id === id) ||
    (code && tender.code === code) ||
    (label && tender.label.toUpperCase() === label.toUpperCase())
  );
}

export function buildUsedPaymentRows(
  sale,
  orderTotal,
  { showAllMethods = false, paymentMethods = null } = {},
) {
  const tenders = resolveSaleReceiptTenders(sale, orderTotal);
  const usedRows = actualTenderRows(tenders);
  let rows = usedRows;

  if (showAllMethods) {
    const configuredMethods = listActiveOrgPaymentMethods(paymentMethods);
    if (configuredMethods.length) {
      rows = configuredMethods.map((method) => ({
        key: tenderKind(method.method_code) || `code:${normalizePaymentCode(method.method_code)}`,
        label: String(method.method_name ?? method.name ?? method.method_code ?? "").trim(),
        value: configuredMethodValue(method, tenders),
      }));

      for (const used of usedRows) {
        if (
          used.value > 0 &&
          !configuredMethods.some((method) => configuredMethodMatchesTender(method, used))
        ) {
          rows.push(used);
        }
      }
    }
  }

  rows = rows.map(({ label, value }) => ({ label, value }));

  if (sale?.is_credit_sale && tenders.balanceDue > 0.0001) {
    rows.push({ label: "Credit", value: tenders.balanceDue });
  } else if (tenders.balanceDue > 0.0001) {
    // Unpaid / partial mobile & till receipts — always surface the outstanding balance.
    rows.push({ label: "Balance due", value: tenders.balanceDue });
  }

  return rows;
}

function paymentDetailRow(label, value, { plain = false } = {}) {
  const display = plain ? String(value ?? "—") : formatThermalPrintAmount(value);
  return `<tr><td class="amount-label">${escapeHtml(label)}</td><td class="amount-value">${escapeHtml(display)}</td></tr>`;
}

function totalsLineRow(label, value, { grand = false } = {}) {
  return `<tr class="${grand ? "amount-line-grand" : ""}"><td class="amount-label">${escapeHtml(label)}</td><td class="amount-value">${escapeHtml(value)}</td></tr>`;
}

function wrapSummaryTable(rows) {
  if (!rows) return "";
  return `<table class="summary-table">
    <colgroup><col class="col-label" /><col class="col-value" /></colgroup>
    <tbody>${rows}</tbody>
  </table>`;
}

/** VAT RATE / VAT CHARGED needs a wider value column than totals (80/20). */
function wrapVatSummaryTable(rows) {
  if (!rows) return "";
  return `<table class="summary-table vat-table">
    <colgroup><col class="col-vat-rate" /><col class="col-vat-amt" /></colgroup>
    <tbody>${rows}</tbody>
  </table>`;
}

function buildReceiptFooterHtml(documentFooterText, organizationName, context = {}, salesSettings = null) {
  const footerSettings = salesDocumentFooterSettings(
    documentFooterText ? { print_footer_receipt: documentFooterText } : {},
    salesSettings ?? {},
    "receipt",
  );
  const bodyLines = resolveSalesDocumentBodyFooterLines(footerSettings, "receipt", {
    username: context.username ?? "—",
    organizationName,
  });
  const bodyHtml = buildSalesDocumentBodyFooterHtml(bodyLines, { layout: "thermal" });
  const poweredBy = `<div class="footer-powered-by">${escapeHtml(RECEIPT_POWERED_BY_LINE)}</div>`;
  return `${bodyHtml}${poweredBy}`;
}

function saleCashierUsername(sale, preparedBy, user) {
  const candidates = [
    sale?.cashier_username,
    sale?.placed_by_username,
    sale?.created_by_username,
    sale?.cashier?.username,
    sale?.cashier_user?.username,
    sale?.created_by_user?.username,
    sale?.user?.username,
    sale?.cashier?.login,
    sale?.cashier_user?.login,
    sale?.user?.login,
    typeof preparedBy === "object" ? preparedBy?.username : null,
    user?.username,
    user?.login,
    typeof preparedBy === "string" ? preparedBy : null,
    sale?.created_by_name,
    sale?.cashier_name,
    sale?.placed_by_name,
    sale?.created_by_user?.full_name,
    sale?.cashier_user?.full_name,
    sale?.cashier?.full_name,
    sale?.user?.full_name,
    typeof preparedBy === "object" ? preparedBy?.full_name : null,
    typeof preparedBy === "object" ? preparedBy?.name : null,
    user?.full_name,
    user?.name,
  ];
  return candidates.find(
    (value) => (typeof value === "string" || typeof value === "number") && String(value).trim(),
  )?.toString().trim() ?? "—";
}

export function buildSaleReceiptHtml(
  sale,
  {
    organizationName = DEFAULT_PRINT_ORG_NAME,
    uomById = null,
    seller = null,
    branch = null,
    customer = null,
    productDiscountsEnabled = true,
    orderDiscountEnabled = false,
    moduleSettings = null,
    customerNameEnabled = true,
    customerPhoneEnabled = null,
    showProductCodeOnReceipt = null,
    showBranchOnReceipt = true,
    branding = null,
    kraData = null,
    kraQrDataUrl = null,
    documentFooterText = "",
    paymentInstructions = null,
    showPaymentInstructions = true,
    generalSettings = null,
    salesSettings = null,
    preparedBy = null,
    user = null,
    organization = null,
    paymentMethods = null,
    cashRound = null,
  } = {},
) {
  if (!sale) return "";

  const printPx = createOrgPrintPx(generalSettings, "thermal");
  const font = orgPrintFontFamilyFromSettings(generalSettings, "thermal");
  // Match till enablePosCashRounding — do not use merged sales default (false).
  // Classic POS cash-rounds when the platform flag is unset.
  const applyCashRound =
    cashRound != null
      ? Boolean(cashRound)
      : resolveEnablePosCashRounding(moduleSettings ?? { sales: salesSettings });

  const rawItems = sale.items ?? [];
  // Always combine identical SKUs on the receipt. Cart "combine identical products"
  // only controls the till screen — when off, separate markup lines still print as
  // one row (qty and amounts summed, not re-priced).
  const items = combineIdenticalSaleItemsForPrint(rawItems);
  const isPosSale = isPosChannelSale(sale);
  const cashSalesNo = formatCashSalesNumber(sale);
  const orderNo = formatOrderNumber(sale);
  const saleNumberMeta = isPosSale
    ? `<div class="meta-full"><span class="meta-label">Cash Sales #:</span> ${escapeHtml(cashSalesNo)}</div>`
    : `<div class="meta-full"><span class="meta-label">Order #:</span> ${escapeHtml(orderNo)}</div>`;
  const customerName = customer?.customer_name ?? saleCustomerLabel(sale);
  const customerKraPin =
    resolveBuyerKraPinForReceipt({ sale, customer, kraData }) ?? "";
  const customerPhone =
    [
      customer?.phone_number,
      customer?.additional_phone,
      sale.customer_phone,
      sale.customer_mobile,
      sale.customer?.phone_number,
      sale.customer?.additional_phone,
    ]
      .map((v) => (v == null ? "" : String(v).trim()))
      .find((v) => v !== "") ?? "";
  const showCustomerPhone =
    customerPhoneEnabled == null
      ? Boolean(
          salesSettings?.enable_checkout_customer_phone ??
            moduleSettings?.sales?.enable_checkout_customer_phone,
        )
      : Boolean(customerPhoneEnabled);
  const printProductCode =
    showProductCodeOnReceipt == null
      ? Boolean(
            salesSettings?.show_product_code_on_receipt ??
              moduleSettings?.sales?.show_product_code_on_receipt,
        )
      : Boolean(showProductCodeOnReceipt);
  const rawDate = resolveSaleReceiptTimestamp(sale);
  const dateTime = formatThermalReceiptDateTime(rawDate);

  const orgName =
    String(organizationName ?? "").trim() ||
    String(seller?.name ?? "").trim() ||
    DEFAULT_PRINT_ORG_NAME;
  const { branchName, storeAddress, storePhones } = resolveSaleDocumentStoreContact({
    showBranchOnReceipt,
    branch,
    seller,
    organization,
    documentType: "receipt",
    salesSettings,
    moduleSettings,
  });
  const tillNo = sale.pos_terminal_id ?? sale.branch_id ?? branch?.id ?? "1";
  const servedByName = saleCashierUsername(sale, preparedBy, user);

  const discountTotals = saleDocumentDiscountTotals({
    items,
    sale,
    orderDiscountEnabled,
  });
  const showDiscountColumn =
    shouldShowPrintDiscountColumn({
      moduleSettings,
      allowDiscounts: productDiscountsEnabled || orderDiscountEnabled,
    }) && discountTotals.lineDiscountTotal > 0.0001;

  const orderTotal = Number(sale.order_total ?? 0);
  const documentTitle = saleReceiptDocumentTitle(sale, orderTotal);
  const showInvoiceReceiptTitle = Boolean(
    salesSettings?.show_invoice_receipt_title ??
      moduleSettings?.sales?.show_invoice_receipt_title ??
      moduleSettings?.show_invoice_receipt_title,
  );
  const vatAmount = Number(sale.total_vat ?? 0);
  const showVatDetails =
    (salesSettings?.show_invoice_vat_details ??
      moduleSettings?.sales?.show_invoice_vat_details ??
      moduleSettings?.show_invoice_vat_details) !== false;
  const receiptTenders = resolveSaleReceiptTenders(sale, orderTotal);

  const itemRows = buildSaleDocumentLineRows(items, {
    uomById,
    showDiscountColumn,
    layout: "thermal",
    legacyPrint: isLegacySale(sale),
    showFullPackageUomOnDocuments: salesSettings?.show_full_package_uom_on_documents === true,
    showProductCode: printProductCode,
    cashRound: applyCashRound,
  });
  const tableHead = buildSaleDocumentTableHead({
    showDiscountColumn,
    layout: "thermal",
  });

  // Prefer amount_paid so unpaid/partial receipts never treat stale cash columns as paid.
  // When the customer overpaid (change), tenderPaid may exceed amount_paid — use the higher
  // so Change Given and method rows stay aligned (e.g. M-Pesa 5000 on a 4950 bill).
  const totalPaid = Math.max(receiptTenders.amountPaid, receiptTenders.tenderPaid);
  // _cash_tendered is a frontend-only annotation set at checkout time (the amount the customer
  // physically handed over, which may exceed the order total for cash payments). It is never
  // stored on the server. Previous-order edit return/top-up use payment_adjustments — return
  // change is exact; top-up must not appear as "Change Given".
  const changeGiven = resolveSaleReceiptChangeGiven(sale, { totalPaid, orderTotal });
  // Previous-order edit: Cash/M-Pesa already include prior + top-up. Never print a
  // separate Top-up row on top of a fully settled tender total (looks like double pay).
  const topupAmount = resolveSaleReceiptTopupAmount(sale, { totalPaid, orderTotal });
  const totalDiscount = discountTotals.lineDiscountTotal + discountTotals.orderDiscount;
  const showDiscountTotal =
    (showDiscountColumn || orderDiscountEnabled) && totalDiscount > 0.0001;

  const receiptBranding = brandingWithDocumentLogo(
    branding,
    generalSettings ?? salesSettings,
    "receipt",
  );
  const receiptTitleFontSize = normalizeOrgPrintFontSizePx(
    salesSettings?.receipt_title_font_size,
  );
  const requestedTitleAlignment = String(
    salesSettings?.receipt_title_alignment ??
      moduleSettings?.sales?.receipt_title_alignment ??
      moduleSettings?.receipt_title_alignment ??
      "center",
  )
    .trim()
    .toLowerCase();
  const receiptTitleAlignment = ["left", "center", "right"].includes(
    requestedTitleAlignment,
  )
    ? requestedTitleAlignment
    : "center";
  const logoPosition = receiptBranding?.logoLayout?.position;
  const hasHorizontalLogo =
    (logoPosition === "left" || logoPosition === "right") &&
    receiptBranding?.logoLayout?.show !== false &&
    Boolean(receiptBranding?.logoUrl) &&
    (receiptBranding?.display === "logo" || receiptBranding?.display === "logo_and_name");
  const companyDetailsHtml = [
    seller?.additional_info
      ? `<div class="company-meta receipt-company-detail">${escapeHtml(seller.additional_info)}</div>`
      : "",
    branchName
      ? `<div class="company-meta receipt-company-detail">${escapeHtml(branchName)}</div>`
      : "",
    storeAddress
      ? `<div class="company-meta receipt-company-detail">Address: ${escapeHtml(storeAddress)}</div>`
      : "",
    seller?.email
      ? `<div class="company-meta receipt-company-detail">Email: ${escapeHtml(seller.email)}</div>`
      : "",
    storePhones
      ? `<div class="company-meta receipt-company-detail">TEL: ${escapeHtml(storePhones)}</div>`
      : "",
    seller?.tax_pin
      ? `<div class="company-meta receipt-company-detail">PIN: ${escapeHtml(seller.tax_pin)}</div>`
      : "",
  ]
    .filter(Boolean)
    .join("");
  const orgHeader = buildSaleDocumentOrgHeaderHtml(receiptBranding, {
    layout: "thermal",
    fallbackName: orgName,
  });

  const thermalLogoDims =
    DOCUMENT_LOGO_THERMAL_SIZE_PX[receiptBranding?.logoLayout?.size ?? "small"] ??
    DOCUMENT_LOGO_THERMAL_SIZE_PX.small;

  // Fiscal thermal receipts: QR below Designed & Developed. Fall back to CU text if QR image failed.
  // After the QR, show the buyer's KRA PIN (or CU invoice when PIN is missing).
  const kraQrHtml = kraData
    ? buildKraThermalQrHtml(kraData, kraQrDataUrl, { buyerPin: customerKraPin }) ||
      buildKraFiscalBlockHtml(kraData, {
        layout: "thermal",
        qrDataUrl: kraQrDataUrl,
        title: "KRA eTIMS",
        buyerPin: customerKraPin,
      })
    : "";

  const showReceiptPaymentSection = salesSettings?.show_receipt_payment_section !== false;
  const paymentInstructionsHtml =
    showReceiptPaymentSection && showPaymentInstructions && paymentInstructions
      ? buildReceiptPaymentDetailsHtml(paymentInstructions, { layout: "thermal" })
      : "";

  const showAllPaymentMethods =
    (salesSettings?.receipt_print_show_all_payment_methods ??
      salesSettings?.receipt_show_all_payment_methods) !== false;
  const usedPaymentRows = buildUsedPaymentRows(sale, orderTotal, {
    showAllMethods: showAllPaymentMethods,
    paymentMethods,
  });
  const paymentDetailsHtml = showReceiptPaymentSection
    ? [
        ...usedPaymentRows.map((entry) => paymentDetailRow(entry.label, entry.value)),
        ...(topupAmount > 0.0001 ? [paymentDetailRow("Top-up amount", topupAmount)] : []),
        ...(changeGiven > 0.0001 ? [paymentDetailRow("Change Given", changeGiven)] : []),
      ].join("")
    : "";

  const totalsHtml = [
    ...(showDiscountTotal ? [totalsLineRow("Discount", formatThermalPrintAmount(totalDiscount))] : []),
    totalsLineRow("Total", formatThermalPrintAmount(orderTotal), { grand: true }),
  ].join("");

  const footerHtml = buildReceiptFooterHtml(documentFooterText, orgName, {
    username: servedByName,
  }, salesSettings);

  const vatHtml = (() => {
    if (!showVatDetails) return "";
    const groups = buildThermalVatChargeGroups(items, { totalVat: vatAmount });
    const rows = [
      `<tr><td class="amount-label">VAT RATE</td><td class="amount-label vat-charged-label">VAT AMT</td></tr>`,
      ...groups.map(
        (group) =>
          `<tr><td>${escapeHtml(group.label)}</td><td class="amount-value">${escapeHtml(formatThermalPrintAmount(group.amount))}</td></tr>`,
      ),
    ].join("");
    return `<div class="divider"></div>${wrapVatSummaryTable(rows)}<p class="vat-note">Prices inclusive of VAT where applicable</p>`;
  })();

  const tableColgroup = showDiscountColumn
    ? `<colgroup><col class="col-desc" /><col class="col-qty" /><col class="col-price" /><col class="col-disc" /><col class="col-amount" /></colgroup>`
    : `<colgroup><col class="col-desc" /><col class="col-qty" /><col class="col-price" /><col class="col-amount" /></colgroup>`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <title>${escapeHtml(`${showInvoiceReceiptTitle ? `${documentTitle} ` : ""}${cashSalesNo}`)}</title>
  <style>
    ${buildThermalReceiptCss({
      printPx,
      font,
      generalSettings,
      thermalLogoDims,
      templateCss: orgDocumentTemplateCss(salesSettings?.receipt_document_template, { layout: "thermal" }),
    })}
    .receipt-document-title { width: 100%; max-width: 100%; text-align: ${receiptTitleAlignment}; font-size: ${receiptTitleFontSize}px; font-weight: var(--print-w-header, 700); letter-spacing: .04em; margin: 0 0 6px; }
    .table .product-code { display: block; font-size: 0.9em; line-height: 1.15; font-weight: 400; word-break: break-all; overflow-wrap: anywhere; }
  </style>
</head>
<body class="centrix-print-thermal">
  <div class="receipt">
    ${showInvoiceReceiptTitle ? `<div class="receipt-document-title">${escapeHtml(documentTitle)}</div>` : ""}
    ${orgHeader}
    ${hasHorizontalLogo ? companyDetailsHtml : ""}
    ${!hasHorizontalLogo && seller?.additional_info ? `<div class="company-meta">${escapeHtml(seller.additional_info)}</div>` : ""}
    ${!hasHorizontalLogo && branchName ? `<div class="company-meta">${escapeHtml(branchName)}</div>` : ""}
    ${!hasHorizontalLogo && storeAddress ? `<div class="company-meta">Address: ${escapeHtml(storeAddress)}</div>` : ""}
    ${!hasHorizontalLogo && seller?.email ? `<div class="company-meta">Email: ${escapeHtml(seller.email)}</div>` : ""}
    ${!hasHorizontalLogo && storePhones ? `<div class="company-meta">TEL: ${escapeHtml(storePhones)}</div>` : ""}
    ${!hasHorizontalLogo && seller?.tax_pin ? `<div class="company-meta">PIN: ${escapeHtml(seller.tax_pin)}</div>` : ""}
    <div class="meta-grid">
      <div class="meta-full"><span class="meta-label">Till No:</span> ${escapeHtml(String(tillNo))}</div>
      ${saleNumberMeta}
      ${customerNameEnabled && customerName ? `<div class="meta-full"><span class="meta-label">Customer Name:</span> ${escapeHtml(String(customerName).toUpperCase())}</div>` : ""}
      ${customerKraPin ? `<div class="meta-full"><span class="meta-label">Customer PIN:</span> ${escapeHtml(customerKraPin)}</div>` : ""}
      ${showCustomerPhone && customerPhone ? `<div class="meta-full"><span class="meta-label">Phone:</span> ${escapeHtml(customerPhone)}</div>` : ""}
      <div class="meta-full"><span class="meta-label">Date:</span> ${escapeHtml(dateTime)}</div>
    </div>
    <div class="divider"></div>
    <table class="table${showDiscountColumn ? " has-disc" : ""}">
      ${tableColgroup}
      <thead>${tableHead}</thead>
      <tbody>${itemRows}</tbody>
    </table>
    <div class="divider"></div>
    <div class="totals">${wrapSummaryTable(totalsHtml)}</div>
    ${paymentDetailsHtml ? `<div class="divider"></div><div class="payments">${wrapSummaryTable(paymentDetailsHtml)}</div>` : ""}
    ${vatHtml}
    ${paymentInstructionsHtml ? paymentInstructionsHtml : ""}
    <div class="divider"></div>
    ${footerHtml}
    ${kraQrHtml}
    ${kraQrHtml ? `<div class="receipt-tearoff" aria-hidden="true"></div>` : ""}
  </div>
</body>
</html>`;

  return html;
}

export async function printSaleReceipt(sale, options = {}) {
  const html = buildSaleReceiptHtml(sale, options);
  if (!html) return { mode: "browser", ok: false };

  const copies = Math.max(1, Number(options.copies ?? 1) || 1);
  const documentId = sale?.id ?? sale?.sale_id ?? null;

  const result = await dispatchPrintJob({
    html,
    copies,
    jobType: "receipt",
    documentId,
    printWindow: options.printWindow ?? null,
    windowFeatures: "width=420,height=720",
  });

  return printSecondCopyIfConfigured(html, { documentId, primaryResult: result });
}
