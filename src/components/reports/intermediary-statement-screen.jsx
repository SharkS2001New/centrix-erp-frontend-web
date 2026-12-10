"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { apiRequest } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { formatReportCell, formatReportKes } from "@/lib/reports/format";
import { Field, inputClassName } from "@/components/catalog/catalog-shared";
import {
  ReportKpiGrid,
  ReportPageShell,
  ReportTable,
} from "@/components/reports/report-screen-shared";

function localDateInputValue(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function monthStart() {
  const today = new Date();
  return localDateInputValue(new Date(today.getFullYear(), today.getMonth(), 1));
}

function activityLabel(type) {
  return {
    balance_forward: "Balance forward",
    sale: "Sale",
    remittance: "Remittance",
    stock_issue: "Stock issued",
    stock_return: "Stock returned",
    sale_stock_reversal: "Sale stock reversal",
  }[type] ?? type;
}

export function IntermediaryStatementScreen() {
  const { capabilities } = useAuth();
  const featureEnabled = Boolean(
    capabilities?.module_settings?.sales?.sales_rep_stock_enabled,
  );
  const searchParams = useSearchParams();
  const initialUserId = searchParams.get("user_id") ?? "";
  const initialBranchId = searchParams.get("branch_id") ?? "";
  const initialFrom = searchParams.get("from_date") ?? monthStart();
  const initialTo = searchParams.get("to_date") ?? localDateInputValue();
  const [fromDate, setFromDate] = useState(initialFrom);
  const [toDate, setToDate] = useState(initialTo);
  const [applied, setApplied] = useState({
    userId: initialUserId,
    branchId: initialBranchId,
    fromDate: initialFrom,
    toDate: initialTo,
  });
  const [statement, setStatement] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setFromDate(initialFrom);
    setToDate(initialTo);
    setApplied({
      userId: initialUserId,
      branchId: initialBranchId,
      fromDate: initialFrom,
      toDate: initialTo,
    });
  }, [initialBranchId, initialFrom, initialTo, initialUserId]);

  const loadStatement = useCallback(async () => {
    if (!featureEnabled) {
      setStatement(null);
      setLoading(false);
      setError("");
      return;
    }
    if (!applied.userId) {
      setStatement(null);
      setLoading(false);
      setError("Choose an intermediary from the intermediary sales report.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const payload = await apiRequest("/sales/rep-stock-allocations/statement", {
        searchParams: {
          user_id: applied.userId,
          from_date: applied.fromDate,
          to_date: applied.toDate,
          ...(applied.branchId ? { branch_id: applied.branchId } : {}),
        },
      });
      setStatement(payload);
    } catch (loadError) {
      setStatement(null);
      setError(loadError instanceof Error ? loadError.message : "Could not load the intermediary statement.");
    } finally {
      setLoading(false);
    }
  }, [applied, featureEnabled]);

  useTabAwareDataLoad(loadStatement);

  const lines = statement?.lines ?? [];
  const summary = statement?.summary ?? {};
  const intermediary = statement?.intermediary;
  const columns = useMemo(
    () => [
      { key: "date", label: "Date", accessor: (row) => formatReportCell("date", row.date) },
      { key: "activity_type", label: "Activity", accessor: (row) => activityLabel(row.activity_type) },
      { key: "reference", label: "Reference", accessor: (row) => row.reference || "—", wrap: true },
      { key: "description", label: "Details", accessor: (row) => row.description || "—", wrap: true },
      {
        key: "quantity",
        label: "Quantity",
        accessor: (row) => Number(row.quantity) > 0 ? Number(row.quantity).toLocaleString() : "—",
        align: "right",
      },
      {
        key: "retail_sales_total",
        label: "Retail sales",
        accessor: (row) => Number(row.retail_sales_total) ? formatReportKes(row.retail_sales_total) : "—",
        align: "right",
      },
      {
        key: "transfer_value",
        label: "Transfer value",
        accessor: (row) => Number(row.transfer_value) ? formatReportKes(row.transfer_value) : "—",
        align: "right",
      },
      {
        key: "credit",
        label: "Paid",
        accessor: (row) => Number(row.credit) ? formatReportKes(row.credit) : "—",
        align: "right",
      },
      { key: "balance", label: "Amount owed", accessor: (row) => formatReportKes(row.balance), align: "right" },
    ],
    [],
  );

  if (!featureEnabled) {
    return (
      <ReportPageShell
        section="Sales"
        title="Intermediary Statement"
        subtitle="Intermediary stock distribution is not enabled for this organization."
      >
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          Intermediary stock distribution is not enabled for this organization.
        </div>
      </ReportPageShell>
    );
  }

  return (
    <ReportPageShell
      section="Sales"
      title="Intermediary Statement"
      subtitle={
        intermediary
          ? `${intermediary.full_name || intermediary.username} · stock activity, sales, and remittances`
          : "Stock activity, sales, and remittances"
      }
      printAction={{
        label: "Print",
        onClick: () => window.print(),
        disabled: loading || !statement,
      }}
      exportConfig={
        statement
          ? {
              filename: `intermediary-statement-${intermediary?.user_id ?? applied.userId}`,
              columns,
              getRows: async () => lines,
              meta: {
                orientation: "landscape",
                extraLines: [
                  `Intermediary: ${intermediary?.full_name || intermediary?.username || applied.userId}`,
                  `Period: ${applied.fromDate} to ${applied.toDate}`,
                ],
              },
              disabled: loading,
            }
          : undefined
      }
    >
      <div className="mb-6 theme-panel rounded-xl border p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="From">
            <input
              type="date"
              className={inputClassName()}
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              className={inputClassName()}
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
            />
          </Field>
          <button
            type="button"
            onClick={() => setApplied((current) => ({ ...current, fromDate, toDate }))}
            disabled={loading || !applied.userId || fromDate > toDate}
            className="rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-white hover:bg-[#134d88] disabled:opacity-50"
          >
            {loading ? "Loading…" : "View statement"}
          </button>
        </div>
      </div>

      {error ? (
        <div role="alert" className="mb-5 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}
      {statement ? (
        <>
          <ReportKpiGrid
            items={[
              { id: "opening", label: "Opening balance", value: formatReportKes(summary.opening_balance) },
              { id: "retail", label: "Retail sales", value: formatReportKes(summary.retail_sales_total) },
              { id: "earnings", label: "Intermediary earnings", value: formatReportKes(summary.intermediary_profit) },
              { id: "gross-profit", label: "Wholesaler gross profit", value: formatReportKes(summary.wholesaler_gross_profit) },
              { id: "remittances", label: "Remittances", value: formatReportKes(summary.remittances_total) },
              { id: "closing", label: "Closing amount owed", value: formatReportKes(summary.closing_balance) },
            ]}
          />
          <p className="mb-4 text-xs theme-subtext">
            Stock issues and returns are quantity-only activity. The owed balance changes with eligible sale transfer values and recorded remittances.
          </p>
          {Number(summary.estimated_sale_count) > 0 ? (
            <p className="mb-4 text-xs theme-subtext">
              Some older sales use current product prices because their original transfer prices were not saved.
            </p>
          ) : null}
          <ReportTable
            columns={columns}
            rows={lines}
            emptyLabel="No stock, sales, or payment activity for this period."
          />
        </>
      ) : loading ? (
        <p className="py-8 text-center text-sm theme-subtext">Loading statement…</p>
      ) : null}
    </ReportPageShell>
  );
}
