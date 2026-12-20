"use client";

import { notifyError } from "@/lib/notify";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { formatReportKes, formatReportCell } from "@/lib/reports/format";
import { printCustomerStatement } from "@/lib/reports/customer-statement-print";
import { Field, inputClassName } from "@/components/catalog/catalog-shared";
import { PosSearchableSelect } from "@/components/sales/pos-searchable-select";
import {
  REPORT_FILTER_SEARCH_WRAPPER_CLASS,
  reportFilterSearchControlClass,
} from "@/components/reports/report-filter-search-select";
import {
  creditCustomerToOption,
  fetchCreditCustomerByNum,
  searchCreditCustomers,
} from "@/lib/credit-customer-search";
import {
  ReportKpiGrid,
  ReportPageShell,
  ReportTable,
} from "@/components/reports/report-screen-shared";
import { AiAnalyzeButton, AiInsightPanel } from "@/components/ai/ai-insight-panel";
import { getReportsDefaultDateRange } from "@/lib/sales-settings";
import { customerCreditExceededBy } from "@/lib/customer-credit";
import { customerStatementAdjustmentRows } from "@/lib/reports/customer-statement-adjustments";

export function CustomerStatementScreen() {
  const searchParams = useSearchParams();
  const { organization, generalSettings, capabilities } = useAuth();
  const initialCustomer = searchParams.get("customer") ?? "";
  const defaultRange = useMemo(
    () => getReportsDefaultDateRange(capabilities?.module_settings),
    [capabilities?.module_settings],
  );
  const [explainOpen, setExplainOpen] = useState(false);

  const [customerNum, setCustomerNum] = useState(initialCustomer);
  const [appliedCustomer, setAppliedCustomer] = useState(initialCustomer);
  const [fromDate, setFromDate] = useState(defaultRange.from);
  const [toDate, setToDate] = useState(defaultRange.to);
  const [appliedFrom, setAppliedFrom] = useState(defaultRange.from);
  const [appliedTo, setAppliedTo] = useState(defaultRange.to);
  const [customerOptions, setCustomerOptions] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!initialCustomer) return undefined;
    let cancelled = false;
    void fetchCreditCustomerByNum(initialCustomer).then((row) => {
      if (cancelled || !row) return;
      setCustomerOptions([creditCustomerToOption(row)]);
    });
    return () => {
      cancelled = true;
    };
  }, [initialCustomer]);

  useEffect(() => {
    const fromUrl = searchParams.get("customer");
    if (fromUrl) {
      setCustomerNum(fromUrl);
      setAppliedCustomer(fromUrl);
    }
  }, [searchParams]);

  const loadStatement = useCallback(async () => {
    if (!appliedCustomer || String(appliedCustomer) === "undefined") return;
    setLoading(true);
    try {
      const res = await apiRequest(`/reports/customers/${appliedCustomer}/statement`, {
        searchParams: {
          from_date: appliedFrom,
          to_date: appliedTo,
        },
      });
      setData(res);
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to load statement");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [appliedCustomer, appliedFrom, appliedTo]);

  useTabAwareDataLoad(loadStatement);

  const customer = data?.customer ?? null;
  const summary = data?.summary ?? null;

  const lines = useMemo(() => {
    if (!data) return [];
    const opening = Number(data.summary?.opening_balance ?? 0);
    const openingDate = data.summary?.from_date;
    const rest = [];
    for (const inv of data.invoices ?? []) {
      const debit = Number(inv.statement_debit ?? inv.invoice_total) || 0;
      const invoiceNo = inv.invoice_number || `INV-${inv.id}`;
      rest.push({
        id: `inv-${inv.id}`,
        type: "invoice",
        date: inv.invoice_date,
        document: invoiceNo,
        description: `Invoice No.${invoiceNo}`,
        debit,
        credit: 0,
        amount: debit,
      });
    }
    rest.push(...customerStatementAdjustmentRows(data.balance_adjustments));
    for (const note of data.credit_notes ?? []) {
      const credit = Number(note.total_amount) || 0;
      const cnNo = note.credit_note_no ?? note.return_no ?? `CN-${note.id}`;
      const against = note.invoice_number ? ` (Invoice No.${note.invoice_number})` : "";
      rest.push({
        id: `cn-${note.id}`,
        type: "credit_note",
        date: note.credit_date,
        document: cnNo,
        description: `Credit Note No.${cnNo}${against}`,
        debit: 0,
        credit,
        amount: -credit,
      });
    }
    for (const pay of data.payments ?? []) {
      const credit = Number(pay.amount_paid) || 0;
      const ref = pay.reference_number ?? `PAY-${pay.id}`;
      rest.push({
        id: `pay-${pay.id}`,
        type: "payment",
        date: pay.date_paid,
        document: ref,
        description: `Payment ${ref}`,
        debit: 0,
        credit,
        amount: -credit,
      });
    }
    for (const transaction of data.account_credit_transactions ?? []) {
      const amount = Number(transaction.amount) || 0;
      const isApplication = transaction.transaction_type === "applied";
      rest.push({
        id: `account-credit-${transaction.id}`,
        type: "account_credit",
        date: transaction.transaction_date,
        document: transaction.reference_number ?? `AC-${transaction.id}`,
        description: isApplication
          ? `Account credit applied ${transaction.reference_number ?? `AC-${transaction.id}`}`
          : transaction.notes || "Customer account credit received",
        debit: 0,
        credit: isApplication ? 0 : amount,
        amount: isApplication ? 0 : -amount,
      });
    }
    rest.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    let balance = opening;
    return [
      {
        id: "forward",
        type: "forward",
        date: openingDate,
        document: "",
        description: "Balance Forward",
        debit: opening > 0 ? opening : 0,
        credit: opening < 0 ? Math.abs(opening) : 0,
        amount: opening,
        hideAmount: opening === 0,
        balance: opening,
      },
      ...rest.map((row) => {
        balance += row.debit - row.credit;
        return { ...row, balance };
      }),
    ];
  }, [data]);

  const outstanding = summary?.outstanding_balance ?? customer?.current_balance ?? 0;
  const creditLimit = summary?.credit_limit ?? customer?.credit_limit ?? 0;
  const creditLimitExceededBy = customerCreditExceededBy({
    credit_limit: creditLimit,
    current_balance: outstanding,
  });

  const columns = useMemo(
    () => [
      { key: "date", label: "Date", accessor: (r) => formatReportCell("date", r.date) },
      { key: "document", label: "Document No", accessor: (r) => r.document, wrap: true },
      { key: "description", label: "Description", accessor: (r) => r.description, wrap: true },
      { key: "debit", label: "Debit", accessor: (r) => formatReportKes(r.debit), align: "right" },
      { key: "credit", label: "Credit", accessor: (r) => formatReportKes(r.credit), align: "right" },
      { key: "balance", label: "Balance", accessor: (r) => formatReportKes(r.balance), align: "right" },
    ],
    [],
  );

  const handlePrint = useCallback(() => {
    if (!customer) return;
    try {
      printCustomerStatement({
        customer,
        lines,
        summary,
        aging: data?.aging ?? null,
        organization,
        generalSettings: generalSettings(),
      });
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Print failed");
    }
  }, [customer, data?.aging, generalSettings, lines, organization, summary]);

  return (
    <ReportPageShell
      section="Finance"
      title="Customer Statement"
      subtitle="Running balance from invoices, returns, and payments"
      printAction={{
        label: "Print",
        onClick: handlePrint,
        disabled: loading || !customer || lines.length === 0,
      }}
      onAnalyzeWithAi={
        appliedCustomer && lines.length
          ? () => setExplainOpen(true)
          : undefined
      }
      exportConfig={
        appliedCustomer
          ? {
              filename: `customer-statement-${appliedCustomer}`,
              columns,
              getRows: async () => lines,
              meta: {
                orientation: "landscape",
                extraLines: customer
                  ? [`Customer: ${customer.customer_name} (#${customer.customer_num})`]
                  : [],
              },
              disabled: loading || !customer || lines.length === 0,
            }
          : undefined
      }
    >
      <div className="mb-6 theme-panel rounded-xl border p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Customer">
            <div className={REPORT_FILTER_SEARCH_WRAPPER_CLASS}>
              <PosSearchableSelect
                value={customerNum}
                onChange={(value, option) => {
                  setCustomerNum(value);
                  if (option) {
                    setCustomerOptions((prev) => {
                      if (prev.some((row) => String(row.value) === String(option.value))) return prev;
                      return [...prev, option];
                    });
                  }
                }}
                options={customerOptions}
                loadOptions={async (query) => {
                  const rows = await searchCreditCustomers(query);
                  setCustomerOptions((prev) => {
                    const merged = [...prev];
                    for (const row of rows) {
                      if (!merged.some((item) => String(item.value) === String(row.value))) {
                        merged.push(row);
                      }
                    }
                    return merged;
                  });
                  return rows;
                }}
                minSearchLength={1}
                placeholder="Search customer by name, phone, or #"
                searchPlaceholder="Search by name, phone, or customer #…"
                idleSearchLabel="Type a name, phone number, or customer #"
                emptyLabel="No matching customers"
                inputClassName={reportFilterSearchControlClass(inputClassName())}
              />
            </div>
          </Field>
          <Field label="From">
            <input
              type="date"
              className={inputClassName()}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              className={inputClassName()}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </Field>
          <button
            type="button"
            onClick={() => {
              setAppliedCustomer(customerNum);
              setAppliedFrom(fromDate);
              setAppliedTo(toDate);
            }}
            disabled={!customerNum || loading}
            className="rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-white hover:bg-[#134d88] disabled:opacity-50"
          >
            {loading ? "Loading…" : "View statement"}
          </button>
        </div>
      </div>

      {customer ? (
        <>
          <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div className="theme-panel rounded-xl border p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Customer</p>
              <p className="mt-1 font-semibold text-slate-900">{customer.customer_name}</p>
              <p className="text-sm text-slate-500">#{customer.customer_num}</p>
              <Link
                href={`/customers/${customer.customer_num}`}
                className="mt-2 inline-block text-sm text-[#185FA5] hover:text-[#144f8a]"
              >
                View profile →
              </Link>
            </div>
            <div className="theme-panel rounded-xl border p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Contact</p>
              <p className="mt-1 text-sm text-slate-700">{customer.phone_number ?? "—"}</p>
              {customer.additional_phone ? (
                <p className="text-sm text-slate-500">{customer.additional_phone}</p>
              ) : null}
              {customer.town ? <p className="text-sm text-slate-500">{customer.town}</p> : null}
            </div>
            <div className="theme-panel rounded-xl border p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Branch & route</p>
              <p className="mt-1 text-sm text-slate-700">{customer.branch_name ?? "—"}</p>
              {customer.route_name ? (
                <p className="text-sm text-slate-500">Route: {customer.route_name}</p>
              ) : null}
            </div>
            <div className="theme-panel rounded-xl border p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Credit terms</p>
              <p className="mt-1 text-sm text-slate-700">{customer.terms_of_payment ?? "—"}</p>
              {customer.kra_pin ? <p className="text-sm text-slate-500">KRA PIN: {customer.kra_pin}</p> : null}
            </div>
          </div>
          {creditLimitExceededBy > 0 ? (
            <p
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              Credit limit exceeded by {formatReportKes(creditLimitExceededBy)}.
            </p>
          ) : null}
          <ReportKpiGrid
            items={[
              { id: "outstanding", label: "Outstanding Balance", value: formatReportKes(outstanding) },
              {
                id: "account-credit",
                label: "Available Account Credit",
                value: formatReportKes(summary?.available_credit_balance ?? 0),
              },
              { id: "credit", label: "Credit Limit", value: formatReportKes(creditLimit) },
              {
                id: "invoiced",
                label: "Total Invoiced",
                value: formatReportKes(summary?.total_invoiced ?? 0),
              },
              {
                id: "returns",
                label: "Total Credit Notes",
                value: formatReportKes(summary?.total_credits ?? 0),
              },
              { id: "paid", label: "Total Paid", value: formatReportKes(summary?.total_paid ?? 0) },
            ]}
          />
        </>
      ) : null}

      {appliedCustomer && !loading ? (
        <ReportTable columns={columns} rows={lines} emptyLabel="No transactions for this customer." />
      ) : null}
      <AiInsightPanel
        open={explainOpen}
        onClose={() => setExplainOpen(false)}
        title="Analyze customer statement with AI"
        mode="explain_screen"
        screenKey="customer_statement"
        filters={{
          customer_num: appliedCustomer,
          from: fromDate,
          to: toDate,
        }}
        rows={(lines ?? []).slice(0, 80)}
        summary={{
          outstanding,
          credit_limit: creditLimit,
          ...(summary ?? {}),
          customer: customer
            ? { customer_num: customer.customer_num, customer_name: customer.customer_name }
            : null,
        }}
        customerNum={appliedCustomer || undefined}
      />
    </ReportPageShell>
  );
}
