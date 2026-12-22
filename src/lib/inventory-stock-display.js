function quantityOrZero(value) {
  const quantity = Number(value);
  return Number.isFinite(quantity) ? quantity : 0;
}

export function stockLocationValue(quantity, conversionFactor, unitPrice) {
  const factor = Number(conversionFactor);
  const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
  const qty = Number(quantity);
  const price = Number(unitPrice);
  const safeQty = Number.isFinite(qty) ? qty : 0;
  const safePrice = Number.isFinite(price) ? Math.max(0, price) : 0;
  return Math.round((safeQty / safeFactor) * safePrice * 100) / 100;
}

export function stockLocationVisibility(locations = []) {
  const available = new Set(locations);
  const shop = available.has("shop");
  const store = available.has("store");
  return { shop, store, combined: shop && store };
}

export function formatStockAmountSummary(amounts, locations, formatAmount, labels = {}) {
  const visible = stockLocationVisibility(locations);
  const shopLabel = labels.shop ?? "Shop";
  const storeLabel = labels.store ?? "Store";
  const shop = Number(amounts?.shop) || 0;
  const store = Number(amounts?.store) || 0;

  if (visible.combined) {
    return `${shopLabel}: ${formatAmount(shop)} · ${storeLabel}: ${formatAmount(store)} · Combined: ${formatAmount(shop + store)}`;
  }
  if (visible.store && !visible.shop) return formatAmount(store);
  return formatAmount(shop);
}

export function formatStockQuantitySummary(amounts, locations, formatQuantity, labels = {}) {
  const visible = stockLocationVisibility(locations);
  const shopLabel = labels.shop ?? "Shop";
  const storeLabel = labels.store ?? "Store";
  const shop = Number(amounts?.shop) || 0;
  const store = Number(amounts?.store) || 0;

  if (visible.combined) {
    return `${shopLabel} ${formatQuantity(shop)}, ${storeLabel} ${formatQuantity(store)}, Combined ${formatQuantity(shop + store)}`;
  }
  if (visible.store && !visible.shop) return `${storeLabel} ${formatQuantity(store)}`;
  return `${shopLabel} ${formatQuantity(shop)}`;
}

export function stockQuantityForDisplay(row, location, includeRepStock = false) {
  const availableKey = `${location}_quantity`;
  if (!includeRepStock) return quantityOrZero(row?.[availableKey]);

  const onHandKey = `${location}_on_hand`;
  const onHand = row?.[onHandKey];
  if (onHand != null && Number.isFinite(Number(onHand))) return Number(onHand);

  return (
    quantityOrZero(row?.[availableKey]) +
    quantityOrZero(row?.[`rep_allocated_${location}`])
  );
}
