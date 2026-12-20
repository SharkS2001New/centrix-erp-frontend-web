"use client";

import { useEffect, useState } from "react";
import { ApiError, apiRequest } from "@/lib/api";
import { Field, inputClassName, SearchableSelect } from "@/components/catalog/catalog-shared";
import { formatCustomerKes } from "@/components/customers/customer-form";
import { filterPaymentMethodsForOrg } from "@/lib/org-payment-methods";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useAuth } from "@/contexts/auth-context";

export function CustomerBalanceDiscountForm({ customer, onSuccess }) {
  const { capabilities, hasPermission } = useAuth();
  const canRecordPayment = [
    "payments.manage",
    "accounting.manage",
    "sales.collect_payment.create",
  ].some((permission) => hasPermission(permission));
  const balanceValue = Number(customer?.current_balance ?? 0);
  const balance = Number.isFinite(balanceValue) ? Math.max(0, balanceValue) : 0;
  const discountUsedThisCycle = [
    true,
    1,
    "1",
    "true",
  ].includes(
    typeof customer?.discount_used_this_cycle === "string"
      ? customer.discount_used_this_cycle.toLowerCase()
      : customer?.discount_used_this_cycle,
  );
  const [methods, setMethods] = useState([]);
  const [methodsLoading, setMethodsLoading] = useState(canRecordPayment);
  const [methodsError, setMethodsError] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!canRecordPayment) {
      setMethodsLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setMethodsLoading(true);
    setMethodsError("");
    apiRequest("/payment-methods", {
      searchParams: { per_page: 200, "filter[is_active]": 1 },
    })
      .then((response) => {
        if (cancelled) return;
        const available = filterPaymentMethodsForOrg(
          response.data ?? response ?? [],
          capabilities?.module_settings,
          { capabilities, checkoutContext: "order_payment" },
        );
        setMethods(available);
        setPaymentMethodId((current) => current || String(available[0]?.id ?? ""));
      })
      .catch((cause) => {
        if (cancelled) return;
        setMethodsError(
          cause instanceof ApiError
            ? cause.message
            : "Could not load payment methods.",
        );
      })
      .finally(() => {
        if (!cancelled) setMethodsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [canRecordPayment, capabilities]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    const discount = Number(discountAmount);
    const paid = amountPaid.trim() === "" ? 0 : Number(amountPaid);
    if (!Number.isFinite(discount) || discount <= 0) {
      setError("Enter a discount amount.");
      return;
    }
    if (discount > balance) {
      setError("Discount cannot exceed the current balance.");
      return;
    }
    if (!Number.isFinite(paid) || paid < 0) {
      setError("Enter a valid amount paid.");
      return;
    }
    if (paid > 0 && !canRecordPayment) {
      setError("You do not have permission to record payments.");
      return;
    }
    if (paid > 0 && methodsLoading) {
      setError("Payment methods are still loading.");
      return;
    }
    if (paid > 0 && !paymentMethodId) {
      setError(methodsError || "Select a payment method.");
      return;
    }
    if (paid > balance - discount + 0.009) {
      setError("Amount paid cannot exceed the balance after discount.");
      return;
    }
    if (discountUsedThisCycle) {
      setError("A discount has already been used for this balance cycle.");
      return;
    }

    setSaving(true);
    try {
      const response = await apiRequest(`/customers/${customer.customer_num}/discount`, {
        method: "POST",
        body: {
          discount_amount: discount,
          ...(paid > 0
            ? {
                amount_paid: paid,
                payment_method_id: Number(paymentMethodId),
              }
            : {}),
        },
      });
      onSuccess?.(response.customer ?? customer);
      setDiscountAmount("");
      setAmountPaid("");
      notifySuccess(
        paid > 0
          ? `Payment of ${formatCustomerKes(paid)} received and discount of ${formatCustomerKes(discount)} applied.`
          : `Discount of ${formatCustomerKes(discount)} applied.`,
      );
    } catch (cause) {
      const message =
        cause instanceof ApiError
          ? cause.message
          : "Could not apply the balance discount.";
      setError(message);
      notifyError(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-6 border-t border-slate-200 pt-5">
      <h3 className="text-base font-semibold text-slate-900">Payment &amp; discount</h3>
      <p className="mt-1 text-sm text-slate-500">
        Current balance for {customer.customer_name}: {formatCustomerKes(balance)}
      </p>
      {discountUsedThisCycle ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          A discount has already been given. Settle this balance to unlock another.
        </p>
      ) : null}
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {canRecordPayment ? (
          <>
            <Field label="Amount paid now (optional)">
              <input
                type="number"
                min="0"
                max={balance > 0 ? balance : undefined}
                step="0.01"
                className={inputClassName()}
                value={amountPaid}
                onChange={(event) => setAmountPaid(event.target.value)}
                disabled={saving || discountUsedThisCycle}
              />
            </Field>
            <Field label="Payment method">
              {methodsLoading ? (
                <p className="text-sm text-slate-500">Loading payment methods…</p>
              ) : methods.length > 0 ? (
                <SearchableSelect
                  className={inputClassName()}
                  value={paymentMethodId}
                  onChange={setPaymentMethodId}
                  options={methods.map((method) => ({
                    value: String(method.id),
                    label: method.method_name || method.name || method.method_code,
                  }))}
                  placeholder="Select method"
                  disabled={saving || discountUsedThisCycle}
                />
              ) : (
                <p className="text-sm text-slate-500">
                  {methodsError || "No payment methods are available."}
                </p>
              )}
            </Field>
          </>
        ) : null}
        <Field label="Discount amount">
          <input
            required
            type="number"
            min="0.01"
            max={balance > 0 ? balance : undefined}
            step="0.01"
            className={inputClassName()}
            value={discountAmount}
            onChange={(event) => setDiscountAmount(event.target.value)}
            disabled={saving || discountUsedThisCycle || balance <= 0}
          />
        </Field>
        <p className="text-xs text-slate-500">
          Record any payment and apply one discount per balance cycle.
        </p>
        <button
          type="submit"
          disabled={saving || discountUsedThisCycle || balance <= 0}
          className="inline-flex items-center justify-center rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-white hover:bg-[#144f8a] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Applying…" : "Apply discount"}
        </button>
      </form>
    </section>
  );
}
