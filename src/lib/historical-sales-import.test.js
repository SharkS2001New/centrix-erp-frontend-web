import { describe, expect, it } from "vitest";
import { normalizeHistoricalSalesImportRows } from "@/lib/historical-sales-import";

describe("normalizeHistoricalSalesImportRows", () => {
  it("maps spreadsheet headers and parses itemized invoices", () => {
    const result = normalizeHistoricalSalesImportRows([
      {
        "Invoice Number": "OLD-100",
        "Invoice Date": "2025-03-15",
        "Customer Number": "10001",
        "Invoice Total": "100.00",
        "Amount Paid": "0.00",
        "Balance Due": "100.00",
        "Items JSON": '[{"product_code":"SKU-1","quantity":2,"selling_price":50}]',
      },
    ]);

    expect(result.failures).toEqual([]);
    expect(result.rows).toEqual([
      {
        invoice_number: "OLD-100",
        invoice_date: "2025-03-15",
        customer_num: "10001",
        invoice_total: "100.00",
        amount_paid: "0.00",
        balance_due: "100.00",
        items: [{ product_code: "SKU-1", quantity: 2, selling_price: 50 }],
      },
    ]);
  });

  it("normalizes Excel dates and reports invalid rows", () => {
    const result = normalizeHistoricalSalesImportRows([
      {
        invoice_number: "OLD-101",
        invoice_date: "2025-03-15T00:00:00.000Z",
        customer_num: "10001",
        invoice_total: "100",
        amount_paid: "0",
        balance_due: "100",
        items: "{not-json}",
      },
      {
        invoice_number: "OLD-102",
        invoice_date: "2025-03-15T00:00:00.000Z",
        customer_num: "10001",
        invoice_total: "100",
        balance_due: "100",
      },
    ]);

    expect(result.rows).toEqual([
      {
        invoice_number: "OLD-102",
        invoice_date: "2025-03-15",
        customer_num: "10001",
        invoice_total: "100",
        balance_due: "100",
      },
    ]);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].row).toBe(1);
    expect(result.failures[0].message).toBeTruthy();
  });
});
