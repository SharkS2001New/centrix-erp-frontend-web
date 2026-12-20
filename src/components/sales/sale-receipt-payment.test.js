import { describe, expect, it } from "vitest";
import {
  buildSaleReceiptHtml,
  buildUsedPaymentRows,
  resolveSaleReceiptTenders,
} from "@/components/sales/sale-receipt-print";
import { buildSaleInvoiceHtml } from "@/components/sales/sale-invoice-print";
import { enrichSaleLinesForQtyPrint } from "@/lib/sale-line-items";

const unpaidMobileSale = {
  id: 3917,
  order_num: 3917,
  channel: "mobile",
  order_total: 22535,
  amount_paid: 0,
  payment_method_code: "CASH",
  cash: 15880,
  mpesa_amount: 0,
  equity_amount: 0,
  kcb_amount: 0,
  total_vat: 2013,
  created_at: "2026-08-10T11:47:00Z",
  items: [
    {
      product_code: "P1",
      product_name: "POST MAN 20LTRS",
      quantity: 3,
      unit_price: 4865,
      line_total: 14595,
    },
  ],
};

describe("sale receipt payment rows", () => {
  it("uses the sale cashier username in the served-by footer", () => {
    const html = buildSaleReceiptHtml({
      ...unpaidMobileSale,
      cashier_name: "Jane Cashier",
      cashier: { username: "jane.cashier", full_name: "Jane Cashier" },
    });

    expect(html).toContain("You were served by: jane.cashier");
    expect(html).not.toContain("You were served by: Jane Cashier");
  });

  it("prints the selected size in the product description", () => {
    const sale = enrichSaleLinesForQtyPrint(
      {
        ...unpaidMobileSale,
        items: [
          {
            product_code: "DRESS-26",
            product_name: "Dress",
            size_label: "",
            quantity: 1,
            unit_price: 500,
            line_total: 500,
          },
        ],
      },
      { productByCode: { "DRESS-26": { size_label: "26" } } },
    );

    expect(buildSaleReceiptHtml(sale)).toContain("Dress (Size 26)");
  });

  it("uses the configured thermal receipt title alignment", () => {
    const html = buildSaleReceiptHtml(unpaidMobileSale, {
      salesSettings: {
        show_invoice_receipt_title: true,
        receipt_title_alignment: "right",
      },
    });

    expect(html).toMatch(/\.receipt-document-title \{[^}]*text-align: right/);
    expect(html).toContain('<div class="receipt-document-title">');
  });

  it("hides A4 invoice VAT details without changing its grand total", () => {
    const html = buildSaleInvoiceHtml(unpaidMobileSale, {
      seller: { name: "Test Shop", vat_regno: "VAT-123" },
      salesSettings: { show_invoice_vat_details: false },
    });

    expect(html).not.toContain("V.A.T Charged:");
    expect(html).not.toContain("VAT Reg: VAT-123");
    expect(html).toContain("Grand Total:");
  });

  it("hides VAT details on thermal receipts when disabled", () => {
    const html = buildSaleReceiptHtml(unpaidMobileSale, {
      salesSettings: { show_invoice_vat_details: false },
    });

    expect(html).not.toContain("VAT RATE");
    expect(html).not.toContain("VAT AMT");
    expect(html).not.toContain("Prices inclusive of VAT where applicable");
    expect(html).toContain("Total");
  });

  it("zeros stale cash and shows balance due for fully unpaid orders", () => {
    const tenders = resolveSaleReceiptTenders(unpaidMobileSale, 22535);
    expect(tenders.cashAmount).toBe(0);
    expect(tenders.amountPaid).toBe(0);
    expect(tenders.balanceDue).toBe(22535);

    const rows = buildUsedPaymentRows(unpaidMobileSale, 22535, {
      showAllMethods: true,
      paymentMethods: [
        { id: 1, method_code: "CASH", method_name: "Cash", is_active: true },
      ],
    });
    expect(rows.find((r) => r.label === "Cash")?.value).toBe(0);
    expect(rows.find((r) => r.label === "Balance due")?.value).toBe(22535);
  });

  it("does not invent Cash = total from payment_method_code when unpaid", () => {
    const rows = buildUsedPaymentRows(
      {
        order_total: 22535,
        amount_paid: 0,
        payment_method_code: "CASH",
        cash: 0,
      },
      22535,
      { showAllMethods: false },
    );
    expect(rows.some((r) => r.label === "Cash")).toBe(false);
    expect(rows).toEqual([{ label: "Balance due", value: 22535 }]);
  });

  it("does not invent Cash from stale amount_paid when there are no payment rows", () => {
    const sale = {
      order_total: 15705,
      amount_paid: 1400,
      payment_method_code: "CASH",
      payment_status: "partial",
      channel: "mobile",
      cash: 0,
      mpesa_amount: 0,
      equity_amount: 0,
      kcb_amount: 0,
      payments: [],
    };
    const tenders = resolveSaleReceiptTenders(sale, 15705);
    expect(tenders.cashAmount).toBe(0);
    expect(tenders.amountPaid).toBe(0);
    expect(tenders.balanceDue).toBe(15705);

    const rows = buildUsedPaymentRows(sale, 15705, {
      showAllMethods: true,
      paymentMethods: [
        { id: 1, method_code: "CASH", method_name: "Cash", is_active: true },
      ],
    });
    expect(rows.find((r) => r.label === "Cash")?.value).toBe(0);
    expect(rows.find((r) => r.label === "Balance due")?.value).toBe(15705);
  });

  it("prints partial cash paid plus balance due", () => {
    const rows = buildUsedPaymentRows(
      {
        order_total: 22535,
        amount_paid: 15880,
        payment_method_code: "CASH",
        cash: 15880,
      },
      22535,
      {
        showAllMethods: true,
        paymentMethods: [
          { id: 1, method_code: "CASH", method_name: "Cash", is_active: true },
        ],
      },
    );
    expect(rows.find((r) => r.label === "Cash")?.value).toBe(15880);
    expect(rows.find((r) => r.label === "Balance due")?.value).toBe(6655);
  });

  it("uses only the organization's configured methods and preserves custom tender labels", () => {
    const sale = {
      order_total: 750,
      amount_paid: 750,
      payment_method_code: "KOPOKOPO",
      payment_method_id: 42,
      cash: 0,
      mpesa_amount: 0,
      equity_amount: 0,
      kcb_amount: 0,
      payments: [
        {
          amount: 750,
          payment_method_id: 42,
          payment_method: {
            id: 42,
            method_code: "KOPOKOPO",
            method_name: "KopoKopo",
          },
        },
      ],
    };
    const paymentMethods = [
      { id: 1, method_code: "CASH", method_name: "Cash", is_active: true },
      { id: 42, method_code: "KOPOKOPO", method_name: "KopoKopo", is_active: true },
    ];

    const rows = buildUsedPaymentRows(sale, 750, {
      showAllMethods: true,
      paymentMethods,
    });
    const html = buildSaleReceiptHtml(sale, { paymentMethods });

    expect(rows).toEqual([
      { label: "Cash", value: 0 },
      { label: "KopoKopo", value: 750 },
    ]);
    expect(html).toContain("KopoKopo");
    expect(html).not.toContain("Equity");
    expect(html).not.toContain("M-Pesa");
    expect(html).not.toContain("KCB");
    expect(resolveSaleReceiptTenders(sale, 750).balanceDue).toBe(0);
  });

  it("shows Credit instead of Balance due for credit sales", () => {
    const rows = buildUsedPaymentRows(
      {
        order_total: 1000,
        amount_paid: 0,
        is_credit_sale: true,
        payment_method_code: "CREDIT",
      },
      1000,
      { showAllMethods: false },
    );
    expect(rows).toEqual([{ label: "Credit", value: 1000 }]);
  });

  it("embeds Balance due on unpaid thermal receipt HTML", () => {
    const html = buildSaleReceiptHtml(unpaidMobileSale, {
      seller: { name: "GRACIOUS SHOP MCHANGA" },
      branding: { showHeader: false, display: "name", organizationName: "GRACIOUS SHOP MCHANGA" },
      salesSettings: { receipt_show_all_payment_methods: true },
      paymentMethods: [
        { id: 1, method_code: "CASH", method_name: "Cash", is_active: true },
      ],
    });
    expect(html).toContain("Balance due");
    expect(html).toMatch(/Cash[\s\S]*?>0</);
    expect(html).not.toMatch(/Cash[\s\S]*?>15[,.]?880</);
  });

  it("prints organization additional information on thermal and A4 receipts", () => {
    const seller = {
      name: "Shabash Communication Ltd",
      additional_info: "Dealers in: Mobile Phones, Accessories, TVs.",
    };
    const thermalHtml = buildSaleReceiptHtml(unpaidMobileSale, { seller });
    const a4Html = buildSaleInvoiceHtml(unpaidMobileSale, { seller });

    expect(thermalHtml).toContain("Dealers in: Mobile Phones, Accessories, TVs.");
    expect(a4Html).toContain("Dealers in: Mobile Phones, Accessories, TVs.");
  });

  it("does not restore default receipt footer text when the footer is explicitly empty", () => {
    const html = buildSaleReceiptHtml(unpaidMobileSale, {
      documentFooterText: "[]",
      seller: { name: "Example Company" },
    });

    expect(html).not.toContain("Thankyou For Shopping With Us");
    expect(html).not.toContain("Please Confirm Your Goods");
    expect(html).toContain("Designed &amp; Developed By");
  });

  it("keeps the receipt logo beside the company name and organization details below", () => {
    const html = buildSaleReceiptHtml(unpaidMobileSale, {
      seller: {
        name: "Shabash Communications Ltd",
        additional_info: "Dealers in: Mobile Phones, Accessories.",
        address: "Embakasi Road",
        email: "sales@example.com",
        phone: "0795052246",
        tax_pin: "P052474183K",
      },
      branding: {
        showHeader: true,
        display: "logo_and_name",
        organizationName: "Shabash Communications Ltd",
        logoUrl: "/logo.png",
      },
      generalSettings: {
        print_logo_receipt_show: true,
        print_logo_receipt_position: "left",
      },
      showBranchOnReceipt: false,
    });

    const headerStart = html.indexOf(
      '<div class="org-header org-header--row org-header--logo-left">',
    );
    const detailsStart = html.indexOf(
      '<div class="company-meta receipt-company-detail">Dealers in:',
    );

    expect(headerStart).toBeGreaterThanOrEqual(0);
    expect(detailsStart).toBeGreaterThan(headerStart);
    expect(html.slice(headerStart, detailsStart)).toContain("Shabash Communications Ltd");
    expect(html.slice(headerStart, detailsStart)).not.toContain("Dealers in:");
    expect(html.match(/Dealers in:/g)).toHaveLength(1);
    expect(html).toContain("TEL: 0795052246");
    expect(html).toContain("PIN: P052474183K");
    expect(html).toContain(".org-header--logo-left .org-header-text { text-align: right; }");
  });

  it("can hide extra A4 invoice header details while retaining the core identifiers", () => {
    const customer = {
      customer_name: "Sample Customer Ltd",
      phone_number: "0712 000 111",
      kra_pin: "P051234567X",
      terms_of_payment: "30 DAYS",
      town: "Nairobi",
    };
    const sale = {
      ...unpaidMobileSale,
      customer_name_override: customer.customer_name,
    };
    const options = {
      seller: { name: "Example Company" },
      customer,
      invoiceValidDays: 7,
    };

    const defaultHtml = buildSaleInvoiceHtml(sale, options);
    const compactHtml = buildSaleInvoiceHtml(sale, {
      ...options,
      salesSettings: { show_invoice_extra_header_details: false },
    });

    for (const label of ["K.R.A Pin", "Terms of Payment", "Location", "Valid Until"]) {
      expect(defaultHtml).toContain(label);
      expect(compactHtml).not.toContain(label);
    }
    for (const label of ["Invoice No.", "Customer Name", "Phone Number", "Date"]) {
      expect(compactHtml).toContain(label);
    }
  });

  it("hides the invoice receipt heading by default and shows it when enabled", () => {
    const paidSale = {
      ...unpaidMobileSale,
      amount_paid: unpaidMobileSale.order_total,
      cash: unpaidMobileSale.order_total,
    };
    const unpaidThermal = buildSaleReceiptHtml(unpaidMobileSale);
    const unpaidA4 = buildSaleInvoiceHtml(unpaidMobileSale);
    const paidThermal = buildSaleReceiptHtml(paidSale);
    const paidA4 = buildSaleInvoiceHtml(paidSale);
    const enabledOptions = { salesSettings: { show_invoice_receipt_title: true } };
    const enabledUnpaidThermal = buildSaleReceiptHtml(unpaidMobileSale, enabledOptions);
    const enabledUnpaidA4 = buildSaleInvoiceHtml(unpaidMobileSale, enabledOptions);
    const enabledPaidThermal = buildSaleReceiptHtml(paidSale, enabledOptions);
    const enabledPaidA4 = buildSaleInvoiceHtml(paidSale, enabledOptions);

    expect(unpaidThermal).not.toContain("UNPAID INVOICE RECEIPT");
    expect(unpaidA4).not.toContain("UNPAID INVOICE RECEIPT");
    expect(paidThermal).not.toContain("INVOICE RECEIPT");
    expect(paidA4).not.toContain("INVOICE RECEIPT");
    expect(enabledUnpaidThermal).toContain("UNPAID INVOICE RECEIPT");
    expect(enabledUnpaidA4).toContain("UNPAID INVOICE RECEIPT");
    expect(enabledPaidThermal).toContain("INVOICE RECEIPT");
    expect(enabledPaidA4).toContain("INVOICE RECEIPT");
    expect(unpaidA4).toContain("Balance Due:");
  });

  it("prints the thermal invoice receipt heading without a border at the configured size", () => {
    const html = buildSaleReceiptHtml(unpaidMobileSale, {
      salesSettings: {
        show_invoice_receipt_title: true,
        receipt_title_font_size: 20,
      },
    });
    const titleStyles = html.match(/\.receipt-document-title \{([^}]*)\}/)?.[1] ?? "";

    expect(html).toContain('<div class="receipt-document-title">UNPAID INVOICE RECEIPT</div>');
    expect(titleStyles).toContain("font-size: 20px");
    expect(titleStyles).not.toContain("border:");
    expect(titleStyles).not.toContain("padding:");
  });

  it("can hide all payment details and payment instructions from a thermal receipt", () => {
    const html = buildSaleReceiptHtml(unpaidMobileSale, {
      salesSettings: { show_receipt_payment_section: false },
      paymentInstructions: {
        title: "Payment information",
        lines: [{ label: "Account", value: "12345" }],
      },
    });

    expect(html).toContain("Total");
    expect(html).not.toContain("Balance due");
    expect(html).not.toContain("Payment information");
    expect(html).not.toContain("12345");
  });

  it("prints the prompted customer phone only when phone collection is enabled", () => {
    const sale = {
      ...unpaidMobileSale,
      customer_name_override: "Alex Customer",
      customer_phone: "0712345678",
    };
    const options = {
      seller: { name: "Test Shop" },
      customerNameEnabled: true,
      salesSettings: { enable_checkout_customer_phone: true },
    };

    const enabledHtml = buildSaleReceiptHtml(sale, options);
    expect(enabledHtml).toContain("Phone:</span> 0712345678");
    expect(enabledHtml).toContain("Customer Name:</span> ALEX CUSTOMER");

    const disabledHtml = buildSaleReceiptHtml(sale, {
      ...options,
      salesSettings: { enable_checkout_customer_phone: false },
    });
    expect(disabledHtml).not.toContain("Phone:</span> 0712345678");
  });

  it("prints product code beneath the item name only when platform-enabled", () => {
    const productCode = "351550586809716";
    const sale = {
      ...unpaidMobileSale,
      items: [
        {
          product_code: productCode,
          product_name: "SAMSUNG A06 128GB/4GB",
          quantity: 1,
          unit_price: 17500,
          line_total: 17500,
        },
      ],
    };
    const enabledHtml = buildSaleReceiptHtml(sale, {
      seller: { name: "Test Shop" },
      salesSettings: { show_product_code_on_receipt: true },
    });

    expect(enabledHtml.indexOf("SAMSUNG A06 128GB/4GB")).toBeLessThan(
      enabledHtml.indexOf(productCode),
    );

    const enabledA4Html = buildSaleInvoiceHtml(sale, {
      seller: { name: "Test Shop" },
      salesSettings: { show_product_code_on_receipt: true },
    });
    expect(enabledA4Html.indexOf("SAMSUNG A06 128GB/4GB")).toBeLessThan(
      enabledA4Html.indexOf(productCode),
    );

    const disabledHtml = buildSaleReceiptHtml(sale, {
      seller: { name: "Test Shop" },
      salesSettings: { show_product_code_on_receipt: false },
    });
    expect(disabledHtml).not.toContain(productCode);

    const disabledA4Html = buildSaleInvoiceHtml(sale, {
      seller: { name: "Test Shop" },
      salesSettings: { show_product_code_on_receipt: false },
    });
    expect(disabledA4Html).not.toContain(productCode);
  });

  it("keeps M-Pesa tendered amount and change instead of clamping to order total", () => {
    const sale = {
      order_total: 4950,
      amount_paid: 4950,
      payment_method_code: "MPESA",
      cash: 0,
      mpesa_amount: 5000,
      equity_amount: 0,
      kcb_amount: 0,
      _cash_tendered: 5000,
      _change_given: 50,
      order_change: 50,
      items: [],
    };

    const tenders = resolveSaleReceiptTenders(sale, 4950);
    expect(tenders.mpesaAmount).toBe(5000);
    expect(tenders.amountPaid).toBe(4950);
    expect(tenders.tenderPaid).toBe(5000);

    const rows = buildUsedPaymentRows(sale, 4950, { showAllMethods: false });
    expect(rows).toEqual([{ label: "M-Pesa", value: 5000 }]);

    const html = buildSaleReceiptHtml(sale, {
      seller: { name: "Test Shop" },
      branding: { showHeader: false, display: "name", organizationName: "Test Shop" },
      salesSettings: {
        receipt_show_all_payment_methods: true,
        receipt_print_show_all_payment_methods: false,
      },
    });
    expect(html).toMatch(/Total[\s\S]*?>4[,.]?950</);
    expect(html).toMatch(/M-Pesa[\s\S]*?>5[,.]?000</);
    expect(html).not.toContain('<td class="amount-label">Cash</td>');
    expect(html).toContain("Change Given");
    expect(html).toMatch(/Change Given[\s\S]*?>50</);

    const legacyHtml = buildSaleReceiptHtml(sale, {
      seller: { name: "Test Shop" },
      branding: { showHeader: false, display: "name", organizationName: "Test Shop" },
      salesSettings: { receipt_show_all_payment_methods: false },
    });
    expect(legacyHtml).not.toContain('<td class="amount-label">Cash</td>');
  });

  it("keeps cash overpayment tender when change is recorded", () => {
    const sale = {
      order_total: 39670,
      amount_paid: 39670,
      payment_method_code: "CASH",
      cash: 40000,
      mpesa_amount: 0,
      _cash_tendered: 40000,
      _change_given: 330,
      order_change: 330,
    };
    const tenders = resolveSaleReceiptTenders(sale, 39670);
    expect(tenders.cashAmount).toBe(40000);
    expect(tenders.tenderPaid).toBe(40000);
  });

  it("cash-rounds line amounts on classic POS receipts (flag unset defaults on)", () => {
    const sale = {
      order_total: 1595,
      amount_paid: 1595,
      channel: "pos",
      cash: 1595,
      items: [
        {
          product_code: "1300009",
          product_name: "SUGAR 50 KG",
          quantity: 12.5,
          amount: 1592,
          display_unit_price: 127.4,
          on_wholesale_retail: 1,
        },
      ],
    };
    const html = buildSaleReceiptHtml(sale, {
      seller: { name: "Test Shop" },
      branding: { showHeader: false, display: "name", organizationName: "Test Shop" },
      moduleSettings: { sales: { external_pos_layout: "classic" } },
    });
    expect(html).toMatch(/1[,.]?595/);
    expect(html).not.toMatch(/>1[,.]?592</);
  });
});
