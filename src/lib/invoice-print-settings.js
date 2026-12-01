import {
  DEFAULT_POS_RECEIPT_PAYMENT_LINES,
  receiptPaymentDetailsFromApi,
  receiptPaymentDetailsToPayload,
} from "@/lib/receipt-payment-details";

export const DEFAULT_INVOICE_DELIVERY_TERMS = [
  "Order valid for the period shown above.",
  "No goods shall be received without an invoice or delivery note.",
  "Please quote invoice number on all delivery notes.",
  "Kindly attach a copy of this invoice to delivery notes.",
  "No oversupply will be accepted.",
  "Ensure KRA PIN is captured on all supplier invoices.",
  "Goods must comply with applicable KEBS standards.",
  "VAT amount will not be paid on invoices without ETR receipt.",
  "Payment terms as agreed with the customer.",
];

export const DEFAULT_INVOICE_FOOTER_LINES = [
  "No Oversupply will be accepted.",
  "This invoice is not valid unless sent directly or signed by an authorised signatory of {organization}.",
  "Order only valid for {days} days from above date.",
  "We will only receive products with K.E.B.S mark / certificate",
  "Take note: VAT amount will not be paid on invoices without ETR receipt",
];

export const INVOICE_PRINT_DEFAULTS = {
  invoice_document_template: "default",
  show_invoice_extra_header_details: true,
  show_invoice_vat_details: true,
  invoice_print_delivery_terms: DEFAULT_INVOICE_DELIVERY_TERMS.join("\n"),
  invoice_print_footer_lines: DEFAULT_INVOICE_FOOTER_LINES.join("\n"),
  /** Dedicated bank / paybill block for A4 tax invoices — not shared with thermal or proforma. */
  invoice_payment_details: {
    title: "Payment details",
    lines: [],
    note: "",
  },
};

export function linesFromMultilineText(text) {
  return String(text ?? "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function resolveInvoiceDeliveryTerms(salesSettings = {}) {
  const configured = linesFromMultilineText(salesSettings.invoice_print_delivery_terms);
  return configured.length ? configured : DEFAULT_INVOICE_DELIVERY_TERMS;
}

export function resolveInvoiceFooterLines(salesSettings = {}, { organizationName = "", validDays = 7 } = {}) {
  const configured = linesFromMultilineText(salesSettings.invoice_print_footer_lines);
  const lines = configured.length ? configured : DEFAULT_INVOICE_FOOTER_LINES;
  return lines.map((line) =>
    String(line)
      .replace(/\{organization\}/gi, organizationName || "the company")
      .replace(/\{days\}/gi, String(validDays ?? 7)),
  );
}

export function invoicePrintFormFromApi(sales = {}) {
  const merged = { ...INVOICE_PRINT_DEFAULTS, ...sales };
  // Migrate: orgs without a dedicated invoice block still see POS details until they save separately.
  const hasOwnInvoicePayment = Object.prototype.hasOwnProperty.call(
    sales,
    "invoice_payment_details",
  );
  const invoicePaymentSource = hasOwnInvoicePayment
    ? sales.invoice_payment_details
    : (sales.pos_receipt_payment_details ?? {
        title: "Payment details",
        lines: DEFAULT_POS_RECEIPT_PAYMENT_LINES.map((line) => ({ ...line })),
        note: "",
      });
  return {
    invoice_document_template: String(
      merged.invoice_document_template ?? INVOICE_PRINT_DEFAULTS.invoice_document_template,
    ),
    show_invoice_extra_header_details: merged.show_invoice_extra_header_details !== false,
    show_invoice_vat_details: merged.show_invoice_vat_details !== false,
    invoice_print_delivery_terms: String(
      merged.invoice_print_delivery_terms ?? INVOICE_PRINT_DEFAULTS.invoice_print_delivery_terms,
    ),
    invoice_print_footer_lines: String(
      merged.invoice_print_footer_lines ?? INVOICE_PRINT_DEFAULTS.invoice_print_footer_lines,
    ),
    invoice_payment_details: receiptPaymentDetailsFromApi(invoicePaymentSource),
  };
}

export function invoicePrintPayloadFromForm(form) {
  return {
    invoice_document_template: String(form.invoice_document_template ?? "default"),
    show_invoice_extra_header_details: form.show_invoice_extra_header_details !== false,
    show_invoice_vat_details: form.show_invoice_vat_details !== false,
    invoice_print_delivery_terms: String(form.invoice_print_delivery_terms ?? ""),
    invoice_print_footer_lines: String(form.invoice_print_footer_lines ?? ""),
    invoice_payment_details: receiptPaymentDetailsToPayload(
      form.invoice_payment_details ?? {
        title: "Payment details",
        lines: [],
        note: "",
      },
    ),
  };
}
