import { prepareImportRows } from "@/lib/import-batch";

export const HISTORICAL_SALES_IMPORT_COLUMNS = [
  { key: "invoice_number", aliases: ["invoice number", "invoice no"] },
  { key: "invoice_date", aliases: ["invoice date", "sale date"] },
  { key: "customer_num", aliases: ["customer number", "customer no"] },
  { key: "invoice_total", aliases: ["invoice total", "total"] },
  { key: "amount_paid", aliases: ["amount paid", "paid"] },
  { key: "balance_due", aliases: ["balance due", "balance"] },
  { key: "due_date", aliases: ["due date"] },
  { key: "total_vat", aliases: ["total vat", "vat"] },
  { key: "notes", aliases: ["notes", "description"] },
  { key: "items", aliases: ["items json", "sale items"] },
];

const HEADER_TO_KEY = new Map(
  HISTORICAL_SALES_IMPORT_COLUMNS.flatMap(({ key, aliases = [] }) =>
    [key, ...aliases].map((header) => [
      header.trim().toLowerCase().replace(/\s+/g, "_"),
      key,
    ]),
  ),
);

function importHeaderKey(header) {
  const normalized = String(header ?? "")
    .trim()
    .replace(/^\uFEFF/, "")
    .toLowerCase()
    .replace(/\s+/g, "_");
  return HEADER_TO_KEY.get(normalized) ?? normalized;
}

function normalizeImportDate(value) {
  if (typeof value !== "string") return value;
  return value.trim().replace(/^(\d{4}-\d{2}-\d{2})T.*$/, "$1");
}

export function normalizeHistoricalSalesImportRows(rows) {
  const mappedRows = (rows ?? []).map((row) =>
    Object.fromEntries(
      Object.entries(row ?? {}).map(([header, value]) => [
        importHeaderKey(header),
        typeof value === "string" ? value.trim() : value,
      ]),
    ),
  );

  return prepareImportRows({
    rows: mappedRows,
    requiredKeys: ["invoice_number", "invoice_date", "customer_num", "invoice_total"],
    mapRow: (row) => {
      const normalized = { ...row };
      normalized.invoice_date = normalizeImportDate(normalized.invoice_date);
      if (normalized.due_date) normalized.due_date = normalizeImportDate(normalized.due_date);

      if (!String(normalized.amount_paid ?? "").trim() && !String(normalized.balance_due ?? "").trim()) {
        throw new Error("Provide either amount_paid or balance_due.");
      }

      if (typeof normalized.items === "string") {
        const itemsJson = normalized.items.trim();
        if (!itemsJson) {
          delete normalized.items;
        } else {
          normalized.items = JSON.parse(itemsJson);
        }
      }

      return normalized;
    },
  });
}
