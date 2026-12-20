import {
  linePrice,
  linePriceForTier,
  normalizeTierPriceMode,
  smallUnitsPerLevel,
  tierForQuantity,
  tiersForRetailPackage,
  tiersWithPriceMode,
  wholesalePriceAtMeasureLevel,
  wholesalePricePerSmallUnit,
  wholesaleTierBaseAtMeasureLevel,
} from "@/lib/retail-pricing";
import {
  evaluatePricingFormula,
  DEFAULT_PRICING_FORMULAS,
  normalizePricingFormulas,
  buildRouteFormulaVars,
} from "@/lib/pricing-formula";
import { formatSaleKes } from "@/lib/sale-currency";
import { lineProductVat } from "@/lib/sales-vat";
import {
  baseToDisplayQty,
  displayToBaseQty,
  formatDisplayQty,
  formatPosCartQty,
  uomConversionFactor,
} from "@/lib/stock-uom";
import {
  fullPackageLabel,
  measureLevelLabel,
  smallPackagingLabel,
  uomIsFullPackageOnly,
  uomHasFullPack,
  uomHasMiddlePack,
  uomSmallUnitIsWholeNumber,
} from "@/lib/uom-packaging";
import {
  finalizePosDisplayUnitPrice,
  finalizePosLineAmount,
} from "@/lib/pos-cash-round";

/** POS session is selling at retail when the cashier toggles it on. */
export function isPosRetailSession(sellWholesale) {
  return !sellWholesale;
}

export function productSellsRetail(product) {
  const value = product?.sell_on_retail;
  return value === true || value === 1 || value === "1";
}

export function productSellsByAmount(product) {
  const value = product?.sell_by_amount;
  return value === true || value === 1 || value === "1";
}

export function shouldUseMixtureForBelowMinimumAmount({
  mixturesEnabled,
  product,
  amount,
  minimumAmount,
}) {
  const enteredAmount = Number(amount);
  const minimum = Number(minimumAmount);
  return Boolean(
    mixturesEnabled &&
      productSellsByAmount(product) &&
      !product?.track_imei &&
      Number.isFinite(enteredAmount) &&
      enteredAmount > 0 &&
      Number.isFinite(minimum) &&
      enteredAmount < minimum,
  );
}

/** Wholesale-only products always price as wholesale even when F12 retail is on. */
export function effectivePosSellWholesale(sellWholesale, product) {
  if (productSellsByAmount(product)) return false;
  if (!productSellsRetail(product)) return true;
  return Boolean(sellWholesale);
}

/**
 * Cart/API `on_wholesale_retail` flag — mirrors backend HandlesPricing::isRetailLine gate.
 */
export function posLineWholesaleRetailFlag(product, sellWholesale, computedIsRetail, posSalesConfig) {
  if (productSellsByAmount(product)) return true;
  if (!productSellsRetail(product)) return false;
  if (posSalesConfig?.perLineStockRouting) {
    return sellWholesale === false;
  }
  return Boolean(computedIsRetail);
}

/** Product has retail package tiers configured. */
export function productHasRetailTiers(retailPackage) {
  return tiersForRetailPackage(retailPackage).length > 0;
}

export function retailPackageOnlyMeasureOptions(product) {
  const uom = product?.uom ?? null;
  const options = [];
  if (!uomIsFullPackageOnly(uom)) {
    options.push({ level: "small", label: smallPackagingLabel(uom) });
  }
  if (uomHasMiddlePack(uom)) {
    options.push({ level: "middle", label: measureLevelLabel(uom, "middle") });
  }
  return options;
}

export function productSellsRetailPackagesOnly(
  product,
  retailPackage,
  retailPackageSellingEnabled = true,
) {
  if (
    !retailPackageSellingEnabled ||
    retailPackage?.organization_retail_package_selling_enabled === false ||
    product?.retail_package?.organization_retail_package_selling_enabled === false
  ) {
    return false;
  }
  const value =
    retailPackage?.sell_retail_packages_only ??
    product?.retail_package?.sell_retail_packages_only;
  return value === true || value === 1 || value === "1";
}

export function retailPackageQuantityOptions(
  product,
  retailPackage = null,
  retailPackageSellingEnabled = true,
) {
  if (
    !retailPackageSellingEnabled ||
    retailPackage?.organization_retail_package_selling_enabled === false ||
    product?.retail_package?.organization_retail_package_selling_enabled === false
  ) {
    return [];
  }
  const settings = retailPackage ?? product?.retail_package;
  if (!productSellsRetail(product) || productSellsByAmount(product)) {
    return [];
  }

  const options = (Array.isArray(settings?.quantity_options) ? settings.quantity_options : [])
    .filter((option) =>
      ["small", "middle"].includes(String(option?.unit ?? "")) &&
      String(option?.label ?? "").trim() !== "" &&
      Number(option?.units_per_package) > 0,
    )
    .map((option) => ({
      unit: String(option.unit),
      label: String(option.label).trim(),
      units_per_package: Number(option.units_per_package),
    }));
  return options.some(
    (option) => option.unit !== "small" && option.units_per_package > 1,
  )
    ? options
    : [];
}

export function defaultRetailPackageQuantityUnit(
  product,
  retailPackage = null,
  retailPackageSellingEnabled = true,
) {
  const options = retailPackageQuantityOptions(product, retailPackage, retailPackageSellingEnabled);
  const packagesOnly = productSellsRetailPackagesOnly(
    product,
    retailPackage,
    retailPackageSellingEnabled,
  );
  if (packagesOnly) {
    return options.find((option) => option.unit === "middle")?.unit ?? null;
  }
  return options.find((option) => option.unit === "small")?.unit ??
    options[0]?.unit ??
    null;
}

/** Retail tier pricing applies for this product in the current POS session. */
export function usesPosRetailPricing(sellWholesale, product, retailPackage) {
  return (
    !productSellsByAmount(product) &&
    isPosRetailSession(sellWholesale)
    && productSellsRetail(product)
    && productHasRetailTiers(retailPackage)
  );
}

/** Default POS quantity: 1 wholesale pack or 1 small unit in retail session. */
export function defaultPosEntryQty(product, sellWholesale, retailPackage = null) {
  if (productSellsByAmount(product)) return "";
  return "1";
}

function formatTierRange(tier, smallLabel) {
  const to = tier.max_qty == null ? "∞" : tier.max_qty;
  return `${tier.min_qty}–${to} ${smallLabel}`;
}

/**
 * Label + hint for the single quantity field (cashier never picks package manually).
 */
export function posQuantityFieldMeta(
  product,
  sellWholesale,
  retailPackage = null,
  entryQty = "1",
  retailMeasureLevel = "full",
  retailQuantityUnit = null,
  retailPackageSellingEnabled = true,
) {
  const uom = product?.uom ?? null;
  const factor = uomConversionFactor(uom);
  const retailPricing = usesPosRetailPricing(sellWholesale, product, retailPackage);
  const tiers = tiersForRetailPackage(retailPackage, uom);

  if (productSellsByAmount(product)) {
    const small = smallPackagingLabel(uom);
    const minimumAmount = Number(product?.sell_by_amount_price ?? 0);
    return {
      label: "Customer amount (KES)",
      unit: "KES",
      hint: `Minimum ${formatSaleKes(minimumAmount)}. Enter the VAT-inclusive amount; stock is deducted in ${small}.`,
      min: minimumAmount > 0 ? String(minimumAmount) : "0",
      step: "0.01",
    };
  }

  const quantityOptions = retailPackageQuantityOptions(
    product,
    retailPackage,
    retailPackageSellingEnabled,
  );
  if (isPosRetailSession(sellWholesale) && quantityOptions.length > 0) {
    const option =
      quantityOptions.find((item) => item.unit === retailQuantityUnit) ??
      quantityOptions.find(
        (item) =>
          item.unit ===
          (productSellsRetailPackagesOnly(product, retailPackage, retailPackageSellingEnabled)
            ? "full"
            : "small"),
      ) ??
      quantityOptions[0];
    const packageOnly = productSellsRetailPackagesOnly(
      product,
      retailPackage,
      retailPackageSellingEnabled,
    );
    return {
      label: `Quantity (${option.label})`,
      unit: option.label,
      hint: `Enter ${packageOnly ? "whole " : ""}${option.label} quantities; stock is deducted in ${smallPackagingLabel(uom)}.`,
      min: packageOnly ? "1" : "0.001",
      step: packageOnly ? "1" : "any",
      quantityOptions,
      retailQuantityUnit: option.unit,
    };
  }

  if (
    product &&
    isPosRetailSession(sellWholesale) &&
    productSellsRetailPackagesOnly(product, retailPackage, retailPackageSellingEnabled)
  ) {
    const option =
      retailPackageOnlyMeasureOptions(product).find(
        (item) => item.level === retailMeasureLevel,
      ) ?? retailPackageOnlyMeasureOptions(product)[0];
    return {
      label: `Quantity (${option?.label ?? "package"})`,
      unit: option?.label ?? "package",
      hint: `Enter whole ${option?.label ?? "package"} quantities; stock is deducted in ${smallPackagingLabel(uom)}.`,
      min: "1",
      step: "1",
      packageOptions: retailPackageOnlyMeasureOptions(product),
      measureLevel: option?.level ?? "full",
    };
  }

  if (isPosRetailSession(sellWholesale) && !product) {
    return {
      label: "Quantity",
      unit: "",
      hint: "Select a product — retail tier sets the selling unit and price",
      step: "any",
    };
  }

  if (isPosRetailSession(sellWholesale) && product && !tiers.length) {
    const small = smallPackagingLabel(uom);
    return {
      label: `Quantity (${small})`,
      unit: small,
      hint: "No retail tiers for this product — wholesale pricing applies",
      step: uomSmallUnitIsWholeNumber(uom) ? "1" : "any",
    };
  }

  if (!retailPricing) {
    const fullOnly = uomIsFullPackageOnly(uom);
    const unit = fullOnly || factor > 1 ? fullPackageLabel(uom) : smallPackagingLabel(uom);
    const small = smallPackagingLabel(uom);
    return {
      label: `Quantity (${unit})`,
      unit,
      hint: fullOnly
        ? `Wholesale — count in ${unit} only`
        : factor > 1
          ? `Wholesale — each count is 1 ${unit}; stock is recorded in ${small}`
          : `Wholesale — count in ${unit}`,
      step: uomSmallUnitIsWholeNumber(uom) || fullOnly ? "1" : "any",
    };
  }

  const small = smallPackagingLabel(uom);
  const qty = Math.max(0, Number(entryQty) || 0);
  const tierQty = qty > 0 ? qty : 1;
  const tier = tierForQuantity(tiers, qty) ?? tierForQuantity(tiers, tierQty);
  const sellUnit = tier
    ? measureLevelLabel(uom, tier.measure_level || "small")
    : small;

  return {
    label: `Quantity (${small})`,
    unit: small,
    hint: tier
      ? `Retail tier ${formatTierRange(tier, small)} → sold as ${sellUnit}`
      : `Retail — enter ${small}; stock is recorded in ${small}`,
    step: uomSmallUnitIsWholeNumber(uom) ? "1" : "any",
  };
}

/**
 * Resolve a single cashier quantity into base stock units, wholesale pack qty,
 * retail tier, and the measure level / package label to show.
 *
 * `baseQty` is always in the smallest UOM (kg, pcs, …) — this is what cart lines,
 * sales, and stock ledger use. Display labels (e.g. "1 bag") are derived from baseQty.
 *
 * F12 retail session: the number the cashier types is always small units (never × factor).
 * Wholesale session: the number is full packs when conversion_factor > 1.
 */
export function resolvePosQuantity(
  entryQty,
  product,
  retailPackage,
  sellWholesale,
  retailMeasureLevel = "full",
  retailQuantityUnit = null,
  retailPackageSellingEnabled = true,
) {
  const uom = product?.uom ?? null;
  const factor = uomConversionFactor(uom);
  const qty = Math.max(0, Number(entryQty) || 0);
  const tiers = tiersForRetailPackage(retailPackage, uom);
  const retailSession = isPosRetailSession(sellWholesale);

  if (productSellsByAmount(product)) {
    const referenceQuantity = Number(product?.sell_by_amount_quantity ?? 0);
    const referencePrice = Number(product?.sell_by_amount_price ?? 0);
    const baseQty =
      referenceQuantity > 0 && referencePrice > 0
        ? Math.round((qty / referencePrice) * referenceQuantity * 10000) / 10000
        : 0;
    return {
      baseQty,
      packQty: factor > 0 ? baseQty / factor : 0,
      measureLevel: "small",
      packagingLabel: smallPackagingLabel(uom),
      tier: null,
      isRetail: true,
      pricingRetail: false,
      retailSession: true,
    };
  }

  const selectedQuantityOption =
    retailSession
      ? retailPackageQuantityOptions(
          product,
          retailPackage,
          retailPackageSellingEnabled,
        ).find(
          (option) => option.unit === retailQuantityUnit,
        )
      : null;
  if (selectedQuantityOption) {
    const baseQty = qty * selectedQuantityOption.units_per_package;
    const tierExact = tierForQuantity(tiers, baseQty);
    const tierQty = baseQty > 0 ? baseQty : 1;
    const activeTier =
      tierExact ??
      (tiers.length > 0
        ? tierForQuantity(tiers, tierQty, { extendPastMax: true })
        : null);
    return {
      baseQty,
      packQty: qty,
      measureLevel: selectedQuantityOption.unit,
      packagingLabel: selectedQuantityOption.label,
      tier: activeTier,
      isRetail: true,
      pricingRetail: Boolean(activeTier),
      retailSession: true,
      retailPackageQuantity: true,
      retailQuantityUnit: selectedQuantityOption.unit,
    };
  }

  if (
    retailSession &&
    productSellsRetailPackagesOnly(product, retailPackage, retailPackageSellingEnabled)
  ) {
    const options = retailPackageOnlyMeasureOptions(product);
    const selected =
      options.find((option) => option.level === retailMeasureLevel) ?? options[0];
    if (!selected) {
      return {
        baseQty: 0,
        packQty: 0,
        measureLevel: "small",
        packagingLabel: smallPackagingLabel(uom),
        tier: null,
        isRetail: true,
        pricingRetail: false,
        retailSession: true,
      };
    }
    const unitsPerPackage = smallUnitsPerLevel(uom, selected.level);
    const baseQty = qty * unitsPerPackage;
    const tierExact = tierForQuantity(tiers, baseQty);
    const tierQty = baseQty > 0 ? baseQty : 1;
    const activeTier =
      tierExact ??
      (tiers.length > 0
        ? tierForQuantity(tiers, tierQty, { extendPastMax: true })
        : null);
    return {
      baseQty,
      packQty: qty,
      measureLevel: selected.level,
      packagingLabel: selected.label,
      tier: activeTier,
      isRetail: true,
      pricingRetail: Boolean(activeTier),
      retailSession: true,
    };
  }

  // Retail / kg mode: keep the typed qty as-is in small units (do not × conversion).
  // Applies even when the product has no retail tiers — otherwise F12 retail still
  // treated entry as wholesale packs and multiplied by conversion_factor.
  if (retailSession) {
    const baseQty = qty;
    const packQty = factor > 1 ? baseToDisplayQty(baseQty, factor) : qty;
    const tierExact = tierForQuantity(tiers, qty);
    const tierQty = qty > 0 ? qty : 1;
    const activeTier =
      tierExact ??
      (tiers.length > 0
        ? tierForQuantity(tiers, tierQty, { extendPastMax: true })
        : null);

    if (!activeTier) {
      return {
        baseQty,
        packQty,
        measureLevel: "small",
        packagingLabel: measureLevelLabel(uom, "small"),
        tier: null,
        isRetail: true,
        pricingRetail: false,
        retailSession: true,
      };
    }

    const measureLevel = activeTier.measure_level || "small";
    // Past the last capped tier (e.g. 75kg when max is 50) still retail-prices with
    // accumulated markup — same extendPastMax behaviour as linePrice().
    const inRetailPricing = Boolean(activeTier);
    return {
      baseQty,
      packQty,
      measureLevel,
      packagingLabel: measureLevelLabel(uom, measureLevel),
      tier: activeTier,
      isRetail: true,
      pricingRetail: inRetailPricing,
      retailSession: true,
    };
  }

  // Wholesale session: entry is pack count when conversion_factor > 1.
    const packQty = qty;
    const fullOnly = uomIsFullPackageOnly(uom);
    const baseQty = fullOnly || factor <= 1 ? qty : displayToBaseQty(qty, factor);
    const wholesaleTiers = tiersWithPriceMode(tiers, "wholesale");
    const tier = tierForQuantity(wholesaleTiers, baseQty);
    const measureLevel =
      tier?.measure_level || (fullOnly || factor > 1 ? "full" : "small");
    return {
      baseQty,
      packQty,
      measureLevel,
      packagingLabel: measureLevelLabel(uom, measureLevel),
      tier,
      isRetail: false,
      pricingRetail: false,
      retailSession: false,
  };
}

function isRetailRouteLine(sellWholesale, retailLine) {
  if (retailLine != null) return Boolean(retailLine);
  return isPosRetailSession(sellWholesale);
}

function applyRouteMarkupToLine({
  lineAmount,
  routeMarkupPerUnit,
  sellWholesale,
  retailLine,
  packQty,
  baseQty,
  formulas = null,
}) {
  const routeMarkup = Math.max(0, Number(routeMarkupPerUnit ?? 0));
  if (routeMarkup <= 0 || baseQty <= 0) {
    return lineAmount;
  }

  const resolved = normalizePricingFormulas(formulas);
  const wholesaleQty = Math.max(0, Number(packQty) || Number(baseQty) || 0);
  const vars = buildRouteFormulaVars({
    lineAmount,
    routeMarkup,
    packQty: wholesaleQty,
    qty: Number(baseQty) || 0,
  });

  if (isRetailRouteLine(sellWholesale, retailLine)) {
    const fallback = lineAmount + routeMarkup;
    return evaluatePricingFormula(
      resolved.route_retail || DEFAULT_PRICING_FORMULAS.route_retail,
      vars,
      fallback,
    );
  }

  const fallback = lineAmount + routeMarkup * wholesaleQty;
  return evaluatePricingFormula(
    resolved.route_wholesale || DEFAULT_PRICING_FORMULAS.route_wholesale,
    vars,
    fallback,
  );
}

/**
 * Derive the unit price shown in POS / receipts.
 * Retail: always per small unit (kg). Do not scale by pack measure level — that
 * baked markup into a pack-sized "unit" and made totals look like unit×qty with
 * markup inside the unit. Wholesale packs: per pack from line amount.
 */
export function reversePosDisplayUnitPrice(
  lineAmount,
  uom,
  { retailSession, factor, baseQty, packQty, measureLevel },
) {
  const amount = Number(lineAmount ?? 0);
  if (amount <= 0) return 0;

  if (!retailSession && factor > 1 && packQty > 0) {
    return amount / packQty;
  }

  // Retail (and simple UOMs): per small / base unit from the priced amount.
  if (baseQty > 0) {
    return amount / baseQty;
  }

  return amount;
}

/**
 * Catalog wholesale per small unit (no package/route markup).
 * Used in unit-price field hints — the sold line price itself is amount÷qty.
 */
export function retailDisplayWholesaleUnitPrice(catalogUnitPrice, uom) {
  return Math.round(wholesalePricePerSmallUnit(catalogUnitPrice, uom) * 100) / 100;
}

/** Unit price field label — retail/markup/route breakdown when applicable. */
export function posUnitPriceFieldLabel(
  product,
  sellWholesale,
  retailPackage = null,
  entryQty = "1",
  routeMarkupPerUnit = 0,
  retailLine = null,
  retailQuantityUnit = null,
) {
  const base = "Unit price";
  if (!product) return base;

  const uom = product?.uom ?? null;
  if (productSellsByAmount(product)) {
    return `Price per ${smallPackagingLabel(uom)} (KES)`;
  }
  const resolved = resolvePosQuantity(
    entryQty,
    product,
    retailPackage,
    sellWholesale,
    "full",
    retailQuantityUnit,
  );
  const routeMarkup = Math.max(0, Number(routeMarkupPerUnit ?? 0));
  const retailRouteLine = isRetailRouteLine(sellWholesale, retailLine);
  const parts = [];

  if (usesPosRetailPricing(sellWholesale, product, retailPackage) && resolved.tier && resolved.pricingRetail) {
    const wholesalePrice = resolved.retailPackageQuantity
      ? wholesalePriceAtMeasureLevel(
          Number(product.unit_price ?? 0),
          uom,
          resolved.measureLevel,
        )
      : wholesalePricePerSmallUnit(Number(product.unit_price ?? 0), uom);
    parts.push(`Wholesale ${formatSaleKes(wholesalePrice)}`);
    const markup = Number(resolved.tier.markup_price ?? 0);
    if (markup > 0) {
      parts.push(`Amount markup ${formatSaleKes(markup)}`);
    }
  } else if (resolved.tier && normalizeTierPriceMode(resolved.tier) === "wholesale") {
    const wholesaleAtLevel = wholesaleTierBaseAtMeasureLevel(
      Number(product.unit_price ?? 0),
      resolved.tier,
      uom,
    );
    parts.push(`Wholesale ${formatSaleKes(wholesaleAtLevel)}`);
    const markup = Number(resolved.tier.markup_price ?? 0);
    if (markup > 0) {
      parts.push(`Line markup ${formatSaleKes(markup)}`);
    }
  } else if (!isPosRetailSession(sellWholesale)) {
    const factor = uomConversionFactor(uom);
    const wholesaleMarkup = Number(retailPackage?.wholesale_markup_price ?? 0);
    const catalogUnitPrice = Number(product.unit_price ?? 0);
    if (factor > 1) {
      parts.push(`Catalog ${formatSaleKes(catalogUnitPrice)} / pack`);
      if (wholesaleMarkup > 0) {
        parts.push(`Line markup ${formatSaleKes(wholesaleMarkup)}`);
      }
    } else if (wholesaleMarkup > 0) {
      parts.push(`Line markup ${formatSaleKes(wholesaleMarkup)}`);
    }
  }

  if (routeMarkup > 0) {
    parts.push(
      retailRouteLine
        ? `Route markup ${formatSaleKes(routeMarkup)}`
        : `Route markup ${formatSaleKes(routeMarkup)} / unit`,
    );
  }

  if (parts.length === 0) return base;
  return `${base} (${parts.join(" + ")})`;
}

/**
 * Convert cashier sale qty to base (smallest UOM) for cart lines and stock ledger.
 * Wholesale: entry is in full packs when conversion_factor > 1. Retail: entry is in small units.
 */
export function posEntryToBaseQty(
  entryQty,
  product,
  sellWholesale,
  retailPackage = null,
  retailMeasureLevel = "full",
  retailQuantityUnit = null,
) {
  return resolvePosQuantity(
    entryQty,
    product,
    retailPackage,
    sellWholesale,
    retailMeasureLevel,
    retailQuantityUnit,
  ).baseQty;
}

/** Label for stock that will be deducted — smallest UOM plus packaging equivalent when applicable. */
export function posStockDeductionHint(
  entryQty,
  product,
  sellWholesale,
  retailPackage = null,
  retailMeasureLevel = "full",
  retailQuantityUnit = null,
) {
  const uom = product?.uom ?? null;
  if (!uom) return null;
  const baseQty = posEntryToBaseQty(
    entryQty,
    product,
    sellWholesale,
    retailPackage,
    retailMeasureLevel,
    retailQuantityUnit,
  );
  if (baseQty <= 0) return null;
  const small = smallPackagingLabel(uom);
  const baseText = `${formatDisplayQty(baseQty)} ${small}`;
  const packText = formatPosCartQty(baseQty, uom);
  const factor = uomConversionFactor(uom);

  if (factor <= 1 || packText === baseText) {
    return `Stock deducts ${baseText}`;
  }

  return `Stock deducts ${baseText} equal to ${packText}`;
}

/**
 * Compute POS line totals using catalog UOM + retail package settings.
 * `baseQty` (smallest UOM) is sent to the API for cart lines and stock deduction.
 */
export function computePosLine({
  product,
  entryQty = "1",
  sellWholesale,
  retailPackage = null,
  discount = 0,
  unitPriceOverride = null,
  routeMarkupPerUnit = 0,
  retailLine = null,
  cashRound = false,
  formulas = null,
  retailMeasureLevel = "full",
  retailQuantityUnit = null,
  retailPackageSellingEnabled = true,
}) {
  const uom = product?.uom ?? null;
  const factor = uomConversionFactor(uom);
  const wholesaleMode = effectivePosSellWholesale(sellWholesale, product);
  const resolved = resolvePosQuantity(
    entryQty,
    product,
    retailPackage,
    wholesaleMode,
    retailMeasureLevel,
    retailQuantityUnit,
    retailPackageSellingEnabled,
  );
  const { baseQty, packQty, pricingRetail, retailSession } = resolved;
  const catalogUnitPrice = Number(product?.unit_price ?? 0);
  const tiers = tiersForRetailPackage(retailPackage, uom);
  const retailPackageOnly =
    retailSession &&
    productSellsRetailPackagesOnly(
      product,
      retailPackage,
      retailPackageSellingEnabled,
    );
  const wholesaleMarkup = Number(retailPackage?.wholesale_markup_price ?? 0);
  const pricingFormulas = formulas;
  const sellsByAmount = productSellsByAmount(product);

  let lineAmount;
  const override =
    unitPriceOverride != null && Number(unitPriceOverride) > 0
      ? Number(unitPriceOverride)
      : null;
  // Retail overrides are per small unit. Callers sometimes lock API wholesale
  // unit_price (per pack) — detect and convert down so we never do pack×factor again.
  const perSmallCatalog = wholesalePricePerSmallUnit(catalogUnitPrice, uom);
  const retailOverrideLooksLikePack =
    override != null &&
    factor > 1 &&
    perSmallCatalog > 0 &&
    override > perSmallCatalog * 4 &&
    (Math.abs(override - catalogUnitPrice) <= Math.max(1, catalogUnitPrice * 0.2) ||
      override >= catalogUnitPrice * 0.85);
  const retailPerSmallOverride =
    override != null && retailOverrideLooksLikePack ? override / factor : override;

  if (sellsByAmount) {
    const amount = Math.max(0, Number(entryQty) || 0);
    const unitPricePerBase = baseQty > 0 ? amount / baseQty : 0;
    return {
      ...resolved,
      lineAmountBeforeDiscount: Math.round(amount * 100) / 100,
      discountApplied: 0,
      lineAmount: finalizePosLineAmount(amount),
      displayUnitPrice: finalizePosDisplayUnitPrice(unitPricePerBase),
      unitPricePerBase: Math.round(unitPricePerBase * 10000) / 10000,
      qtyLabel: `${formatDisplayQty(baseQty)} ${smallPackagingLabel(uom)}`,
      uomLabel: smallPackagingLabel(uom),
    };
  }

  if (
    retailPerSmallOverride != null &&
    retailSession &&
    resolved.tier &&
    pricingRetail &&
    baseQty > 0
  ) {
    // Override is wholesale per small unit; markup still accumulates on amount.
    // e.g. 125/kg × 25kg + 30 = 3155 (never 130×25 with markup inside the unit).
    const catalogFromOverride =
      factor > 1 ? retailPerSmallOverride * factor : retailPerSmallOverride;
    lineAmount = linePrice(catalogFromOverride, tiers, baseQty, true, uom, pricingFormulas);
  } else if (override != null) {
    if (retailSession || factor <= 1) {
      lineAmount = baseQty * (retailPerSmallOverride ?? override);
    } else {
      lineAmount = packQty * override;
    }
  } else if (retailSession && resolved.tier) {
    if (pricingRetail && baseQty > 0) {
      lineAmount = linePrice(catalogUnitPrice, tiers, baseQty, true, uom, pricingFormulas);
    } else if (baseQty > 0) {
      lineAmount = wholesalePricePerSmallUnit(catalogUnitPrice, uom) * baseQty;
    } else {
      lineAmount = 0;
    }
  } else if (resolved.tier) {
    lineAmount = linePriceForTier(catalogUnitPrice, resolved.tier, baseQty, uom, {
      formulas: pricingFormulas,
    });
  } else if (retailSession && baseQty > 0) {
    lineAmount = wholesalePricePerSmallUnit(catalogUnitPrice, uom) * baseQty + wholesaleMarkup;
  } else {
    lineAmount = packQty * catalogUnitPrice + wholesaleMarkup;
  }

  // unitPriceOverride is the cashier-facing sold unit (cart lock / typed price).
  // It already includes route markup when taken from amount÷qty or list display —
  // never add route again or merge/qty edits inflate the saved sale.
  if (override == null) {
  lineAmount = applyRouteMarkupToLine({
    lineAmount,
    routeMarkupPerUnit,
    sellWholesale,
    retailLine,
    packQty,
    baseQty,
      formulas: pricingFormulas,
  });
  }

  const lineAmountBeforeDiscount = lineAmount;
  const discountNum = Math.max(0, Number(discount ?? 0));
  lineAmount = Math.max(0, lineAmount - discountNum);

  // Sold-unit price always comes from the priced line (includes retail/wholesale/
  // route markups). Do not show bare catalog wholesale while amount already has markup.
  let displayUnitPrice = resolved.retailPackageQuantity && packQty > 0
    ? lineAmountBeforeDiscount / packQty
    : reversePosDisplayUnitPrice(lineAmountBeforeDiscount, uom, {
        retailSession,
        factor,
        baseQty,
        packQty,
        measureLevel: resolved.measureLevel,
      });
  displayUnitPrice = finalizePosDisplayUnitPrice(displayUnitPrice, { cashRound });
  const roundedLineAmount = finalizePosLineAmount(lineAmount, { cashRound });
  // Per-base average for API trust path — use pre-cash-round amount so unit price
  // keeps decimals (e.g. 92.22) while only the line amount is Light-Stores rounded.
  const unitPricePerBase = baseQty > 0 ? lineAmount / baseQty : 0;

  return {
    ...resolved,
    retailPackageOnly,
    lineAmountBeforeDiscount: Math.round(lineAmountBeforeDiscount * 100) / 100,
    discountApplied: Math.round(discountNum * 100) / 100,
    lineAmount: roundedLineAmount,
    displayUnitPrice,
    unitPricePerBase: Math.round(unitPricePerBase * 10000) / 10000,
    qtyLabel: resolved.retailPackageQuantity || retailPackageOnly
      ? `${formatDisplayQty(Number(entryQty) || 0)} ${resolved.packagingLabel}`
      : retailSession
      ? `${formatDisplayQty(baseQty)} ${smallPackagingLabel(uom)}`
      : factor > 1
        ? `${formatDisplayQty(packQty)} ${fullPackageLabel(uom)}`
        : formatPosCartQty(baseQty, uom),
    uomLabel: resolved.packagingLabel,
  };
}

/** Aggregate list price for product search (qty 1): wholesale + package + retail markups + route. */
export function posListUnitPrice(
  product,
  sellWholesale,
  retailPackage,
  routeMarkupPerUnit = 0,
  cashRound = false,
) {
  if (productSellsByAmount(product)) {
    return finalizePosDisplayUnitPrice(Number(product?.sell_by_amount_price ?? 0), {
      cashRound: false,
    });
  }
  const wholesaleMode = effectivePosSellWholesale(sellWholesale, product);
  if (!product?.uom) {
    const base = Number(product?.unit_price ?? 0);
    const routeMarkup = Math.max(0, Number(routeMarkupPerUnit ?? 0));
    return finalizePosDisplayUnitPrice(base + routeMarkup, { cashRound });
  }
  const { lineAmountBeforeDiscount } = computePosLine({
    product,
    entryQty: defaultPosEntryQty(product, wholesaleMode, retailPackage),
    sellWholesale: wholesaleMode,
    retailPackage,
    discount: 0,
    routeMarkupPerUnit,
    cashRound,
  });
  return cashRound
    ? finalizePosLineAmount(lineAmountBeforeDiscount, { cashRound: true })
    : lineAmountBeforeDiscount;
}

/** @deprecated Use posListUnitPrice — kept for callers that expect { price, unitLabel }. */
export function posListUnitPriceDisplay(
  product,
  sellWholesale,
  retailPackage,
  routeMarkupPerUnit = 0,
) {
  return {
    price: posListUnitPrice(product, sellWholesale, retailPackage, routeMarkupPerUnit),
    unitLabel: "",
  };
}

/** Per-unit discount from stored line total (`discount_given` ÷ pack/display qty). */
export function lineDiscountPerUnit(totalDiscount, packQty) {
  const q = Number(packQty);
  const total = Math.max(0, Number(totalDiscount ?? 0));
  if (!Number.isFinite(q) || q <= 0) return total;
  return Math.round((total / q) * 10000) / 10000;
}

/** Line total discount for API from per-unit cashier input × pack/display qty. */
export function lineDiscountTotal(perUnitDiscount, packQty) {
  const q = Number(packQty);
  const perUnit = Math.max(0, Number(perUnitDiscount ?? 0));
  if (!Number.isFinite(q) || q <= 0) return 0;
  return Math.round(perUnit * q * 100) / 100;
}

/**
 * Cart grid unit price for the sold unit (bag / kg / pcs).
 * Prefer `display_unit_price` — it is already per cashier-facing unit.
 * Never scale API `unit_price` by conversion again: PosLinePricingService stores
 * wholesale `unit_price` as amount ÷ pack qty (per bag), so multiplying by factor
 * inflated the UI (e.g. 6,250 × 50 = 312,500) while amount/receipts stayed correct.
 */
export function cartLineDisplayUnitPrice(
  line,
  uom,
  isRetailLine = false,
  { cashRound = false } = {},
) {
  const amount = Number(line?.amount ?? 0);
  const discount = Math.max(0, Number(line?.discount_given ?? 0));
  const baseQty = Number(line?.quantity ?? 0);
  const factor = uomConversionFactor(uom);
  const retailPackageMeasure =
    isRetailLine && ["middle", "full"].includes(String(line?.retail_measure_level ?? ""))
      ? baseQty / (uom ? smallUnitsPerLevel(uom, line.retail_measure_level) : 1)
      : null;
  const soldQty =
    retailPackageMeasure != null
      ? retailPackageMeasure
      : !isRetailLine && factor > 1 && baseQty > 0
        ? baseToDisplayQty(baseQty, factor)
        : baseQty;

  const storedDisplay = Number(line?.display_unit_price);
  const hasStoredDisplay = Number.isFinite(storedDisplay) && storedDisplay > 0;

  // Cash rounding nudges line amount only. Prefer stored unit price so amount÷qty
  // does not rewrite 92.22 / 89 into a cash-rounded figure.
  if (cashRound && hasStoredDisplay) {
    return finalizePosDisplayUnitPrice(storedDisplay, { cashRound });
  }

  // Prefer amount ÷ sold qty so retail/route markups on the line show in Price.
  if (soldQty > 0 && (amount > 0 || discount > 0)) {
    return finalizePosDisplayUnitPrice((amount + discount) / soldQty, { cashRound });
  }

  if (hasStoredDisplay) {
    return finalizePosDisplayUnitPrice(storedDisplay, { cashRound });
  }

  // Offline/optimistic lines may still hold per-base unit_price before display is set.
  const stored = Number(line?.unit_price ?? 0);
  if (!isRetailLine && factor > 1 && Number.isFinite(stored) && stored > 0) {
    const asPack = Math.round(stored * factor * 100) / 100;
    const asBaseTimesQty = Math.round(stored * baseQty * 100) / 100;
    // Per-base local lines: unit × baseQty ≈ amount; scale to pack for the grid.
    if (amount > 0 && Math.abs(asBaseTimesQty - amount) <= Math.max(0.02, amount * 0.001)) {
      return finalizePosDisplayUnitPrice(asPack, { cashRound });
    }
  }

  return finalizePosDisplayUnitPrice(Number.isFinite(stored) ? stored : 0, { cashRound });
}

/**
 * Cashier-facing unit to lock when editing/merging a cart line.
 * Wholesale: lock sold-unit display (flat package + route markups already in).
 * Retail: do not lock — recompute from package settings so markup is not doubled
 * when override is treated as wholesale-per-small inside computePosLine.
 * Callers pass the result as unitPriceOverride; computePosLine skips route re-add.
 */
export function cartLineLockedUnitOverride(line, uom, isRetailLine = false, { cashRound = false } = {}) {
  if (isRetailLine) return null;
  const display = cartLineDisplayUnitPrice(line, uom, isRetailLine, { cashRound });
  return display > 0 ? display : null;
}

/**
 * Convert a qty-field number between wholesale packs and retail small units.
 * Prefer keeping the typed qty as-is on F12 flips (POS qty Enter); only use this
 * when an explicit stock-preserving conversion is required.
 */
export function posEntryQtyForSessionMode(entryQty, uom, { fromRetail, toRetail }) {
  const qty = Number(entryQty);
  if (!(qty > 0) || Boolean(fromRetail) === Boolean(toRetail)) return qty;
  const factor = uomConversionFactor(uom);
  if (!(factor > 1)) return qty;
  if (!fromRetail && toRetail) {
    return Math.round(qty * factor * 10000) / 10000;
  }
  return Math.round((qty / factor) * 10000) / 10000;
}

/** Rebuild POS entry quantity from a saved cart line (base qty in DB). */
export function posEntryQtyFromCartLine(line, product, retailPackage) {
  if (productSellsByAmount(product)) {
    return String(Math.max(0, Number(line?.amount ?? 0)));
  }
  const uom = product?.uom ?? null;
  const factor = uomConversionFactor(uom);
  const baseQty = Number(line?.quantity ?? 0);
  const isRetailLine = Number(line?.on_wholesale_retail) === 1;
  const packageSellingEnabled =
    retailPackage?.organization_retail_package_selling_enabled !== false &&
    product?.retail_package?.organization_retail_package_selling_enabled !== false;

  if (isRetailLine) {
    if (packageSellingEnabled && line?.retail_measure_level) {
      return String(
        Math.round(
          (baseQty / smallUnitsPerLevel(uom, line.retail_measure_level)) * 10000,
        ) / 10000,
      );
    }
    return String(baseQty);
  }
  if (factor > 1) {
    return String(baseToDisplayQty(baseQty, factor));
  }
  return String(baseQty);
}

/** Recover a selected package unit from a saved retail cart line. */
export function posRetailQuantityUnitFromCartLine(
  line,
  product,
  retailPackage,
  retailPackageSellingEnabled = true,
) {
  if (Number(line?.on_wholesale_retail) !== 1) return null;
  const unit = String(line?.retail_measure_level ?? "");
  if (unit !== "middle" && unit !== "full") return null;

  return retailPackageQuantityOptions(
    product,
    retailPackage,
    retailPackageSellingEnabled,
  ).some((option) => option.unit === unit)
    ? unit
    : null;
}

/** Unit label for the editable cart-line qty (matches `posEntryQtyFromCartLine` unit). */
export function posCartLineEntryUnitLabel(line, product, retailPackage) {
  if (productSellsByAmount(product)) return "KES";
  const uom = product?.uom ?? null;
  if (uom) {
    const factor = uomConversionFactor(uom);
    const isRetailLine = Number(line?.on_wholesale_retail) === 1;
    const packageSellingEnabled =
      retailPackage?.organization_retail_package_selling_enabled !== false &&
      product?.retail_package?.organization_retail_package_selling_enabled !== false;
    if (isRetailLine && packageSellingEnabled && line?.retail_measure_level) {
      return measureLevelLabel(uom, line.retail_measure_level);
    }
    if (factor > 1 && !isRetailLine) {
      return fullPackageLabel(uom);
    }
    return smallPackagingLabel(uom);
  }
  const fallback =
    line?.package_label ||
    line?.uom_name ||
    (typeof line?.uom === "string" ? line.uom : "") ||
    product?.packaging_label ||
    "";
  return String(fallback).trim();
}

/** Rebuild POS entry quantity from a base (stock) quantity. */
export function posEntryQtyFromBaseQty(
  baseQty,
  product,
  retailPackage,
  isRetailLine,
  retailMeasureLevel = null,
) {
  if (productSellsByAmount(product)) {
    const referenceQuantity = Number(product?.sell_by_amount_quantity ?? 0);
    const referencePrice = Number(product?.sell_by_amount_price ?? 0);
    if (referenceQuantity > 0 && referencePrice > 0) {
      return String(
        Math.round((Number(baseQty ?? 0) / referenceQuantity) * referencePrice * 100) / 100,
      );
    }
    return "0";
  }
  return posEntryQtyFromCartLine(
    {
      quantity: baseQty,
      on_wholesale_retail: isRetailLine ? 1 : 0,
      retail_measure_level: retailMeasureLevel,
    },
    product,
    retailPackage,
  );
}

/** Short label for retail vs wholesale on cart rows. */
export function posCartLineTypeLabel(line) {
  return Number(line?.on_wholesale_retail) === 1 ? "Retail" : "Wholesale";
}

/**
 * Refresh open cart line prices from the current product catalog.
 * Returns updated cart + count of lines whose unit price changed.
 *
 * Previous-order / same-day append sessions must keep sold prices — pass
 * `lockExistingPrices: true` (or omit product updates for those carts).
 */
export function applyCatalogPricesToCart(
  cart,
  {
    productByCode = {},
    retailByCode = {},
    sellWholesale = false,
    cashRound = false,
    lockExistingPrices = false,
    routeMarkupPerUnit = 0,
    formulas = null,
  } = {},
) {
  if (!cart?.lines?.length) {
    return { cart, updatedCount: 0, changes: [] };
  }

  // Editing / appending to an existing order: never reprice from today's catalog.
  if (
    lockExistingPrices ||
    cart?.held_order_num ||
    cart?.superseded_sale_id ||
    cart?.restored_from_local_held_id
  ) {
    return { cart, updatedCount: 0, changes: [] };
  }

  const changes = [];
  const lines = (cart.lines ?? []).map((line) => {
    if (!line?.product_code) return line;
    const product = productByCode[line.product_code];
    if (!product) return line;

    const retailPackage = retailByCode?.[line.product_code] ?? null;
    const isRetailLine = Number(line?.on_wholesale_retail) === 1 && productSellsRetail(product);
    const lineSellWholesale = !isRetailLine;
    const computed = computePosLine({
      product,
      entryQty: posEntryQtyFromCartLine(line, product, retailPackage),
      sellWholesale: lineSellWholesale,
      retailPackage,
      discount: Number(line.discount_given ?? 0),
      cashRound,
      routeMarkupPerUnit,
      retailLine: isRetailLine,
      formulas,
    });
    const nextUnit = computed.unitPricePerBase;
    const nextDisplay = computed.displayUnitPrice;
    const prevUnit = Number(line.unit_price ?? 0);
    const prevDisplay = Number(line.display_unit_price ?? prevUnit);

    if (
      Math.abs(nextUnit - prevUnit) < 0.009 &&
      Math.abs(nextDisplay - prevDisplay) < 0.009
    ) {
      return line;
    }

    changes.push({
      product_code: line.product_code,
      product_name: line.product_name ?? product.product_name ?? line.product_code,
      from: prevDisplay,
      to: nextDisplay,
    });

    return {
      ...line,
      unit_price: nextUnit,
      display_unit_price: nextDisplay,
      amount: computed.lineAmount,
      product_vat: lineProductVat(product, computed.lineAmount),
    };
  });

  return {
    cart: { ...cart, lines },
    updatedCount: changes.length,
    changes,
  };
}
