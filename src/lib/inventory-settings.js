export const INVENTORY_LOCATION_OPTIONS = [
  { value: "shop", label: "Shop (branch POS)" },
  { value: "store", label: "Store (central warehouse)" },
];

function salesSettingsFrom(source) {
  if (!source || typeof source !== "object") return null;
  if (source.module_settings?.sales) return source.module_settings.sales;
  if (source.sales && typeof source.sales === "object") return source.sales;
  if (source.inventory && typeof source.inventory === "object") return source.inventory;
  return source;
}

function settingEnabled(value) {
  if (typeof value === "string") {
    return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
  }
  return value === true || value === 1;
}

export function isSerializedInventoryEnabled(source) {
  return Boolean(salesSettingsFrom(source)?.serialized_inventory_enabled);
}

export function isReceiveBatchTrackingEnabled(source) {
  const inventory = source?.module_settings?.inventory ?? source?.inventory ?? null;
  return settingEnabled(inventory?.enable_receive_batch_tracking);
}

export function availableStockLocations(source) {
  const sales = salesSettingsFrom(source);
  if (sales && Object.prototype.hasOwnProperty.call(sales, "enable_store_stock")) {
    return settingEnabled(sales.enable_store_stock) ? ["shop", "store"] : ["shop"];
  }

  return availableSalesStockLocations(source);
}

export function availableSalesStockLocations(source) {
  const sales = salesSettingsFrom(source);
  if (String(source?.deployment_profile ?? "").trim().toLowerCase() === "small_shop") {
    return ["shop"];
  }
  if (!sales) return ["shop", "store"];
  if (settingEnabled(sales.retail_shop_wholesale_store_stock)) return ["shop", "store"];

  const allowShop =
    Object.prototype.hasOwnProperty.call(sales, "allow_sell_from_shop")
      ? settingEnabled(sales.allow_sell_from_shop)
      : true;
  const allowStore = settingEnabled(sales.allow_sell_from_store);
  if (allowShop && allowStore) return ["shop", "store"];
  if (allowStore) return ["store"];
  return ["shop"];
}

export function singleStockLocation(source) {
  const locations = availableStockLocations(source);
  return locations.length === 1 ? locations[0] : null;
}

export function stockLocationOptionsFor(source, options = INVENTORY_LOCATION_OPTIONS) {
  const available = new Set(availableStockLocations(source));
  return options.filter((option) => !["shop", "store"].includes(option.value) || available.has(option.value));
}

export function defaultStockLocation(source, fallback = "shop") {
  const locations = availableStockLocations(source);
  const single = locations.length === 1 ? locations[0] : null;
  if (single) return single;
  return locations.includes(fallback) ? fallback : locations[0];
}

export const STOCK_ALERT_MODE_OPTIONS = [
  { value: "per_product", label: "Per product reorder point" },
  { value: "global", label: "Global threshold only" },
  { value: "both", label: "Both per product and global" },
];

export function inventoryFormFromApi(res) {
  const inv = res?.inventory ?? {};
  const enableRetailPricing = Boolean(inv.enable_retail_pricing);
  const form = {
    default_receive_location: inv.default_receive_location === "shop" ? "shop" : "store",
    default_pos_sale_location: inv.default_pos_sale_location === "store" ? "store" : "shop",
    default_distribution_sale_location:
      inv.default_distribution_sale_location === "shop" ? "shop" : "store",
    allow_sell_from_shop: Boolean(inv.allow_sell_from_shop),
    allow_sell_from_store: Boolean(inv.allow_sell_from_store),
    ...(Object.prototype.hasOwnProperty.call(inv, "enable_store_stock")
      ? { enable_store_stock: Boolean(inv.enable_store_stock) }
      : {}),
    enable_retail_pricing: enableRetailPricing,
    enable_retail_package_selling: Boolean(inv.enable_retail_package_selling),
    enable_sell_by_amount:
      enableRetailPricing && (inv.enable_sell_by_amount == null ? true : Boolean(inv.enable_sell_by_amount)),
    retail_shop_wholesale_store_stock: Boolean(inv.retail_shop_wholesale_store_stock),
    allow_negative_stock: Boolean(inv.allow_negative_stock),
    stock_alert_mode: ["per_product", "global", "both"].includes(inv.stock_alert_mode)
      ? inv.stock_alert_mode
      : "per_product",
    global_low_stock_threshold:
      inv.global_low_stock_threshold != null && inv.global_low_stock_threshold !== ""
        ? String(inv.global_low_stock_threshold)
        : "",
    stock_adjustment_approval_enabled: Boolean(inv.stock_adjustment_approval_enabled),
    stock_transfer_approval_enabled: Boolean(inv.stock_transfer_approval_enabled),
    branch_transfer_acceptance_enabled: Boolean(inv.branch_transfer_acceptance_enabled),
    damage_write_off_approval_enabled: Boolean(inv.damage_write_off_approval_enabled),
  };

  const onlyLocation = singleStockLocation(form);
  if (onlyLocation) {
    form.default_receive_location = onlyLocation;
    form.default_pos_sale_location = onlyLocation;
    form.default_distribution_sale_location = onlyLocation;
  }

  return form;
}

export function inventoryPayloadFromForm(form) {
  const onlyLocation = singleStockLocation(form);
  const payload = {
    default_receive_location: onlyLocation ?? form.default_receive_location,
    default_pos_sale_location: onlyLocation ?? form.default_pos_sale_location,
    default_distribution_sale_location: onlyLocation ?? form.default_distribution_sale_location,
    allow_sell_from_shop: Boolean(form.allow_sell_from_shop),
    allow_sell_from_store: Boolean(form.allow_sell_from_store),
    enable_retail_pricing: Boolean(form.enable_retail_pricing),
    enable_retail_package_selling: Boolean(
      form.enable_retail_pricing && form.enable_retail_package_selling,
    ),
    enable_sell_by_amount: Boolean(
      form.enable_retail_pricing && form.enable_sell_by_amount,
    ),
    retail_shop_wholesale_store_stock: Boolean(form.retail_shop_wholesale_store_stock),
    allow_negative_stock: Boolean(form.allow_negative_stock),
    stock_alert_mode: form.stock_alert_mode,
    stock_adjustment_approval_enabled: Boolean(form.stock_adjustment_approval_enabled),
    stock_transfer_approval_enabled: Boolean(form.stock_transfer_approval_enabled),
    branch_transfer_acceptance_enabled: Boolean(form.branch_transfer_acceptance_enabled),
    damage_write_off_approval_enabled: Boolean(form.damage_write_off_approval_enabled),
  };
  if (typeof form.enable_store_stock === "boolean") {
    payload.enable_store_stock = form.enable_store_stock;
  }
  if (form.global_low_stock_threshold !== "") {
    payload.global_low_stock_threshold = Number(form.global_low_stock_threshold) || 0;
  } else {
    payload.global_low_stock_threshold = null;
  }
  return payload;
}
