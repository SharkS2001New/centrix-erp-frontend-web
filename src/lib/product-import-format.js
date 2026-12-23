/** Centrix product import columns (name-based linking; IDs are also accepted). */
export const RETAIL_PRODUCT_IMPORT_COLUMNS = [
  { key: "product_code", label: "Product code", aliases: ["sku", "item_code", "barcode", "code"] },
  { key: "product_name", label: "Product name", aliases: ["product", "name", "item", "item_name", "description", "item description"] },
  { key: "category_name", label: "Category" },
  { key: "subcategory_name", label: "Subcategory" },
  { key: "subcategory_id", label: "Subcategory ID" },
  { key: "measure_name", label: "Unit", aliases: ["uom", "unit_of_measure", "measurement_unit"] },
  { key: "unit_id", label: "Unit ID" },
  { key: "uom_label", label: "Unit of measure" },
  { key: "unit_price", label: "Retail price", aliases: ["unit_price", "selling_price", "price"] },
  { key: "last_cost_price", label: "Cost price", aliases: ["cost", "purchase_price"] },
  { key: "discount_type", label: "Discount type" },
  { key: "discount_percentage", label: "Discount percentage" },
  { key: "discount_value", label: "Discount value" },
  { key: "product_weight", label: "Product weight" },
  { key: "shelf_location", label: "Shelf location" },
  { key: "stock_in_shop", label: "Shop stock", aliases: ["shop_stock", "outlet_stock", "quantity", "qty"] },
  { key: "stock_in_store", label: "Store stock", aliases: ["store_stock", "storeroom_stock"] },
  { key: "batch_no", label: "Batch number", aliases: ["batch", "batch_number", "lot_number", "lot"] },
  { key: "expiry_date", label: "Expiry date", aliases: ["expiry", "batch_expiry", "expires_on"] },
  { key: "track_batch_expiry", label: "Track batch expiry", aliases: ["track_batch", "batch_tracking"] },
  { key: "reorder_point", label: "Reorder point" },
  { key: "supplier_name", label: "Supplier" },
  { key: "supplier_id", label: "Supplier ID" },
  { key: "vat_code", label: "VAT code" },
  { key: "vat_id", label: "VAT ID" },
  { key: "sell_on_retail", label: "Sell on retail" },
  { key: "sell_on_bar", label: "Sell on bar" },
  { key: "sell_on_hotel", label: "Sell on hotel / restaurant" },
];

/** School / uniform style & size catalogue — one name, many size rows, stock per size. */
export const STYLE_SIZE_PRODUCT_IMPORT_COLUMNS = [
  { key: "product_name", label: "Product name", aliases: ["product", "name", "item", "item_name", "description", "item description"] },
  { key: "size_label", label: "Size", aliases: ["size", "sizes"] },
  { key: "style_code", label: "Style code", aliases: ["style", "style_code"] },
  { key: "product_code", label: "Product code", aliases: ["sku", "item_code", "barcode", "code"] },
  { key: "category_name", label: "Category" },
  { key: "subcategory_name", label: "Subcategory" },
  { key: "subcategory_id", label: "Subcategory ID" },
  { key: "measure_name", label: "Unit", aliases: ["uom", "unit_of_measure", "measurement_unit"] },
  { key: "unit_id", label: "Unit ID" },
  { key: "uom_label", label: "Unit of measure" },
  { key: "unit_price", label: "Retail price", aliases: ["unit_price", "selling_price", "price"] },
  { key: "last_cost_price", label: "Cost price", aliases: ["cost", "purchase_price"] },
  { key: "shelf_location", label: "Shelf location" },
  { key: "stock_in_shop", label: "Shop stock", aliases: ["shop_stock", "outlet_stock", "quantity", "qty"] },
  { key: "stock_in_store", label: "Store stock", aliases: ["store_stock", "storeroom_stock"] },
  { key: "batch_no", label: "Batch number", aliases: ["batch", "batch_number", "lot_number", "lot"] },
  { key: "expiry_date", label: "Expiry date", aliases: ["expiry", "batch_expiry", "expires_on"] },
  { key: "track_batch_expiry", label: "Track batch expiry", aliases: ["track_batch", "batch_tracking"] },
  { key: "reorder_point", label: "Reorder point" },
  { key: "supplier_name", label: "Supplier" },
  { key: "supplier_id", label: "Supplier ID" },
  { key: "vat_code", label: "VAT code" },
  { key: "vat_id", label: "VAT ID" },
  { key: "sell_on_retail", label: "Sell on retail" },
];

const INTERMEDIARY_PRICE_COLUMN = {
  key: "intermediary_wholesale_price",
  label: "Intermediary price",
  aliases: ["intermediary_price", "sales_rep_price", "rep_price"],
};

export const MENU_PRODUCT_IMPORT_COLUMNS = [
  { key: "product_code", label: "Product code", aliases: ["sku", "item_code", "barcode", "code"] },
  { key: "product_name", label: "Product name", aliases: ["product", "name", "item", "item_name", "description"] },
  { key: "category_name", label: "Category" },
  { key: "subcategory_name", label: "Subcategory" },
  { key: "subcategory_id", label: "Subcategory ID" },
  { key: "measure_name", label: "Unit", aliases: ["uom", "unit_of_measure", "measurement_unit"] },
  { key: "unit_id", label: "Unit ID" },
  { key: "uom_label", label: "Unit of measure" },
  { key: "unit_price", label: "Retail price", aliases: ["unit_price", "selling_price", "price"] },
  { key: "last_cost_price", label: "Cost price", aliases: ["cost", "purchase_price"] },
  { key: "shelf_location", label: "Storeroom shelf" },
  { key: "stock_in_shop", label: "Outlet stock", aliases: ["shop_stock", "shop stock", "outlet_stock"] },
  { key: "stock_in_store", label: "Storeroom stock", aliases: ["store_stock", "store stock", "storeroom_stock"] },
  { key: "batch_no", label: "Batch number", aliases: ["batch", "batch_number", "lot_number", "lot"] },
  { key: "expiry_date", label: "Expiry date", aliases: ["expiry", "batch_expiry", "expires_on"] },
  { key: "track_batch_expiry", label: "Track batch expiry", aliases: ["track_batch", "batch_tracking"] },
  { key: "reorder_point", label: "Reorder point" },
  { key: "vat_code", label: "VAT code" },
  { key: "vat_id", label: "VAT ID" },
  { key: "sell_on_bar", label: "Sell on bar" },
  { key: "sell_on_hotel", label: "Sell on hotel / restaurant" },
];

const BATCH_IMPORT_COLUMN_KEYS = new Set(["batch_no", "expiry_date", "track_batch_expiry"]);

/**
 * @param {{ includeShelfLocation?: boolean, hotelCatalogue?: boolean, styleSizeCatalogue?: boolean, intermediaryPriceEnabled?: boolean, batchTrackingEnabled?: boolean, extraAttributes?: Array<{ attribute_key: string, label: string }> }} [options]
 */
export function productImportColumns({
  includeShelfLocation = true,
  hotelCatalogue = false,
  styleSizeCatalogue = false,
  intermediaryPriceEnabled = false,
  batchTrackingEnabled = false,
  extraAttributes = [],
} = {}) {
  const columns = hotelCatalogue
    ? MENU_PRODUCT_IMPORT_COLUMNS
    : styleSizeCatalogue
      ? STYLE_SIZE_PRODUCT_IMPORT_COLUMNS
      : RETAIL_PRODUCT_IMPORT_COLUMNS;
  const selectedColumns = columns.filter((column) => (
    (includeShelfLocation || column.key !== "shelf_location")
    && (intermediaryPriceEnabled || column.key !== INTERMEDIARY_PRICE_COLUMN.key)
    && (batchTrackingEnabled || !BATCH_IMPORT_COLUMN_KEYS.has(column.key))
  )).concat(
    intermediaryPriceEnabled && !hotelCatalogue ? [INTERMEDIARY_PRICE_COLUMN] : [],
  );
  const normalizeHeader = (value) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, "_");
  const usedHeaders = new Set(
    selectedColumns.flatMap((column) => [
      column.key,
      column.label,
      ...(column.aliases ?? []),
    ]).map(normalizeHeader),
  );
  const customColumns = extraAttributes
    .filter((attribute) => String(attribute?.attribute_key ?? "").trim())
    .map((attribute) => {
      const attributeKey = String(attribute.attribute_key).trim();
      const importKey = `extra_attribute__${attributeKey}`;
      const originalLabel = String(attribute.label ?? attributeKey).trim();
      const label = usedHeaders.has(normalizeHeader(originalLabel))
        ? `Custom: ${originalLabel}`
        : originalLabel;
      const aliases = usedHeaders.has(normalizeHeader(attributeKey)) ? [] : [attributeKey];
      usedHeaders.add(normalizeHeader(importKey));
      usedHeaders.add(normalizeHeader(label));
      for (const alias of aliases) usedHeaders.add(normalizeHeader(alias));
      return { key: importKey, label, aliases };
    });

  return [...selectedColumns, ...customColumns];
}

export function parseProductImportPrice(value, label) {
  if (value == null || String(value).trim() === "") return null;

  const amount = Number(String(value).replace(/[\s,]/g, ""));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(`${label} must be a non-negative number.`);
  }
  return amount;
}

export function normalizeProductImportPrices(row, requireIntermediaryPrices = false) {
  const prices = {
    unit_price: parseProductImportPrice(row.unit_price, "Retail price"),
    last_cost_price: parseProductImportPrice(row.last_cost_price, "Cost price"),
    intermediary_wholesale_price: parseProductImportPrice(
      row.intermediary_wholesale_price,
      "Intermediary price",
    ),
  };

  if (requireIntermediaryPrices) {
    for (const [key, label] of [
      ["unit_price", "Retail price"],
      ["last_cost_price", "Cost price"],
      ["intermediary_wholesale_price", "Intermediary price"],
    ]) {
      if (prices[key] === null) {
        throw new Error(`${label} is required when intermediary pricing is enabled.`);
      }
    }
  }

  return {
    unit_price: prices.unit_price ?? 0,
    ...(prices.last_cost_price === null ? {} : { last_cost_price: prices.last_cost_price }),
    ...(prices.intermediary_wholesale_price === null
      ? {}
      : { intermediary_wholesale_price: prices.intermediary_wholesale_price }),
  };
}

export function normalizeProductImportExpiryDate(value) {
  if (value == null || String(value).trim() === "") return "";

  const text = String(value).trim();
  const isoDate = text.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s].*)?$/);
  if (isoDate) return isoDate[1];

  const slash = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slash) {
    const day = slash[1].padStart(2, "0");
    const month = slash[2].padStart(2, "0");
    return `${slash[3]}-${month}-${day}`;
  }

  const serial = Number(text);
  if (Number.isFinite(serial) && serial > 20000 && serial < 80000) {
    const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
    return new Date(utc).toISOString().slice(0, 10);
  }

  throw new Error("Expiry date must be a valid date (YYYY-MM-DD).");
}
