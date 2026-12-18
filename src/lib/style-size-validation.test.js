import { describe, expect, it } from "vitest";
import { parseOpeningStockQuantity } from "./style-size-validation";

describe("parseOpeningStockQuantity", () => {
  it("accepts empty and valid non-negative quantities", () => {
    expect(parseOpeningStockQuantity("")).toBe(0);
    expect(parseOpeningStockQuantity("0")).toBe(0);
    expect(parseOpeningStockQuantity("2.5")).toBe(2.5);
  });

  it("rejects invalid and negative quantities", () => {
    expect(parseOpeningStockQuantity("-1")).toBeNull();
    expect(parseOpeningStockQuantity("not a quantity")).toBeNull();
  });
});
