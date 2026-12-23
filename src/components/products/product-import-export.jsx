"use client";

import { useRef, useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { SECONDARY_BTN_CLASS } from "@/components/catalog/catalog-shared";
import { apiRequest, ApiError } from "@/lib/api";
import { resolveImportTaskError } from "@/lib/background-task-errors";
import { formatImportBatchProgress, prepareImportRows, runBatchedQueuedImport, summarizeImportFailures } from "@/lib/import-batch";
import { canUseAdvancedDataImport } from "@/lib/advanced-data-import";
import { ImportProgressLine, ImportResultPanel } from "@/components/catalog/import-feedback";
import { useAuth } from "@/contexts/auth-context";
import { isProductShelfLocationEnabled } from "@/lib/distribution-settings";
import { useQueuedTask } from "@/lib/use-queued-task";
import { useBackgroundTasks } from "@/contexts/background-task-context";
import {
  PRODUCT_CATALOG_EXPORT_COLUMNS,
  queueReportExport,
  serializeExportMeta,
} from "@/lib/report-export-api";
import { downloadExcelFromRows } from "@/lib/spreadsheet";
import { reportPrintedAt } from "@/lib/reports/export";
import { downloadBlob, parseSpreadsheet } from "@/components/catalog/catalog-import-export-shared";
import { mapImportHeaders } from "@/components/catalog/catalog-data-import";
import {
  normalizeProductImportExpiryDate,
  normalizeProductImportPrices,
  productImportColumns,
} from "@/lib/product-import-format";
import { isReceiveBatchTrackingEnabled } from "@/lib/inventory-settings";
import { activeProductBranches, defaultProductBranchId } from "@/lib/catalog-scope";
import { isStyleSizeCatalogue } from "@/lib/catalog-mode";
import { invalidateProductStyleOptionsCache } from "@/lib/reference-data-cache";
import { mergeSalesSettings } from "@/lib/sales-settings";

const RETAIL_SAMPLE_HEADERS = [
  "product_code",
  "product_name",
  "category_name",
  "subcategory_name",
  "measure_name",
  "retail_price",
  "last_cost_price",
  "intermediary_price",
  "discount_type",
  "discount_percentage",
  "discount_value",
  "product_weight",
  "shelf_location",
  "stock_in_shop",
  "stock_in_store",
  "batch_no",
  "expiry_date",
  "track_batch_expiry",
  "reorder_point",
  "supplier_name",
  "vat_code",
  "sell_on_retail",
  "sell_on_bar",
  "sell_on_hotel",
];

const RETAIL_SAMPLE_ROW = [
  "SKU-001",
  "Sample product",
  "GROCERY",
  "FLOUR",
  "CARTON",
  "100",
  "80",
  "90",
  "percentage",
  "0",
  "0",
  "",
  "A1",
  "0",
  "0",
  "",
  "",
  "true",
  "0",
  "Sample Supplier Ltd",
  "A",
  "false",
  "true",
  "true",
];

const MENU_SAMPLE_HEADERS = [
  "product_code",
  "product_name",
  "category_name",
  "subcategory_name",
  "measure_name",
  "retail_price",
  "last_cost_price",
  "stock_in_shop",
  "stock_in_store",
  "batch_no",
  "expiry_date",
  "track_batch_expiry",
  "reorder_point",
  "vat_code",
  "sell_on_bar",
  "sell_on_hotel",
];

const MENU_SAMPLE_ROW = [
  "MENU-001",
  "Club soda",
  "Beverages",
  "Soft drinks",
  "Bottle",
  "150",
  "80",
  "12",
  "24",
  "MENU-LOT-01",
  "2027-12-31",
  "true",
  "6",
  "A",
  "true",
  "true",
];

/** Notebook-style sample: product row first, then one row per size with its stock. */
const STYLE_SIZE_SAMPLE_HEADERS = [
  "product_name",
  "size_label",
  "style_code",
  "category_name",
  "subcategory_name",
  "measure_name",
  "retail_price",
  "last_cost_price",
  "intermediary_price",
  "stock_in_shop",
  "stock_in_store",
  "batch_no",
  "expiry_date",
  "track_batch_expiry",
  "reorder_point",
  "supplier_name",
  "vat_code",
  "sell_on_retail",
];

const STYLE_SIZE_SAMPLE_ROWS = [
  ["Product 1", "", "PROD1", "Uniforms", "Jackets", "Piece", "2500", "1800", "2200", "", "", "", "", "true", "2", "Nairobi Uniforms", "A", "true"],
  ["", "24", "", "", "", "", "", "", "", "4", "0", "PROD1-24", "2027-12-31", "", "", "", "", ""],
  ["", "26", "", "", "", "", "", "", "", "5", "0", "PROD1-26", "2027-12-31", "", "", "", "", ""],
  ["Product 2", "", "PROD2", "Uniforms", "Tracksuits", "Piece", "3200", "2200", "2800", "", "", "", "", "true", "1", "Nairobi Uniforms", "A", "true"],
  ["", "22", "", "", "", "", "", "", "", "1", "0", "PROD2-22", "2027-12-31", "", "", "", "", ""],
  ["", "24", "", "", "", "", "", "", "", "3", "0", "PROD2-24", "2027-12-31", "", "", "", "", ""],
];

/**
 * Expands the "product row, then size rows below" layout: size rows with a blank
 * product name inherit blank cells from the product row above; the size-less
 * product row itself is dropped. Rows already carrying a name and size pass through.
 */
function expandStyleSizeGroupedRows(rows) {
  const isBlank = (v) => String(v ?? "").trim() === "";
  const sizeOf = (r) => r.size_label ?? r.size;
  const out = [];
  let parent = null;
  let parentUsed = false;
  const flushParent = () => {
    if (parent && !parentUsed) out.push(parent);
    parent = null;
  };
  for (const row of rows ?? []) {
    if (!row || typeof row !== "object") {
      out.push(row);
      continue;
    }
    const empty = Object.values(row).every(isBlank);
    if (empty) continue;
    if (!isBlank(row.product_name) && isBlank(sizeOf(row))) {
      flushParent();
      parent = row;
      parentUsed = false;
      continue;
    }
    if (isBlank(row.product_name) && isBlank(row.product_code) && parent && !isBlank(sizeOf(row))) {
      const merged = { ...row };
      for (const [key, value] of Object.entries(parent)) {
        if (isBlank(merged[key]) && !isBlank(value) && key !== "stock_in_shop" && key !== "stock_in_store" && key !== "product_code") {
          merged[key] = value;
        }
      }
      // Each size needs its own SKU, so the product's code becomes the style prefix.
      if (isBlank(merged.style_code) && isBlank(merged.style) && !isBlank(parent.product_code)) {
        merged.style_code = parent.product_code;
      }
      parentUsed = true;
      out.push(merged);
      continue;
    }
    flushParent();
    out.push(row);
  }
  flushParent();
  return out;
}

export function productSampleImportData(
  includeShelfLocation,
  hotelCatalogue = false,
  styleSizeCatalogue = false,
  intermediaryPriceEnabled = false,
  includeCostPrice = true,
  batchTrackingEnabled = false,
) {
  const filterColumns = (headers, row) => headers.reduce(
    (result, header, index) => {
      if ((!includeShelfLocation && header === "shelf_location")
        || (!intermediaryPriceEnabled && header === "intermediary_price")
        || (!includeCostPrice && header === "last_cost_price")
        || (!batchTrackingEnabled && ["batch_no", "expiry_date", "track_batch_expiry"].includes(header))) return result;
      result.headers.push(header);
      result.row.push(row[index]);
      return result;
    },
    { headers: [], row: [] },
  );
  if (hotelCatalogue) {
    const filtered = filterColumns(MENU_SAMPLE_HEADERS, MENU_SAMPLE_ROW);
    return { headers: filtered.headers, row: filtered.row, rows: null };
  }
  if (styleSizeCatalogue) {
    const filtered = filterColumns(STYLE_SIZE_SAMPLE_HEADERS, STYLE_SIZE_SAMPLE_ROWS[0]);
    const rows = STYLE_SIZE_SAMPLE_ROWS.map((row) =>
      filterColumns(STYLE_SIZE_SAMPLE_HEADERS, row).row,
    );
    return { headers: filtered.headers, row: rows[0], rows };
  }
  const filtered = filterColumns(RETAIL_SAMPLE_HEADERS, RETAIL_SAMPLE_ROW);
  return {
    headers: filtered.headers,
    row: filtered.row,
    rows: null,
  };
}

function parseImportFlag(value) {
  const flag = String(value ?? "").trim().toLowerCase();
  if (["true", "1", "yes"].includes(flag)) return true;
  if (["false", "0", "no"].includes(flag)) return false;
  return null;
}

function ImportIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

function ExportIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

function ExportModal({
  open,
  onClose,
  totalCount,
  exportSearchParams,
  exportColumns,
  hotelCatalogue = false,
  canViewCostPrice = false,
}) {
  const { runBackgroundTask } = useBackgroundTasks();
  const [error, setError] = useState(null);
  const columns = (exportColumns?.length ? exportColumns : PRODUCT_CATALOG_EXPORT_COLUMNS)
    .filter((column) => canViewCostPrice || column.key !== "last_cost_price");
  const entity = hotelCatalogue ? "menu product" : "product";
  const entityPlural = hotelCatalogue ? "menu products" : "products";

  if (!open) return null;

  function runCatalogExport(format) {
    setError(null);
    const stamp = new Date().toISOString().slice(0, 10);
    const exportFormat = format === "pdf" ? "pdf" : "csv";
    const filenameBase = hotelCatalogue ? `menu-products-${stamp}` : `products-${stamp}`;
    onClose();
    void runBackgroundTask(
      () =>
        queueReportExport({
          format: exportFormat,
          source: "product_catalog",
          filename: filenameBase,
          columns,
          meta: serializeExportMeta({
            title: hotelCatalogue ? "Menu products" : "Products",
            subtitle: hotelCatalogue ? "Menu catalogue export" : "Product catalogue export",
            printedAt: reportPrintedAt(),
          }),
          search_params: exportSearchParams?.() ?? {},
        }),
      {
        label: hotelCatalogue ? "Exporting menu products" : "Exporting products",
        message: "Started fetching…",
        downloadOnComplete: true,
        downloadFilename: `${filenameBase}.${exportFormat === "pdf" ? "pdf" : exportFormat}`,
      },
    ).catch(() => {
      /* Global background-task notice handles errors and success */
    });
  }

  const countLabel = totalCount ?? 0;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="theme-panel theme-modal w-full max-w-sm rounded-xl border p-5 shadow-xl">
        <h2 className="text-[15px] font-medium text-slate-900">
          {hotelCatalogue ? "Export menu products" : "Export products"}
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          Export all {countLabel.toLocaleString()} {countLabel === 1 ? entity : entityPlural} matching your
          current filters. PDF and CSV use your visible table columns.
        </p>
        {error ? (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        ) : null}
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            disabled={countLabel === 0}
            onClick={() => runCatalogExport("csv")}
            className="rounded-lg bg-[#185FA5] py-2.5 text-sm font-medium text-white hover:bg-[#144f8a] disabled:opacity-50"
          >
            CSV (.csv)
          </button>
          <button
            type="button"
            disabled={countLabel === 0}
            onClick={() => runCatalogExport("pdf")}
            className="rounded-lg border border-slate-200 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            PDF (print)
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg py-2 text-sm text-slate-500 hover:text-slate-700"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ImportModal({
  open,
  onClose,
  onImported,
  includeShelfLocation = false,
  hotelCatalogue = false,
  styleSizeCatalogue = false,
  intermediaryPriceEnabled = false,
  batchTrackingEnabled = false,
  branches = [],
  branchId,
  onBranchChange,
  branchRequired,
  allowBranchSelection,
  allowBranchAssignment,
  canViewCostPrice = false,
}) {
  const inputRef = useRef(null);
  const { user } = useAuth();
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(null);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [resultVerb, setResultVerb] = useState("Imported");
  const [importMode, setImportMode] = useState("create");
  const [productAttributes, setProductAttributes] = useState([]);
  const [productAttributesLoading, setProductAttributesLoading] = useState(false);
  const [productAttributesError, setProductAttributesError] = useState(null);
  const [productAttributesReload, setProductAttributesReload] = useState(0);
  const { runQueuedTask, overlayNode } = useQueuedTask(
    hotelCatalogue
      ? "Please wait while menu products are imported…"
      : "Please wait while products are imported…",
  );
  const importColumns = useMemo(
    () => productImportColumns({
      includeShelfLocation,
      hotelCatalogue,
      styleSizeCatalogue,
      intermediaryPriceEnabled,
      batchTrackingEnabled,
      extraAttributes: productAttributes,
    }).filter((column) => canViewCostPrice || column.key !== "last_cost_price"),
    [
      includeShelfLocation,
      hotelCatalogue,
      styleSizeCatalogue,
      intermediaryPriceEnabled,
      batchTrackingEnabled,
      productAttributes,
      canViewCostPrice,
    ],
  );

  useEffect(() => {
    let active = true;
    if (!open || !branchId || importMode === "assign_existing") {
      setProductAttributes([]);
      setProductAttributesError(null);
      setProductAttributesLoading(false);
      return () => {
        active = false;
      };
    }

    setProductAttributes([]);
    setProductAttributesError(null);
    setProductAttributesLoading(true);
    apiRequest("/product-attributes", {
      searchParams: { branch_id: branchId },
      loading: false,
    })
      .then((response) => {
        if (!active) return;
        const rows = response?.data ?? [];
        setProductAttributes(Array.isArray(rows) ? rows : []);
      })
      .catch((loadError) => {
        if (!active) return;
        setProductAttributesError(
          loadError instanceof Error ? loadError.message : "Could not load branch product fields.",
        );
      })
      .finally(() => {
        if (active) setProductAttributesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, branchId, importMode, productAttributesReload]);

  if (!open) return null;

  function downloadSample(format) {
    const assignmentSample = importMode === "assign_existing";
    const sample = assignmentSample
      ? { headers: ["product_code"], row: ["100001"], rows: null }
      : productSampleImportData(
          includeShelfLocation,
          hotelCatalogue,
          styleSizeCatalogue,
          intermediaryPriceEnabled,
          canViewCostPrice,
          batchTrackingEnabled,
        );
    const dynamicColumns = importColumns.filter((column) => column.key.startsWith("extra_attribute__"));
    const headers = assignmentSample
      ? sample.headers
      : [...sample.headers, ...dynamicColumns.map((column) => column.label)];
    const sampleAttributeValues = dynamicColumns.map((column) => {
      const definition = productAttributes.find(
        (attribute) => column.key === `extra_attribute__${attribute.attribute_key}`,
      );
      if (!definition?.required) return "";
      return definition.value_type === "number" ? "0" : "Example";
    });
    const dataRows = (sample.rows?.length ? sample.rows : [sample.row]).map((row) =>
      assignmentSample ? row : [...row, ...sampleAttributeValues],
    );
    const csvCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = `${headers.map(csvCell).join(",")}\n${dataRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
    const sampleName = assignmentSample
      ? "products-branch-assignment-sample"
      : hotelCatalogue
        ? "menu-products-import-sample"
        : styleSizeCatalogue
          ? "style-size-products-import-sample"
          : "products-import-sample";
    if (format === "csv") {
      downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${sampleName}.csv`);
      return;
    }
    void downloadExcelFromRows(`${sampleName}.xlsx`, "Sample", [sample.headers, ...dataRows]);
  }

  function normalizeRow(row, selectedBranchId) {
    const prices = normalizeProductImportPrices(
      row,
      intermediaryPriceEnabled && !hotelCatalogue,
    );
    const body = {
      ...prices,
      product_code: String(row.product_code ?? "").trim(),
      product_name: String(row.product_name ?? "").trim(),
      catalog_scope: "branch",
      branch_id: Number(selectedBranchId),
    };
    if (styleSizeCatalogue) {
      const size = String(row.size_label ?? row.size ?? "").trim();
      if (size) body.size_label = size;
      const styleCode = String(row.style_code ?? row.style ?? "").trim();
      if (styleCode) body.style_code = styleCode.toUpperCase();
    }

    const subcategoryId = Number(row.subcategory_id);
    if (Number.isFinite(subcategoryId) && subcategoryId > 0) {
      body.subcategory_id = subcategoryId;
    } else {
      const subcategoryName = String(row.subcategory_name ?? "").trim();
      if (subcategoryName) body.subcategory_name = subcategoryName;
      const categoryName = String(row.category_name ?? "").trim();
      if (categoryName) body.category_name = categoryName;
    }

    const unitId = Number(row.unit_id);
    if (Number.isFinite(unitId) && unitId > 0) {
      body.unit_id = unitId;
    } else {
      const measureName = String(row.measure_name ?? row.uom_label ?? "").trim();
      if (measureName) body.measure_name = measureName;
    }

    const optional = hotelCatalogue
      ? [
          ...(includeShelfLocation ? ["shelf_location"] : []),
          "stock_in_shop",
          "stock_in_store",
          "batch_no",
          "expiry_date",
          "reorder_point",
          "vat_id",
          "vat_code",
        ]
      : [
          "discount_type",
          "discount_percentage",
          "discount_value",
          "product_weight",
          ...(includeShelfLocation ? ["shelf_location"] : []),
          "stock_in_shop",
          "stock_in_store",
          "batch_no",
          "expiry_date",
          "reorder_point",
          "supplier_id",
          "vat_id",
          "supplier_name",
          "vat_code",
        ];
    for (const key of optional) {
      const val = row[key];
      if (val === "" || val == null) continue;
      body[key] = key === "expiry_date" ? normalizeProductImportExpiryDate(val) : val;
    }
    const trackBatch = parseImportFlag(row.track_batch_expiry);
    if (trackBatch !== null) body.track_batch_expiry = trackBatch;
    const extraAttributes = {};
    for (const attribute of productAttributes) {
      const value = row[`extra_attribute__${attribute.attribute_key}`];
      if (value != null && String(value).trim() !== "") {
        extraAttributes[attribute.attribute_key] = String(value).trim();
      }
    }
    if (Object.keys(extraAttributes).length > 0) body.extra_attributes = extraAttributes;
    if (hotelCatalogue) {
      body.sell_on_retail = false;
      const bar = parseImportFlag(row.sell_on_bar);
      const hotel = parseImportFlag(row.sell_on_hotel);
      body.sell_on_bar = bar ?? true;
      body.sell_on_hotel = hotel ?? true;
    } else {
      const sell = parseImportFlag(row.sell_on_retail);
      if (sell !== null) body.sell_on_retail = sell;
      for (const channelKey of ["sell_on_bar", "sell_on_hotel"]) {
        const channel = parseImportFlag(row[channelKey]);
        if (channel !== null) body[channelKey] = channel;
      }
    }
    return body;
  }

  function hasResolvedSubcategory(body) {
    return (Number(body.subcategory_id) > 0) || Boolean(body.subcategory_name);
  }

  function hasResolvedUnit(body) {
    return (Number(body.unit_id) > 0) || Boolean(body.measure_name);
  }

  async function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setResult(null);
    setImportProgress(null);
    setResultVerb("Imported");
    if (!branchId) {
      setError("Select an active branch before importing products.");
      e.target.value = "";
      return;
    }
    if (importMode === "create" && productAttributesError) {
      setError("Branch product fields could not be loaded. Retry before importing.");
      e.target.value = "";
      return;
    }
    setImporting(true);
    try {
      const rows = mapImportHeaders(await parseSpreadsheet(file), importColumns);
      if (!rows.length) throw new Error("The file has no data rows.");

      if (importMode === "assign_existing") {
        const { rows: assignmentRows, failures } = prepareImportRows({
          rows,
          mapRow: (row) => {
            const productCode = String(row.product_code ?? "").trim();
            if (!productCode) {
              throw new Error("Product code is required to assign an existing product.");
            }
            return { product_code: productCode };
          },
        });
        if (failures.length) {
          throw new Error(
            `No products were assigned.\n${summarizeImportFailures(failures)}`,
          );
        }

        const productCodes = assignmentRows.map((row) => String(row.product_code));
        if (productCodes.length > 500) {
          throw new Error("Assign at most 500 existing products per file.");
        }
        if (new Set(productCodes).size !== productCodes.length) {
          throw new Error("The file contains duplicate product codes. Remove duplicates and try again.");
        }
        if (productCodes.length === 0) {
          throw new Error("The file contains no product codes.");
        }

        setImportProgress({ label: `Assigning ${productCodes.length} products to the selected branch…` });
        const response = await apiRequest("/products/assign-unassigned-branch", {
          method: "POST",
          body: {
            to_branch_id: Number(branchId),
            product_codes: productCodes,
          },
        });
        const assigned = Number(response.assigned_products ?? 0);
        setResultVerb("Assigned");
        setResult({ created: assigned, skipped: 0, failures: [] });
        if (assigned > 0) onImported?.();
        return;
      }

      const { rows: normalizedRows, failures: prepFailures } = prepareImportRows({
        rows: styleSizeCatalogue ? expandStyleSizeGroupedRows(rows) : rows,
        mapRow: (row) => {
          if (!row.product_code && !row.product_name) return null;
          const body = normalizeRow(row, branchId);
          const missing = [];
          if (!body.product_name) missing.push("product name");
          if (styleSizeCatalogue && !body.size_label) missing.push("size");
          for (const attribute of productAttributes) {
            if (
              attribute.required &&
              !String(row[`extra_attribute__${attribute.attribute_key}`] ?? "").trim()
            ) {
              missing.push(attribute.label);
            }
          }
          if (!hasResolvedSubcategory(body)) missing.push("subcategory");
          if (!hasResolvedUnit(body)) missing.push("unit");
          const openingQty =
            Number(body.stock_in_shop ?? 0) + Number(body.stock_in_store ?? 0);
          const tracksBatches =
            batchTrackingEnabled && body.track_batch_expiry !== false;
          if (tracksBatches && openingQty > 0) {
            if (!String(body.batch_no ?? "").trim()) missing.push("batch number");
            if (!String(body.expiry_date ?? "").trim()) missing.push("expiry date");
          }
          if (missing.length) {
            throw new Error(
              `Row "${row.product_code || row.product_name}" is missing required field${missing.length === 1 ? "" : "s"} (${missing.join(", ")}).`,
            );
          }
          return body;
        },
      });
      if (!normalizedRows.length) {
        const failureSummary = summarizeImportFailures(prepFailures);
        if (prepFailures.length) {
          throw new Error(
            failureSummary
              ? `No rows could be imported.\n${failureSummary}`
              : "No rows could be imported.",
          );
        }
        throw new Error("The file has no valid product rows.");
      }

      const res = await runBatchedQueuedImport({
        rows: normalizedRows,
        runQueuedTask,
        importChunk: (chunk) =>
          apiRequest("/products/import-batch", {
            method: "POST",
            body: { rows: chunk },
          }),
        onBatchProgress: (info) => setImportProgress(formatImportBatchProgress(info)),
      });

      setResult({
        created: Number(res.created ?? 0),
        skipped: Number(res.skipped ?? 0),
        failures: [...prepFailures, ...(Array.isArray(res.failures) ? res.failures : [])],
      });
      setResultVerb("Imported");
      if (styleSizeCatalogue) {
        invalidateProductStyleOptionsCache(user?.organization_id);
      }
      if (Number(res.created ?? 0) > 0) onImported?.();
    } catch (err) {
      const failures = err instanceof ApiError && Array.isArray(err.body?.failures) ? err.body.failures : [];
      const failureSummary = summarizeImportFailures(failures);
      const validationErrors =
        err instanceof ApiError && err.body?.errors && typeof err.body.errors === "object"
          ? Object.values(err.body.errors).flat().filter((message) => typeof message === "string")
          : [];
      const message = resolveImportTaskError(err, "Could not read file");
      const details = failureSummary || validationErrors.join("\n");
      setError(details ? `${message}\n${details}` : message);
    } finally {
      setImporting(false);
      setImportProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <>
      {createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="theme-panel theme-modal w-full max-w-md rounded-xl border p-5 shadow-xl">
            <h2 className="text-[15px] font-medium text-slate-900">
              {hotelCatalogue ? "Import menu products" : "Import products"}
            </h2>
        <p className="mt-2 text-sm text-slate-500">
          {importMode === "assign_existing"
            ? "Upload a CSV or Excel file with product codes. Only unassigned existing products will be assigned to the selected branch; product details and stock quantities are unchanged."
            : hotelCatalogue
              ? "Upload a CSV or Excel file. Outlet and storeroom columns are in base units (same as the database)."
              : styleSizeCatalogue
                ? "Style & size catalogue: put the product on one row, then each size on the rows below with its stock (leave the product name blank). Each size becomes its own SKU with its own stock. Download the sample for the layout."
                : "Upload a CSV or Excel file. Products and opening stock will be assigned to the selected branch."}
        {batchTrackingEnabled && importMode !== "assign_existing" ? (
          <p className="mt-2 text-sm text-slate-500">
            When batch tracking is enabled, opening stock rows need a batch number and expiry date
            unless Track batch expiry is set to false.
          </p>
        ) : null}
        </p>
        {allowBranchAssignment ? (
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Import mode
            <select
              value={importMode}
              onChange={(event) => {
                setImportMode(event.target.value);
                setError(null);
                setResult(null);
              }}
              disabled={importing}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="create">Create new products</option>
              <option value="assign_existing">Assign existing unassigned products</option>
            </select>
          </label>
        ) : null}
        {branches.length === 1 ? (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
            Importing into <strong>{branches[0].branch_name}</strong> (only active branch).
          </p>
        ) : branches.length > 1 && allowBranchSelection ? (
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Import into branch
            <select
              value={branchId}
              onChange={(event) => onBranchChange(event.target.value)}
              required={branchRequired}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Select branch</option>
              {branches.map((branch) => (
                <option key={branch.id} value={String(branch.id)}>
                  {branch.branch_name} ({branch.branch_code})
                </option>
              ))}
            </select>
          </label>
        ) : branchId ? (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
            Importing into{" "}
            <strong>
              {branches.find((branch) => String(branch.id) === String(branchId))?.branch_name ?? "your branch"}
            </strong>
            .
          </p>
        ) : (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Create an active branch before importing products.
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadSample("csv")}
            disabled={importMode === "create" && (productAttributesLoading || Boolean(productAttributesError))}
            className="text-sm font-medium text-[#185FA5] hover:underline"
          >
            {importMode === "assign_existing"
              ? "Download product-code CSV sample"
              : "Download sample CSV"}
          </button>
          <span className="text-slate-300">·</span>
          <button
            type="button"
            onClick={() => downloadSample("xlsx")}
            disabled={importMode === "create" && (productAttributesLoading || Boolean(productAttributesError))}
            className="text-sm font-medium text-[#185FA5] hover:underline"
          >
            {importMode === "assign_existing"
              ? "Download product-code Excel sample"
              : "Download sample Excel"}
          </button>
        </div>
        {productAttributesLoading && importMode === "create" ? (
          <p className="mt-3 text-sm text-slate-500">Loading branch product fields…</p>
        ) : null}
        {productAttributesError && importMode === "create" ? (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <span>Branch product fields could not be loaded: {productAttributesError}</span>
            <button
              type="button"
              onClick={() => setProductAttributesReload((value) => value + 1)}
              className="font-semibold underline"
            >
              Retry
            </button>
          </div>
        ) : null}
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="mt-4 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-slate-700"
          onChange={handleFile}
          disabled={
            importing ||
            !branchId ||
            (importMode === "create" && (productAttributesLoading || Boolean(productAttributesError)))
          }
        />
        {importing ? <ImportProgressLine progress={importProgress} /> : null}
        {error ? (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        ) : null}
        <ImportResultPanel
          result={result}
          entityLabel={hotelCatalogue ? "menu product" : "product"}
          successVerb={resultVerb}
        />
        {result && resultVerb === "Assigned" ? (
          <p className="mt-2 text-xs text-slate-600">
            Product details and stock quantities were not changed.
          </p>
        ) : null}
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
          </div>
        </div>,
        document.body,
      )}
      {overlayNode}
    </>
  );
}

export function ProductImportExport({
  totalCount,
  exportSearchParams,
  exportColumns,
  onImported,
  hotelCatalogue = false,
  branches = [],
}) {
  const { user, organization, capabilities, isOrgWide, hasPermission, isOrgAdmin } = useAuth();
  const canViewCostPrice =
    Boolean(isOrgAdmin) ||
    Boolean(user?.is_super_admin) ||
    hasPermission("catalogue.cost_price.view");
  const includeShelfLocation = isProductShelfLocationEnabled(capabilities);
  const styleSizeCatalogue = !hotelCatalogue && isStyleSizeCatalogue(capabilities, organization);
  const intermediaryPriceEnabled = Boolean(
    mergeSalesSettings(capabilities?.module_settings).sales_rep_stock_enabled,
  );
  const batchTrackingEnabled = isReceiveBatchTrackingEnabled(capabilities);
  const activeBranches = useMemo(() => activeProductBranches(branches), [branches]);
  const allowBranchSelection = Boolean(isOrgWide() && activeBranches.length > 1);
  const allowBranchAssignment = Boolean(
    !hotelCatalogue && isOrgWide() && activeBranches.length > 0,
  );
  const branchRequired = allowBranchSelection;
  const [importBranchId, setImportBranchId] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  useEffect(() => {
    const availableIds = new Set(activeBranches.map((branch) => String(branch.id)));
    if (importBranchId && availableIds.has(importBranchId)) return;
    const defaultId = defaultProductBranchId(capabilities, user, activeBranches);
    setImportBranchId(defaultId);
  }, [activeBranches, capabilities, importBranchId, user]);
  const showImport = canUseAdvancedDataImport({
    user,
    organization,
    capabilities,
    permission: "catalogue.products.create",
    page: "products",
  });

  return (
    <>
      {showImport ? (
        <button
          type="button"
          onClick={() => setImportOpen(true)}
          className={`${SECONDARY_BTN_CLASS} gap-2 px-3.5 py-2`}
        >
          <ImportIcon />
          Import
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => setExportOpen(true)}
        className={`${SECONDARY_BTN_CLASS} gap-2 px-3.5 py-2`}
      >
        <ExportIcon />
        Export
      </button>
      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={onImported}
        includeShelfLocation={includeShelfLocation}
        hotelCatalogue={hotelCatalogue}
        styleSizeCatalogue={styleSizeCatalogue}
        intermediaryPriceEnabled={intermediaryPriceEnabled}
        batchTrackingEnabled={batchTrackingEnabled}
        branches={activeBranches}
        branchId={importBranchId}
        onBranchChange={setImportBranchId}
        branchRequired={branchRequired}
        allowBranchSelection={allowBranchSelection}
        allowBranchAssignment={allowBranchAssignment}
        canViewCostPrice={canViewCostPrice}
      />
      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        totalCount={totalCount}
        exportSearchParams={exportSearchParams}
        exportColumns={exportColumns}
        hotelCatalogue={hotelCatalogue}
        canViewCostPrice={canViewCostPrice}
      />
    </>
  );
}
