import { describe, expect, it } from "vitest";
import {
  isManualLicencePaymentEligible,
  manualLicencePaymentAmount,
} from "@/lib/platform-billing";

describe("manual licence payment eligibility", () => {
  it("allows a trial subscription when its assigned plan has a paid renewal", () => {
    const subscription = {
      status: "trialing",
      is_trial: true,
      plan: { renewal_price: 2000 },
    };

    expect(isManualLicencePaymentEligible(subscription)).toBe(true);
    expect(manualLicencePaymentAmount(subscription)).toBe(2000);
  });

  it("uses the configured installment price when there is no renewal price", () => {
    expect(
      manualLicencePaymentAmount({
        status: "trialing",
        plan: { yearly_billing: "installments", installment_amount: 5000 },
      }),
    ).toBe(5000);
  });

  it("does not offer subscriptions without a positive configured amount", () => {
    expect(isManualLicencePaymentEligible({ status: "trialing", plan: {} })).toBe(false);
    expect(isManualLicencePaymentEligible({ renewal_price: 0, amount: 0 })).toBe(false);
  });
});
