import { describe, expect, it } from "vitest";
import {
  fullPackageOnlyUomImportRows,
  preservedUomUpdatePayload,
  uomIsLiquidMeasure,
} from "@/lib/uom-packaging";

describe("uomIsLiquidMeasure", () => {
  it("accepts liquid base labels and rejects count and weight labels", () => {
    expect(
      uomIsLiquidMeasure({
        uom_type: "bottle",
        small_packaging_label: "ml",
        conversion_factor: 150,
      }),
    ).toBe(true);
    expect(
      uomIsLiquidMeasure({
        uom_type: "l",
        small_packaging_label: "litres",
        conversion_factor: 10,
      }),
    ).toBe(true);
    expect(
      uomIsLiquidMeasure({
        uom_type: "bag",
        small_packaging_label: "kg",
        conversion_factor: 50,
      }),
    ).toBe(false);
  });

  describe("fullPackageOnlyUomImportRows", () => {
    it("returns an empty list instead of throwing for invalid spreadsheet rows", () => {
      expect(fullPackageOnlyUomImportRows(null)).toEqual([]);
      expect(fullPackageOnlyUomImportRows({ full_name: "Carton" })).toEqual([]);
    });

    it("overrides package breakdown fields for retail-disabled imports", () => {
      expect(
        fullPackageOnlyUomImportRows([
          {
            full_name: "Carton",
            uses_small_packaging: true,
            has_middle_pack: true,
            middle_packaging_label: "Outer",
            middle_factor: 6,
            conversion_factor: 24,
            uom_type: "piece",
          },
        ]),
      ).toEqual([
        {
          full_name: "Carton",
          uses_small_packaging: false,
          has_middle_pack: false,
          small_packaging_label: "carton",
          middle_packaging_label: null,
          middle_factor: null,
          conversion_factor: 1,
          is_base_unit: true,
          uom_type: "piece",
        },
      ]);
    });
  });

  describe("preservedUomUpdatePayload", () => {
    it("keeps an existing package hierarchy unchanged while updating active status", () => {
      const uom = {
        id: 8,
        full_name: "Carton",
        measure_name: "Drink",
        uses_small_packaging: true,
        small_packaging_label: "bottle",
        middle_packaging_label: "outer",
        middle_factor: 6,
        conversion_factor: 24,
        uom_type: "piece",
        is_base_unit: false,
      };

      expect(preservedUomUpdatePayload(uom, false)).toEqual({
        full_name: "Carton",
        measure_name: "Drink",
        uses_small_packaging: true,
        small_packaging_label: "bottle",
        middle_packaging_label: "outer",
        middle_factor: 6,
        uom_type: "piece",
        conversion_factor: 24,
        is_base_unit: false,
        is_active: false,
      });
    });
  });
});
