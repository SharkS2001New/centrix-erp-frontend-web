/**
 * Hotel & Hospitality catalogue mode — separate from Retail & Distribution W/R pricing.
 * Style & size catalogue is an org-level product model for uniforms / apparel.
 */

export const PRODUCT_CATALOGUE_MODE_STANDARD = "standard";
export const PRODUCT_CATALOGUE_MODE_STYLE_SIZE = "style_size";

/** @deprecated Prefer BUSINESS_STOCK_SETUP_OPTIONS for platform UI. */
export const PRODUCT_CATALOGUE_MODE_OPTIONS = [
  { value: PRODUCT_CATALOGUE_MODE_STANDARD, label: "Normal Business setup" },
  { value: PRODUCT_CATALOGUE_MODE_STYLE_SIZE, label: "Size setup" },
];

/** Platform org setup: one dropdown dual-writes catalogue mode + IMEI capability. */
export const BUSINESS_STOCK_SETUP_NORMAL = "normal";
export const BUSINESS_STOCK_SETUP_SIZE = "size";
export const BUSINESS_STOCK_SETUP_IMEI = "imei";

export const BUSINESS_STOCK_SETUP_OPTIONS = [
  {
    value: BUSINESS_STOCK_SETUP_NORMAL,
    label: "Normal Business setup",
    catalogueMode: PRODUCT_CATALOGUE_MODE_STANDARD,
    serializedInventory: false,
    description: "Standard products and quantity stock. Default for most shops.",
  },
  {
    value: BUSINESS_STOCK_SETUP_SIZE,
    label: "Size setup",
    catalogueMode: PRODUCT_CATALOGUE_MODE_STYLE_SIZE,
    serializedInventory: false,
    description: "Uniforms and apparel: one product name with sizes, stock per size.",
  },
  {
    value: BUSINESS_STOCK_SETUP_IMEI,
    label: "IMEI setup",
    catalogueMode: PRODUCT_CATALOGUE_MODE_STANDARD,
    serializedInventory: true,
    description: "Phones and devices: register and sell individual units by IMEI.",
  },
];

/**
 * Derive the platform setup dropdown value from persisted org fields.
 * @param {{ productCatalogueMode?: string|null, serializedInventoryEnabled?: boolean }} input
 */
export function resolveBusinessStockSetup({
  productCatalogueMode = PRODUCT_CATALOGUE_MODE_STANDARD,
  serializedInventoryEnabled = false,
} = {}) {
  if (String(productCatalogueMode).trim().toLowerCase() === PRODUCT_CATALOGUE_MODE_STYLE_SIZE) {
    return BUSINESS_STOCK_SETUP_SIZE;
  }
  if (serializedInventoryEnabled) {
    return BUSINESS_STOCK_SETUP_IMEI;
  }
  return BUSINESS_STOCK_SETUP_NORMAL;
}

/**
 * @param {string} setup
 * @returns {{ product_catalogue_mode: string, serialized_inventory_enabled: boolean }}
 */
export function applyBusinessStockSetup(setup) {
  const option =
    BUSINESS_STOCK_SETUP_OPTIONS.find((row) => row.value === setup) ?? BUSINESS_STOCK_SETUP_OPTIONS[0];
  return {
    product_catalogue_mode: option.catalogueMode,
    serialized_inventory_enabled: option.serializedInventory,
  };
}

/** Default school-uniform size chips for style create forms. */
export const DEFAULT_STYLE_SIZE_OPTIONS = [
  "18", "20", "22", "23", "24", "25", "26", "28", "30", "32", "34", "36",
];

/**
 * @param {object | null | undefined} capabilities
 * @param {object | null | undefined} organization
 */
export function productCatalogueMode(capabilities, organization = null) {
  const raw =
    capabilities?.product_catalogue_mode ??
    organization?.product_catalogue_mode ??
    PRODUCT_CATALOGUE_MODE_STANDARD;
  return String(raw).trim().toLowerCase() === PRODUCT_CATALOGUE_MODE_STYLE_SIZE
    ? PRODUCT_CATALOGUE_MODE_STYLE_SIZE
    : PRODUCT_CATALOGUE_MODE_STANDARD;
}

/**
 * @param {object | null | undefined} capabilities
 * @param {object | null | undefined} organization
 */
export function isStyleSizeCatalogue(capabilities, organization = null) {
  return productCatalogueMode(capabilities, organization) === PRODUCT_CATALOGUE_MODE_STYLE_SIZE;
}

export function styleSizePickerRequest(product, styleSizeCatalogue) {
  const styleCode = String(product?.style_code ?? "").trim();
  if (!styleSizeCatalogue || !styleCode) return null;
  return {
    styleCode,
    styleName: String(product?.product_name ?? ""),
  };
}

/**
 * Receipt / cart / report label: "Fleece Jacket · Size 24".
 * @param {{ product_name?: string, size_label?: string|null, style_code?: string|null, product_code?: string, product?: object }} product
 * @param {Map<string, object>|null} productByCode
 */
export function productDisplayName(product, productByCode = null) {
  const nested = product?.product && typeof product.product === "object" ? product.product : null;
  const catalogProduct = productByCode?.get?.(String(product?.product_code ?? "")) ?? null;
  const name =
    String(
      product?.product_name ??
        nested?.product_name ??
        catalogProduct?.product_name ??
        product?.product_code ??
        "",
    ).trim() || "Product";
  const size = String(
    product?.size_label ?? nested?.size_label ?? catalogProduct?.size_label ?? "",
  ).trim();
  if (!size || name.includes(`Size ${size}`)) return name;
  return `${name} · Size ${size}`;
}

/**
 * Report / export product label from flat or nested product rows.
 * @param {object | null | undefined} row
 */
export function reportProductLabel(row) {
  if (!row || typeof row !== "object") return "—";
  const nested = row.product && typeof row.product === "object" ? row.product : null;
  const name = String(row.product_name ?? nested?.product_name ?? row.description ?? "").trim();
  const size = String(row.size_label ?? nested?.size_label ?? "").trim();
  const code = String(row.product_code ?? nested?.product_code ?? "").trim();
  if (!name && !size) return code || "—";
  return productDisplayName({ product_name: name || code || "Product", size_label: size });
}

/**
 * Group flat product rows by style_code for list UIs.
 * @param {Array<object>} products
 * @returns {Array<{ key: string, style_code: string|null, product_name: string, unit_price: number, products: object[] }>}
 */
export function groupProductsByStyle(products) {
  const groups = new Map();
  for (const product of products || []) {
    const style = String(product?.style_code ?? "").trim();
    const key = style || `sku:${product?.product_code}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        style_code: style || null,
        product_name: product?.product_name || "",
        unit_price: Number(product?.unit_price) || 0,
        products: [],
      });
    }
    groups.get(key).products.push(product);
  }
  return [...groups.values()];
}

/**
 * Search rows for style-size catalogues: one representative per style, while
 * retaining the concrete SKU codes for selection and highlighting.
 * @param {Array<object>} products
 * @param {boolean} styleSizeCatalogue
 */
export function groupProductSearchResults(products, styleSizeCatalogue = false) {
  const rows = [];
  const styles = new Map();
  for (const product of products || []) {
    const styleCode = String(product?.style_code ?? "").trim();
    if (!styleSizeCatalogue || !styleCode) {
      rows.push({
        key: `sku:${product?.product_code}`,
        product,
        styleCode: null,
        isStyleGroup: false,
        productCodes: [String(product?.product_code ?? "")],
      });
      continue;
    }

    const key = styleCode.toLowerCase();
    const existing = styles.get(key);
    if (existing) {
      existing.productCodes.push(String(product?.product_code ?? ""));
      continue;
    }
    const row = {
      key: `style:${key}`,
      product,
      styleCode,
      isStyleGroup: true,
      productCodes: [String(product?.product_code ?? "")],
    };
    styles.set(key, row);
    rows.push(row);
  }
  return rows;
}


/**
 * @param {object | null | undefined} capabilities
 * @param {string | null | undefined} workspaceId
 */
export function isHotelCatalogueContext(capabilities, workspaceId = null) {
  if (workspaceId === "hospitality_backoffice") return true;
  if (capabilities?.industry === "hospitality") return true;
  if (capabilities?.deployment_profile === "hotel_bar") return true;
  return false;
}

function asBool(value) {
  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value == null) return false;
  const raw = String(value).trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

/**
 * Product photos only (not customers). Hotel default on; retail/wholesale when
 * Platform Admin enables "Show product images" (or require images) for the org.
 *
 * @param {object | null | undefined} capabilities
 * @param {string | null | undefined} workspaceId
 */
export function productImagesEnabled(capabilities, workspaceId = null) {
  if (isHotelCatalogueContext(capabilities, workspaceId)) return true;
  if (asBool(capabilities?.as_mobile_show_images)) return true;
  if (asBool(capabilities?.require_product_images)) return true;
  const sales = capabilities?.module_settings?.sales;
  if (sales && typeof sales === "object") {
    if (asBool(sales.as_mobile_show_images)) return true;
    if (asBool(sales.require_product_images)) return true;
  }
  return false;
}

export function hotelCatalogueListCopy() {
  return {
    title: "Menu products",
    subtitle: "Hotel menu items for Hotel POS — Bar and restaurant channels, stock, and pricing.",
    addLabel: "Add menu product",
  };
}

export function retailCatalogueListCopy() {
  return {
    title: "Products",
    subtitle: "Manage catalogue items, pricing and stock levels",
    addLabel: "Add product",
  };
}

/** Shop/store are retail terms. Hotel catalogues use outlet (FOH) and storeroom (BOH). */
export function catalogueStockColumnLabels(hotelCatalogue = false) {
  if (hotelCatalogue) {
    return {
      shop: "Outlet",
      store: "Storeroom",
      shopLong: "Outlet",
      storeLong: "Storeroom",
      shopExport: "Outlet stock",
      storeExport: "Storeroom stock",
      shopCost: "Outlet cost",
      storeCost: "Storeroom cost",
      shopValue: "Outlet value",
      storeValue: "Storeroom value",
      filterHint: "Outlet, storeroom, and stock filters use",
    };
  }
  return {
    shop: "Shop",
    store: "Store",
    shopLong: "Shop",
    storeLong: "Store / warehouse",
    shopExport: "Shop stock",
    storeExport: "Store stock",
    shopCost: "Shop cost",
    storeCost: "Store cost",
    shopValue: "Shop value",
    storeValue: "Store value",
    filterHint: "Shop, store, and stock filters use",
  };
}
