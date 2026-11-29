import { describe, expect, it } from "vitest";
import { imeiSpreadsheetRowsToText } from "@/lib/serialized-imei-import";

describe("IMEI spreadsheet import", () => {
  it("maps primary and optional secondary IMEI columns for stock receipts", () => {
    expect(imeiSpreadsheetRowsToText([
      { IMEI: "356789012345678", "IMEI 2": "867530900000001" },
      { IMEI: "356789012345679", "IMEI 2": "" },
      { IMEI: "", "IMEI 2": "" },
    ])).toBe("356789012345678,867530900000001\n356789012345679,");
  });

  it("maps branch and location columns for existing-stock reconciliation", () => {
    expect(imeiSpreadsheetRowsToText([
      {
        branch_id: "1",
        stock_location: "shop",
        imei: "356789012345678",
        imei_2: "867530900000001",
      },
    ], "reconciliation")).toBe("1,shop,356789012345678,867530900000001");
  });

  it("rejects workbooks without a primary IMEI column", () => {
    expect(() => imeiSpreadsheetRowsToText([{ serial: "356789012345678" }]))
      .toThrow("The spreadsheet must include an IMEI column.");
  });
});
