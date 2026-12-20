import { describe, expect, it } from "vitest";
import { customerStatementAdjustmentRows } from "@/lib/reports/customer-statement-adjustments";

describe("customerStatementAdjustmentRows", () => {
  it("maps signed balance adjustments into statement debits and credits", () => {
    expect(
      customerStatementAdjustmentRows([
        {
          id: 8,
          amount: "25.50",
          adjustment_date: "2026-12-01",
          description: "Approved discount",
          invoice_number: "INV-4",
        },
        { id: 9, amount: "-5", adjustment_date: "2026-12-02", description: "" },
      ]),
    ).toEqual([
      {
        id: "adjustment-8",
        type: "balance_adjustment",
        date: "2026-12-01",
        document: "ADJ-8",
        description: "Approved discount · Invoice INV-4",
        debit: 25.5,
        credit: 0,
        amount: 25.5,
      },
      {
        id: "adjustment-9",
        type: "balance_adjustment",
        date: "2026-12-02",
        document: "ADJ-9",
        description: "Balance adjustment",
        debit: 0,
        credit: 5,
        amount: -5,
      },
    ]);
  });

  it("skips malformed and zero-value entries", () => {
    expect(customerStatementAdjustmentRows([null, { amount: "invalid" }, { amount: 0.005 }])).toEqual([]);
  });
});
