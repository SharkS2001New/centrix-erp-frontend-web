import { readExcelFile } from "@/lib/spreadsheet";

function normalizeHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findColumn(headers, candidates) {
  return headers.find((header) => candidates.includes(normalizeHeader(header)));
}

export function imeiSpreadsheetRowsToText(rows, purpose = "receipt") {
  const headers = Object.keys(rows[0] ?? {});
  const imeiColumn = findColumn(headers, ["imei", "primaryimei", "imei1"]);
  const imei2Column = findColumn(headers, ["imei2", "secondaryimei"]);
  if (!imeiColumn) {
    throw new Error("The spreadsheet must include an IMEI column.");
  }

  if (purpose === "reconciliation") {
    const branchColumn = findColumn(headers, ["branchid"]);
    const locationColumn = findColumn(headers, ["location", "stocklocation"]);
    if (!branchColumn || !locationColumn) {
      throw new Error("The spreadsheet must include branch_id, location, and imei columns.");
    }

    return rows
      .filter((row) => String(row[imeiColumn] ?? "").trim())
      .map((row) => [
        row[branchColumn],
        row[locationColumn],
        row[imeiColumn],
        imei2Column ? row[imei2Column] : "",
      ].map((value) => String(value ?? "").trim()).join(","))
      .join("\n");
  }

  return rows
    .filter((row) => String(row[imeiColumn] ?? "").trim())
    .map((row) => [
      row[imeiColumn],
      imei2Column ? row[imei2Column] : "",
    ].map((value) => String(value ?? "").trim()).join(","))
    .join("\n");
}

export async function readSerializedImeiExcelFile(file, purpose = "receipt") {
  return imeiSpreadsheetRowsToText(await readExcelFile(file), purpose);
}
