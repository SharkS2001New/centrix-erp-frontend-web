function normalizeText(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function productPerformanceLineMatches(product, line) {
  const productCode = normalizeText(product?.product_code ?? product?.id);
  const lineCode = normalizeText(line?.product_code ?? line?.item_code);
  if (productCode && lineCode) return productCode === lineCode;

  const name = normalizeText(line?.product_name ?? line?.product?.product_name);
  const target = normalizeText(product?.product_name ?? product?.displayName);
  if (!name || !target) return false;
  return name === target || name.includes(target) || target.includes(name) ||
    (productCode && name.includes(productCode));
}

export function summarizeProductPerformance(sales, product) {
  let quantitySold = 0;
  let revenue = 0;
  let orderCount = 0;

  for (const sale of sales ?? []) {
    const lines = sale?.items ?? sale?.lines ?? sale?.sale_items ?? [];
    let orderContainsProduct = false;

    for (const line of lines) {
      if (!productPerformanceLineMatches(product, line)) continue;
      orderContainsProduct = true;
      const quantity = Number(line.quantity ?? line.qty ?? 0);
      const amount = Number(
        line.display_amount ??
          line.amount ??
          line.line_amount ??
          line.line_total ??
          line.total,
      );
      const price = Number(
        line.display_unit_price ??
          line.unit_price ??
          line.price ??
          line.selling_price ??
          0,
      );
      const discount = Number(line.discount ?? line.discount_given ?? 0);

      quantitySold += Number.isFinite(quantity) ? quantity : 0;
      revenue += Number.isFinite(amount) && amount > 0
        ? amount
        : price * quantity - discount;
    }

    if (orderContainsProduct) orderCount += 1;
  }

  return { quantitySold, revenue, orderCount };
}
