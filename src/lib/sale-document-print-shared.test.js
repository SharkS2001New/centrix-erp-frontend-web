import { describe, expect, it } from "vitest";
import {
  formatThermalPrintAmount,
  formatThermalPrintUnitPrice,
  buildSaleDocumentLineRows,
  resolveSaleOrderCreatorName,
  resolveSaleDocumentStoreContact,
} from "@/lib/sale-document-print-shared";
import { buildPreviousOrderEditPrintSale } from "@/lib/pos-offline";
import { saleLinePrintQtyPackage } from "@/lib/sale-line-items";

describe("resolveSaleDocumentStoreContact", () => {
  it("keeps the organization name separate and uses the branch address", () => {
    const contact = resolveSaleDocumentStoreContact({
      showBranchOnReceipt: true,
      branch: {
        name: "Kasarani-Annex Plaza",
        address: "45 Branch Road",
        phone: "+254700123456",
      },
      seller: {
        name: "Acme Organization",
        address: "Main Organization Address",
      },
    });

    expect(contact.branchName).toBe("Kasarani-Annex Plaza");
    expect(contact.storeAddress).toBe("45 Branch Road");
  });
});

describe("resolveSaleOrderCreatorName", () => {
  it("prefers the sale cashier over the reprinting session user", () => {
    expect(
      resolveSaleOrderCreatorName(
        {
          cashier: { username: "till1", full_name: "Jane Cashier" },
        },
        "admin.login",
      ),
    ).toBe("Jane Cashier");
  });

  it("uses cashier_name / created_by_name when relation is missing", () => {
    expect(
      resolveSaleOrderCreatorName(
        { cashier_name: "Order Creator", cashier_id: 9 },
        "logged.in",
      ),
    ).toBe("Order Creator");
  });

  it("falls back to preparedBy only when the sale has no creator fields", () => {
    expect(resolveSaleOrderCreatorName({ id: 1 }, "Session User")).toBe("Session User");
    expect(resolveSaleOrderCreatorName(null, "Session User")).toBe("Session User");
  });
});

describe("formatThermalPrintUnitPrice", () => {
  it("keeps whole shillings when exact", () => {
    expect(formatThermalPrintUnitPrice(153)).toBe(formatThermalPrintAmount(153));
  });

  it("keeps cents when qty × price must match the line amount", () => {
    expect(formatThermalPrintUnitPrice(152.5)).toBe("152.50");
  });
});

describe("buildSaleDocumentLineRows mixtures", () => {
  it("prints a mixture as one line with its combined amount", () => {
    const rows = buildSaleDocumentLineRows([
      {
        product_code: "PERFUME-A",
        product_name: "Perfume A",
        quantity: 33.33,
        selling_price: 1.5,
        amount: 50,
        mixture_group_id: "mixture-1",
        mixture_group_label: "Mixture: Perfume A + Perfume B",
        on_wholesale_retail: 1,
        sell_by_amount: true,
      },
      {
        product_code: "PERFUME-B",
        product_name: "Perfume B",
        quantity: 0.33,
        selling_price: 150,
        amount: 50,
        mixture_group_id: "mixture-1",
        mixture_group_label: "Mixture: Perfume A + Perfume B",
        on_wholesale_retail: 1,
        sell_by_amount: true,
      },
    ]);

    expect(rows.match(/<tr>/g)).toHaveLength(1);
    expect(rows).toContain("background:#dc2626");
    expect(rows).toContain(">Mixture</span>Perfume A + Perfume B");
    expect(rows).not.toContain("Mixture: Perfume A + Perfume B");
    expect(rows).toContain("Amount");
    expect(rows).toContain("100");

    const a4Rows = buildSaleDocumentLineRows(
      [
        {
          product_code: "PERFUME-A",
          product_name: "Perfume A",
          quantity: 33.33,
          amount: 50,
          mixture_group_id: "mixture-1",
          mixture_group_label: "Mixture: Perfume A + Perfume B",
          sell_by_amount: true,
        },
        {
          product_code: "PERFUME-B",
          product_name: "Perfume B",
          quantity: 0.33,
          amount: 50,
          mixture_group_id: "mixture-1",
          mixture_group_label: "Mixture: Perfume A + Perfume B",
          sell_by_amount: true,
        },
      ],
      { layout: "a4" },
    );
    expect(a4Rows).toContain('<td class="num">Amount</td>');
  });

  it("prints both device IMEIs on the sale line", () => {
    const rows = buildSaleDocumentLineRows([
      {
        product_code: "PHONE-1",
        product_name: "Phone",
        quantity: 1,
        selling_price: 120,
        amount: 120,
        serial_unit: {
          imei: "123456789012345",
          imei_2: "987654321098765",
        },
      },
    ]);

    expect(rows).toContain("IMEI: 123456789012345");
    expect(rows).toContain("IMEI 2: 987654321098765");
  });

  it("omits service quantity and price columns while retaining its description", () => {
    const line = {
      product_code: "SPA-01",
      product_name: "Full body massage",
      is_service: true,
      quantity: 3,
      selling_price: 450,
      amount: 1350,
    };

    const thermalRows = buildSaleDocumentLineRows([line]);
    const a4Rows = buildSaleDocumentLineRows([line], { layout: "a4" });

    expect(thermalRows).toMatch(
      /<td class="desc">Full body massage<\/td>\s*<td class="qty"><\/td>\s*<td class="price"><\/td>\s*<td class="amount"><\/td>/,
    );
    expect(a4Rows).toMatch(
      /<td>Full body massage<\/td>\s*<td class="num"><\/td>\s*<td class="num"><\/td>\s*<td class="num"><\/td>/,
    );
    expect(thermalRows).not.toContain(">3</td>");
    expect(thermalRows).not.toContain(">450</td>");
  });
});

describe("buildPreviousOrderEditPrintSale bag lines", () => {
  const bagUom = {
    id: 9,
    conversion_factor: 50,
    full_name: "bag",
    small_packaging_label: "kg",
    uses_small_packaging: true,
    uom_type: "bag",
  };

  it("snapshots UOM from productByCode so reprints show bags not kg", () => {
    const sale = buildPreviousOrderEditPrintSale(
      {
        held_order_num: 100,
        superseded_sale_id: 55,
        pos_order_num: 18,
        original_order_total: 145,
        payment_method_code: "CASH",
        lines: [
          {
            product_code: "92003",
            product_name: "KAMANDE LARGE 50KG",
            quantity: 100,
            unit_price: 3.05,
            display_unit_price: 152.5,
            amount: 305,
            on_wholesale_retail: 0,
          },
        ],
      },
      {
        productByCode: {
          92003: { product_code: "92003", unit_id: 9, uom: bagUom },
        },
        sourceSale: {
          id: 55,
          order_total: 145,
          cash: 145,
          payment_method_code: "CASH",
        },
      },
    );

    expect(sale).not.toBeNull();
    expect(sale.items[0].unit?.conversion_factor).toBe(50);
    expect(sale.items[0].display_unit_price).toBe(152.5);
    expect(sale.items[0].on_wholesale_retail).toBe(false);
    expect(saleLinePrintQtyPackage(sale.items[0], new Map([[9, bagUom]]))).toEqual({
      quantity: "2",
      package: "bag",
    });
    expect(sale.order_total).toBe(305);
  });
});
