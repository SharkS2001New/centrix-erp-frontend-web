import { describe, expect, it } from "vitest";
import { stockTakeCountsAreValid } from "./stock-take-count-inputs";
import { uomForAmountStock, stockTakeCountsToBase } from "@/lib/stock-uom";
import { uomStockTakeLevels } from "@/lib/uom-packaging";

const levels = [{ key: "full" }, { key: "small" }];

describe("stockTakeCountsAreValid", () => {
  it("accepts explicit zero counts", () => {
    expect(
      stockTakeCountsAreValid("line-1", levels, {
        "line-1:full": "0",
        "line-1:small": "0",
      }),
    ).toBe(true);
  });

  it("rejects blank or negative count fields", () => {
    expect(
      stockTakeCountsAreValid("line-1", levels, {
        "line-1:full": "2",
        "line-1:small": "",
      }),
    ).toBe(false);
    expect(
      stockTakeCountsAreValid("line-1", levels, {
        "line-1:full": "-1",
        "line-1:small": "3",
      }),
    ).toBe(false);
  });
});

describe("sell-by-amount stock counts", () => {
  it("counts partial liquid packages in the small unit for balancing", () => {
    const uom = {
      uses_small_packaging: false,
      full_name: "Bottle",
      conversion_factor: 150,
      small_packaging_label: "ml",
      uom_type: "bottle",
    };
    const stockUom = uomForAmountStock(uom);
    const levels = uomStockTakeLevels(stockUom);

    expect(levels.map((level) => level.key)).toEqual(["full", "small"]);
    expect(levels.map((level) => level.label)).toEqual(["Bottle", "ml"]);
    expect(stockTakeCountsToBase({ full: 1, small: 3 }, stockUom)).toBe(153);
  });
});
