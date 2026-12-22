import { describe, expect, it } from "vitest";
import { prepareThermalPrintHtml } from "@/lib/print-document-baseline";
import {
  injectThermalPageSize,
  measureThermalPageHeightMm,
  thermalPageSizeCss,
} from "@/lib/thermal-print-page";
import { buildSaleReceiptHtml } from "@/components/sales/sale-receipt-print";

describe("thermal print page sizing", () => {
  it("injects a content-size script so receipts are not paginated at Letter height", () => {
    const html = prepareThermalPrintHtml(
      "<!DOCTYPE html><html><head></head><body class=\"centrix-print-thermal\"><div class=\"receipt\">x</div></body></html>",
    );
    expect(html).toContain("centrix-thermal-page-size-script");
    expect(html).toContain("centrix-thermal-flush");
    expect(injectThermalPageSize(html)).toBe(html);
  });

  it("writes an explicit 80mm page box Chrome can honor", () => {
    expect(thermalPageSizeCss(136)).toContain("size: 80mm 136mm");
  });

  it("keeps the eTIMS QR on the same receipt block as Designed & Developed", () => {
    const html = buildSaleReceiptHtml(
      {
        id: 149,
        order_total: 1010,
        items: [{ product_name: "COSMO HB 2KG", quantity: 0.5, unit_price: 2020, line_total: 1010 }],
      },
      {
        seller: { name: "MOONLIGHT EXPRESS LTD" },
        branding: { showHeader: false, display: "name", organizationName: "MOONLIGHT EXPRESS LTD" },
        kraData: {
          signatureLink: "https://etims.example/verify/1792912611",
          invoiceNumber: "1792912611",
        },
        kraQrDataUrl: "data:image/png;base64,aaa",
      },
    );
    expect(html).toContain("page-break-before: avoid");
    expect(html).toContain('class="kra-etims-block"');
    expect(html).not.toMatch(/\.receipt \{[^}]*page-break-inside:\s*avoid/);
  });

  it("measures the tallest receipt block", () => {
    const doc = {
      querySelectorAll: () => [
        { getBoundingClientRect: () => ({ height: 480 }), scrollHeight: 480, offsetHeight: 480 },
        { getBoundingClientRect: () => ({ height: 520 }), scrollHeight: 520, offsetHeight: 520 },
      ],
      body: { scrollHeight: 900, offsetHeight: 900, getBoundingClientRect: () => ({ height: 900 }) },
    };
    expect(measureThermalPageHeightMm(doc)).toBe(Math.ceil(520 * (25.4 / 96)) + 4);
  });
});
