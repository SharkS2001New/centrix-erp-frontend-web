import { describe, expect, it } from "vitest";
import {
  availableStockLocations,
  availableSalesStockLocations,
  defaultStockLocation,
  inventoryFormFromApi,
  inventoryPayloadFromForm,
  singleStockLocation,
  stockLocationOptionsFor,
} from "@/lib/inventory-settings";

describe("stock location settings", () => {
  it("defaults inter-branch transfer acceptance off and round-trips the setting", () => {
    const defaults = inventoryFormFromApi({ inventory: {} });
    expect(defaults.branch_transfer_acceptance_enabled).toBe(false);
    expect(inventoryPayloadFromForm(defaults).branch_transfer_acceptance_enabled).toBe(false);

    const enabled = inventoryFormFromApi({
      inventory: { branch_transfer_acceptance_enabled: true },
    });
    expect(enabled.branch_transfer_acceptance_enabled).toBe(true);
    expect(inventoryPayloadFromForm(enabled).branch_transfer_acceptance_enabled).toBe(true);
  });

  it("limits shop-only organizations to shop and aligns inventory defaults", () => {
    const settings = {
      allow_sell_from_shop: true,
      allow_sell_from_store: false,
      default_receive_location: "store",
      default_pos_sale_location: "store",
      default_distribution_sale_location: "store",
    };

    expect(availableStockLocations(settings)).toEqual(["shop"]);
    expect(singleStockLocation(settings)).toBe("shop");
    expect(defaultStockLocation(settings, "store")).toBe("shop");
    expect(stockLocationOptionsFor(settings).map((option) => option.value)).toEqual(["shop"]);
    expect(inventoryFormFromApi({ inventory: settings })).toMatchObject({
      default_receive_location: "shop",
      default_pos_sale_location: "shop",
      default_distribution_sale_location: "shop",
    });
    expect(
      inventoryPayloadFromForm({
        ...settings,
        enable_retail_pricing: false,
        enable_retail_package_selling: false,
        retail_shop_wholesale_store_stock: false,
        allow_negative_stock: false,
        stock_alert_mode: "per_product",
        stock_adjustment_approval_enabled: false,
        damage_write_off_approval_enabled: false,
      }),
    ).toMatchObject({
      default_receive_location: "shop",
      default_pos_sale_location: "shop",
      default_distribution_sale_location: "shop",
    });
  });

  it("keeps small-shop organizations on Shop despite stale or conflicting stock settings", () => {
    expect(
      availableStockLocations({
        deployment_profile: "small_shop",
        module_settings: {
          sales: {
            allow_sell_from_shop: true,
            allow_sell_from_store: true,
            retail_shop_wholesale_store_stock: true,
          },
        },
      }),
    ).toEqual(["shop"]);
  });

  it("allows explicit store stock independently of the sales source and preserves legacy defaults", () => {
    const legacy = inventoryFormFromApi({
      inventory: {
        allow_sell_from_shop: true,
        allow_sell_from_store: false,
      },
    });
    expect(legacy.enable_store_stock).toBeUndefined();
    expect(inventoryPayloadFromForm(legacy)).not.toHaveProperty("enable_store_stock");

    const enabled = inventoryFormFromApi({
      inventory: {
        allow_sell_from_shop: true,
        allow_sell_from_store: false,
        enable_store_stock: true,
      },
    });
    expect(availableStockLocations(enabled)).toEqual(["shop", "store"]);
    expect(availableSalesStockLocations(enabled)).toEqual(["shop"]);
    expect(inventoryPayloadFromForm(enabled).enable_store_stock).toBe(true);

    const disabled = inventoryFormFromApi({
      inventory: {
        allow_sell_from_shop: true,
        allow_sell_from_store: false,
        enable_store_stock: false,
      },
    });
    expect(availableStockLocations(disabled)).toEqual(["shop"]);
    expect(inventoryPayloadFromForm(disabled).enable_store_stock).toBe(false);
  });

  it("allows small-shop organizations to opt in to Store stock explicitly", () => {
    expect(
      availableStockLocations({
        deployment_profile: "small_shop",
        module_settings: { sales: { enable_store_stock: true } },
      }),
    ).toEqual(["shop", "store"]);
  });

  it("treats string false values as disabled location settings", () => {
    expect(
      availableStockLocations({
        module_settings: {
          sales: {
            allow_sell_from_shop: "true",
            allow_sell_from_store: "false",
            retail_shop_wholesale_store_stock: "false",
          },
        },
      }),
    ).toEqual(["shop"]);
  });

  it("limits store-only organizations to store", () => {
    const settings = { allow_sell_from_shop: false, allow_sell_from_store: true };

    expect(availableStockLocations(settings)).toEqual(["store"]);
    expect(stockLocationOptionsFor(settings).map((option) => option.value)).toEqual(["store"]);
  });

  it("keeps both locations for per-product retail and wholesale routing", () => {
    const settings = {
      allow_sell_from_shop: false,
      allow_sell_from_store: false,
      retail_shop_wholesale_store_stock: true,
    };

    expect(availableStockLocations(settings)).toEqual(["shop", "store"]);
    expect(singleStockLocation(settings)).toBeNull();
    expect(stockLocationOptionsFor(settings)).toHaveLength(2);
  });

  it("round-trips the organization retail package-selling switch", () => {
    const form = inventoryFormFromApi({
      inventory: {
        enable_retail_pricing: true,
        enable_retail_package_selling: true,
      },
    });

    expect(form.enable_retail_package_selling).toBe(true);
    expect(inventoryPayloadFromForm(form).enable_retail_package_selling).toBe(true);
    expect(
      inventoryPayloadFromForm({
        ...form,
        enable_retail_pricing: false,
      }).enable_retail_package_selling,
    ).toBe(false);
  });

  it("enables sell by amount by default with retail pricing and allows opting out", () => {
    const form = inventoryFormFromApi({
      inventory: { enable_retail_pricing: true },
    });
    expect(form.enable_sell_by_amount).toBe(true);
    expect(inventoryPayloadFromForm(form).enable_sell_by_amount).toBe(true);

    expect(
      inventoryPayloadFromForm({
        ...form,
        enable_sell_by_amount: false,
      }).enable_sell_by_amount,
    ).toBe(false);
    expect(
      inventoryFormFromApi({
        inventory: {
          enable_retail_pricing: true,
          enable_sell_by_amount: false,
        },
      }).enable_sell_by_amount,
    ).toBe(false);
  });
});
