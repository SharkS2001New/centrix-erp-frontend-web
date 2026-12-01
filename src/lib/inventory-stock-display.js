function quantityOrZero(value) {
  const quantity = Number(value);
  return Number.isFinite(quantity) ? quantity : 0;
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
