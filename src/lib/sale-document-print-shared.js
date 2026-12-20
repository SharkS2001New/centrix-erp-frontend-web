import {
  groupMixtureSaleLinesForDisplay,
  saleLineMixtureBadgeHtml,
  resolveSaleLinePrintColumns,
  saleLinePrintQtyPackage,
  saleLineProductLabel,
  saleLineQtyLabel,
  saleLineUom,
  isServiceSaleLine,
} from "@/lib/sale-line-items";
import { buildReportOrgHeaderHtml, resolveReportBranding } from "@/lib/reports/report-branding";
import { brandingWithDocumentLogo } from "@/lib/document-logo-settings";
import { resolveDocumentPrintPhonesLine } from "@/lib/document-print-phones";

/** Mirrors orgSalesDiscountFeaturesActive in sales-settings (inline to keep print path self-contained). */
function discountFeaturesEnabledForPrint(moduleSettings) {
  const sales = moduleSettings?.sales ?? moduleSettings ?? {};
  const s = sales && typeof sales === "object" ? sales : {};
  return Boolean(
    s.allow_discounts ||
      s.effective_allow_discounts ||
      s.allow_edit_line_discount ||
      s.allow_pos_edit_line_discount ||
      s.discount_approval_enabled ||
      s.discount_approval_enabled_mobile ||
      s.discount_approval_enabled_backoffice ||
      s.enable_order_discount ||
      s.effective_enable_order_discount,
  );
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Coerce print field values — nested objects must never become "[object Object]". */
export function stringifyPrintField(value) {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object") {
    for (const key of ["full_name", "name", "username", "label", "value", "text", "title"]) {
      if (value[key] != null && value[key] !== value) {
        const nested = stringifyPrintField(value[key]);
        if (nested) return nested;
      }
    }
    return "";
  }
  return String(value).trim();
}

export function formatPrintAmount(value, { decimals = 2 } = {}) {
  if (value == null || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  const normalized = decimals === 0 ? Math.round(num) : num;
  return normalized.toLocaleString("en-KE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Thermal receipt — whole shillings without .00 (matches classic roll printers). */
export function formatThermalPrintAmount(value) {
  return formatPrintAmount(value, { decimals: 0 });
}

export function saleReceiptDocumentTitle(sale, total = sale?.order_total) {
  const rawBalance = sale?.balance_due ?? sale?.balanceDue;
  const balanceDue =
    rawBalance == null
      ? null
      : Number.isFinite(Number(rawBalance))
        ? Number(rawBalance)
        : null;
  const orderTotal = Number(total ?? 0);
  const amountPaid =
    sale?.amount_paid == null || sale.amount_paid === ""
      ? null
      : Number(sale.amount_paid);
  const paymentStatus = String(sale?.payment_status ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  const unpaid =
    amountPaid != null && Number.isFinite(amountPaid)
        ? Math.max(0, orderTotal - amountPaid) > 0.009
        : balanceDue != null
          ? balanceDue > 0.009
          : ["unpaid", "partial", "partially_paid", "credit"].includes(paymentStatus);

  return unpaid ? "UNPAID INVOICE RECEIPT" : "INVOICE RECEIPT";
}

/**
 * Thermal unit-price column — keep cents when needed so qty × price can match amount
 * (e.g. 152.50 × 2 = 305; rounding to 153 alone looked wrong).
 */
export function formatThermalPrintUnitPrice(value) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return formatThermalPrintAmount(0);
  if (Math.abs(n - Math.round(n)) < 0.001) {
    return formatThermalPrintAmount(n);
  }
  return formatPrintAmount(n, { decimals: 2 });
}

/** Line Disc column — only when discounts are enabled in sales settings. */
export function shouldShowPrintDiscountColumn({
  allowDiscounts = false,
  moduleSettings = null,
} = {}) {
  if (moduleSettings) {
    return discountFeaturesEnabledForPrint(moduleSettings);
  }
  return Boolean(allowDiscounts);
}

export function resolveSaleDocumentBranding({
  organization = null,
  generalSettings = null,
  organizationNameFallback = "",
  documentVariant = null,
} = {}) {
  const branding = resolveReportBranding({ organization, generalSettings, organizationNameFallback });
  if (!documentVariant) return branding;
  return brandingWithDocumentLogo(branding, generalSettings, documentVariant);
}

/**
 * Store contact lines for thermal receipts and A4 sales invoices / proformas.
 * Phones: thermal always uses company Tel 1/2; invoice/proforma may use dedicated print phones.
 * When branch details are enabled and the branch has a phone, that overrides for sales docs.
 */
export function resolveSaleDocumentStoreContact({
  showBranchOnReceipt,
  branch,
  seller,
  organization = null,
  documentType = "receipt",
  salesSettings = null,
  moduleSettings = null,
} = {}) {
  const org =
    organization ??
    (seller
      ? {
          primary_tel: seller.phone,
          secondary_tel: seller.secondary_phone,
          org_address: seller.address,
        }
      : null);

  const resolvedPhones = resolveDocumentPrintPhonesLine({
    documentType,
    organization: org,
    salesSettings: salesSettings ?? moduleSettings?.sales ?? null,
    moduleSettings,
  });
  const fallbackPhones = [seller?.phone, seller?.secondary_phone].filter(Boolean).join(" / ");
  const storePhones = resolvedPhones || fallbackPhones;

  if (!showBranchOnReceipt) {
    return {
      branchName: null,
      storeAddress: seller?.address ?? "",
      storePhones,
    };
  }

  return {
    branchName: branch?.name ?? null,
    storeAddress: branch?.address ?? seller?.address ?? "",
    storePhones: branch?.phone ? String(branch.phone) : storePhones,
  };
}

function firstNonEmptyString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function personNameFromSaleUserRecord(user) {
  if (!user || typeof user !== "object") return null;
  // Prefer display name for "You were served by"; fall back to login username.
  return firstNonEmptyString(
    user.full_name,
    user.name,
    user.display_name,
    user.username,
    user.login,
    user.user_name,
  );
}

/**
 * Name of the user who created / cashiered the sale for receipt "You were served by".
 * Prefer sale creator fields over the current session user (reprints must not show the reprinting login).
 */
export function resolveSaleOrderCreatorName(sale, preparedBy = null) {
  if (sale) {
    const fromSale = firstNonEmptyString(
      sale.created_by_name,
      sale.cashier_name,
      sale.placed_by_name,
      personNameFromSaleUserRecord(sale.created_by_user),
      personNameFromSaleUserRecord(sale.cashier_user),
      personNameFromSaleUserRecord(sale.cashier),
      personNameFromSaleUserRecord(sale.user),
      sale.created_by_username,
      sale.cashier_username,
      sale.placed_by_username,
      typeof sale.created_by === "string" ? sale.created_by : null,
    );
    if (fromSale) return fromSale;
  }

  if (typeof preparedBy === "string" && preparedBy.trim()) {
    return preparedBy.trim();
  }
  if (preparedBy && typeof preparedBy === "object") {
    return personNameFromSaleUserRecord(preparedBy) ?? "—";
  }

  return "—";
}

export function buildSaleDocumentOrgHeaderHtml(
  branding,
  { layout = "thermal", fallbackName = "", logoLayout = null, detailsHtml = "" } = {},
) {
  if (!branding?.showHeader) return "";

  const header = buildReportOrgHeaderHtml(branding, {
    layout,
    logoLayout: logoLayout ?? branding.logoLayout ?? null,
    detailsHtml,
  });
  if (header?.trim()) {
    if (layout === "thermal") {
      // Font size comes from receipt CSS (.org-name / .company-name) so org print settings apply.
      return `<div class="org-brand" style="text-align:center;margin-bottom:3px;">${header}</div>`;
    }
    return `<div class="org-brand" style="text-align:center;margin-bottom:10px;">${header}</div>`;
  }

  const name = String(branding.organizationName ?? fallbackName ?? "").trim();
  if (!name) return "";

  if (layout === "thermal") {
    return `<div class="org-brand" style="text-align:center;margin-bottom:3px;"><div class="company-name">${escapeHtml(name)}</div></div>`;
  }

  return `<div class="org-brand" style="text-align:center;margin-bottom:10px;"><div class="brand-name">${escapeHtml(name)}</div></div>`;
}

export function buildSaleDocumentTableHead({ showDiscountColumn = false, layout = "thermal" } = {}) {
  if (layout === "thermal") {
    if (showDiscountColumn) {
      return `<tr>
      <th class="desc">ITEMS</th>
      <th class="qty">QTY</th>
      <th class="price">PRICE</th>
      <th class="disc">Disc</th>
      <th class="amount">AMOUNT</th>
    </tr>`;
    }
    return `<tr>
      <th class="desc">ITEMS</th>
      <th class="qty">QTY</th>
      <th class="price">PRICE</th>
      <th class="amount">AMOUNT</th>
    </tr>`;
  }

  if (layout === "a4") {
    return `<tr>
      <th>Items</th>
      <th class="num">Quantity</th>
      <th class="num">Price</th>
      ${showDiscountColumn ? '<th class="num">Discount</th>' : ""}
      <th class="num">Amount</th>
    </tr>`;
  }

  return `<tr>
    <th>Description</th>
    <th class="num">QTY</th>
    <th class="num">Unit price</th>
    ${showDiscountColumn ? '<th class="num">Disc</th>' : ""}
    <th class="num">Amount</th>
  </tr>`;
}

export function buildSaleDocumentLineRows(
  items,
  {
    uomById = null,
    showDiscountColumn = false,
    layout = "thermal",
    legacyPrint = false,
    showFullPackageUomOnDocuments = false,
    showProductCode = false,
    cashRound = false,
  } = {},
) {
  const rows = groupMixtureSaleLinesForDisplay(items);
  const colspan =
    layout === "thermal" ? (showDiscountColumn ? 5 : 4) : showDiscountColumn ? 5 : 4;

  if (!rows.length) {
    return `<tr><td colspan="${colspan}" class="muted center">No line items</td></tr>`;
  }

  return rows
    .map((line) => {
      const productLabel = saleLineProductLabel(line);
      const mixtureLabel = String(line?.mixture_group_label ?? "").trim();
      const description = line?._mixture_summary
        ? `${saleLineMixtureBadgeHtml()}${escapeHtml(productLabel)}`
        : mixtureLabel
        ? `<span class="mixture-label">${escapeHtml(mixtureLabel)}</span><br>${escapeHtml(productLabel)}`
        : escapeHtml(productLabel);
      const serialUnit = line?.serial_unit ?? line?.serialUnit ?? null;
      const imei = String(serialUnit?.imei ?? line?.imei ?? "").trim();
      const imei2 = String(serialUnit?.imei_2 ?? serialUnit?.imei2 ?? line?.imei_2 ?? "").trim();
      const serialHtml = !line?._mixture_summary && (imei || imei2)
        ? `<br><small class="serial-imei">${imei ? `IMEI: ${escapeHtml(imei)}` : ""}${imei && imei2 ? " · " : ""}${imei2 ? `IMEI 2: ${escapeHtml(imei2)}` : ""}</small>`
        : "";
      const productCode = String(line?.product_code ?? line?.product?.product_code ?? "").trim();
      const productCodeHtml =
        showProductCode && productCode && productCode !== String(productLabel).trim()
          ? `<span class="product-code">${escapeHtml(productCode)}</span>`
          : "";
      const uom = legacyPrint ? null : saleLineUom(line, uomById);
      const linePrintOptions = { legacyPrint, showFullPackageUomOnDocuments };
      const isService = isServiceSaleLine(line);

      if (layout === "thermal") {
        const { unitPrice, discount, amount } = resolveSaleLinePrintColumns(line, {
          uom,
          legacyPrint,
          cashRound,
        });
        const { quantity, package: packageLabel } = saleLinePrintQtyPackage(
          line,
          uomById,
          linePrintOptions,
        );
        let qtyCell = "";
        if (!isService) {
          qtyCell = line?._mixture_summary
          ? line._mixture_amount_sale
            ? "Amount"
            : "1 mixture"
          : packageLabel
            ? `${escapeHtml(quantity)} ${escapeHtml(packageLabel)}`
            : escapeHtml(quantity);
        }

        if (showDiscountColumn) {
          return `<tr>
          <td class="desc">${description}${serialHtml}${productCodeHtml}</td>
          <td class="qty">${qtyCell}</td>
          <td class="price">${isService ? "" : escapeHtml(formatThermalPrintUnitPrice(unitPrice))}</td>
          <td class="disc">${isService ? "" : escapeHtml(formatThermalPrintAmount(discount))}</td>
          <td class="amount">${isService ? "" : escapeHtml(formatThermalPrintAmount(amount))}</td>
        </tr>`;
        }

        return `<tr>
          <td class="desc">${description}${serialHtml}${productCodeHtml}</td>
          <td class="qty">${qtyCell}</td>
          <td class="price">${isService ? "" : escapeHtml(formatThermalPrintUnitPrice(unitPrice))}</td>
          <td class="amount">${isService ? "" : escapeHtml(formatThermalPrintAmount(amount))}</td>
        </tr>`;
      }

      const qty = isService
        ? ""
        : escapeHtml(
            line?._mixture_summary || legacyPrint || uomById
              ? saleLineQtyLabel(line, uomById, linePrintOptions)
              : formatPrintAmount(line.quantity),
          );
      // Always derive from sold amount (markups included) — never bare catalog selling_price.
      const unitPrice = escapeHtml(
        isService
          ? ""
          : formatPrintAmount(
              resolveSaleLinePrintColumns(line, { uom, legacyPrint, cashRound }).unitPrice,
            ),
      );
      const discount = isService ? "" : escapeHtml(formatPrintAmount(line.discount_given ?? 0));
      const amount = escapeHtml(
        isService
          ? ""
          : formatPrintAmount(
              resolveSaleLinePrintColumns(line, { uom, legacyPrint, cashRound }).amount,
            ),
      );

      if (showDiscountColumn) {
        return `<tr>
          <td>${description}${serialHtml}${productCodeHtml}</td>
          <td class="num">${qty}</td>
          <td class="num">${unitPrice}</td>
          <td class="num">${discount}</td>
          <td class="num">${amount}</td>
        </tr>`;
      }

      return `<tr>
        <td>${description}${serialHtml}${productCodeHtml}</td>
        <td class="num">${qty}</td>
        <td class="num">${unitPrice}</td>
        <td class="num">${amount}</td>
      </tr>`;
    })
    .join("");
}

export function saleDocumentDiscountTotals({
  items = [],
  sale = {},
  orderDiscountEnabled = false,
}) {
  const lineDiscountTotal = items.reduce(
    (sum, line) => sum + Number(line.discount_given ?? 0),
    0,
  );
  const orderDiscount = Number(sale.order_discount ?? 0);
  const subtotalBeforeDiscount = items.reduce(
    (sum, line) => sum + Number(line.amount ?? 0) + Number(line.discount_given ?? 0),
    0,
  );
  const subtotalAfterLineDiscount = items.reduce(
    (sum, line) => sum + Number(line.amount ?? 0),
    0,
  );
  const subtotalAfterAllDiscounts = subtotalAfterLineDiscount - orderDiscount;
  const showLineDiscountRow = lineDiscountTotal > 0.0001;
  const showOrderDiscountRow = orderDiscountEnabled && orderDiscount > 0.0001;
  const showDiscountSection = showLineDiscountRow || showOrderDiscountRow;

  return {
    lineDiscountTotal,
    orderDiscount,
    subtotalBeforeDiscount,
    subtotalAfterLineDiscount,
    subtotalAfterAllDiscounts,
    showLineDiscountRow,
    showOrderDiscountRow,
    showDiscountSection,
  };
}
