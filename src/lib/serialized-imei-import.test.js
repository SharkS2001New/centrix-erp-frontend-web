import { describe, expect, it } from "vitest";
import {
  csvTextToRows,
  countImeiDevices,
  imeiCsvSample,
  imeiSpreadsheetRowsToText,
  parseImeiRows,
  parseReconciliationImeiRows,
  readSerializedImeiExcelFile,
} from "@/lib/serialized-imei-import";

describe("IMEI spreadsheet import", () => {
  it("provides CSV samples with the required IMEI headers", () => {
    const receiptSample = imeiCsvSample();
    expect(receiptSample).toBe("IMEI\n356789012345678\n");
    expect(imeiSpreadsheetRowsToText(csvTextToRows(receiptSample))).toBe(
      "356789012345678",
    );

    const reconciliationSample = imeiCsvSample("reconciliation");
    expect(reconciliationSample).toBe("branch_id,location,IMEI\n1,shop,356789012345678\n");
    expect(imeiSpreadsheetRowsToText(
      csvTextToRows(reconciliationSample),
      "reconciliation",
    )).toBe("1,shop,356789012345678");
  });

  it("accepts one unique primary IMEI per device", () => {
    expect(parseImeiRows("356789012345678\n356789012345679")).toEqual([
      { imei: "356789012345678" },
      { imei: "356789012345679" },
    ]);
    expect(() => parseImeiRows("356789012345678\n356789012345678"))
      .toThrow("The same IMEI appears more than once.");
    expect(() => parseImeiRows("356789012345678,867530900000001"))
      .toThrow("IMEI line 1 must contain one IMEI only.");
  });

  it("counts valid scanned or imported device IMEIs", () => {
    expect(countImeiDevices("imei\n356789012345678\n356789012345679")).toBe(2);
    expect(countImeiDevices("356789012345678\n356789012345678")).toBe(0);
    expect(countImeiDevices("")).toBe(0);
  });

  it("imports a CSV file directly", async () => {
    const file = {
      name: "devices.csv",
      text: async () => "imei\n356789012345678\n356789012345679",
    };

    await expect(readSerializedImeiExcelFile(file))
      .resolves.toBe("356789012345678\n356789012345679");
  });

  it("parses CSV headers and quoted fields", () => {
    expect(csvTextToRows('\uFEFFimei,imei_2\n"356789012345678","867530900000001"')).toEqual([
      { imei: "356789012345678", imei_2: "867530900000001" },
    ]);
  });

  it("maps one IMEI per stock receipt device", () => {
    expect(() => imeiSpreadsheetRowsToText([
      { IMEI: "356789012345678", "IMEI 2": "867530900000001" },
      { IMEI: "356789012345679", "IMEI 2": "" },
      { IMEI: "", "IMEI 2": "" },
    ])).toThrow("Use one IMEI per device. Remove the IMEI 2 values and import one IMEI per row.");
    expect(imeiSpreadsheetRowsToText([
      { IMEI: "356789012345678", "IMEI 2": "" },
      { IMEI: "356789012345679", "IMEI 2": "" },
      { IMEI: "", "IMEI 2": "" },
    ])).toBe("356789012345678\n356789012345679");
  });

  it("maps branch and location columns for existing-stock reconciliation", () => {
    expect(imeiSpreadsheetRowsToText([
      {
        branch_id: "1",
        stock_location: "shop",
        imei: "356789012345678",
        imei_2: "",
      },
    ], "reconciliation")).toBe("1,shop,356789012345678");
    expect(parseReconciliationImeiRows("1,shop,356789012345678"))
      .toEqual([{ branch_id: 1, stock_location: "shop", imei: "356789012345678" }]);
    expect(() => parseReconciliationImeiRows("1,shop,356789012345678,867530900000001"))
      .toThrow("Line 1 must be branch_id,location,IMEI.");
  });

  it("rejects workbooks without a primary IMEI column", () => {
    expect(() => imeiSpreadsheetRowsToText([{ serial: "356789012345678" }]))
      .toThrow("The spreadsheet must include an IMEI column.");
    expect(() => imeiSpreadsheetRowsToText([]))
      .toThrow("The spreadsheet needs an IMEI column and at least one device row.");
  });
});
