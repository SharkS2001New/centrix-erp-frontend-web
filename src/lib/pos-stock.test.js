import { describe, it, expect } from "vitest";
import {
  applySalesRepPosBalances,
  isSalesRepProductAllocated,
  posStockAvailability,
  posCartHasInsufficientStock,
  saleLineStockAsRetail,
} from "@/lib/pos-stock";

describe("pos-stock basic availability", () => {
  const posSalesConfig = { allowShop: true, allowStore: true, perLineStockRouting: false };
  const product = {
    product_code: "P1",
    stock_available_shop: 5,
    stock_available_store: 10,
    stock_in_shop: 5,
    stock_in_store: 10,
    uom: "kg",
  };

  it("routes to shop when sellFromShop is true and blocks when insufficient", () => {
    const check = posStockAvailability({
      product,
      baseQty: 6,
      cartLines: [],
      sellFromShop: true,
      posSalesConfig,
      allowNegativeStock: false,
    });
    expect(check.location).toBe("shop");
    expect(check.ok).toBe(false);
    expect(check.available).toBeGreaterThanOrEqual(0);
  });

  it("routes to store when sellFromShop is false and allows quantity within available", () => {
    const check = posStockAvailability({
      product,
      baseQty: 6,
      cartLines: [],
      sellFromShop: false,
      posSalesConfig,
      allowNegativeStock: false,
    });
    expect(check.location).toBe("store");
    expect(check.ok).toBe(true);
  });

  it("limits a rep to allocated stock and filters products with no allocation", () => {
    const balances = new Map([["p1|shop", 2]]);
    const scopedProduct = applySalesRepPosBalances(product, balances);
    const check = posStockAvailability({
      product,
      baseQty: 3,
      cartLines: [],
      sellFromShop: true,
      posSalesConfig,
      allowNegativeStock: false,
      salesRepStock: { enabled: true, isOrgAdmin: false, ready: true, balances },
    });

    expect(scopedProduct.stock_available_shop).toBe(2);
    expect(isSalesRepProductAllocated(product, balances, ["shop"])).toBe(true);
    expect(isSalesRepProductAllocated({ ...product, product_code: "P2" }, balances)).toBe(false);
    expect(check.ok).toBe(false);
    expect(check.available).toBe(2);
  });

  it("limits organization admins to unallocated stock", () => {
    const balances = new Map([["p1|shop", 2]]);
    const check = posStockAvailability({
      product,
      baseQty: 4,
      cartLines: [],
      sellFromShop: true,
      posSalesConfig,
      allowNegativeStock: false,
      salesRepStock: { enabled: true, isOrgAdmin: true, ready: true, balances },
    });

    expect(applySalesRepPosBalances(product, balances, { isOrgAdmin: true }).stock_available_shop).toBe(3);
    expect(check.ok).toBe(false);
    expect(check.available).toBe(3);
  });

  it("fails closed while distributed balances are loading", () => {
    const check = posStockAvailability({
      product,
      baseQty: 1,
      cartLines: [],
      sellFromShop: true,
      posSalesConfig,
      allowNegativeStock: false,
      salesRepStock: { enabled: true, isOrgAdmin: false, ready: false, balances: new Map() },
    });

    expect(check.ok).toBe(false);
    expect(check.available).toBe(0);
  });

  it("posCartHasInsufficientStock detects oversell in cart lines", () => {
    const lines = [
      { product_code: "P1", quantity: 3 },
      { product_code: "P1", quantity: 3 },
    ];
    const productByCode = { P1: product };
    const result = posCartHasInsufficientStock(lines, productByCode, true, posSalesConfig, false);
    expect(result).toBe(true);
  });

  it("excludes reminted line via client_line_id when checking stock", () => {
    const check = posStockAvailability({
      product,
      baseQty: 5,
      cartLines: [
        {
          id: 99,
          update_code: "CLU-99",
          client_line_id: "cli-old",
          product_code: "P1",
          quantity: 5,
          on_wholesale_retail: 0,
        },
      ],
      sellFromShop: true,
      posSalesConfig,
      allowNegativeStock: false,
      excludeLineId: {
        id: "pending-old",
        client_line_id: "cli-old",
        product_code: "P1",
      },
    });
    expect(check.ok).toBe(true);
  });

  it("uses on-hand, not rewritten sales stock_in, when checking cart qty", () => {
    const rewritten = {
      product_code: "P1",
      sell_on_retail: true,
      stock_in_shop: 7,
      stock_in_store: 7,
      stock_on_hand_shop: 10,
      stock_on_hand_store: 10,
      stock_available_shop: 7,
      stock_available_store: 7,
      branch_stock: {
        shop_quantity: 10,
        store_quantity: 10,
        shop_available: 7,
        store_available: 7,
      },
    };
    const splitConfig = {
      allowShop: false,
      allowStore: false,
      perLineStockRouting: true,
      retailShopWholesaleStoreStock: true,
    };
    const retail = posStockAvailability({
      product: rewritten,
      baseQty: 7,
      cartLines: [{ product_code: "P1", quantity: 3, on_wholesale_retail: 1 }],
      sellFromShop: true,
      posSalesConfig: splitConfig,
      allowNegativeStock: false,
      stockAsRetail: true,
    });
    expect(retail.location).toBe("shop");
    expect(retail.ok).toBe(true);
    expect(retail.available).toBe(7);

    const oversell = posStockAvailability({
      product: rewritten,
      baseQty: 8,
      cartLines: [{ product_code: "P1", quantity: 3, on_wholesale_retail: 1 }],
      sellFromShop: true,
      posSalesConfig: splitConfig,
      allowNegativeStock: false,
      stockAsRetail: true,
    });
    expect(oversell.ok).toBe(false);
    expect(oversell.available).toBe(7);

    const wholesale = posStockAvailability({
      product: rewritten,
      baseQty: 7,
      cartLines: [],
      sellFromShop: false,
      posSalesConfig: splitConfig,
      allowNegativeStock: false,
      stockAsRetail: false,
    });
    expect(wholesale.location).toBe("store");
    expect(wholesale.ok).toBe(true);
    expect(wholesale.available).toBe(7);
  });

  it("checks wholesale against store sellable qty and retail against shop sellable qty", () => {
    const product = {
      product_code: "P2",
      sell_on_retail: true,
      stock_on_hand_shop: 10,
      stock_on_hand_store: 10,
      stock_available_shop: 10,
      stock_available_store: 10,
      stock_in_shop: 10,
      stock_in_store: 10,
    };
    const splitConfig = {
      allowShop: false,
      allowStore: false,
      perLineStockRouting: true,
    };
    expect(
      posStockAvailability({
        product,
        baseQty: 10,
        cartLines: [],
        sellFromShop: true,
        posSalesConfig: splitConfig,
        allowNegativeStock: false,
        stockAsRetail: true,
      }).ok,
    ).toBe(true);
    expect(
      posStockAvailability({
        product,
        baseQty: 10,
        cartLines: [],
        sellFromShop: false,
        posSalesConfig: splitConfig,
        allowNegativeStock: false,
        stockAsRetail: false,
      }).ok,
    ).toBe(true);
    expect(
      posStockAvailability({
        product: { ...product, stock_available_store: 0, stock_in_store: 0 },
        baseQty: 1,
        cartLines: [],
        sellFromShop: false,
        posSalesConfig: splitConfig,
        allowNegativeStock: false,
        stockAsRetail: false,
      }).location,
    ).toBe("store");
  });

  it("routes amount-only products as retail lines for configured shop stock", () => {
    expect(
      saleLineStockAsRetail(
        { sell_on_retail: false, sell_by_amount: true },
        true,
      ),
    ).toBe(true);
  });
});
