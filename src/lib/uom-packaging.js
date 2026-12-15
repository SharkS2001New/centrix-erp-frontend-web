/** UOM packaging hierarchy helpers (full / middle / small). */

/** Category + default small-unit label for each UOM type. */
export const UOM_TYPE_DEFINITIONS = [
  { value: "piece", category: "count", defaultSmall: "piece" },
  { value: "plate", category: "count", defaultSmall: "plate", hospitality: true },
  { value: "portion", category: "count", defaultSmall: "portion", hospitality: true },
  { value: "glass", category: "count", defaultSmall: "glass", hospitality: true },
  { value: "bottle", category: "count", defaultSmall: "bottle", hospitality: true },
  { value: "shot", category: "count", defaultSmall: "shot", hospitality: true },
  { value: "cup", category: "count", defaultSmall: "cup", hospitality: true },
  { value: "carton", category: "count", defaultSmall: "piece" },
  { value: "bag", category: "count", defaultSmall: "kg" },
  { value: "bale", category: "count", defaultSmall: "piece" },
  { value: "box", category: "count", defaultSmall: "piece" },
  { value: "crate", category: "count", defaultSmall: "bottle" },
  { value: "bundle", category: "count", defaultSmall: "piece" },
  { value: "dozen", category: "count", defaultSmall: "piece" },
  { value: "pack", category: "count", defaultSmall: "piece" },
  { value: "pallet", category: "count", defaultSmall: "piece" },
  { value: "roll", category: "count", defaultSmall: "piece" },
  { value: "sheet", category: "count", defaultSmall: "piece" },
  { value: "kg", category: "weight", defaultSmall: "kg" },
  { value: "g", category: "weight", defaultSmall: "g" },
  { value: "tonne", category: "weight", defaultSmall: "kg" },
  { value: "lb", category: "weight", defaultSmall: "lb" },
  { value: "l", category: "volume", defaultSmall: "litres" },
  { value: "litre", category: "volume", defaultSmall: "litres" },
  { value: "ml", category: "volume", defaultSmall: "ml" },
  { value: "m", category: "length", defaultSmall: "m" },
  { value: "cm", category: "length", defaultSmall: "cm" },
];

/** Serving / stock units shown first for Hotel Backoffice. */
export const HOSPITALITY_UOM_TYPE_VALUES = [
  "piece",
  "plate",
  "portion",
  "glass",
  "bottle",
  "shot",
  "cup",
  "ml",
  "l",
  "kg",
  "g",
  "crate",
  "pack",
  "carton",
];

/** One-click presets when creating a hotel serving unit. */
export const HOSPITALITY_UOM_QUICK_PRESETS = [
  { label: "Piece", uom_type: "piece", full_name: "Piece", small: "piece" },
  { label: "Plate", uom_type: "plate", full_name: "Plate", small: "plate" },
  { label: "Portion", uom_type: "portion", full_name: "Portion", small: "portion" },
  { label: "Glass", uom_type: "glass", full_name: "Glass", small: "glass" },
  { label: "Bottle", uom_type: "bottle", full_name: "Bottle", small: "bottle" },
  { label: "Shot", uom_type: "shot", full_name: "Shot", small: "shot" },
  { label: "Cup", uom_type: "cup", full_name: "Cup", small: "cup" },
  { label: "ml", uom_type: "ml", full_name: "Millilitre", small: "ml" },
  { label: "Litre", uom_type: "l", full_name: "Litre", small: "litres" },
  { label: "kg", uom_type: "kg", full_name: "Kilogram", small: "kg" },
];

const UOM_TYPE_BY_VALUE = Object.fromEntries(
  UOM_TYPE_DEFINITIONS.map((d) => [d.value, d]),
);

const CATEGORY_LABELS = {
  count: "count",
  weight: "weight",
  volume: "volume",
  length: "length",
};
const LIQUID_MEASURE_LABELS = new Set([
  "ml", "millilitre", "millilitres", "milliliter", "milliliters",
  "l", "litre", "litres", "liter", "liters",
  "cl", "centilitre", "centilitres", "centiliter", "centiliters",
  "cc", "cubiccentimetre", "cubiccentimetres", "cubiccentimeter", "cubiccentimeters",
  "floz", "fluidounce", "fluidounces", "gal", "gallon", "gallons",
]);

export const UOM_TYPE_OPTIONS = UOM_TYPE_DEFINITIONS.map((d) => ({
  value: d.value,
  label: `${d.value} — ${CATEGORY_LABELS[d.category] ?? d.category}`,
}));

export function hospitalityUomTypeOptions() {
  const preferred = new Set(HOSPITALITY_UOM_TYPE_VALUES);
  const primary = HOSPITALITY_UOM_TYPE_VALUES.map((value) => {
    const def = UOM_TYPE_BY_VALUE[value];
    return {
      value,
      label: def
        ? `${value} — ${CATEGORY_LABELS[def.category] ?? def.category}`
        : value,
    };
  });
  const rest = UOM_TYPE_DEFINITIONS.filter((d) => !preferred.has(d.value)).map((d) => ({
    value: d.value,
    label: `${d.value} — ${CATEGORY_LABELS[d.category] ?? d.category}`,
  }));
  return [...primary, ...rest];
}

export const UOM_TYPE_FILTER_OPTIONS = [
  { value: "all", label: "All types" },
  { value: "count", label: "Count" },
  { value: "weight", label: "Weight" },
  { value: "volume", label: "Volume" },
  { value: "length", label: "Length" },
];

export function uomCategory(uomType) {
  const t = String(uomType ?? "").toLowerCase();
  const def = UOM_TYPE_BY_VALUE[t];
  if (def) return def.category;

  if (
    [
      "piece",
      "pcs",
      "unit",
      "count",
      "plate",
      "portion",
      "glass",
      "bottle",
      "shot",
      "cup",
    ].includes(t)
  ) {
    return "count";
  }
  if (["kilogram", "gram"].includes(t)) return "weight";
  if (["liter", "millilitre", "milliliter"].includes(t)) return "volume";
  if (["meter", "metre", "mm"].includes(t)) return "length";
  return "other";
}

export function defaultSmallLabelForType(uomType) {
  const t = String(uomType ?? "").toLowerCase();
  const def = UOM_TYPE_BY_VALUE[t];
  if (def) return def.defaultSmall;
  if (t === "bag") return "kg";
  if (["kg", "kilogram"].includes(t)) return "kg";
  if (["l", "litre", "liter"].includes(t)) return "litres";
  if (["piece", "pcs"].includes(t)) return "piece";
  return t || "piece";
}

export function uomHasMiddlePack(uom) {
  return Boolean(
    middlePackagingLabel(uom) &&
      (Number(uom?.middle_factor ?? 0) > 1 ||
        (!uomUsesSmallPackaging(uom) && Number(uom?.conversion_factor ?? 1) > 1)),
  );
}

export function uomHasFullPack(uom) {
  return Number(uom?.conversion_factor ?? 1) > 1;
}

/** When false, stock and sales use the full package only (e.g. 20L jericans — no piece/kg breakdown). */
export function uomUsesSmallPackaging(uom) {
  if (!uom) return true;
  const value = uom.uses_small_packaging;
  if (value === false || value === 0 || value === "0") return false;
  return true;
}

export function uomIsFullPackageOnly(uom) {
  return !uomUsesSmallPackaging(uom) && !uomHasMiddlePack(uom);
}

export function fullPackageOnlyUomImportRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({
    ...row,
    uses_small_packaging: false,
    has_middle_pack: false,
    small_packaging_label: String(row.full_name ?? row.small_packaging_label ?? "unit")
      .trim()
      .toLowerCase(),
    middle_packaging_label: null,
    middle_factor: null,
    conversion_factor: 1,
    is_base_unit: true,
  }));
}

export function preservedUomUpdatePayload(uom, isActive) {
  const conversionFactor = Number(uom.conversion_factor ?? 1);
  return {
    full_name: uom.full_name,
    measure_name: uom.measure_name ?? null,
    uses_small_packaging: uomUsesSmallPackaging(uom),
    small_packaging_label:
      uom.small_packaging_label ?? defaultSmallLabelForType(uom.uom_type),
    middle_packaging_label: uom.middle_packaging_label ?? null,
    middle_factor: uom.middle_factor ?? null,
    uom_type: uom.uom_type,
    conversion_factor: conversionFactor,
    is_base_unit: uom.is_base_unit ?? conversionFactor === 1,
    is_active: isActive,
  };
}

export function uomUsesMiddleAsBase(uom) {
  return !uomUsesSmallPackaging(uom) && uomHasMiddlePack(uom);
}

/**
 * Packaging levels used when counting stock (stock take, reconciliation).
 * - Full package only: count in {Jerican, Bag, …} only
 * - Small unit only (factor 1): count in {piece, kg, …}
 * - Full + middle + small: e.g. bale, outers, pieces (3 fields)
 * - Full + small (no middle): e.g. bag + kg, carton + pieces (2 fields)
 */
export function uomStockTakeLevels(uom) {
  if (uomIsFullPackageOnly(uom)) {
    return [{ level: "full", key: "full", label: fullPackageLabel(uom) }];
  }

  if (uomUsesMiddleAsBase(uom)) {
    return [
      { level: "full", key: "full", label: fullPackageLabel(uom) },
      { level: "middle", key: "middle", label: middlePackagingLabel(uom) },
    ];
  }

  if (!uomHasFullPack(uom)) {
    return [{ level: "small", key: "small", label: smallPackagingLabel(uom) }];
  }

  const levels = [{ level: "full", key: "full", label: fullPackageLabel(uom) }];

  if (uomHasMiddlePack(uom)) {
    levels.push({ level: "middle", key: "middle", label: middlePackagingLabel(uom) });
  }

  levels.push({ level: "small", key: "small", label: smallPackagingLabel(uom) });
  return levels;
}

export function uomStockTakeHint(uom) {
  const levels = uomStockTakeLevels(uom);
  if (uomIsFullPackageOnly(uom)) {
    return `Count in ${levels[0].label} only — wholesale / full package unit.`;
  }
  if (levels.length === 1) {
    return `Count in ${levels[0].label} only.`;
  }
  if (levels.length === 2) {
    return `Count ${levels[0].label} and any remaining ${levels[1].label}.`;
  }
  return `Count ${levels.map((l) => l.label).join(", ")}.`;
}

export function smallPackagingLabel(uom) {
  if (!uom) return "pcs";
  if (uomUsesMiddleAsBase(uom)) return middlePackagingLabel(uom);
  const explicit = uom.small_packaging_label?.trim();
  if (explicit) return explicit;
  const factor = Number(uom.conversion_factor ?? 1);
  if (factor > 1 && uom.uom_type) {
    return defaultSmallLabelForType(uom.uom_type);
  }
  return (uom.uom_type || "pcs").trim();
}

export function uomIsLiquidMeasure(uom) {
  return [
    smallPackagingLabel(uom),
    uom?.measure_name,
    uom?.uom_type,
  ].some((label) => {
    const normalized = String(label ?? "").toLowerCase().replace(/[^a-z]/g, "");
    return LIQUID_MEASURE_LABELS.has(normalized);
  });
}

export function fullPackageLabel(uom, fallback = "pack") {
  return (uom?.full_name || fallback || "pack").trim();
}

export function middlePackagingLabel(uom) {
  return uom?.middle_packaging_label?.trim() || null;
}

/** Measure levels available for retail pricing tiers (from product UOM). */
export function uomMeasureLevels(uom) {
  if (!uom) {
    return [{ level: "small", label: "pcs" }];
  }

  if (uomIsFullPackageOnly(uom)) {
    return [{ level: "full", label: fullPackageLabel(uom) }];
  }

  const stockLevels = uomStockTakeLevels(uom);
  const levels = [...stockLevels].reverse().map(({ key, label }) => ({
    level: key,
    label,
  }));

  const seen = new Map();
  return levels.map(({ level, label }) => {
    const key = label.toLowerCase();
    if (seen.has(key)) {
      return { level, label: `${label} (${level})` };
    }
    seen.set(key, level);
    return { level, label };
  });
}

export function measureLevelLabel(uom, level) {
  const match = uomMeasureLevels(uom).find((l) => l.level === level);
  return match?.label ?? level;
}

export const EMPTY_PRICING_TIER = {
  min_qty: "",
  max_qty: "",
  measure_level: "small",
  price_mode: "retail",
  markup_price: "",
};

/** @typedef {'retail' | 'wholesale'} TierPriceMode */

export function normalizeTierPriceMode(tier) {
  const raw = String(tier?.price_mode ?? tier?.pricing_mode ?? "retail").toLowerCase();
  return raw === "wholesale" ? "wholesale" : "retail";
}

export function tierPriceModeLabel(mode) {
  return normalizeTierPriceMode({ price_mode: mode }) === "wholesale" ? "Wholesale" : "Retail";
}

/** API / DB may return tiers as an array, JSON string, or keyed object. */
export function coercePricingTiersInput(tiers) {
  if (tiers == null) return [];
  if (Array.isArray(tiers)) return tiers;

  if (typeof tiers === "string") {
    const trimmed = tiers.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === "object") return Object.values(parsed);
      return [];
    } catch {
      return [];
    }
  }

  if (typeof tiers === "object") return Object.values(tiers);
  return [];
}

export function normalizePricingTiers(tiers) {
  return coercePricingTiersInput(tiers).map((t) => ({
    min_qty: t.min_qty ?? "",
    max_qty: t.max_qty ?? "",
    measure_level: t.measure_level ?? "small",
    price_mode: normalizeTierPriceMode(t),
    markup_price: t.markup_price ?? "",
  }));
}

export function pricingTiersToApi(tiers) {
  return coercePricingTiersInput(tiers)
    .filter((t) => t.min_qty !== "" && t.min_qty != null)
    .map((t) => ({
      min_qty: Number(t.min_qty),
      max_qty: t.max_qty === "" || t.max_qty == null ? null : Number(t.max_qty),
      measure_level: t.measure_level || "small",
      price_mode: normalizeTierPriceMode(t),
      markup_price: Number(t.markup_price ?? 0),
    }));
}

export function uomMeasureName(uom) {
  return uom?.measure_name?.trim() || null;
}

/** True when small-unit qty should be whole numbers (pieces, cartons, etc.). */
export function uomSmallUnitIsWholeNumber(uom) {
  const small = smallPackagingLabel(uom).toLowerCase();
  if (["piece", "pieces", "pcs", "pc", "unit", "units", "dozen"].includes(small)) {
    return true;
  }
  return uomCategory(uom?.uom_type) === "count";
}

/** e.g. "1 bale = 12 pcs" — one wholesale (full) unit to small units. */
export function uomWholesaleConversionExample(uom) {
  const factor = Number(uom?.conversion_factor ?? 1);
  const full = fullPackageLabel(uom);
  if (uomIsFullPackageOnly(uom)) {
    return `1 ${full}`;
  }
  if (uomUsesMiddleAsBase(uom)) {
    return `1 ${full} = ${factor} ${middlePackagingLabel(uom)}`;
  }
  const small = smallPackagingLabel(uom);
  if (factor <= 1) return `1 ${small}`;

  const factorText = uomSmallUnitIsWholeNumber(uom)
    ? String(Math.round(factor))
    : String(factor);

  return `1 ${full} = ${factorText} ${small}`;
}

/**
 * Compact POS package label, e.g. "Bags(50)" instead of "1 bag = 50 kg".
 */
export function uomCompactPackageLabel(uom) {
  if (!uom) return "—";
  const factor = Number(uom?.conversion_factor ?? 1);
  const full = String(fullPackageLabel(uom) ?? "").trim();
  if (!full) return "—";

  const titled = full.charAt(0).toUpperCase() + full.slice(1);
  const lower = full.toLowerCase();
  const skipPlural =
    lower.endsWith("s") ||
    lower.endsWith("x") ||
    ["kg", "g", "ml", "l", "m", "cm", "pcs", "dozen"].includes(lower);
  const name = skipPlural ? titled : `${titled}s`;

  if (uomIsFullPackageOnly(uom) || !(factor > 1)) {
    return name;
  }

  const factorText = uomSmallUnitIsWholeNumber(uom)
    ? String(Math.round(factor))
    : String(factor);

  return `${name}(${factorText})`;
}

/** e.g. "1 bale = 12 pcs · 1 outer = 10 pcs" */
export function uomConversionSummary(uom) {
  if (uomIsFullPackageOnly(uom)) {
    return `Full package only — ${fullPackageLabel(uom)}`;
  }
  const factor = Number(uom?.conversion_factor ?? 1);
  if (factor <= 1) return null;

  if (uomUsesMiddleAsBase(uom)) {
    return uomWholesaleConversionExample(uom);
  }

  const parts = [uomWholesaleConversionExample(uom)];

  if (uomHasMiddlePack(uom)) {
    const mid = Number(uom.middle_factor ?? 0);
    parts.push(`1 ${middlePackagingLabel(uom)} = ${mid} ${smallPackagingLabel(uom)}`);
  }

  return parts.join(" · ");
}

/** Human-readable chain e.g. "Sugars: Bale → outer → piece" */
export function uomHierarchyChain(uom) {
  if (!uom) return "piece";
  if (uomIsFullPackageOnly(uom)) {
    const name = uomMeasureName(uom);
    const full = fullPackageLabel(uom);
    return name ? `${name}: ${full}` : full;
  }
  if (uomUsesMiddleAsBase(uom)) {
    const chain = `${fullPackageLabel(uom)} → ${middlePackagingLabel(uom)}`;
    const name = uomMeasureName(uom);
    return name ? `${name}: ${chain}` : chain;
  }
  const parts = [smallPackagingLabel(uom)];
  if (uomHasMiddlePack(uom)) {
    parts.unshift(middlePackagingLabel(uom));
  }
  if (uomHasFullPack(uom)) {
    parts.unshift(fullPackageLabel(uom));
  }
  const chain = parts.join(" → ");
  const name = uomMeasureName(uom);
  return name ? `${name}: ${chain}` : chain;
}

/** Build a UOM-like object from the form for live preview. */
export function uomFromForm(form) {
  const usesSmall = form.uses_small_packaging !== false;
  const hasMiddle = Boolean(form.has_middle_pack && form.middle_packaging_label?.trim());
  return {
    full_name: form.full_name,
    measure_name: form.measure_name?.trim() || null,
    uses_small_packaging: usesSmall,
    small_packaging_label: form.small_packaging_label || defaultSmallLabelForType(form.uom_type),
    middle_packaging_label: hasMiddle ? form.middle_packaging_label.trim() : null,
    middle_factor:
      usesSmall && hasMiddle && form.middle_factor !== "" ? Number(form.middle_factor) : null,
    conversion_factor:
      usesSmall || hasMiddle ? Number(form.conversion_factor ?? 1) : 1,
    uom_type: form.uom_type,
  };
}

/** Example stock lines for the UOM editor (always uses sensible whole-number remainders). */
export function uomStockReportExamples(uom) {
  const small = smallPackagingLabel(uom);
  const full = fullPackageLabel(uom);
  const factor = Number(uom?.conversion_factor ?? 1);
  const mid = Number(uom?.middle_factor ?? 0);
  const hasMiddle = uomHasMiddlePack(uom);
  const wholeSmall = uomSmallUnitIsWholeNumber(uom);

  if (uomIsFullPackageOnly(uom)) {
    return [
      { base: 25, note: `25 ${full} in stock` },
      { base: 400, note: `400 ${full} — typical wholesale quantity` },
    ];
  }

  if (uomUsesMiddleAsBase(uom)) {
    return [
      { base: factor, note: `Exactly 1 ${full} (${factor} ${middlePackagingLabel(uom)})` },
      { base: factor + 1, note: `${factor + 1} ${middlePackagingLabel(uom)} in stock` },
    ];
  }

  if (factor <= 1) {
    return [{ base: 25, note: `Stock counted in ${small} only` }];
  }

  const loose = wholeSmall
    ? Math.min(10, Math.max(1, Math.floor(factor) - 1))
    : Math.min(10, Math.max(1, factor * 0.2));
  const baseWithRemainder = Math.floor(factor) + loose;

  const examples = [
    {
      base: factor,
      note: `Exactly 1 ${full} (${factor} ${small})`,
    },
    {
      base: baseWithRemainder,
      note: `${baseWithRemainder} ${small} in stock`,
    },
  ];

  if (hasMiddle) {
    const midLoose = wholeSmall ? 2 : 2;
    examples.push({
      base: factor + mid * 10 + midLoose,
      note: `Full + middle + ${small}`,
    });
  }

  return examples;
}

