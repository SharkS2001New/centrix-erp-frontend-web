import { describe, expect, it } from "vitest";
import { filterSalesByUserChannel } from "@/components/reports/sales-by-user-orders-panel";

describe("filterSalesByUserChannel", () => {
  it("keeps only matching channels while retaining rows without a channel", () => {
    const orders = [
      { id: 1, channel: "POS" },
      { id: 2, channel: "mobile" },
      { id: 3 },
    ];

    expect(filterSalesByUserChannel(orders, "pos")).toEqual([orders[0], orders[2]]);
    expect(filterSalesByUserChannel(orders, "")).toEqual(orders);
  });
});
