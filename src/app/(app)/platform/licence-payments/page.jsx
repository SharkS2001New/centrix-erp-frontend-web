"use client";

import { useCallback, useEffect, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { AdminBreadcrumb } from "@/components/admin/admin-breadcrumb";
import {
  CatalogPageShell,
  FILTER_CONTROL_CLASS,
  FilterSelect,
  FilterToolbar,
  PaginationBar,
  SearchInput,
} from "@/components/catalog/catalog-shared";
import { formatBillingMoney } from "@/lib/platform-billing";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useListPageSize } from "@/lib/use-list-page-controls";

const NOTES = {
  missing_account: "No account number",
  unknown_account: "Account did not match an organisation",
  ambiguous_phone: "Phone matches more than one organisation",
  no_plan: "Organisation has no plan yet",
  no_price: "Plan has no Paybill price",
  awaiting_price: "Waiting for the rest of a plan price",
  stacked: "More than one plan price was covered",
  tokens: "Shillings were added as tokens",
  plan_checkout: "Matched a plan the organisation chose",
  token_checkout: "Matched a token pack the organisation chose",
  manual_admin: "Recorded by platform admin",
  industry_mismatch: "Plan belongs to a different industry",
};

const PRODUCTS = {
  monthly: "Monthly",
  yearly: "Yearly",
  installment: "Installment",
  token: "Tokens",
};

export default function PlatformLicencePaymentsPage() {
  const [payments, setPayments] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [status, setStatus] = useState("all");
  const [product, setProduct] = useState("all");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const { pageSize, setPageSize } = useListPageSize(25);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState(null);
  const [manualOrganizationId, setManualOrganizationId] = useState("");
  const [manualReference, setManualReference] = useState("");
  const [manualNote, setManualNote] = useState("");
  const [recordingManual, setRecordingManual] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 350);

  useEffect(() => {
    setPage(1);
  }, [status, product, debouncedSearch, fromDate, toDate, pageSize]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const searchParams = { page, per_page: pageSize };
      if (status !== "all") searchParams.status = status;
      if (product !== "all") searchParams.product = product;
      if (debouncedSearch.trim()) searchParams.q = debouncedSearch.trim();
      if (fromDate) searchParams.from_date = fromDate;
      if (toDate) searchParams.to_date = toDate;
      const rows = await apiRequest("/admin/platform-licence-payments", { searchParams });
      setPayments(Array.isArray(rows.data) ? rows.data : []);
      setMeta({
        current_page: rows.current_page ?? page,
        last_page: rows.last_page ?? 1,
        total: rows.total ?? 0,
        per_page: rows.per_page ?? pageSize,
      });
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Could not load licence payments.");
      setPayments([]);
      setMeta(null);
    } finally {
      setLoading(false);
    }
  }, [status, product, debouncedSearch, fromDate, toDate, page, pageSize]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiRequest("/admin/platform-subscriptions")
      .then((result) => setSubscriptions(Array.isArray(result.data) ? result.data : []))
      .catch((err) => {
        notifyError(err instanceof ApiError ? err.message : "Could not load subscription options.");
      });
  }, []);

  async function retry(row) {
    setRetryingId(row.id);
    try {
      const res = await apiRequest(`/admin/platform-licence-payments/${row.id}/retry`, { method: "POST" });
      notifySuccess(res.message || "Payment checked again.");
      await load();
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Could not apply this payment.");
    } finally {
      setRetryingId(null);
    }
  }

  const manualChoices = subscriptions.filter((row) => {
    const subscriptionPrice = Number(
      row.renewal_price ??
        row.plan?.renewal_price ??
        row.plan?.installment_amount ??
        row.plan?.yearly_price ??
        row.amount ??
        0,
    );
    return !row.is_trial && row.status !== "trialing" && subscriptionPrice > 0;
  });
  const selectedManualSubscription = manualChoices.find(
    (row) => String(row.organization_id) === manualOrganizationId,
  );
  const selectedManualAmount = selectedManualSubscription
    ? Number(
        selectedManualSubscription.renewal_price ??
          selectedManualSubscription.plan?.renewal_price ??
          selectedManualSubscription.plan?.installment_amount ??
          selectedManualSubscription.plan?.yearly_price ??
          selectedManualSubscription.amount ??
          0,
      )
    : null;
  const selectedManualInstallmentAmount = Number(
    selectedManualSubscription?.plan?.installment_amount ?? 0,
  );
  const selectedManualInstallmentInterval = Math.max(
    1,
    Number(selectedManualSubscription?.plan?.installment_interval_months ?? 1),
  );
  const selectedManualAmountIsInstallment =
    selectedManualSubscription?.plan?.yearly_billing === "installments" &&
    Math.abs(Number(selectedManualAmount ?? 0) - selectedManualInstallmentAmount) < 0.01;
  const selectedManualInterval = selectedManualAmountIsInstallment
    ? selectedManualInstallmentInterval
    : selectedManualSubscription?.billing_cycle === "yearly"
      ? 12
      : 1;

  async function recordManualPayment(event) {
    event.preventDefault();
    if (!manualOrganizationId || !manualReference.trim()) return;

    setRecordingManual(true);
    try {
      const result = await apiRequest("/admin/platform-licence-payments/manual", {
        method: "POST",
        body: {
          organization_id: Number(manualOrganizationId),
          reference: manualReference.trim(),
          note: manualNote.trim() || null,
        },
      });
      notifySuccess(result.message || "Manual payment recorded.");
      setManualReference("");
      setManualNote("");
      await load();
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Could not record this payment.");
    } finally {
      setRecordingManual(false);
    }
  }

  function resetFilters() {
    setSearch("");
    setStatus("all");
    setProduct("all");
    setFromDate("");
    setToDate("");
  }

  const total = meta?.total ?? 0;

  return (
    <CatalogPageShell
      title="Licence payments"
      subtitle="Review STK and Paybill payments, or record offline payments against the organisation’s configured renewal amount and period."
    >
      <AdminBreadcrumb items={[{ label: "Platform", href: "/platform" }, { label: "Licence payments" }]} />

      <form onSubmit={recordManualPayment} className="theme-panel mb-5 rounded-xl border p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Record an offline renewal payment</h2>
        <p className="mt-1 text-sm text-slate-500">
          The amount and coverage period are calculated from the organisation’s assigned plan. The payment reference is recorded once per organisation.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-[minmax(220px,1.4fr)_minmax(180px,1fr)_minmax(180px,1fr)_auto]">
          <label className="text-xs font-medium text-slate-500">
            Organisation
            <select
              required
              value={manualOrganizationId}
              onChange={(event) => setManualOrganizationId(event.target.value)}
              className={`mt-1 ${FILTER_CONTROL_CLASS}`}
            >
              <option value="">Select an organisation</option>
              {manualChoices.map((row) => (
                <option key={row.id} value={row.organization_id}>
                  {row.organization?.org_name || `Organisation ${row.organization_id}`}
                  {row.organization?.company_code ? ` · ${row.organization.company_code}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-500">
            Receipt / reference
            <input
              required
              maxLength={120}
              value={manualReference}
              onChange={(event) => setManualReference(event.target.value)}
              className={`mt-1 ${FILTER_CONTROL_CLASS}`}
              placeholder="Payment reference"
            />
          </label>
          <label className="text-xs font-medium text-slate-500">
            Note (optional)
            <input
              maxLength={1000}
              value={manualNote}
              onChange={(event) => setManualNote(event.target.value)}
              className={`mt-1 ${FILTER_CONTROL_CLASS}`}
              placeholder="Payment channel or details"
            />
          </label>
          <button
            type="submit"
            disabled={recordingManual || !manualOrganizationId || !manualReference.trim()}
            className="self-end rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-semibold text-white hover:bg-[#124b84] disabled:opacity-50"
          >
            {recordingManual ? "Recording…" : "Record payment"}
          </button>
        </div>
        {selectedManualSubscription ? (
          <p className="mt-3 text-xs text-slate-600">
            Expected amount: {formatBillingMoney(selectedManualAmount, selectedManualSubscription.currency || "KES")}
            {" · "}
            {selectedManualAmountIsInstallment
              ? `Configured ${selectedManualInterval}-month installment`
              : selectedManualInterval >= 12
                ? "Yearly renewal"
                : "Monthly renewal"}
            {selectedManualSubscription.current_period_end
              ? ` · Next period starts after ${String(selectedManualSubscription.current_period_end).slice(0, 10)}`
              : ""}
          </p>
        ) : null}
      </form>

      <FilterToolbar>
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Receipt, organisation, account, phone…"
        />
        <FilterSelect
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={[
            { value: "all", label: "All results" },
            { value: "applied", label: "Applied" },
            { value: "unmatched", label: "Unmatched" },
          ]}
        />
        <FilterSelect
          value={product}
          onChange={(e) => setProduct(e.target.value)}
          options={[
            { value: "all", label: "All products" },
            { value: "monthly", label: "Monthly" },
            { value: "yearly", label: "Yearly" },
            { value: "installment", label: "Installments" },
            { value: "token", label: "Tokens" },
          ]}
        />
        <label className="block text-xs font-medium text-slate-500">
          From
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className={`mt-1 ${FILTER_CONTROL_CLASS}`}
          />
        </label>
        <label className="block text-xs font-medium text-slate-500">
          To
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className={`mt-1 ${FILTER_CONTROL_CLASS}`}
          />
        </label>
        <button
          type="button"
          onClick={resetFilters}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
        >
          Reset
        </button>
      </FilterToolbar>

      <div className="theme-panel rounded-xl border shadow-sm">
        {loading ? (
          <p className="px-5 py-8 text-sm text-slate-500">Loading payments…</p>
        ) : payments.length === 0 ? (
          <p className="px-5 py-8 text-sm text-slate-500">No licence payments match these filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">When</th>
                  <th className="px-5 py-3">Organisation</th>
                  <th className="px-5 py-3">Account</th>
                  <th className="px-5 py-3">Phone</th>
                  <th className="px-5 py-3">Amount</th>
                  <th className="px-5 py-3">Bought</th>
                  <th className="px-5 py-3">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((row) => (
                  <tr key={row.id}>
                    <td className="px-5 py-3 text-slate-600">
                      {row.created_at ? String(row.created_at).slice(0, 16).replace("T", " ") : "—"}
                      <span className="block font-mono text-xs text-slate-400">
                        {row.manual_reference || row.mpesa_transaction_id}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      {row.organization?.org_name || "—"}
                      {row.organization?.company_code ? (
                        <span className="block font-mono text-xs text-slate-500">{row.organization.company_code}</span>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs">{row.account_reference || row.bill_ref_number || "—"}</td>
                    <td className="px-5 py-3 font-mono text-xs">{row.phone_number || "—"}</td>
                    <td className="px-5 py-3 tabular-nums">{formatBillingMoney(row.amount, "KES")}</td>
                    <td className="px-5 py-3">{PRODUCTS[row.product] || "—"}</td>
                    <td className="px-5 py-3">
                      <span className={row.status === "applied" ? "text-emerald-700" : "text-amber-700"}>
                        {row.status === "applied" ? "Applied" : "Unmatched"}
                      </span>
                      {row.note ? (
                        <span className="block text-xs text-slate-500">{NOTES[row.note] || row.note}</span>
                      ) : null}
                      {row.period_end_after ? (
                        <span className="block text-xs text-slate-500">
                          {row.coverage_period_start && row.coverage_period_end
                            ? `Covers ${String(row.coverage_period_start).slice(0, 10)} – ${String(row.coverage_period_end).slice(0, 10)}`
                            : `Licence until ${String(row.period_end_after).slice(0, 10)}`}
                        </span>
                      ) : null}
                      {row.manual_note ? (
                        <span className="block text-xs text-slate-500">{row.manual_note}</span>
                      ) : null}
                      {row.recorded_by ? (
                        <span className="block text-xs text-slate-500">
                          Recorded by {row.recorded_by.full_name || row.recorded_by.username}
                        </span>
                      ) : null}
                      {row.status !== "applied" && row.organization_id ? (
                        <button
                          type="button"
                          className="mt-1 text-xs font-medium text-[#185FA5] hover:underline disabled:opacity-50"
                          disabled={retryingId === row.id}
                          onClick={() => void retry(row)}
                        >
                          {retryingId === row.id ? "Checking…" : "Apply again"}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && total > 0 ? (
          <PaginationBar
            page={page}
            totalPages={meta?.last_page ?? 1}
            total={total}
            pageSize={pageSize}
            onChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        ) : null}
      </div>
    </CatalogPageShell>
  );
}
