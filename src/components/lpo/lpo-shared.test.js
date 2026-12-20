import { describe, expect, it } from "vitest";
import {
  computeLpoLineTotals,
  computeLpoTotals,
  lpoHeaderToForm,
  sanitizeLpoCostPrice,
} from "./lpo-shared";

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

  it("preserves the saved VAT mode when loading an LPO for editing", () => {
    const form = lpoHeaderToForm(
      { supplier_id: 1, cost_price_includes_vat: false },
      [],
    );
    expect(form.cost_price_includes_vat).toBe(false);
  });
});

describe("LPO VAT-exclusive cost totals", () => {
  const exclusive = { costPriceIncludesVat: false };

  it("adds VAT to the line amount and order total", () => {
    const line = { ordered_qty: 2, cost_price: 50, vat_rate: 16 };
    const totals = computeLpoLineTotals(line, exclusive);
    expect(totals.net).toBe(100);
    expect(totals.vat).toBe(16);
    expect(totals.gross).toBe(116);
    expect(computeLpoTotals([line], exclusive)).toMatchObject({
      subtotal: 100,
      vat: 16,
      total: 116,
    });
  });

  it("keeps zero-rated items unchanged and calculates VAT by rate group", () => {
    const totals = computeLpoTotals(
      [
        { ordered_qty: 1, cost_price: 20.25, vat_rate: 0 },
        { ordered_qty: 3, cost_price: 0.1, vat_rate: 16 },
      ],
      exclusive,
    );
    expect(totals).toMatchObject({ subtotal: 20.55, vat: 0.05, total: 20.6 });
  });

  it("does not add VAT when VAT is disabled for the organization", () => {
    const totals = computeLpoTotals(
      [{ ordered_qty: 1, cost_price: 100, vat_rate: 16 }],
      { ...exclusive, vatEnabled: false },
    );
    expect(totals).toMatchObject({ subtotal: 100, vat: 0, total: 100 });
  });

  it("calculates VAT from the aggregated taxable subtotal, rounding once per rate", () => {
    const totals = computeLpoTotals(
      [
        { ordered_qty: 1, cost_price: 0.04, vat_rate: 16 },
        { ordered_qty: 1, cost_price: 0.04, vat_rate: 16 },
      ],
      exclusive,
    );
    expect(totals).toMatchObject({ subtotal: 0.08, vat: 0.01, total: 0.09 });
  });

  it("retains decimal cost prices while typing", () => {
    expect(sanitizeLpoCostPrice("107.76")).toBe("107.76");
    expect(sanitizeLpoCostPrice("107.")).toBe("107.");
  });
});
