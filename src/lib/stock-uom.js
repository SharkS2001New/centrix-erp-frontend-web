/** Stock quantities in the database are stored in small-packaging units (pcs, kg, litres, etc.). */

import {
  fullPackageLabel,
  middlePackagingLabel,
  smallPackagingLabel,
  uomHasFullPack,
  uomHasMiddlePack,
  uomIsFullPackageOnly,
  uomStockTakeLevels,
  uomUsesMiddleAsBase,
  uomUsesSmallPackaging,
} from "./uom-packaging";

/** True when one display unit equals one piece in stock (conversion factor 1). */
export function isSinglePieceUom(uomOrFactor) {
  return uomConversionFactor(uomOrFactor) === 1;
}

export function uomConversionFactor(uomOrFactor) {
  if (uomOrFactor != null && typeof uomOrFactor === "object") {
    const f = Number(uomOrFactor.conversion_factor ?? 1);
    return f > 0 ? f : 1;
  }
  const f = Number(uomOrFactor ?? 1);
  return f > 0 ? f : 1;
}

export function baseToDisplayQty(baseQty, conversionFactor) {
  const factor = uomConversionFactor(conversionFactor);
  return Number(baseQty ?? 0) / factor;
}

export function displayToBaseQty(displayQty, conversionFactor) {
  const factor = uomConversionFactor(conversionFactor);
  return Number(displayQty ?? 0) * factor;
}

export function uomLabelFrom(uom) {
  if (!uom) return "units";
  if (uomIsFullPackageOnly(uom)) {
    return fullPackageLabel(uom);
  }
  if (uomUsesMiddleAsBase(uom)) {
    return middlePackagingLabel(uom);
  }
  return (uom.full_name || uom.uom_type || "units").trim();
}

/** Convert damage entry quantity to base pieces for the ledger. */
export function normalizeDamageLevel(packageType, uom) {
  let level;
  if (packageType === "full_package" || packageType === "partial" || packageType === "full") {
    level = uomHasFullPack(uom) ? "full" : "small";
  } else if (packageType === "pieces" || packageType === "small") {
    level = uomUsesMiddleAsBase(uom) ? "middle" : "small";
  } else if (packageType === "middle") {
    level = "middle";
  } else {
    level = defaultDamageMeasureLevel(uom);
  }

  const keys = uomStockTakeLevels(uom).map((entry) => entry.key);
  return keys.includes(level) ? level : (keys[0] ?? level);
}

export function productSellsRetail(productOrLine) {
  if (
    productOrLine?.sell_on_retail === 1 ||
    productOrLine?.sell_on_retail === true
  ) {
    return true;
  }
  const retailPack = productOrLine?.retail_package;
  return Boolean(retailPack && typeof retailPack === "object");
}

function formatInventoryAdjustmentMeasureLabel(level, uom, { sellOnRetail = false } = {}) {
  if (!sellOnRetail) return level.label;
  if (level.key === "full") {
    return `Wholesale (${fullPackageLabel(uom, level.label)})`;
  }
  if (level.key === "small") {
    return `Retail (${smallPackagingLabel(uom)})`;
  }
  if (level.key === "middle" && uomUsesMiddleAsBase(uom)) {
    return `Retail (${middlePackagingLabel(uom)})`;
  }
  return level.label;
}

/**
 * Measure levels for stock adjustment on Sells W/R products.
 * Wholesale-only UOMs (Bag only) still expose the retail small unit (kg, pcs, …).
 */
export function inventoryAdjustmentMeasureLevels(
  uom,
  { sellOnRetail = false, plainLabels = false } = {},
) {
  let levels = uomStockTakeLevels(uom);

  // UOM marked full-pack-only but product sells retail — expose the small unit too.
  if (
    sellOnRetail &&
    levels.length === 1 &&
    levels[0].key === "full" &&
    uomHasFullPack(uom)
  ) {
    levels = [
      levels[0],
      { level: "small", key: "small", label: smallPackagingLabel(uom) },
    ];
  }

  // Guard: catalog says small-unit breakdown is enabled but levels collapsed to one row.
  if (
    levels.length === 1 &&
    levels[0].key === "full" &&
    uomHasFullPack(uom) &&
    uomUsesSmallPackaging(uom)
  ) {
    levels = [
      levels[0],
      { level: "small", key: "small", label: smallPackagingLabel(uom) },
    ];
  }

  if (!sellOnRetail || plainLabels) return levels;

  return levels.map((level) => ({
    ...level,
    label: formatInventoryAdjustmentMeasureLabel(level, uom, { sellOnRetail: true }),
  }));
}

/** Packaging count fields for Adjust stock — same levels as receive, plain Bag/kg labels. */
export function stockAdjustmentCountLevels(uom, { sellOnRetail = false } = {}) {
  return inventoryAdjustmentMeasureLevels(uom, { sellOnRetail, plainLabels: true });
}

/**
 * Receive / adjust entry: when 1 bag = 50 kg, always allow Bag + kg even if the
 * UOM is marked full-package-only (wholesale sell unit).
 */
export function uomForReceiveCount(uom) {
  if (!uom || typeof uom !== "object") return uom ?? null;
  if (uomIsFullPackageOnly(uom) && uomHasFullPack(uom)) {
    return { ...uom, uses_small_packaging: true };
  }
  return uom;
}

/** Amount-based sales deduct the UOM's small liquid unit even when packaging hides it. */
export function uomForAmountStock(uom) {
  if (!uom || typeof uom !== "object" || uomUsesSmallPackaging(uom)) {
    return uom ?? null;
  }
  return { ...uom, uses_small_packaging: true };
}

export function normalizeInventoryAdjustmentLevel(
  packageType,
  uom,
  { sellOnRetail = false } = {},
) {
  let level;
  if (packageType === "full_package" || packageType === "partial" || packageType === "full") {
    level = uomHasFullPack(uom) ? "full" : "small";
  } else if (packageType === "pieces" || packageType === "small") {
    level = uomUsesMiddleAsBase(uom) ? "middle" : "small";
  } else if (packageType === "middle") {
    level = "middle";
  } else {
    level = defaultInventoryAdjustmentMeasure(uom, { sellOnRetail });
  }

  const keys = inventoryAdjustmentMeasureLevels(uom, { sellOnRetail }).map(
    (entry) => entry.key,
  );
  return keys.includes(level) ? level : (keys[0] ?? level);
}

export function defaultInventoryAdjustmentMeasure(
  uom,
  { sellOnRetail = false, stockLocation = "shop" } = {},
) {
  const levels = inventoryAdjustmentMeasureLevels(uom, { sellOnRetail });
  if (sellOnRetail && stockLocation === "shop") {
    return (
      levels.find((l) => l.key === "small")?.key ??
      levels.find((l) => l.key === "middle")?.key ??
      levels[0]?.key ??
      "small"
    );
  }
  return levels.find((l) => l.key === "full")?.key ?? defaultDamageMeasureLevel(uom);
}

export function inventoryAdjustmentMeasureLabel(uom, packageType, { sellOnRetail = false } = {}) {
  const level = normalizeInventoryAdjustmentLevel(packageType, uom, { sellOnRetail });
  const match = inventoryAdjustmentMeasureLevels(uom, { sellOnRetail }).find(
    (l) => l.key === level,
  );
  return match?.label ?? level;
}

export function inventoryAdjustmentQtyToBase(
  displayQty,
  packageType,
  uomOrFactor,
  { sellOnRetail = false } = {},
) {
  const qty = Number(displayQty ?? 0);
  const uom = uomOrFactor != null && typeof uomOrFactor === "object" ? uomOrFactor : null;
  const level = normalizeInventoryAdjustmentLevel(packageType, uom, { sellOnRetail });

  if (level === "small") return qty;
  if (level === "middle") {
    const mid = uomUsesMiddleAsBase(uom) ? 1 : Number(uom?.middle_factor ?? 0);
    return mid > 0 ? qty * mid : qty;
  }
  return displayToBaseQty(qty, uomOrFactor);
}

export function defaultDamageMeasureLevel(uom) {
  const levels = uomStockTakeLevels(uom);
  return levels.find((l) => l.key === "full")?.key ?? levels[0]?.key ?? "small";
}

export function damageMeasureLabel(uom, packageType) {
  const level = normalizeDamageLevel(packageType, uom);
  const match = uomStockTakeLevels(uom).find((l) => l.key === level);
  return match?.label ?? level;
}

export function damageQtyToBase(displayQty, packageType, uomOrFactor) {
  const qty = Number(displayQty ?? 0);
  const uom = uomOrFactor != null && typeof uomOrFactor === "object" ? uomOrFactor : null;
  const level = normalizeDamageLevel(packageType, uom);

  if (level === "small") return qty;
  if (level === "middle") {
    const mid = uomUsesMiddleAsBase(uom) ? 1 : Number(uom?.middle_factor ?? 0);
    return mid > 0 ? qty * mid : qty;
  }
  return displayToBaseQty(qty, uomOrFactor);
}

/** Convert stored base quantity back to the damage form display value. */
export function damageBaseToDisplay(baseQty, packageType, uomOrFactor) {
  const base = Number(baseQty ?? 0);
  const uom = uomOrFactor != null && typeof uomOrFactor === "object" ? uomOrFactor : null;
  const level = normalizeDamageLevel(packageType, uom);

  if (level === "small") return formatDisplayQty(base);
  if (level === "middle") {
    const mid = uomUsesMiddleAsBase(uom) ? 1 : Number(uom?.middle_factor ?? 0);
    return formatDisplayQty(mid > 0 ? base / mid : base);
  }
  return formatDisplayQty(baseToDisplayQty(base, uomOrFactor));
}

/** Prefer whole numbers in UI when the value is effectively an integer. */
export function formatDisplayQty(displayQty, maxDecimals = 3) {
  const n = Number(displayQty ?? 0);
  if (!Number.isFinite(n)) return "0";
  const configuredDecimals = Number(activeGeneralSettings()?.decimal_places ?? 2);
  const decimalLimit = Math.min(
    Math.max(0, Number.isInteger(maxDecimals) ? maxDecimals : 3),
    Math.max(0, Math.min(4, configuredDecimals)),
  );
  if (Math.abs(n - Math.round(n)) < 0.0001) {
    return Math.round(n).toLocaleString("en-KE");
  }
  return n.toLocaleString("en-KE", {
    maximumFractionDigits: decimalLimit,
    minimumFractionDigits: 0,
  });
}

/** Split base qty into full / middle / small packaging parts. */
export function splitBaseToHierarchy(baseQty, uomOrFactor) {
  const uom = uomOrFactor != null && typeof uomOrFactor === "object" ? uomOrFactor : null;
  const factor = uomConversionFactor(uomOrFactor);
  let remaining = Number(baseQty ?? 0);

  if (uomIsFullPackageOnly(uom)) {
    const fullLabel = fullPackageLabel(uom);
    const qty = factor > 1 ? baseToDisplayQty(remaining, factor) : remaining;
    return [{ label: fullLabel, qty }];
  }

  const smallLabel = smallPackagingLabel(uom);
  const parts = [];

  if (factor <= 1) {
    if (remaining > 0.0001 || remaining === 0) {
      parts.push({ label: smallLabel, qty: remaining });
    }
    return parts.length ? parts : [{ label: smallLabel, qty: 0 }];
  }

  const fullLabel = fullPackageLabel(uom);
  const fullCount = Math.floor(remaining / factor);
  remaining = Math.round((remaining - fullCount * factor) * 10000) / 10000;
  if (fullCount > 0) {
    parts.push({ label: fullLabel, qty: fullCount });
  }

  const middleLabel = middlePackagingLabel(uom);
  const middleFactor = uomUsesMiddleAsBase(uom) ? 1 : Number(uom?.middle_factor ?? 0);
  if (middleLabel && (middleFactor > 1 || uomUsesMiddleAsBase(uom))) {
    const midCount = Math.floor(remaining / middleFactor);
    remaining = Math.round((remaining - midCount * middleFactor) * 10000) / 10000;
    if (midCount > 0) {
      parts.push({ label: middleLabel, qty: midCount });
    }
  }

  if (remaining > 0.0001) {
    parts.push({ label: smallLabel, qty: remaining });
  }
  if (!parts.length) {
    parts.push({ label: fullLabel, qty: 0 });
  }

  return parts;
}

/** @deprecated use splitBaseToHierarchy */
export function splitBaseToMixed(baseQty, conversionFactor) {
  const factor = uomConversionFactor(conversionFactor);
  const parts = splitBaseToHierarchy(baseQty, { conversion_factor: factor });
  const full = parts[0]?.qty ?? 0;
  const loose = parts.length > 1 ? parts[parts.length - 1].qty : 0;
  return { packs: factor > 1 ? full : 0, loose: factor <= 1 ? full : loose, factor };
}

/** Combine pack count + loose pieces into base pieces for storage. */
export function mixedToBase(packs, loose, conversionFactor) {
  const factor = uomConversionFactor(conversionFactor);
  if (factor <= 1) return Number(loose ?? packs ?? 0);
  return Number(packs ?? 0) * factor + Number(loose ?? 0);
}

/** Counted quantities at each packaging level → base (small) units. */
export function hierarchyToBase(fullQty, middleQty, looseQty, uomOrFactor) {
  const uom = uomOrFactor != null && typeof uomOrFactor === "object" ? uomOrFactor : null;
  const factor = uomConversionFactor(uomOrFactor);
  if (uomUsesMiddleAsBase(uom)) {
    return Number(fullQty ?? 0) * factor + Number(middleQty ?? 0);
  }
  if (factor <= 1) {
    return Number(looseQty ?? fullQty ?? 0);
  }
  const midFactor = Number(uom?.middle_factor ?? 0);
  const mid = middlePackagingLabel(uom) && midFactor > 1 ? midFactor : 0;
  return (
    Number(fullQty ?? 0) * factor +
    Number(middleQty ?? 0) * mid +
    Number(looseQty ?? 0)
  );
}

/** Split stored base qty into counts per level (for forms / stock take load). */
export function baseToHierarchyCounts(baseQty, uomOrFactor) {
  const uom = uomOrFactor != null && typeof uomOrFactor === "object" ? uomOrFactor : null;
  const parts = splitBaseToHierarchy(baseQty, uom);
  const fullLabel = fullPackageLabel(uom);
  const midLabel = middlePackagingLabel(uom);
  const smallLabel = smallPackagingLabel(uom);
  return {
    full: parts.find((p) => p.label === fullLabel)?.qty ?? 0,
    middle: midLabel ? parts.find((p) => p.label === midLabel)?.qty ?? 0 : 0,
    small: uomUsesMiddleAsBase(uom) ? 0 : parts.find((p) => p.label === smallLabel)?.qty ?? 0,
    /** @deprecated use small */
    loose: uomUsesMiddleAsBase(uom) ? 0 : parts.find((p) => p.label === smallLabel)?.qty ?? 0,
  };
}

/** Map stock-take level keys → base (small) units using the product UOM. */
export function stockTakeCountsToBase(countsByKey, uomOrFactor) {
  const uom = uomOrFactor != null && typeof uomOrFactor === "object" ? uomOrFactor : null;
  const factor = uomConversionFactor(uomOrFactor);

  if (uomUsesMiddleAsBase(uom)) {
    return Number(countsByKey.full ?? 0) * factor + Number(countsByKey.middle ?? 0);
  }

  if (uomIsFullPackageOnly(uom)) {
    const full = Number(countsByKey.full ?? 0);
    return factor > 1 ? full * factor : full;
  }

  if (factor <= 1) {
    return Number(countsByKey.small ?? countsByKey.full ?? 0);
  }
  return hierarchyToBase(
    countsByKey.full,
    countsByKey.middle,
    countsByKey.small,
    uom,
  );
}

/** Cap hierarchy total to maxBase, preserving the edited level and adjusting larger packs first. */
export function clampHierarchyCountsToMaxBase(byKey, changedLevelKey, uom, maxBase) {
  const max = Math.max(0, Number(maxBase ?? 0));
  const result = {
    full: Number(byKey.full ?? 0),
    middle: Number(byKey.middle ?? 0),
    small: Number(byKey.small ?? 0),
  };

  if (stockTakeCountsToBase(result, uom) <= max + 0.0001) {
    return result;
  }

  const changedVal = result[changedLevelKey];
  const changedOnly = {
    full: changedLevelKey === "full" ? changedVal : 0,
    middle: changedLevelKey === "middle" ? changedVal : 0,
    small: changedLevelKey === "small" ? changedVal : 0,
  };
  const changedBase = stockTakeCountsToBase(changedOnly, uom);
  const factor = uomConversionFactor(uom);
  const midFactor = uomUsesMiddleAsBase(uom) ? 1 : Number(uom?.middle_factor ?? 0);

  if (changedBase > max + 0.0001) {
    const capped = { full: 0, middle: 0, small: 0 };
    if (changedLevelKey === "full" && factor > 1) {
      capped.full = Math.floor(max / factor + 0.0001);
    } else if (
      changedLevelKey === "middle" &&
      uomHasMiddlePack(uom) &&
      (midFactor > 1 || uomUsesMiddleAsBase(uom))
    ) {
      capped.middle = Math.floor(max / midFactor + 0.0001);
    } else {
      capped.small = max;
    }
    return capped;
  }

  let budget = max - changedBase;

  for (const key of ["full", "middle", "small"]) {
    if (key === changedLevelKey) continue;

    if (key === "full" && factor > 1) {
      const maxFull = Math.floor(budget / factor + 0.0001);
      result.full = Math.min(result.full, maxFull);
      budget -= result.full * factor;
    } else if (
      key === "middle" &&
      uomHasMiddlePack(uom) &&
      (midFactor > 1 || uomUsesMiddleAsBase(uom))
    ) {
      const maxMiddle = Math.floor(budget / midFactor + 0.0001);
      result.middle = Math.min(result.middle, maxMiddle);
      budget -= result.middle * midFactor;
    } else if (key === "small") {
      result.small = Math.min(result.small, Math.max(0, budget));
      budget -= result.small;
    }
  }

  return result;
}

export function formatStockDisplay(baseQty, uomOrFactor, label) {
  const factor = uomConversionFactor(uomOrFactor);
  const display = baseToDisplayQty(baseQty, factor);
  const unit =
    label ??
    (uomOrFactor && typeof uomOrFactor === "object" ? uomLabelFrom(uomOrFactor) : "units");
  return {
    display,
    base: Number(baseQty ?? 0),
    factor,
    unit,
    text: `${formatDisplayQty(display)} ${unit}`,
  };
}

/** e.g. "2 Bag, 40 kg" or "1 Carton, 3 Outers, 5 pcs" */
export function formatMixedStockDisplay(baseQty, uomOrFactor, packLabel) {
  const uom =
    uomOrFactor != null && typeof uomOrFactor === "object"
      ? uomOrFactor
      : { conversion_factor: uomOrFactor, full_name: packLabel };
  const factor = uomConversionFactor(uom);
  const hierarchy = splitBaseToHierarchy(baseQty, uom);
  const text = hierarchy.map((p) => `${formatDisplayQty(p.qty)} ${p.label}`).join(", ");

  const packs = factor > 1 ? (hierarchy[0]?.qty ?? 0) : 0;
  const loose =
    factor <= 1
      ? Number(baseQty ?? 0)
      : (hierarchy.find((p) => p.label === smallPackagingLabel(uom))?.qty ?? 0);

  return {
    display: baseToDisplayQty(baseQty, factor),
    base: Number(baseQty ?? 0),
    factor,
    unit: fullPackageLabel(uom, packLabel),
    packs,
    loose,
    parts: hierarchy,
    text: text || `0 ${smallPackagingLabel(uom)}`,
  };
}

/** Compact cart qty from stored base (smallest UOM) — display only, not used for stock. */
export function formatPosCartQty(baseQty, uom) {
  const parts = splitBaseToHierarchy(baseQty, uom).filter((p) => p.qty > 0.0001);
  if (!parts.length) {
    const factor = uomConversionFactor(uom);
    const label = factor > 1 ? fullPackageLabel(uom) : smallPackagingLabel(uom);
    return `0 ${label}`;
  }
  return parts.map((p) => `${formatDisplayQty(p.qty)} ${p.label}`).join(", ");
}

export function retailPackageQtyParts(baseQty, uom, measureLevel) {
  const factor = uomConversionFactor(uom);
  const packageSize =
    measureLevel === "middle"
      ? uomUsesMiddleAsBase(uom)
        ? 1
        : Number(uom?.middle_factor ?? 0) > 1
          ? Number(uom.middle_factor)
          : factor / 2
      : factor;
  const packageLabel =
    measureLevel === "middle"
      ? middlePackagingLabel(uom)
      : fullPackageLabel(uom);
  if (!(packageSize > 0) || !packageLabel) return null;
  return {
    quantity: formatDisplayQty(Number(baseQty ?? 0) / packageSize),
    package: packageLabel,
  };
}

/**
 * Sale/cart/receipt qty by retail vs wholesale mode.
 * Retail: small units (e.g. 75 kg). Wholesale: pack count (e.g. 1.5 bag).
 * Full-package-only UOMs omit the package label on documents unless
 * `showFullPackageUomOnDocuments` is true (org printout setting).
 */
export function formatSaleLineQtyDisplay(
  baseQty,
  uom,
  {
    isRetailLine = false,
    retailMeasureLevel = null,
    showFullPackageUomOnDocuments = false,
  } = {},
) {
  const base = Number(baseQty ?? 0);
  if (!uom) {
    return formatMixedStockDisplay(base, 1).text;
  }
  const factor = uomConversionFactor(uom);
  if (isRetailLine) {
    if (retailMeasureLevel) {
      const pack = retailPackageQtyParts(base, uom, retailMeasureLevel);
      if (pack) return `${pack.quantity} ${pack.package}`;
    }
    return `${formatDisplayQty(base)} ${smallPackagingLabel(uom)}`;
  }
  if (uomIsFullPackageOnly(uom) && !showFullPackageUomOnDocuments) {
    const qty = factor > 1 ? baseToDisplayQty(base, factor) : base;
    return formatDisplayQty(qty);
  }
  if (factor > 1) {
    return `${formatDisplayQty(baseToDisplayQty(base, factor))} ${fullPackageLabel(uom)}`;
  }
  return formatPosCartQty(base, uom);
}

/** Thermal receipt qty + package columns for a saved sale line. */
export function saleLineQtyPartsForPrint(
  baseQty,
  uom,
  {
    isRetailLine = false,
    retailMeasureLevel = null,
    showFullPackageUomOnDocuments = false,
  } = {},
) {
  const base = Number(baseQty ?? 0);
  if (!uom) {
    const fallback = formatMixedStockDisplay(base, 1);
    return { quantity: formatDisplayQty(fallback.display), package: fallback.unit };
  }
  const factor = uomConversionFactor(uom);
  if (isRetailLine) {
    if (retailMeasureLevel) {
      const pack = retailPackageQtyParts(base, uom, retailMeasureLevel);
      if (pack) return pack;
    }
    return { quantity: formatDisplayQty(base), package: smallPackagingLabel(uom) };
  }
  if (uomIsFullPackageOnly(uom) && !showFullPackageUomOnDocuments) {
    const qty = factor > 1 ? baseToDisplayQty(base, factor) : base;
    return { quantity: formatDisplayQty(qty), package: "" };
  }
  if (factor > 1) {
    return {
      quantity: formatDisplayQty(baseToDisplayQty(base, factor)),
      package: fullPackageLabel(uom),
    };
  }
  const parts = splitBaseToHierarchy(base, uom).filter((p) => p.qty > 0.0001);
  if (parts.length) {
    return {
      quantity: parts.map((p) => formatDisplayQty(p.qty)).join(", "),
      package: parts.map((p) => p.label).join(", "),
    };
  }
  return {
    quantity: formatDisplayQty(0),
    package: smallPackagingLabel(uom),
  };
}

/** @deprecated use formatPosCartQty */
export function formatSmallUnitTotal(baseQty, uom) {
  return formatPosCartQty(baseQty, uom);
}
import { activeGeneralSettings } from "@/lib/general-settings";

