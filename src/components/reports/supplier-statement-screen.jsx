"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { formatReportKes } from "@/lib/reports/format";
import {
  buildReportMeta,
  normalizeExportColumns,
  printReportTable,
  reportPrintedAt,
} from "@/lib/reports/export";
import { resolveReportBranding } from "@/lib/reports/report-branding";
import { Field, inputClassName } from "@/components/catalog/catalog-shared";
import { ReportFilterSearchSelect } from "@/components/reports/report-filter-search-select";
import {
  ReportPageShell,
} from "@/components/reports/report-screen-shared";
import { formatShortDate } from "@/components/catalog/catalog-shared";
import { buildSupplierStatementRows } from "@/lib/reports/supplier-statement";

const STATEMENT_COLUMN_DEFINITIONS = [
  { key: "date", label: "Date" },
  { key: "invoiceNo", label: "Invoice No." },
  { key: "details", label: "Transaction Details", wrap: true },
  { key: "debit", label: "Debit", align: "right", amount: true },
  { key: "credit", label: "Credit", align: "right", amount: true },
  { key: "paymentDate", label: "Payment Date" },
  { key: "bank", label: "Payment Bank / Reference", wrap: true },
  { key: "vat", label: "VAT", align: "right", amount: true },
  { key: "discount", label: "Discount", align: "right", amount: true },
  { key: "balance", label: "Balance at Period End", align: "right", amount: true },
];

export function SupplierStatementScreen() {
  const searchParams = useSearchParams();
  const { organization, generalSettings } = useAuth();
  const initialSupplier = searchParams.get("supplier_id") ?? searchParams.get("supplier") ?? "";

  const [supplierId, setSupplierId] = useState(initialSupplier);
  const [appliedSupplierId, setAppliedSupplierId] = useState(initialSupplier);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fromUrl = searchParams.get("supplier_id") ?? searchParams.get("supplier");
    if (fromUrl) {
      setSupplierId(fromUrl);
      setAppliedSupplierId(fromUrl);
    }
  }, [searchParams]);

  const loadStatement = useCallback(async () => {
    if (!appliedSupplierId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest(`/suppliers/${appliedSupplierId}/summary`);
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load supplier statement");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [appliedSupplierId]);

  useTabAwareDataLoad(loadStatement);

  const supplier = data?.supplier ?? null;
  const purchases = useMemo(() => data?.purchases ?? [], [data?.purchases]);
  const payments = useMemo(() => data?.payments ?? [], [data?.payments]);
  const creditNotes = useMemo(() => data?.credit_notes ?? [], [data?.credit_notes]);
  const statementRows = useMemo(
    () =>
      buildSupplierStatementRows({
        purchases,
        payments,
        creditNotes,
        currentBalance: supplier?.current_balance ?? 0,
      }),
    [creditNotes, payments, purchases, supplier],
  );
  const statementColumns = useMemo(
    () =>
      STATEMENT_COLUMN_DEFINITIONS.map((column) => ({
        ...column,
        accessor: (row) => {
          const value = row[column.key];
          if (column.key === "date" || column.key === "paymentDate") {
            return value ? formatShortDate(value, generalSettings()) : "";
          }
          if (column.amount) {
            return value == null ? "" : formatReportKes(value, generalSettings());
          }
          return value ?? "";
        },
      })),
    [generalSettings],
  );

  const branding = useMemo(
    () => resolveReportBranding({ organization, generalSettings: generalSettings() }),
    [organization, generalSettings],
  );

  const handlePrint = useCallback(() => {
    if (!supplier) return;
    printReportTable({
      meta: buildReportMeta({
        organizationName: branding.organizationName,
        title: "Supplier Statement",
        subtitle: supplier.supplier_name,
        printedAt: reportPrintedAt(),
        extraLines: [
          `Supplier: ${supplier.supplier_name}`,
          `Balance due: ${formatReportKes(supplier.current_balance ?? 0)}`,
        ],
      }),
      columns: normalizeExportColumns(statementColumns),
      rows: statementRows,
      branding,
      generalSettings: generalSettings(),
    });
  }, [branding, generalSettings, statementColumns, statementRows, supplier]);

  return (
    <ReportPageShell
      section="Purchasing"
      title="Supplier Statement"
      subtitle="Purchases, payments, and balance for a supplier"
      printAction={{
        label: "Print",
        onClick: handlePrint,
        disabled: loading || !supplier,
      }}
      exportConfig={
        appliedSupplierId
          ? {
              filename: `supplier-statement-${appliedSupplierId}`,
              columns: statementColumns,
              getRows: async () => statementRows,
              meta: {
                extraLines: supplier
                  ? [
                      `Supplier: ${supplier.supplier_name}`,
                      `Balance due: ${formatReportKes(supplier.current_balance ?? 0)}`,
                    ]
                  : [],
              },
              disabled: loading || !supplier,
            }
          : undefined
      }
    >
      <form
        className="mb-6 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setAppliedSupplierId(supplierId);
        }}
      >
        <Field label="Supplier" className="min-w-[240px]">
          <ReportFilterSearchSelect
            filter={{ id: "supplier_id", label: "Supplier", optionsKey: "suppliers" }}
            value={supplierId}
            onChange={setSupplierId}
            options={[]}
            controlClassName={inputClassName()}
            required
          />
        </Field>
        <button
          type="submit"
          className="rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-white hover:bg-[#0C447C]"
        >
          View statement
        </button>
      </form>

      {error ? <p className="mb-4 text-sm text-red-600">{error}</p> : null}
      {loading ? <p className="text-sm text-slate-500">Loading statement…</p> : null}

      {supplier ? (
        <>
          <div className="mb-4 theme-panel rounded-xl border p-4 text-sm">
            <div className="mb-1 flex justify-end">
              <Link
                href={`/suppliers/${supplier.id}`}
                className="text-[#185FA5] hover:underline"
              >
                Open supplier profile
              </Link>
            </div>
            <div className="text-center">
              <h2 className="text-lg font-semibold uppercase tracking-wide text-slate-900">
                {supplier.supplier_name}
              </h2>
              <p className="mt-1 text-slate-500">
                {[supplier.phone, supplier.email].filter(Boolean).join(" · ") || "Supplier statement"}
              </p>
              <p className="mt-1 text-slate-500">
                Payment terms: {supplier.terms_of_payment || "—"}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-300 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-100 text-slate-800">
                    {STATEMENT_COLUMN_DEFINITIONS.map((column) => (
                      <th
                        key={column.key}
                        className={`border border-slate-300 px-3 py-2 text-left font-semibold ${column.align === "right" ? "text-right" : ""}`}
                      >
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {statementRows.map((row, index) => (
                    <tr
                      key={`${row.type}-${row.sortDate ?? row.date}-${row.invoiceNo}-${index}`}
                      className={
                        row.type === "month-total"
                          ? "bg-blue-200 font-semibold text-slate-900"
                          : row.type === "opening"
                            ? "bg-slate-50 font-medium"
                            : "text-slate-700"
                      }
                    >
                      {statementColumns.map((column) => (
                        <td
                          key={column.key}
                          className={`border border-slate-300 px-3 py-2 ${column.align === "right" ? "text-right tabular-nums" : ""} ${column.wrap ? "whitespace-normal" : "whitespace-nowrap"}`}
                        >
                          {column.accessor(row)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {!statementRows.length ? (
                    <tr>
                      <td colSpan={STATEMENT_COLUMN_DEFINITIONS.length} className="px-4 py-8 text-center text-slate-500">
                        No supplier transactions on record.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </ReportPageShell>
  );
}
