import { describe, expect, it } from "vitest";
import { computeLpoLineTotals, computeLpoTotals, lpoHeaderToForm } from "./lpo-shared";

describe("LPO VAT-inclusive cost totals", () => {
  it("extracts VAT from inclusive cost instead of adding it", () => {
    const line = { ordered_qty: 2, cost_price: 116, vat_rate: 16 };
    const totals = computeLpoLineTotals(line);
    expect(totals.gross).toBe(232);
    expect(totals.vat).toBe(32);
    expect(totals.net).toBe(200);
  });

  it("keeps order total equal to qty × cost", () => {
    const lines = [
      { ordered_qty: 2, cost_price: 116, vat_rate: 16 },
      { ordered_qty: 1, cost_price: 100, vat_rate: 0 },
    ];
    const totals = computeLpoTotals(lines);
    expect(totals.total).toBe(332);
    expect(totals.vat).toBe(32);
    expect(totals.subtotal).toBe(300);
  });

  it("shows line amount as qty × inclusive cost (gross)", () => {
    const line = { ordered_qty: 1200, cost_price: 6300, vat_rate: 16 };
    const totals = computeLpoLineTotals(line);
    expect(totals.gross).toBe(7_560_000);
    expect(totals.net).toBeCloseTo(6_517_241.38, 1);
    expect(totals.vat).toBeCloseTo(1_042_758.62, 1);
  });

  it("preserves size SKU metadata when loading an LPO for editing", () => {
    const form = lpoHeaderToForm(
      { supplier_id: 1 },
      [{ product_code: "DRESS-22", product_name: "Dress", style_code: "DRESS", size_label: "22" }],
    );

    expect(form.lines[0]).toMatchObject({
      product_code: "DRESS-22",
      style_code: "DRESS",
      size_label: "22",
    });
  });
});
