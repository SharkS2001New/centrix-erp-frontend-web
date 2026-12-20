export function customerStatementAdjustmentRows(adjustments) {
  if (!Array.isArray(adjustments)) return [];

  return adjustments.flatMap((adjustment, index) => {
    if (!adjustment || typeof adjustment !== "object") return [];
    const amount = Number(adjustment.amount);
    if (!Number.isFinite(amount) || Math.abs(amount) <= 0.009) return [];

    const invoiceNumber = String(adjustment.invoice_number ?? "").trim();
    const invoiceLabel = invoiceNumber ? ` · Invoice ${invoiceNumber}` : "";
    const description = String(adjustment.description ?? "").trim();
    const id = adjustment.id ?? index;

    return [{
      id: `adjustment-${id}`,
      type: "balance_adjustment",
      date: adjustment.adjustment_date,
      document: `ADJ-${id}`,
      description: `${description || "Balance adjustment"}${invoiceLabel}`,
      debit: amount > 0 ? amount : 0,
      credit: amount < 0 ? Math.abs(amount) : 0,
      amount,
    }];
  });
}
