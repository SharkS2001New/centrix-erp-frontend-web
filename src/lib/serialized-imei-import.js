import { readExcelFile } from "@/lib/spreadsheet";

function normalizeHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findColumn(headers, candidates) {
  return headers.find((header) => candidates.includes(normalizeHeader(header)));
}

export function imeiCsvSample(purpose = "receipt") {
  if (purpose === "reconciliation") {
    return "branch_id,location,IMEI\n1,shop,356789012345678\n";
  }
  return "IMEI\n356789012345678\n";
}

export function parseImeiRows(value) {
  const rows = String(value ?? "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const fields = line.split(",").map((field) => field.trim());
      if (index === 0 && normalizeHeader(fields[0]) === "imei") return null;
      if (fields.length !== 1 || !fields[0]) {
        throw new Error(`IMEI line ${index + 1} must contain one IMEI only.`);
      }
      const imei = fields[0].replace(/[\s-]+/g, "");
      if (!/^\d{15}$/.test(imei)) {
        throw new Error(`IMEI line ${index + 1} must contain exactly 15 digits.`);
      }
      return { imei };
    })
    .filter(Boolean);

  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.imei)) {
      throw new Error("The same IMEI appears more than once.");
    }
    seen.add(row.imei);
  }

  return rows;
}

export function countImeiDevices(value) {
  try {
    return parseImeiRows(value).length;
  } catch {
    return 0;
  }
}

export function parseReconciliationImeiRows(value) {
  const rows = String(value ?? "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const fields = line.split(",").map((field) => field.trim());
      if (index === 0 && normalizeHeader(fields[0]) === "branchid") return null;
      if (fields.length !== 3) {
        throw new Error(`Line ${index + 1} must be branch_id,location,IMEI.`);
      }
      const branchId = Number(fields[0]);
      const location = fields[1].toLowerCase();
      const imei = parseImeiRows(fields[2])[0]?.imei;
      if (!Number.isInteger(branchId) || branchId < 1 || !["shop", "store"].includes(location)) {
        throw new Error(`Line ${index + 1} needs a valid branch ID and shop/store location.`);
      }
      if (!imei) {
        throw new Error(`Line ${index + 1} must include one device IMEI.`);
      }
      return {
        branch_id: branchId,
        stock_location: location,
        imei,
      };
    })
    .filter(Boolean);

  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.imei)) {
      throw new Error("The same IMEI appears more than once.");
    }
    seen.add(row.imei);
  }

  return rows;
}

export function csvTextToRows(value) {
  const lines = String(value ?? "").replace(/^\uFEFF/, "").split(/\r?\n/);
  const nonEmptyLines = lines.filter((line) => line.trim() !== "");
  if (nonEmptyLines.length === 0) return [];

  const parseLine = (line) => {
    const fields = [];
    let field = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (character === '"') {
        if (quoted && line[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = !quoted;
        }
      } else if (character === "," && !quoted) {
        fields.push(field.trim());
        field = "";
      } else {
        field += character;
      }
    }
    if (quoted) throw new Error("The CSV file contains an unmatched quote.");
    fields.push(field.trim());
    return fields;
  };

  const headers = parseLine(nonEmptyLines[0]).map((header) => header.trim());
  return nonEmptyLines.slice(1).map((line) => {
    const fields = parseLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, fields[index] ?? ""]));
  });
}

export function imeiSpreadsheetRowsToText(rows, purpose = "receipt") {
  if (!rows.length) {
    throw new Error("The spreadsheet needs an IMEI column and at least one device row.");
  }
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

    if (imei2Column && rows.some((row) => String(row[imei2Column] ?? "").trim())) {
      throw new Error("Use one IMEI per device. Remove the IMEI 2 values and import one IMEI per row.");
    }
    return rows
      .filter((row) => String(row[imeiColumn] ?? "").trim())
      .map((row) => [
        row[branchColumn],
        row[locationColumn],
        row[imeiColumn],
      ].map((value) => String(value ?? "").trim()).join(","))
      .join("\n");
  }

  if (imei2Column && rows.some((row) => String(row[imei2Column] ?? "").trim())) {
    throw new Error("Use one IMEI per device. Remove the IMEI 2 values and import one IMEI per row.");
  }
  return rows
    .filter((row) => String(row[imeiColumn] ?? "").trim())
    .map((row) => String(row[imeiColumn] ?? "").trim())
    .join("\n");
}

export async function readSerializedImeiExcelFile(file, purpose = "receipt") {
  const rows = String(file?.name ?? "").toLowerCase().endsWith(".csv")
    ? csvTextToRows(await file.text())
    : await readExcelFile(file);
  return imeiSpreadsheetRowsToText(rows, purpose);
}
