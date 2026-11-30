import { describe, expect, it } from "vitest";
import { expandLinesForSubmit, REASON_SCOPE } from "./supplier-return-shared";

describe("supplier return IMEI lines", () => {
  it("submits the exact selected serialized unit ids", () => {
    const lines = expandLinesForSubmit(
      [
        {
          product_code: "PHONE-1",
          quantity: "2",
          package_type: "pieces",
          stock_location: "store",
          track_imei: true,
          serial_units: [
            { id: 21, imei: "123456789012345" },
            { id: 22, imei: "123456789012346" },
          ],
        },
      ],
      REASON_SCOPE.ORDER,
      "Damaged devices",
    );

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      product_code: "PHONE-1",
      quantity: 2,
      serial_unit_ids: [21, 22],
      reason: "Damaged devices",
    });
  });
});
