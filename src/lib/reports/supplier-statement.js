function amount(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function monthName(date) {
  const [year, month] = date.split("-");
  return new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
  }).format(new Date(Number(year), Number(month) - 1, 1));
}

const TRANSACTION_ORDER = { purchase: 0, credit: 1, payment: 2 };

export function buildSupplierStatementRows({
  purchases = [],
  payments = [],
  creditNotes = [],
  currentBalance = 0,
} = {}) {
  const transactions = [
    ...purchases
      .filter(
        (purchase) =>
          Number(purchase.lpo_status_code) !== 7 &&
          String(purchase.status_name ?? "").toLowerCase() !== "cancelled",
      )
      .map((purchase) => ({
        type: "purchase",
        date: String(purchase.order_date ?? "").slice(0, 10),
        sortDate: String(purchase.order_date ?? "").slice(0, 10),
        invoiceNo:
          purchase.supplier_invoice_no ||
          purchase.po_number ||
          purchase.lpo_no ||
          "",
        details: purchase.reference_number || "Purchase order",
        debit: amount(purchase.net_amount ?? purchase.total_amount),
        credit: 0,
        vat: amount(purchase.vat_amount),
        discount: 0,
        bank: "",
      })),
    ...payments.map((payment) => ({
      type: "payment",
      date: "",
      sortDate: String(payment.date_paid ?? "").slice(0, 10),
      invoiceNo:
        payment.supplier_invoice_number ||
        payment.po_number ||
        payment.lpo_no ||
        "",
      details: payment.payment_method
        ? `Payment - ${payment.payment_method}`
        : "Payment",
      debit: 0,
      credit: amount(payment.amount_paid),
      vat: 0,
      discount: 0,
      bank:
        payment.reference_number ||
        payment.cheque_number ||
        payment.payment_method ||
        "",
    })),
    ...creditNotes
      .filter((note) => note.status === "approved")
      .map((note) => ({
        type: "credit",
        date: String(note.credit_date ?? "").slice(0, 10),
        sortDate: String(note.credit_date ?? "").slice(0, 10),
        invoiceNo: note.credit_note_no || "",
        details: note.reason || note.description || "Supplier credit",
        debit: 0,
        credit: 0,
        vat: 0,
        discount: amount(note.total_amount),
        bank: "",
      })),
  ]
    .filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.sortDate))
    .sort(
      (a, b) =>
        a.sortDate.localeCompare(b.sortDate) ||
        TRANSACTION_ORDER[a.type] - TRANSACTION_ORDER[b.type] ||
        String(a.invoiceNo).localeCompare(String(b.invoiceNo)),
    );

  const transactionNet = transactions.reduce(
    (total, row) => total + row.debit - row.credit - row.discount,
    0,
  );
  let balance = amount(currentBalance) - transactionNet;
  const rows = [
    {
      type: "opening",
      date: "",
      invoiceNo: "",
      details: "Opening balance",
      debit: null,
      credit: null,
      paymentDate: "",
      bank: "",
      vat: null,
      discount: null,
      balance,
    },
  ];

  for (let index = 0; index < transactions.length; ) {
    const month = transactions[index].sortDate.slice(0, 7);
    const totals = { debit: 0, credit: 0, vat: 0, discount: 0 };

    while (
      index < transactions.length &&
      transactions[index].sortDate.slice(0, 7) === month
    ) {
      const transaction = transactions[index];
      balance += transaction.debit - transaction.credit - transaction.discount;
      totals.debit += transaction.debit;
      totals.credit += transaction.credit;
      totals.vat += transaction.vat;
      totals.discount += transaction.discount;
      rows.push({
        ...transaction,
        sortDate: undefined,
        paymentDate: transaction.type === "payment" ? transaction.sortDate : "",
        balance,
      });
      index += 1;
    }

    rows.push({
      type: "month-total",
      date: monthName(month),
      invoiceNo: "Monthly total",
      details: "",
      debit: totals.debit,
      credit: totals.credit,
      paymentDate: "",
      bank: "",
      vat: totals.vat,
      discount: totals.discount,
      balance,
    });
  }

  return rows;
}
