import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CustomerBalanceDiscountForm } from "@/components/customers/customer-balance-discount-form";

vi.mock("@/contexts/auth-context", () => ({
  useAuth: () => ({
    capabilities: {},
    hasPermission: (permission) => permission === "payments.manage",
  }),
}));

describe("CustomerBalanceDiscountForm", () => {
  it("disables another discount during the current balance cycle", () => {
    const markup = renderToStaticMarkup(
      createElement(CustomerBalanceDiscountForm, {
        customer: {
          customer_name: "Test customer",
          current_balance: 100,
          discount_used_this_cycle: true,
        },
      }),
    );

    expect(markup).toContain("A discount has already been given");
    expect(markup).toContain("Apply discount");
    expect(markup).toContain('disabled=""');
  });
});
