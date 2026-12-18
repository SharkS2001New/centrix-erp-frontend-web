import { describe, expect, it } from "vitest";
import { summarizeSpaEndOfDay } from "@/lib/spa/end-of-day";

describe("summarizeSpaEndOfDay", () => {
  it("calculates each staff member's shop and personal share", () => {
    expect(summarizeSpaEndOfDay({
      takings: "1800",
      service_revenue: "1200",
      product_extras: "500",
      tips: "100",
      unassigned: "200",
      staff: [
        { id: 1, services: "1000", products: "300", tips: "100", commission: "200" },
      ],
    })).toEqual({
      takings: 1800,
      services: 1200,
      products: 500,
      commission: 200,
      unassigned: 200,
      tips: 100,
      staff: [{
        id: 1,
        services: 1000,
        products: 300,
        tips: 100,
        commission: 200,
        shopKeeps: 1100,
        personKeeps: 300,
      }],
    });
  });

  it("handles reports with no staff rows", () => {
    expect(summarizeSpaEndOfDay(null)).toMatchObject({
      takings: 0,
      commission: 0,
      staff: [],
    });
  });
});
