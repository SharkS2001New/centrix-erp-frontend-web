import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  OrderInlineItems,
  OrderLineItemsTable,
  ServiceSaleLineDetails,
} from "@/components/sales/sales-orders-shared";

describe("ServiceSaleLineDetails", () => {
  it("shows the labourer and entered expenses for a service line", () => {
    const markup = renderToStaticMarkup(
      createElement(ServiceSaleLineDetails, {
        line: {
          is_service: true,
          service_laborer_name: "Amina",
          service_expenses: [{ description: "Hair oil", amount: 25 }],
        },
      }),
    );

    expect(markup).toContain("Service labourer:");
    expect(markup).toContain("Amina");
    expect(markup).toContain("Service expenses (internal)");
    expect(markup).toContain("Hair oil");
    expect(markup).toContain("25");
  });

  it("shows the service name with labourer and expenses in order history", () => {
    const markup = renderToStaticMarkup(
      createElement(OrderInlineItems, {
        items: [
          {
            id: 1,
            product_code: "SERVICE-01",
            product_name: "Hair treatment",
            product: { is_service: true, product_name: "Hair treatment" },
            quantity: 1,
            unit_price: 500,
            amount: 500,
            service_laborer_name: "Amina",
            service_expenses: [{ description: "Hair oil", amount: 25 }],
          },
        ],
        loading: false,
        uomById: new Map(),
      }),
    );

    expect(markup).toContain("Hair treatment");
    expect(markup).toContain("Amina");
    expect(markup).toContain("Hair oil");
    expect(markup).toContain("25");
    expect(markup).not.toContain("KES 500");
    expect(markup).toMatch(/<td class="px-4 py-2\.5 text-center text-slate-700"><\/td>/);
    expect(markup).toMatch(/<td class="px-4 py-2\.5 text-right font-medium text-slate-900"><\/td>/);
  });

  it("hides service quantity and amount in the order detail line table", () => {
    const markup = renderToStaticMarkup(
      createElement(OrderLineItemsTable, {
        items: [
          {
            id: 2,
            product_code: "SERVICE-02",
            product_name: "Spa package",
            is_service: true,
            quantity: 2,
            unit_price: 750,
            amount: 1500,
          },
        ],
        uomById: new Map(),
      }),
    );

    expect(markup).toContain("Spa package");
    expect(markup).not.toContain("KES 750");
    expect(markup).not.toContain("KES 1,500");
  });

  it("does not show service details for an ordinary product line", () => {
    const markup = renderToStaticMarkup(
      createElement(ServiceSaleLineDetails, {
        line: {
          is_service: false,
          product: { is_service: false },
          service_expenses: [],
        },
      }),
    );

    expect(markup).toBe("");
  });
});
