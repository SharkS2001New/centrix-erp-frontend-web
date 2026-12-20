import { describe, expect, it } from "vitest";
import {
  procurementFormFromApi,
  procurementPayloadFromForm,
} from "./procurement-settings";

describe("LPO price VAT setting", () => {
  it("defaults existing organizations to VAT-inclusive prices", () => {
    expect(procurementFormFromApi({}).lpo_cost_price_includes_vat).toBe(true);
  });

  it("serializes the organization choice", () => {
    expect(
      procurementPayloadFromForm({ lpo_cost_price_includes_vat: false })
        .lpo_cost_price_includes_vat,
    ).toBe(false);
  });
});
