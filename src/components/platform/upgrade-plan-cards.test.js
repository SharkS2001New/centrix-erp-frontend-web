import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { annualizedMonthlyOffer, monthOffer, PlanGroup } from "@/components/platform/upgrade-plan-cards";

const currentPlanOffer = monthOffer({
  id: 7,
  name: "Shop Starter",
  monthly_price: 2000,
  features: [],
});

function renderCurrentPlan(allowCurrentPlanPurchase = false) {
  return renderToStaticMarkup(
    createElement(PlanGroup, {
      offers: [currentPlanOffer],
      currentName: "Shop Starter",
      currentPlanId: 7,
      canPay: true,
      allowCurrentPlanPurchase,
      onPay: () => {},
    }),
  );
}

describe("PlanGroup current plan checkout", () => {
  it("allows a trialing subscriber to pay for their current plan", () => {
    const markup = renderCurrentPlan(true);

    expect(markup).toContain(">Pay Now</button>");
    expect(markup).not.toContain('disabled=""');
  });

  it("keeps the active subscriber's current plan button disabled", () => {
    const markup = renderCurrentPlan();

    expect(markup).toContain(">Your current plan</button>");
    expect(markup).toContain('disabled=""');
  });
});

describe("yearly-locked monthly package offer", () => {
  it("quotes twelve months and marks checkout as yearly", () => {
    const offer = annualizedMonthlyOffer(
      { id: 8, name: "Shop", monthly_price: 2000, currency: "KES" },
      { percent: 0, min_months: 3 },
    );

    expect(offer).toMatchObject({
      billing: "yearly",
      months: 12,
      amount: 24000,
      kind: "year_locked",
    });
  });

  it("applies the existing duration discount to the annual total", () => {
    const offer = annualizedMonthlyOffer(
      { id: 8, name: "Shop", monthly_price: 2000, currency: "KES" },
      { percent: 10, min_months: 3 },
    );

    expect(offer.gross).toBe(24000);
    expect(offer.amount).toBe(21600);
  });
});
