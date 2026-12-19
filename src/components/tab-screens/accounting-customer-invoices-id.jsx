"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { canManagePayments } from "@/lib/access-control";
import { P } from "@/lib/permission-codes";
import { useOrgFormat } from "@/lib/org-format";
import {
  formatCustomerInvoicePaymentStatus,
  normalizeCustomerInvoice,
} from "@/lib/customer-invoices";
import { isNumericRouteId, routeParamValue } from "@/lib/route-params";
import { confirmDeleteOptions, useConfirm } from "@/lib/use-confirm";
import {
  CatalogPageShell,
  Field,
  PrimaryButton,
  SearchableSelect,
  inputClassName,
} from "@/components/catalog/catalog-shared";
import { AppBreadcrumb } from "@/components/layout/app-breadcrumb";
import { filterPaymentMethodsForOrg } from "@/lib/org-payment-methods";
import { formatOrgInputNumber } from "@/lib/format";

export function AccountingCustomerInvoicesIdScreen() {
  const params = useParams();
  const invoiceId = routeParamValue(params?.id);
  const invoiceIdValid = isNumericRouteId(invoiceId);
  const { hasPermission, user, capabilities } = useAuth();
  const confirm = useConfirm();
  const { currency, date } = useOrgFormat();
  const canPay =
    canManagePayments({ hasPermission })
    || hasPermission(P.accounting.accounts_receivable.view);
  const canDeletePayment = canManagePayments({ hasPermission });

  const [invoice, setInvoice] = useState(null);
  const [payments, setPayments] = useState([]);
  const [methods, setMethods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [payForm, setPayForm] = useState({
    amount_paid: "",
    payment_method_id: "",
    reference_number: "",
    date_paid: new Date().toISOString().slice(0, 10),
    notes: "",
  });
  const [paySaving, setPaySaving] = useState(false);
  const [payError, setPayError] = useState(null);
  const [deletingPaymentId, setDeletingPaymentId] = useState(null);

  const receivedByLabel = useMemo(() => {
    if (!user) return "";
    return user.full_name || user.username || "";
  }, [user]);

  const load = useCallback(async () => {
    if (!invoiceIdValid) {
      setInvoice(null);
      setPayments([]);
      setMethods([]);
      setError("Invoice not found");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [inv, payRes] = await Promise.all([
        apiRequest(`/customer-invoices/${invoiceId}`, { reportIssues: false }),
        apiRequest("/customer-invoice-payments", {
          searchParams: { "filter[customer_invoice_id]": invoiceId, per_page: 100 },
          reportIssues: false,
        }),
      ]);
      const normalized = normalizeCustomerInvoice(inv);
      const methodsRes = await apiRequest("/payment-methods", {
        searchParams: {
          per_page: 200,
          "filter[is_active]": 1,
          ...(normalized.branch_id != null ? { branch_id: normalized.branch_id } : {}),
        },
        reportIssues: false,
      });
      setInvoice(normalized);
      setPayments(payRes.data ?? []);
      setMethods(
        filterPaymentMethodsForOrg(methodsRes.data ?? [], capabilities?.module_settings, {
          capabilities,
          checkoutContext: "order_payment",
          branchId: normalized.branch_id == null ? null : Number(normalized.branch_id),
        }),
      );
      const balance = Number(normalized.balance_due ?? 0);
      const customerName = normalized.customer_name || "";
      setPayForm((f) => ({
        ...f,
        amount_paid:
          balance > 0.01
            ? formatOrgInputNumber(balance)
            : "",
        notes: customerName ? `Received from ${customerName}` : f.notes,
      }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to load invoice");
    } finally {
      setLoading(false);
    }
  }, [invoiceId, invoiceIdValid, capabilities]);

  useTabAwareDataLoad(load);

  async function recordPayment(e) {
    e.preventDefault();
    if (!invoice) return;
    setPaySaving(true);
    setPayError(null);
    try {
      await apiRequest("/customer-invoice-payments", {
        method: "POST",
        body: {
          customer_invoice_id: invoice.id,
          customer_num: invoice.customer_num,
          payment_method_id: Number(payForm.payment_method_id),
          amount_paid: Number(payForm.amount_paid),
          reference_number: payForm.reference_number || null,
          date_paid: payForm.date_paid || new Date().toISOString().slice(0, 10),
          notes: payForm.notes || null,
        },
      });
      await load();
    } catch (e) {
      setPayError(e instanceof ApiError ? e.message : "Payment failed");
    } finally {
      setPaySaving(false);
    }
  }

  async function deletePayment(payment) {
    const isMirroredOrderTenders =
      String(payment.notes || "").trim() === "Order tenders not yet on the invoice";
    const ok = await confirm(
      confirmDeleteOptions(
        "this payment",
        isMirroredOrderTenders
          ? `Delete the ${currency(payment.amount_paid)} order tender from ${date(payment.date_paid)}? This also reverses the payment on the linked sales order so the invoice can be collected again.`
          : `Delete the ${currency(payment.amount_paid)} payment from ${date(payment.date_paid)}? This cannot be undone.`,
      ),
    );
    if (!ok) return;

    setDeletingPaymentId(payment.id);
    try {
      await apiRequest(`/customer-invoice-payments/${payment.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to delete payment");
    } finally {
      setDeletingPaymentId(null);
    }
  }

  if (loading) {
    return (
      <CatalogPageShell
        title="Customer invoice"
        backHref="/accounting/customer-invoices"
        backLabel="Back to customer invoices"
      >
        <p className="text-sm text-slate-500">Loading…</p>
      </CatalogPageShell>
    );
  }

  if (!invoice) {
    return (
      <CatalogPageShell
        title="Customer invoice"
        backHref="/accounting/customer-invoices"
        backLabel="Back to customer invoices"
      >
        <p className="text-sm text-red-600">{error ?? "Invoice not found"}</p>
      </CatalogPageShell>
    );
  }

  const balance = Number(invoice.balance_due ?? 0);
  const statusLabel = formatCustomerInvoicePaymentStatus(invoice.payment_status);

  return (
    <CatalogPageShell
      title={invoice.invoice_number}
      subtitle={
        invoice.customer_name
          ? `${invoice.customer_name} · ${date(invoice.invoice_date)}`
          : `Customer #${invoice.customer_num} · ${date(invoice.invoice_date)}`
      }
      backHref="/accounting/customer-invoices"
      backLabel="Back to customer invoices"
    >
      <AppBreadcrumb
        showBack={false}
        items={[
          { label: "Customer invoices", href: "/accounting/customer-invoices" },
          { label: invoice.invoice_number },
        ]}
      />

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <p className="text-xs uppercase text-slate-500">Invoice total</p>
          <p className="mt-1 text-xl font-semibold">{currency(invoice.invoice_total)}</p>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <p className="text-xs uppercase text-slate-500">Amount paid</p>
          <p className="mt-1 text-xl font-semibold">{currency(invoice.amount_paid)}</p>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <p className="text-xs uppercase text-slate-500">Return credits</p>
          <p className="mt-1 text-xl font-semibold">{currency(invoice.return_credit_total ?? 0)}</p>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <p className="text-xs uppercase text-slate-500">Balance due</p>
          <p className="mt-1 text-xl font-semibold text-amber-700">{currency(balance)}</p>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <p className="text-xs uppercase text-slate-500">Status</p>
          <p className="mt-1 text-xl font-semibold">{statusLabel}</p>
        </div>
      </div>

      {invoice.sale_id ? (
        <p className="mt-4 text-sm">
          Linked order:{" "}
          <Link href={`/sales/orders/${invoice.sale_id}`} className="text-[#185FA5] hover:underline">
            #{invoice.sale_id}
          </Link>
        </p>
      ) : null}

      <section className="mt-6 rounded-xl border bg-white p-4 shadow-sm">
        <h2 className="font-medium text-slate-900">Payments</h2>
        {payments.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No payments recorded.</p>
        ) : (
          <ul className="mt-3 divide-y text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div>
                    {date(p.date_paid)}
                    {p.reference_number ? <span> · {p.reference_number}</span> : null}
                  </div>
                  {p.notes ? (
                    <div className="text-xs text-slate-500">{p.notes}</div>
                  ) : null}
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-medium">{currency(p.amount_paid)}</span>
                  {canDeletePayment ? (
                    <button
                      type="button"
                      onClick={() => deletePayment(p)}
                      disabled={deletingPaymentId === p.id}
                      className="text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-50"
                    >
                      {deletingPaymentId === p.id ? "Deleting…" : "Delete"}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canPay && balance > 0 ? (
        <section className="mt-6 rounded-xl border bg-white p-4 shadow-sm">
          <h2 className="font-medium text-slate-900">Record payment</h2>
          <p className="mt-1 text-xs text-slate-500">
            Received by <span className="font-medium text-slate-700">{receivedByLabel || "you"}</span>
            {" · "}
            {invoice.customer_name
              ? `Payer: ${invoice.customer_name}`
              : `Customer #${invoice.customer_num}`}
          </p>
          <form onSubmit={recordPayment} className="mt-3 grid max-w-md gap-3">
            <Field label="Amount">
              <input
                type="number"
                min="0.01"
                step="0.01"
                max={balance}
                className={inputClassName()}
                value={payForm.amount_paid}
                onChange={(e) => setPayForm((f) => ({ ...f, amount_paid: e.target.value }))}
                required
              />
            </Field>
            <Field label="Payment method">
              <SearchableSelect
                className={inputClassName()}
                value={payForm.payment_method_id}
                onChange={(v) => setPayForm((f) => ({ ...f, payment_method_id: v }))}
                required
                placeholder="Select…"
                options={methods.map((m) => ({
                  value: String(m.id),
                  label: m.method_name,
                }))}
              />
            </Field>
            <Field label="Date paid">
              <input
                type="date"
                className={inputClassName()}
                value={payForm.date_paid}
                onChange={(e) => setPayForm((f) => ({ ...f, date_paid: e.target.value }))}
              />
            </Field>
            <Field label="Reference (M-Pesa code, cheque #, etc.)">
              <input
                className={inputClassName()}
                value={payForm.reference_number}
                onChange={(e) => setPayForm((f) => ({ ...f, reference_number: e.target.value }))}
              />
            </Field>
            <Field label="Note (e.g. received from name)">
              <input
                className={inputClassName()}
                value={payForm.notes}
                onChange={(e) => setPayForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder={
                  invoice.customer_name ? `Received from ${invoice.customer_name}` : "Received from…"
                }
              />
            </Field>
            {payError ? <p className="text-sm text-red-600">{payError}</p> : null}
            <PrimaryButton type="submit" disabled={paySaving} showIcon={false}>
              {paySaving ? "Saving…" : "Record payment"}
            </PrimaryButton>
          </form>
        </section>
      ) : null}
    </CatalogPageShell>
  );
}
