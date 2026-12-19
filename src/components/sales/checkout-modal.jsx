"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api";
import { Field, FormModal, inputClassName, parseDecimalInput } from "@/components/catalog/catalog-shared";
import { cartTotals, formatSaleKes, getPaymentMethodKind } from "@/lib/sales";
import { PosSearchableSelect } from "@/components/sales/pos-searchable-select";
import { searchCreditCustomers } from "@/lib/credit-customer-search";
import { resolveCheckoutStatus } from "@/lib/order-workflow";
import { useAuth } from "@/contexts/auth-context";
import { filterPaymentMethodsForOrg } from "@/lib/org-payment-methods";

const WALK_IN = { customer_num: null, label: "Walk-in" };

/**
 * Legacy direct-checkout modal (payment methods + optional credit).
 * Credit method always books a fully unpaid sale — amount received is ignored.
 * Methods follow Settings → Sales → Recording payments for this organization.
 */
export function CheckoutModal({
  open,
  onClose,
  cart,
  saving,
  error,
  onCheckout,
  channel = "pos",
  workflow = null,
}) {
  const { capabilities } = useAuth();
  const checkoutBranchId = cart?.branch_id ?? cart?.branchId;
  const hasCheckoutBranch = cart?.branch_id !== undefined || cart?.branchId !== undefined;
  const [customerOptions, setCustomerOptions] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [customerNum, setCustomerNum] = useState("");
  const [paymentMethodCode, setPaymentMethodCode] = useState("CASH");
  const [amountReceived, setAmountReceived] = useState("");
  const [reference, setReference] = useState("");

  const totals = useMemo(() => cartTotals(cart?.lines), [cart?.lines]);
  const selectedMethod = paymentMethods.find(
    (m) => String(m.method_code).toUpperCase() === paymentMethodCode.toUpperCase(),
  );
  const kind = getPaymentMethodKind(selectedMethod);
  const creditSale =
    kind === "credit" ||
    String(paymentMethodCode ?? "")
      .trim()
      .toUpperCase() === "CREDIT";
  const received = creditSale ? 0 : parseDecimalInput(amountReceived);
  const change = Math.max(0, received - totals.total);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setCustomerNum("");
    setSelectedCustomer(null);
    setCustomerOptions([]);
    setAmountReceived("");
    setReference("");
    apiRequest("/payment-methods", {
      searchParams: {
        per_page: 200,
        "filter[is_active]": 1,
        ...(hasCheckoutBranch && checkoutBranchId != null
          ? { branch_id: checkoutBranchId }
          : {}),
      },
    })
      .catch(() => ({ data: [] }))
      .then((methodsRes) => {
        if (cancelled) return;
        const methods = filterPaymentMethodsForOrg(
          methodsRes.data ?? [],
          capabilities?.module_settings,
          {
            capabilities,
            checkoutContext: "order_payment",
            includeCredit: true,
            ...(hasCheckoutBranch
              ? { branchId: checkoutBranchId == null ? null : Number(checkoutBranchId) }
              : {}),
          },
        );
        setPaymentMethods(methods);
        const cash = methods.find((m) => getPaymentMethodKind(m) === "cash");
        if (cash) setPaymentMethodCode(cash.method_code);
        else if (methods[0]?.method_code) setPaymentMethodCode(methods[0].method_code);
      });
    return () => {
      cancelled = true;
    };
  }, [open, capabilities, checkoutBranchId, hasCheckoutBranch]);

  useEffect(() => {
    if (open && totals.total > 0 && kind === "cash" && !creditSale) {
      setAmountReceived(String(Math.ceil(totals.total)));
    }
    if (creditSale) {
      setAmountReceived("0");
      setReference("");
    }
  }, [open, totals.total, kind, creditSale]);

  const searchCustomersForSelect = useCallback(async (query) => {
    const rows = await searchCreditCustomers(query, { perPage: 30 });
    setCustomerOptions(rows);
    return rows;
  }, []);

  function handleCustomerChange(nextValue, option) {
    setCustomerNum(nextValue);
    setSelectedCustomer(option?.customer ?? null);
    if (option?.customer) {
      setAmountReceived("0");
      const creditMethod = paymentMethods.find((m) => getPaymentMethodKind(m) === "credit");
      if (creditMethod) setPaymentMethodCode(creditMethod.method_code);
    }
  }

  function handleSubmit() {
    const payNow = creditSale ? 0 : Math.min(received, totals.total);
    const methodCode = creditSale ? "CREDIT" : paymentMethodCode;
    const status = resolveCheckoutStatus({
      channel,
      isCredit: creditSale,
      payNow,
      total: totals.total,
      workflow,
      paymentMethodCode: methodCode,
      allowPartialPayment: false,
    });
    const body = {
      status,
      payment_method_code: methodCode,
      is_credit_sale: creditSale,
      ...(creditSale ? { payment_status: "unpaid" } : {}),
      pay_now: payNow,
    };
    if (customerNum) body.customer_num = Number(customerNum);
    if (creditSale) {
      body.customer_name_override =
        selectedCustomer?.customer_name ??
        customerOptions.find((c) => String(c.value) === String(customerNum))?.customer
          ?.customer_name;
    }
    onCheckout?.(body);
  }

  return (
    <FormModal
      title="Checkout sale"
      open={open}
      onClose={onClose}
      onSubmit={handleSubmit}
      saving={saving}
      error={error}
      submitLabel="Complete sale"
    >
      <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm">
        <div className="flex justify-between text-slate-600">
          <span>Subtotal</span>
          <span>{formatSaleKes(totals.subtotal)}</span>
        </div>
        <div className="mt-1 flex justify-between text-slate-600">
          <span>Tax</span>
          <span>{formatSaleKes(totals.tax)}</span>
        </div>
        <div className="mt-2 flex justify-between font-semibold text-slate-900">
          <span>Total</span>
          <span>{formatSaleKes(totals.total)}</span>
        </div>
      </div>

      <Field label="Customer">
        <PosSearchableSelect
          value={customerNum}
          onChange={handleCustomerChange}
          options={customerOptions}
          loadOptions={searchCustomersForSelect}
          minSearchLength={1}
          disabled={saving}
          placeholder={WALK_IN.label}
          searchPlaceholder="Search by name, phone, or customer #…"
          idleSearchLabel={`${WALK_IN.label} by default — type to pick a customer`}
          emptyLabel="No matching customers"
          inputClassName={inputClassName()}
        />
      </Field>

      <Field label="Payment method">
        <div className="space-y-2">
          {paymentMethods.length === 0 ? (
            <p className="text-sm text-slate-500">
              No payment methods enabled. Turn them on under Settings → Sales → Recording payments.
            </p>
          ) : (
            paymentMethods.map((method) => (
              <label
                key={method.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
              >
                <input
                  type="radio"
                  name="payment_method"
                  checked={
                    String(method.method_code).toUpperCase() === paymentMethodCode.toUpperCase()
                  }
                  onChange={() => setPaymentMethodCode(method.method_code)}
                />
                {method.method_name}
              </label>
            ))
          )}
        </div>
      </Field>

      {creditSale ? (
        <p className="rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Credit sale — saved as fully unpaid. Amount received is ignored.
        </p>
      ) : null}

      {!creditSale && kind === "cash" ? (
        <>
          <Field label="Amount received">
            <input
              className={inputClassName()}
              type="number"
              min="0"
              step="any"
              value={amountReceived}
              onChange={(e) => setAmountReceived(e.target.value)}
            />
          </Field>
          <div className="rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            Change: {formatSaleKes(change)}
          </div>
        </>
      ) : null}

      {!creditSale && kind !== "cash" && selectedMethod?.requires_reference ? (
        <Field label="Reference">
          <input
            className={inputClassName()}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="M-Pesa code, bank ref…"
          />
        </Field>
      ) : null}
    </FormModal>
  );
}
