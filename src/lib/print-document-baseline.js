import {
  DOCUMENT_PRINT_EDGE_BODY_BOTTOM,
  DOCUMENT_PRINT_EDGE_BODY_SIDES,
  DOCUMENT_PRINT_EDGE_BODY_TOP,
} from "@/lib/document-print-edge-footer";
import { THERMAL_PAPER_WIDTH_MM } from "@/lib/thermal-receipt-layout";
import { injectThermalPageSize } from "@/lib/thermal-print-page";

/** Injected last into every print document — suppresses browser URL/date headers & footers. */
export const PRINT_DOCUMENT_BASELINE_HTML = `
<style id="centrix-print-baseline">
  /*
   * Zero @page margins on every page: Chrome/Edge/Firefox omit the print dialog
   * "Headers and footers" (URL, title, date, page numbers). Document spacing uses
   * body padding instead — never non-zero @page margins (those re-enable browser chrome).
   *
   * Do NOT set size on the default @page — that overrode document landscape rules
   * (e.g. payroll sheet / wide reports). Page size comes from the document itself.
   * Prefer explicit mm sizes (210mm 297mm / 297mm 210mm) over the landscape
   * keyword — some engines rotate content when both are applied.
   */
  @page {
    margin: 0 !important;
  }
  @page centrix-edge {
    size: 210mm 297mm; /* A4 portrait */
    margin: 0 !important;
  }
  @page centrix-thermal {
    size: ${THERMAL_PAPER_WIDTH_MM}mm 297mm;
    margin: 0 !important;
  }
  @media print {
    html, body {
      margin: 0 !important;
      height: auto !important;
      min-height: 0 !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body.has-doc-print-edge-footer {
      page: centrix-edge;
      padding: ${DOCUMENT_PRINT_EDGE_BODY_TOP} ${DOCUMENT_PRINT_EDGE_BODY_SIDES} ${DOCUMENT_PRINT_EDGE_BODY_BOTTOM} ${DOCUMENT_PRINT_EDGE_BODY_SIDES} !important;
      box-sizing: border-box;
    }
    body.centrix-print-thermal {
      page: centrix-thermal;
      width: ${THERMAL_PAPER_WIDTH_MM}mm !important;
      max-width: ${THERMAL_PAPER_WIDTH_MM}mm !important;
      margin: 0 auto !important;
      padding: 0 !important;
      box-sizing: border-box !important;
    }
    .doc-print-edge-footer {
      position: fixed !important;
      left: 0 !important;
      right: 0 !important;
      bottom: 0 !important;
      margin: 0 !important;
      padding: 2px ${DOCUMENT_PRINT_EDGE_BODY_SIDES} 1mm !important;
      border-top: 1px dotted #000;
      background: #fff !important;
      z-index: 9999 !important;
    }
  }
</style>`;

/** Append baseline print CSS so it overrides per-document @page rules. */
export function injectPrintDocumentBaseline(htmlContent) {
  const html = String(htmlContent ?? "");
  if (!html || html.includes("centrix-print-baseline")) return html;

  if (html.includes("</head>")) {
    return html.replace("</head>", `${PRINT_DOCUMENT_BASELINE_HTML}</head>`);
  }
  if (/<html[\s>]/i.test(html)) {
    return html.replace(/<html([^>]*)>/i, `<html$1><head>${PRINT_DOCUMENT_BASELINE_HTML}</head>`);
  }
  return `${PRINT_DOCUMENT_BASELINE_HTML}${html}`;
}

/**
 * Extra zero-top rules for 80mm thermal receipts.
 * wkhtmltopdf (Centrix Print Agent) and some Windows PDF drivers keep a default
 * body margin unless these are forced after all other styles.
 */
export const THERMAL_FLUSH_TOP_HTML = `
<style id="centrix-thermal-flush">
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
  }
  body.centrix-print-thermal {
    padding-top: 0 !important;
    padding-bottom: 0 !important;
  }
  body.centrix-print-thermal > .receipt {
    margin: 0 !important;
    padding: 0 !important;
  }
  body.centrix-print-thermal > .receipt > :first-child {
    margin-top: 0 !important;
    padding-top: 0 !important;
  }
  @media print {
    html, body {
      margin: 0 !important;
      padding: 0 !important;
    }
    body.centrix-print-thermal {
      padding-top: 0 !important;
      padding-bottom: 0 !important;
    }
  }
</style>`;

/** Baseline + thermal flush rules — use for receipts on browser and Print Agent. */
export function prepareThermalPrintHtml(htmlContent) {
  const html = injectPrintDocumentBaseline(htmlContent);
  if (!html) return html;
  let next = html;
  if (!next.includes("centrix-thermal-flush")) {
    if (next.includes("</head>")) {
      next = next.replace("</head>", `${THERMAL_FLUSH_TOP_HTML}</head>`);
    } else {
      next = `${THERMAL_FLUSH_TOP_HTML}${next}`;
    }
  }
  return injectThermalPageSize(next);
}
