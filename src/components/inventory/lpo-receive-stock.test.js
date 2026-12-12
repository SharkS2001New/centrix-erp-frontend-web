import { describe, expect, it } from "vitest";
import {
  lpoLineDisplayAmount,
  lpoReceiveSessionTotal,
  lpoSessionLineAmount,
  lpoSessionReceivedPackQty,
  lpoSessionReceiveAmount,
  offerAdjustedUnitCost,
  packQtyFromReceiveBase,
  receiveLpoEntries,
  receiveBaseForLine,
  resolveLineUnitCost,
  uomForLpoReceiveLine,
} from "@/components/inventory/lpo-receive-stock";
import { uomStockTakeLevels } from "@/lib/uom-packaging";

describe("offerAdjustedUnitCost", () => {
  it("averages PO cost across ordered + offer qty", () => {
    expect(
      offerAdjustedUnitCost({
        originalCost: 100,
        paidPackQty: 10,
        receivedPackQty: 15,
      }),
    ).toBeCloseTo(66.6667, 4);
  });

  it("returns null when there is no offer portion", () => {
    expect(
      offerAdjustedUnitCost({
        originalCost: 100,
        paidPackQty: 10,
        receivedPackQty: 10,
      }),
    ).toBeNull();
  });
});

describe("packQtyFromReceiveBase", () => {
  it("converts counted device units into the purchase-order package quantity", () => {
    expect(packQtyFromReceiveBase(42, { conversion_factor: 12 })).toBe(3.5);
  });
});

describe("lpoLineDisplayAmount", () => {
  const uom = {
    conversion_factor: 1,
    middle_factor: 1,
    small_packaging_label: "pcs",
  };

  it("shows cumulative received + receiving qty × cost while receiving", () => {
    const line = { id: 1, ordered_qty: 50, received_qty: 31, cost_price: 391 };
    const counts = { "1:small": "20" };
    expect(lpoLineDisplayAmount(line, uom, counts, 391)).toBe(19941);
  });

  it("shows received × cost when the line is fully received and nothing is entering now", () => {
    const line = { id: 2, ordered_qty: 200, received_qty: 204, offer_qty: 4, cost_price: 490 };
    expect(lpoLineDisplayAmount(line, uom, {}, 490)).toBe(99960);
  });

  it("shows received × cost for partial lines with nothing receiving now", () => {
    const line = { id: 3, ordered_qty: 120, received_qty: 80, cost_price: 843 };
    expect(lpoLineDisplayAmount(line, uom, {}, 843)).toBe(67440);
  });
});

describe("lpoSessionLineAmount — total = all qty × cost", () => {
  const uom = {
    conversion_factor: 1,
    middle_factor: 1,
    small_packaging_label: "pcs",
  };

  it("bills ALL received packs at the entered unit cost", () => {
    const line = { id: 1, ordered_qty: 10, received_qty: 0, cost_price: 1565 };
    const counts = { "1:small": "3" };
    // 3 qty × 1565 = 4695
    expect(lpoSessionLineAmount(line, uom, counts, 1565)).toBe(4695);
  });

  it("includes offer packs in the total (supplier invoiced full qty)", () => {
    const line = { id: 2, ordered_qty: 2, received_qty: 0, cost_price: 100 };
    const counts = { "2:small": "5" };
    // 5 qty × 100 = 500 (not 200 like before)
    expect(lpoSessionLineAmount(line, uom, counts, 100)).toBe(500);
  });

  it("uses edited unit cost when provided", () => {
    const line = { id: 3, ordered_qty: 10, received_qty: 0, cost_price: 100 };
    const counts = { "3:small": "2" };
    // 2 × 480.39 = 960.78
    expect(lpoSessionLineAmount(line, uom, counts, 480.39)).toBeCloseTo(960.78, 2);
  });
});

describe("lpoSessionReceivedPackQty", () => {
  const uom = {
    conversion_factor: 1,
    middle_factor: 1,
    small_packaging_label: "pcs",
  };

  it("returns total received qty (no offer exclusion)", () => {
    const line = { id: 4, ordered_qty: 2, received_qty: 0, cost_price: 100 };
    expect(lpoSessionReceivedPackQty(line, uom, { "4:small": "5" })).toBe(5);
  });
});

describe("lpoReceiveSessionTotal", () => {
  const uomById = new Map([
    [
      1,
      {
        id: 1,
        conversion_factor: 1,
        middle_factor: 1,
        small_packaging_label: "pcs",
      },
    ],
  ]);

  it("sums all qty × cost for each line", () => {
    const lines = [
      { id: 10, unit_id: 1, ordered_qty: 5, received_qty: 0, cost_price: 100 },
      { id: 11, unit_id: 1, ordered_qty: 5, received_qty: 0, cost_price: 50 },
    ];
    const counts = { "10:small": "2", "11:small": "1" };
    const costs = { 10: "100", 11: "50" };
    // (2 × 100) + (1 × 50) = 250
    expect(lpoReceiveSessionTotal(lines, uomById, counts, costs)).toBe(250);
  });
});

describe("resolveLineUnitCost", () => {
  it("prefers edited cost over PO line cost", () => {
    const line = { id: 1, cost_price: 490 };
    expect(resolveLineUnitCost(line, { 1: "480.39" })).toBe(480.39);
    expect(resolveLineUnitCost(line, {})).toBe(490);
  });
});

describe("receiveLpoEntries", () => {
  it("continues after an individual line failure and reports each result", async () => {
    const entries = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const attempted = [];
    const result = await receiveLpoEntries(entries, async (entry) => {
      attempted.push(entry.id);
      if (entry.id === 2) throw new Error("Line failed");
    });

    expect(attempted).toEqual([1, 2, 3]);
    expect(result.received.map((entry) => entry.id)).toEqual([1, 3]);
    expect(result.failures).toEqual([
      { entry: entries[1], error: expect.objectContaining({ message: "Line failed" }) },
    ]);
    expect(result.notAttempted).toBe(0);
  });

  it("stops after an authorization failure", async () => {
    const attempted = [];
    const result = await receiveLpoEntries(
      [{ id: 1 }, { id: 2 }, { id: 3 }],
      async (entry) => {
        attempted.push(entry.id);
        throw Object.assign(new Error("Forbidden"), { status: 403 });
      },
    );

    expect(attempted).toEqual([1]);
    expect(result.notAttempted).toBe(2);
  });
});

describe("LPO receive Bag + kg (full-package UOM)", () => {
  const bagUom = {
    id: 9,
    uom_type: "bag",
    full_name: "Bag",
    conversion_factor: 50,
    small_packaging_label: "kg",
    uses_small_packaging: false,
  };
  const uomById = new Map([[9, bagUom], ["9", bagUom]]);

  it("unlocks Bag and kg fields for From-purchase-order lines", () => {
    const line = {
      id: 44,
      unit_id: 9,
      package_name: "Bag",
      conversion_factor: 50,
      measure_unit: "kg",
    };
    const uom = uomForLpoReceiveLine(line, uomById);
    expect(uomStockTakeLevels(uom).map((l) => l.label)).toEqual(["Bag", "kg"]);
  });

  it("counts bags plus leftover kg into base units", () => {
    const line = { id: 44, unit_id: 9, conversion_factor: 50 };
    const uom = uomForLpoReceiveLine(line, uomById);
    expect(
      receiveBaseForLine("44", uom, { "44:full": "2", "44:small": "10" }),
    ).toBe(110);
  });

  it("falls back to LPO line conversion when catalog UOM is missing", () => {
    const uom = uomForLpoReceiveLine(
      { id: 1, package_name: "Bag", conversion_factor: 50, measure_unit: "kg" },
      new Map(),
    );
    expect(uomStockTakeLevels(uom).map((l) => l.label)).toEqual(["Bag", "kg"]);
  });
});
