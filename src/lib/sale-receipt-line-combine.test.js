import { describe, expect, it } from "vitest";
import { findMergeableCartLine } from "@/lib/pos-cart-merge";
import { combineIdenticalSaleItemsForPrint } from "@/lib/sale-receipt-line-combine";

describe("findMergeableCartLine combine setting", () => {
  const lines = [
    {
      id: 1,
      product_code: "SUGAR",
      on_wholesale_retail: 0,
      quantity: 10,
    },
  ];
  const computed = { isRetail: false, baseQty: 2 };
  const product = { product_code: "SUGAR", sells_retail: false };

  it("merges by default", () => {
    expect(
      findMergeableCartLine(lines, "SUGAR", computed, {}, true, null, product),
    ).toBe(lines[0]);
  });

  it("merges when product_code types differ (number vs string)", () => {
    const numericLines = [
      { id: 1, product_code: 1003, on_wholesale_retail: 0, quantity: 2 },
    ];
    expect(
      findMergeableCartLine(
        numericLines,
        "1003",
        computed,
        {},
        true,
        null,
        { product_code: "1003" },
      ),
    ).toBe(numericLines[0]);
  });

  it("skips merge when combineIdenticalLines is false", () => {
    expect(
      findMergeableCartLine(
        lines,
        "SUGAR",
        computed,
        {},
        true,
        null,
        product,
        { combineIdenticalLines: false },
      ),
    ).toBeNull();
  });
});

describe("combineIdenticalSaleItemsForPrint", () => {
  it("sums qty and amounts without re-pricing", () => {
    const items = [
      {
        product_code: "SUGAR",
        product_name: "Sugar",
        on_wholesale_retail: 1,
        quantity: 10,
        amount: 1200,
        discount_given: 0,
        selling_price: 120,
      },
      {
        product_code: "SUGAR",
        product_name: "Sugar",
        on_wholesale_retail: 1,
        quantity: 2,
        amount: 280,
        discount_given: 0,
        selling_price: 140,
      },
      {
        product_code: "COSMO",
        product_name: "Cosmo",
        on_wholesale_retail: 0,
        quantity: 1,
        amount: 500,
        discount_given: 0,
      },
    ];

    const combined = combineIdenticalSaleItemsForPrint(items);
    expect(combined).toHaveLength(2);
    expect(combined[0].product_code).toBe("SUGAR");
    expect(combined[0].quantity).toBe(12);
    expect(combined[0].amount).toBe(1480);
    expect(combined[0].selling_price).toBeNull();
    expect(combined[1].product_code).toBe("COSMO");
    expect(combined[1].amount).toBe(500);
  });

  it("groups boolean wholesale flags with numeric ones", () => {
    const combined = combineIdenticalSaleItemsForPrint([
      {
        product_code: "NJAHE",
        quantity: 10,
        amount: 1000,
        on_wholesale_retail: true,
      },
      {
        product_code: "NJAHE",
        quantity: 4,
        amount: 480,
        on_wholesale_retail: 1,
      },
    ]);
    expect(combined).toHaveLength(1);
    expect(combined[0].quantity).toBe(14);
    expect(combined[0].amount).toBe(1480);
  });

  it("keeps retail and wholesale of the same SKU separate", () => {
    const combined = combineIdenticalSaleItemsForPrint([
      { product_code: "A", on_wholesale_retail: 1, quantity: 2, amount: 100 },
      { product_code: "A", on_wholesale_retail: 0, quantity: 1, amount: 80 },
    ]);
    expect(combined).toHaveLength(2);
  });

  it("keeps mixture components separate until their group is rendered", () => {
    const combined = combineIdenticalSaleItemsForPrint([
      {
        product_code: "PERFUME-A",
        mixture_group_id: "mixture-1",
        on_wholesale_retail: 1,
        quantity: 1,
        amount: 50,
      },
      {
        product_code: "PERFUME-A",
        mixture_group_id: "mixture-2",
        on_wholesale_retail: 1,
        quantity: 1,
        amount: 75,
      },
    ]);

    expect(combined).toHaveLength(2);
    expect(combined.map((line) => line.mixture_group_id)).toEqual([
      "mixture-1",
      "mixture-2",
    ]);
  });
});
