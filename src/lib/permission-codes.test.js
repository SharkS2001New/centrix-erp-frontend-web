import { describe, expect, it } from "vitest";
import { canViewReport, reportPermissionCode } from "@/lib/permission-codes";

describe("individual report permissions", () => {
  it("uses the distinct permission for Profit & Loss by product", () => {
    expect(reportPermissionCode("profit-loss-by-product")).toBe(
      "reports.profit_loss_by_product.view",
    );
    expect(
      canViewReport(
        "profit-loss-by-product",
        (code) => code === "reports.profit_loss_by_product.view",
      ),
    ).toBe(true);
    expect(
      canViewReport(
        "profit-loss-by-product",
        (code) => code === "reports.profit_loss.view",
      ),
    ).toBe(false);
  });
});
