import { describe, expect, it } from "vitest";
import { customerCreditExceededBy } from "@/lib/customer-credit";

describe("customerCreditExceededBy", () => {
  it("reports only balances above a configured limit", () => {
    expect(customerCreditExceededBy({ credit_limit: 100, current_balance: 100 })).toBe(0);
    expect(customerCreditExceededBy({ credit_limit: 100, current_balance: 100.005 })).toBe(0);
    expect(customerCreditExceededBy({ credit_limit: 100, current_balance: 125 })).toBe(25);
  });

  it("ignores unset limits and invalid balances", () => {
    expect(customerCreditExceededBy({ credit_limit: 0, current_balance: 125 })).toBe(0);
    expect(customerCreditExceededBy({ credit_limit: 100, current_balance: "invalid" })).toBe(0);
  });
});
