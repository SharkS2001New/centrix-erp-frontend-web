export function parseOpeningStockQuantity(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return 0;
  const quantity = Number(raw);
  return Number.isFinite(quantity) && quantity >= 0 ? quantity : null;
}
