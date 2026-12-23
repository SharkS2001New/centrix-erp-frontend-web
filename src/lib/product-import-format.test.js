import { describe, expect, it } from "vitest";
import { mapImportHeaders } from "@/components/catalog/catalog-data-import";
import { productSampleImportData } from "@/components/products/product-import-export";
import {
  normalizeProductImportExpiryDate,
  normalizeProductImportPrices,
  parseProductImportPrice,
  productImportColumns,
} from "@/lib/product-import-format";

describe("product import price fields", () => {
  it("maps branch-defined fields and avoids colliding with built-in headings", () => {
    const columns = productImportColumns({
      extraAttributes: [
        { attribute_key: "pv", label: "PV" },
        { attribute_key: "unit_price", label: "Unit price" },
      ],
    });

    expect(mapImportHeaders([{
      PV: "120",
      "Custom: Unit price": "custom value",
      "Retail price": "25",
    }], columns)).toEqual([{
      extra_attribute__pv: "120",
      extra_attribute__unit_price: "custom value",
      unit_price: "25",
    }]);
  });

  it("maps retail, cost, and intermediary prices for standard and style-size catalogues", () => {
    for (const styleSizeCatalogue of [false, true]) {
      const columns = productImportColumns({ styleSizeCatalogue, intermediaryPriceEnabled: true });
      expect(mapImportHeaders([{
        "Retail price": "2,500",
        "Cost price": "1,800",
        "Intermediary price": "2,100",
      }], columns)).toEqual([{
        unit_price: "2,500",
        last_cost_price: "1,800",
        intermediary_wholesale_price: "2,100",
      }]);
    }
  });

  it("adds intermediary price to the sample only when enabled and keeps rows aligned", () => {
    const disabled = productSampleImportData(true);
    expect(disabled.headers).not.toContain("intermediary_price");

    const enabled = productSampleImportData(true, false, true, true);
    const intermediaryIndex = enabled.headers.indexOf("intermediary_price");
    expect(intermediaryIndex).toBeGreaterThanOrEqual(0);
    expect(enabled.rows.every((row) => row.length === enabled.headers.length)).toBe(true);
    expect(enabled.row[intermediaryIndex]).toBe("2200");
  });

  it("parses formatted non-negative prices and rejects invalid amounts", () => {
    expect(parseProductImportPrice("2,500.75", "Retail price")).toBe(2500.75);
    expect(parseProductImportPrice("", "Cost price")).toBeNull();
    expect(() => parseProductImportPrice("-1", "Cost price"))
      .toThrow("Cost price must be a non-negative number.");
    expect(() => parseProductImportPrice("not a price", "Intermediary price"))
      .toThrow("Intermediary price must be a non-negative number.");
  });

  it("requires retail, cost, and intermediary prices when intermediary pricing is enabled", () => {
    expect(normalizeProductImportPrices({
      unit_price: "2,500",
      last_cost_price: "1,800",
      intermediary_wholesale_price: "2,100",
    }, true)).toEqual({
      unit_price: 2500,
      last_cost_price: 1800,
      intermediary_wholesale_price: 2100,
    });
    expect(normalizeProductImportPrices({
      unit_price: "0",
      last_cost_price: "0",
      intermediary_wholesale_price: "0",
    }, true).unit_price).toBe(0);
    expect(() => normalizeProductImportPrices({
      unit_price: "2,500",
      last_cost_price: "",
      intermediary_wholesale_price: "2,100",
    }, true)).toThrow("Cost price is required when intermediary pricing is enabled.");
  });

  it("maps batch and expiry columns only when batch tracking is enabled", () => {
    const disabled = productImportColumns();
    expect(disabled.map((column) => column.key)).not.toContain("batch_no");

    const enabled = productImportColumns({ batchTrackingEnabled: true });
    expect(mapImportHeaders([{
      "Batch number": "LOT-01",
      "Expiry date": "2027-12-31",
      "Track batch expiry": "true",
    }], enabled)).toEqual([{
      batch_no: "LOT-01",
      expiry_date: "2027-12-31",
      track_batch_expiry: "true",
    }]);
  });

  it("adds batch columns to the sample only when tracking is enabled", () => {
    const disabled = productSampleImportData(true);
    expect(disabled.headers).not.toContain("batch_no");

    const enabled = productSampleImportData(true, false, false, false, true, true);
    expect(enabled.headers).toContain("batch_no");
    expect(enabled.headers).toContain("expiry_date");
    expect(enabled.row).toHaveLength(enabled.headers.length);
  });

  it("normalizes import expiry dates to YYYY-MM-DD", () => {
    expect(normalizeProductImportExpiryDate("2027-12-31")).toBe("2027-12-31");
    expect(normalizeProductImportExpiryDate("2027-12-31T00:00:00.000Z")).toBe("2027-12-31");
    expect(normalizeProductImportExpiryDate("31/12/2027")).toBe("2027-12-31");
    expect(normalizeProductImportExpiryDate("")).toBe("");
    expect(() => normalizeProductImportExpiryDate("not-a-date"))
      .toThrow("Expiry date must be a valid date (YYYY-MM-DD).");
  });
});
