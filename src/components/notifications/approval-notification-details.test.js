import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApprovalNotificationDetails } from "@/components/notifications/approval-notification-details";

describe("ApprovalNotificationDetails", () => {
  it("shows numbered branch-transfer items with their quantities", () => {
    const markup = renderToStaticMarkup(
      createElement(ApprovalNotificationDetails, {
        item: {
          type: "approval",
          action_request: {
            type: "branch_stock_transfer_acceptance",
            payload: {
              items: [
                { product_name: "Shampoo", product_code: "SKU-1", quantity: 3 },
                { product_name: "Conditioner", product_code: "SKU-2", quantity: 1.5 },
              ],
            },
          },
        },
      }),
    );

    expect(markup).toContain("<ol");
    expect(markup).toContain("3 × Shampoo (SKU-1)");
    expect(markup).toContain("1.5 × Conditioner (SKU-2)");
  });
});
