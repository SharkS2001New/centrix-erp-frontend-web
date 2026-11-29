import { escapeHtml } from "@/lib/sale-document-print-shared";
import {
  buildStyledFooterLinesHtml,
  escapeFooterLineHtml,
  isExplicitlyEmptyFooterLines,
  normalizeFooterLine,
  parseFooterLines,
  serializeFooterLines,
} from "@/lib/footer-line-format";

export const SALES_FOOTER_PLACEHOLDER_HINT =
  "{username}, {cashier}, {organization}, {days} (A4 invoice validity)";

export const DEFAULT_RECEIPT_BODY_FOOTER_LINES = [
  "You were served by: {username}",
  "Thankyou For Shopping With Us",
  "Please Confirm Your Goods",
  "(Goods once sold are not refundable)",
];

export const DEFAULT_INVOICE_BODY_FOOTER_LINES = [
  "You were served by: {username}",
  "Please Confirm Your Goods",
  "(Goods once sold are not refundable)",
  "Received By: _________________________",
  "Signature: _________________________",
];

export function defaultReceiptFooterLinesForEditor() {
  return DEFAULT_RECEIPT_BODY_FOOTER_LINES.map((text) => ({
    text,
    align: "center",
    bold: false,
    italic: false,
    size: "md",
    dividerAfter: false,
  }));
}

export function defaultInvoiceFooterLinesForEditor() {
  return DEFAULT_INVOICE_BODY_FOOTER_LINES.map((text) => ({
    text,
    align: "left",
    bold: false,
    italic: false,
    size: "md",
    dividerAfter: false,
  }));
}

/** True when stored receipt footer is empty or still on a legacy minimal template. */
export function isLegacyUnconfiguredReceiptFooter(lines) {
  const texts = (Array.isArray(lines) ? lines : [])
    .map((line) => normalizeFooterLine(line).text.trim().toLowerCase())
    .filter(Boolean);
  if (!texts.length) return true;
  if (texts.length === 1 && texts[0] === "you were served by: {username}") return true;
  const oldThreeLine = [
    "you were served by: {username}",
    "thank you for your business!",
    "goods once sold are not returnable.",
  ];
  if (texts.length === oldThreeLine.length && texts.every((text, index) => text === oldThreeLine[index])) {
    return true;
  }
  return false;
}

export function applySalesFooterPlaceholders(
  line,
  { username = "—", organizationName = "", validDays = 7 } = {},
) {
  const org = String(organizationName ?? "").trim();
  const servedBy =
    typeof username === "string"
      ? username.trim() || "—"
      : username && typeof username === "object"
        ? String(username.username ?? username.login ?? username.user_name ?? "—").trim() || "—"
        : "—";
  return String(line ?? "")
    .replace(/\{username\}/gi, servedBy)
    .replace(/\{user\}/gi, servedBy)
    .replace(/\{cashier\}/gi, servedBy)
    .replace(/\{\{organization\}\}/gi, org || "{{organization}}")
    .replace(/\{organization\}/gi, org || "the company")
    .replace(/\{org\}/gi, org || "the company")
    .replace(/\{days\}/gi, String(validDays ?? 7));
}

/**
 * Merge general print footer settings with legacy sales invoice footer lines.
 */
export function salesDocumentFooterSettings(
  generalSettings = {},
  salesSettings = {},
  documentType = "receipt",
) {
  const key = documentType === "invoice" ? "print_footer_a4_invoice" : "print_footer_receipt";
  const primary = String(generalSettings?.[key] ?? "").trim();
  if (primary) {
    return { [key]: primary };
  }

  if (documentType === "invoice") {
    const legacy = String(salesSettings?.invoice_print_footer_lines ?? "").trim();
    if (legacy) {
      return { print_footer_a4_invoice: legacy };
    }
  }

  return {};
}

export function resolveSalesDocumentBodyFooterLines(
  footerSettings = {},
  documentType = "receipt",
  context = {},
) {
  const key = documentType === "invoice" ? "print_footer_a4_invoice" : "print_footer_receipt";
  const raw = footerSettings?.[key];
  const explicitlyEmpty = isExplicitlyEmptyFooterLines(raw);
  let parsed = parseFooterLines(raw);
  const defaults =
    documentType === "invoice"
      ? defaultInvoiceFooterLinesForEditor()
      : defaultReceiptFooterLinesForEditor();

  if (!explicitlyEmpty && documentType === "receipt" && isLegacyUnconfiguredReceiptFooter(parsed)) {
    parsed = defaultReceiptFooterLinesForEditor();
  } else if (!explicitlyEmpty && !parsed.length) {
    parsed = defaults;
  }
  if (documentType === "receipt") {
    parsed = parsed.filter((line) => !isPoweredByFooterLine(line.text));
  }

  return parsed.map((line) => ({
    ...line,
    text: applySalesFooterPlaceholders(line.text, context),
  }));
}

function formatBodyFooterLineHtml(line, layout) {
  const styled = normalizeFooterLine(line);
  const text = styled.text;
  if (!text.trim()) return "";

  if (layout === "thermal") {
    return buildStyledFooterLinesHtml([styled], { layout });
  }

  const hasExplicitStyle =
    styled.align !== "left" ||
    styled.bold ||
    styled.italic ||
    styled.size !== "md" ||
    styled.dividerAfter;
  if (hasExplicitStyle) {
    return buildStyledFooterLinesHtml([styled], { layout });
  }

  const lower = text.toLowerCase();
  if (lower.startsWith("you were served")) {
    return `<div class="served-by">${escapeFooterLineHtml(text)}</div>`;
  }

  const sigMatch = text.match(/^([^:]+):\s*(.*)$/s);
  if (sigMatch && /received by|signature|checked by|authorised by|authorized by/i.test(sigMatch[1])) {
    const label = sigMatch[1].trim();
    const value = sigMatch[2].trim() || "\u00a0";
    return `<p class="sig-row"><span class="sig-label">${escapeHtml(label)}:</span><span class="sig-line">${escapeFooterLineHtml(value)}</span></p>`;
  }

  if (/confirm your goods|not refundable|not returnable/i.test(lower)) {
    const goodsSub = /^\(/.test(text.trim());
    return `<p class="goods-note${goodsSub ? " goods-note-sub" : ""} center">${escapeFooterLineHtml(text)}</p>`;
  }

  return `<p class="body-footer-line">${escapeFooterLineHtml(text)}</p>`;
}

export function buildSalesDocumentBodyFooterHtml(lines, { layout = "a4" } = {}) {
  const list = Array.isArray(lines)
    ? lines.filter((line) => normalizeFooterLine(line).text.trim())
    : [];
  if (!list.length) return "";

  if (layout === "thermal") {
    return list.map((line) => formatBodyFooterLineHtml(line, layout)).join("");
  }

  const parts = [];
  let signatureRows = [];

  function flushSignatures() {
    if (!signatureRows.length) return;
    parts.push(`<div class="receive-signatures">${signatureRows.join("")}</div>`);
    signatureRows = [];
  }

  for (const line of list) {
    const html = formatBodyFooterLineHtml(line, layout);
    if (html.includes('class="sig-row"')) {
      signatureRows.push(html);
    } else {
      flushSignatures();
      parts.push(html);
    }
  }
  flushSignatures();

  return parts.join("");
}

function isPoweredByFooterLine(line) {
  const s = String(line ?? "").trim();
  return /^Powered\s+By\s*:/i.test(s) || /^Designed\s+&\s+Developed\s+By\b/i.test(s);
}

function stripPoweredByFooterLines(lines) {
  const normalized = Array.isArray(lines) ? lines : [];
  return normalized.filter((line) => !isPoweredByFooterLine(line));
}

export function receiptBodyFooterForAdmin(text) {
  const lines = parseFooterLines(text, { includeEmpty: true }).filter(
    (line) => !isPoweredByFooterLine(line.text),
  );
  return serializeFooterLines(lines, { forEditor: true });
}

export function defaultReceiptBodyFooterForAdmin() {
  return serializeFooterLines(defaultReceiptFooterLinesForEditor(), { forEditor: true });
}

export function defaultInvoiceBodyFooterForAdmin() {
  return serializeFooterLines(defaultInvoiceFooterLinesForEditor(), { forEditor: true });
}
