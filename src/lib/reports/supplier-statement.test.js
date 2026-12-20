import { describe, expect, it } from "vitest";
import { buildSupplierStatementRows } from "./supplier-statement";

describe("buildSupplierStatementRows", () => {
  it("orders purchases, payments, and credits into monthly totals and running balances", () => {
    const rows = buildSupplierStatementRows({
      currentBalance: 125,
      purchases: [
        {
          lpo_no: 12,
          order_date: "2026-11-25 10:00:00",
          net_amount: 300,
          vat_amount: 30,
          status_name: "Received",
        },
      ],
      payments: [
        {
          date_paid: "2026-11-27",
          amount_paid: 100,
          payment_method: "Bank",
          reference_number: "TX-1",
        },
      ],
      creditNotes: [
        {
          status: "approved",
          credit_date: "2026-11-28",
          total_amount: 25,
          credit_note_no: "CN-1",
        },
        {
          status: "pending_approval",
          credit_date: "2026-11-29",
          total_amount: 50,
        },
      ],
    });

    expect(rows.map((row) => row.type)).toEqual([
      "opening",
      "purchase",
      "payment",
      "credit",
      "month-total",
    ]);
    expect(rows[0].balance).toBe(-50);
    expect(rows[1]).toMatchObject({
      date: "2026-11-25",
      debit: 300,
      vat: 30,
      balance: 250,
    });
    expect(rows[2]).toMatchObject({
      date: "",
      paymentDate: "2026-11-27",
      credit: 100,
      bank: "TX-1",
      balance: 150,
    });
    expect(rows[3]).toMatchObject({
      discount: 25,
      balance: 125,
    });
    expect(rows[4]).toMatchObject({
      date: "November 2026",
      invoiceNo: "Monthly total",
      debit: 300,
      credit: 100,
      vat: 30,
      discount: 25,
      balance: 125,
    });
  });

  it("keeps the ending balance when there are no dated transactions", () => {
    expect(
      buildSupplierStatementRows({ currentBalance: 40 }),
    ).toMatchObject([
      {
        type: "opening",
        details: "Opening balance",
        balance: 40,
      },
    ]);
  });
});
