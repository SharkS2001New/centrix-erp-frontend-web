function asBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  return ["1", "true", "yes", "on"].includes(String(value).trim().toLowerCase());
}

function settingValue(capabilities, sales, key) {
  if (Object.hasOwn(capabilities ?? {}, key)) return capabilities[key];
  if (Object.hasOwn(sales ?? {}, key)) return sales[key];
  return undefined;
}

export function resolveSellingPriceAdjustmentPolicy(capabilities) {
  const sales = capabilities?.module_settings?.sales;
  const rawPercent = settingValue(
    capabilities,
    sales,
    "as_mobile_price_adjustment_percent",
  );
  const parsedPercent =
    rawPercent === null || rawPercent === ""
      ? null
      : rawPercent === undefined
        ? 20
        : Number(rawPercent);
  const percent =
    parsedPercent === null
      ? null
      : Number.isFinite(parsedPercent) && parsedPercent >= 0
        ? Math.min(1000, parsedPercent)
        : 20;

  return {
    enabled: asBoolean(
      settingValue(capabilities, sales, "as_mobile_allow_price_update"),
    ),
    percent,
    decreaseAllowed: asBoolean(
      settingValue(capabilities, sales, "as_mobile_allow_price_decrease"),
      true,
    ),
  };
}

export function sellingPriceAdjustmentBounds(basePrice, policy) {
  const base = Number(basePrice);
  if (!Number.isFinite(base) || base <= 0) return null;

  return {
    min:
      policy?.decreaseAllowed === false
        ? base
        : policy?.percent == null
          ? 0
          : base * (1 - policy.percent / 100),
    max:
      policy?.percent == null ? null : base * (1 + policy.percent / 100),
  };
}

export function sellingPriceAdjustmentError(price, basePrice, policy) {
  if (!policy?.enabled) return null;

  const entered = Number(price);
  const base = Number(basePrice);
  if (!Number.isFinite(entered) || entered <= 0) {
    return "Enter a selling price greater than zero.";
  }
  if (!Number.isFinite(base) || base <= 0) {
    return "The current selling price is unavailable.";
  }

  const bounds = sellingPriceAdjustmentBounds(base, policy);
  if (bounds?.min > 0 && entered < bounds.min - 0.000001) {
    return policy.decreaseAllowed
      ? `Price must be within ${policy.percent}% of the current selling price.`
      : policy.percent == null
        ? "Price must be at or above the current selling price."
        : `Price must be at or above the selling price and within ${policy.percent}% above it.`;
  }
  if (bounds?.max != null && entered > bounds.max + 0.000001) {
    return policy.percent == null
      ? "Enter a valid selling price."
      : policy.decreaseAllowed
        ? `Price must be within ${policy.percent}% of the current selling price.`
        : `Price must be at or above the selling price and within ${policy.percent}% above it.`;
  }

  return null;
}

export function sellingPriceAdjustmentMultiplier(price, basePrice) {
  const entered = Number(price);
  const base = Number(basePrice);
  if (!Number.isFinite(entered) || !Number.isFinite(base) || base <= 0) {
    return 1;
  }
  return entered / base;
}
