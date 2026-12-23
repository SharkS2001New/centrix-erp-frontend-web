"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { P } from "@/lib/permission-codes";
import { invalidateReferenceResource } from "@/lib/reference-data-cache";
import {
  EMPTY_SALES_ORGANIZATION_FORM,
  applyDiscountApprovalFormUpdates,
  isOrgMobileSalesEnabled,
  salesOrganizationFormFromApi,
  salesOrganizationPayloadFromForm,
  sanitizeSalesOrganizationFormForModules,
} from "@/lib/sales-settings";
import { PlatformConfiguredSalesSummary } from "@/components/admin/platform-configured-summary";
import { OrdersListDefaultsFields } from "@/components/admin/orders-list-defaults-fields";
import { SettingsSubTabBar, useSettingsSectionUrl } from "@/components/admin/settings-sub-tabs";
import {
  isPlatformMpesaStkEnabled,
  isPlatformEquityBankEnabled,
  isPlatformWhatsappEnabled,
  isPlatformCheckoutOnCreateEnabled,
  isPlatformPosCheckoutOnCreateEnabled,
} from "@/lib/platform-org-features";
import { getSalesOrderQueueWorkflow } from "@/lib/order-workflow";
import { useSettingsApi, useSettingsAfterSave } from "@/contexts/settings-api-context";
import { Field, PrimaryButton, inputClassName } from "@/components/catalog/catalog-shared";
import { MarkupPricingFormulasPanel } from "@/components/admin/markup-pricing-formulas-panel";
import { businessTerminology } from "@/lib/business-terminology";

const SALES_SETTINGS_TABS = [
  { id: "checkout", label: "Prices & discounts" },
  { id: "formulas", label: "Markup price formulas" },
  { id: "payment", label: "Recording payments" },
  { id: "pos", label: "Tills" },
];

function SalesSettingsTabBar({ tabs, activeTab, onTabChange }) {
  return (
    <SettingsSubTabBar
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={onTabChange}
      ariaLabel="Sales settings"
    />
  );
}

function Toggle({ checked, onChange, label, description, disabled = false }) {
  return (
    <label
      className={`flex items-start gap-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-muted)] px-4 py-3 ${
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
      }`}
    >
      <input
        type="checkbox"
        className="mt-1"
        checked={Boolean(checked)}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="theme-heading block text-sm font-medium">{label}</span>
        {description ? <span className="theme-subtext mt-0.5 block text-xs">{description}</span> : null}
      </span>
    </label>
  );
}

const SYSTEM_PAYMENT_METHOD_CODES = new Set([
  "CASH",
  "MPESA",
  "M-PESA",
  "M_PESA",
  "EQUITY",
  "KCB",
  "BANK",
  "BANK_TRANSFER",
  "TRANSFER",
  "OTHER",
  "CHEQUE",
  "CHECK",
  "CARD",
  "CREDIT",
  "VOUCHER",
  "POINTS",
]);

function CustomRecordingPaymentMethods({ cashEnabled = true, onCashActiveChange }) {
  const { hasPermission } = useAuth();
  const canView =
    hasPermission(P.admin.settings.view) ||
    hasPermission(P.admin.payment_methods.view) ||
    hasPermission("admin.view");
  const canEdit = hasPermission(P.admin.payment_methods.edit);
  const canManage =
    hasPermission(P.admin.payment_methods.create) ||
    hasPermission(P.admin.payment_methods.edit);
  const [methods, setMethods] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [updatingId, setUpdatingId] = useState(null);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError("");
    try {
      const response = await apiRequest("/payment-methods", {
        searchParams: { per_page: 200 },
      });
      const rows = (response.data ?? []).filter((method) => {
        const code = String(method.method_code ?? "").trim().toUpperCase();
        if (code === "CASH") return true;
        return !SYSTEM_PAYMENT_METHOD_CODES.has(code);
      });
      rows.sort((a, b) => {
        const aCash = String(a.method_code ?? "").trim().toUpperCase() === "CASH" ? 0 : 1;
        const bCash = String(b.method_code ?? "").trim().toUpperCase() === "CASH" ? 0 : 1;
        if (aCash !== bCash) return aCash - bCash;
        return String(a.method_name ?? "").localeCompare(String(b.method_name ?? ""));
      });
      setMethods(rows);
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : "Could not load custom payment methods.",
      );
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    load();
  }, [load]);

  async function toggle(method, isActive) {
    if (!canEdit || updatingId === method.id) return;
    setUpdatingId(method.id);
    try {
      await apiRequest(`/payment-methods/${method.id}`, {
        method: "PATCH",
        body: { is_active: isActive },
      });
      invalidateReferenceResource("payment-methods");
      setMethods((list) =>
        list.map((item) =>
          item.id === method.id ? { ...item, is_active: isActive } : item,
        ),
      );
      if (String(method.method_code ?? "").trim().toUpperCase() === "CASH") {
        onCashActiveChange?.(isActive);
      }
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : `Could not update "${method.method_name}".`,
      );
    } finally {
      setUpdatingId(null);
    }
  }

  if (!canView) return null;

  return (
    <section className="space-y-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-muted)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="theme-heading text-sm font-medium">Custom payment methods</h3>
          <p className="theme-subtext mt-0.5 text-xs">
            Cash and active custom methods are available for payment recording. Turn Cash off when
            the organization does not take cash. Branch-specific methods only appear at their
            assigned branch.
          </p>
        </div>
        {canManage ? (
          <Link
            href="/admin/payment-methods"
            className="text-sm font-medium text-[var(--theme-primary)] hover:underline"
          >
            Create or manage methods
          </Link>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">{error}</p>
      ) : null}
      {loading ? (
        <p className="theme-subtext text-sm">Loading custom payment methods…</p>
      ) : methods.length === 0 ? (
        <p className="theme-subtext text-sm">No payment methods are available to enable.</p>
      ) : (
        <div className="space-y-2">
          {methods.map((method) => {
            const isCash = String(method.method_code ?? "").trim().toUpperCase() === "CASH";
            const enabled = isCash ? Boolean(method.is_active) && cashEnabled : Boolean(method.is_active);
            return (
            <label
              key={method.id}
              className="flex items-start justify-between gap-4 rounded-lg border border-[var(--theme-border)] bg-white px-4 py-3"
            >
              <span>
                <span className="theme-heading block text-sm font-medium">
                  {method.method_name}
                </span>
                <span className="theme-subtext mt-0.5 block text-xs">
                  {method.method_code} ·{" "}
                  {method.branch_id == null
                    ? "Whole organization"
                    : `Branch ${method.branch_id}`}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-sm">
                <span className="theme-subtext">
                  {enabled ? "Enabled" : "Disabled"}
                </span>
                <input
                  type="checkbox"
                  aria-label={`Enable ${method.method_name} for recording payments`}
                  checked={enabled}
                  disabled={!canEdit || updatingId === method.id}
                  onChange={(event) => toggle(method, event.target.checked)}
                />
              </span>
            </label>
            );
          })}
        </div>
      )}
    </section>
  );
}

function CheckoutPricingTab({
  salesForm,
  setSalesForm,
  hasCustomers,
  hasPosSales,
}) {
  return (
    <div className="space-y-3">
      {hasCustomers ? (
        <Toggle
          label="Add route markup prices"
          description="Applies route markup on backoffice create order (Sales → Create new order) by default. External POS cashiers only get route markup when enabled below."
          checked={salesForm.add_route_markup_prices}
          onChange={(v) =>
            setSalesForm((f) => ({
              ...f,
              add_route_markup_prices: v,
              backoffice_order_type_mode: v
                ? f.backoffice_order_type_mode === "normal"
                  ? "toggle"
                  : f.backoffice_order_type_mode
                : "normal",
              pos_order_type_mode: v ? f.pos_order_type_mode : "normal",
            }))
          }
        />
      ) : null}
      {salesForm.add_route_markup_prices ? (
        <fieldset className="space-y-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-muted)] px-4 py-3">
          <legend className="theme-heading px-1 text-sm font-medium">Backoffice create order</legend>
          <p className="theme-subtext text-xs">
            Sales → Create new order and distribution backoffice order entry. Route orders appear in the
            Distribution workspace when a route is selected.
          </p>
          <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-800">
            <input
              type="radio"
              name="backoffice_order_type_mode"
              className="mt-1"
              value="normal"
              checked={salesForm.backoffice_order_type_mode === "normal"}
              onChange={() => setSalesForm((f) => ({ ...f, backoffice_order_type_mode: "normal" }))}
            />
            <span>
              <span className="font-medium">Normal orders only</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Shop/counter pricing only — no route markup on backoffice orders.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-800">
            <input
              type="radio"
              name="backoffice_order_type_mode"
              className="mt-1"
              value="route"
              checked={salesForm.backoffice_order_type_mode === "route"}
              onChange={() => setSalesForm((f) => ({ ...f, backoffice_order_type_mode: "route" }))}
            />
            <span>
              <span className="font-medium">Route orders only</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Staff always select a route. Markup applies on every backoffice order.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-800">
            <input
              type="radio"
              name="backoffice_order_type_mode"
              className="mt-1"
              value="toggle"
              checked={salesForm.backoffice_order_type_mode === "toggle"}
              onChange={() => setSalesForm((f) => ({ ...f, backoffice_order_type_mode: "toggle" }))}
            />
            <span>
              <span className="font-medium">Allow normal or route order toggle</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Staff choose normal shop sale or route order with markup per transaction.
              </span>
            </span>
          </label>
        </fieldset>
      ) : null}
      {hasPosSales && salesForm.add_route_markup_prices ? (
        <fieldset className="space-y-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-muted)] px-4 py-3">
          <legend className="theme-heading px-1 text-sm font-medium">External POS cashier terminal</legend>
          <Toggle
            label="Also enable route markup on external POS"
            description="When off, the external POS workspace (/pos) sells at normal pricing only. Backoffice create order settings above still apply."
            checked={salesForm.pos_order_type_mode !== "normal"}
            onChange={(v) =>
              setSalesForm((f) => ({
                ...f,
                pos_order_type_mode: v
                  ? f.pos_order_type_mode === "normal"
                    ? "toggle"
                    : f.pos_order_type_mode
                  : "normal",
              }))
            }
          />
          {salesForm.pos_order_type_mode !== "normal" ? (
            <>
              <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-800">
                <input
                  type="radio"
                  name="pos_order_type_mode"
                  className="mt-1"
                  value="route"
                  checked={salesForm.pos_order_type_mode === "route"}
                  onChange={() => setSalesForm((f) => ({ ...f, pos_order_type_mode: "route" }))}
                />
                <span>
                  <span className="font-medium">Route orders only</span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    Cashiers always select a route on the external POS terminal.
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-800">
                <input
                  type="radio"
                  name="pos_order_type_mode"
                  className="mt-1"
                  value="toggle"
                  checked={salesForm.pos_order_type_mode === "toggle"}
                  onChange={() => setSalesForm((f) => ({ ...f, pos_order_type_mode: "toggle" }))}
                />
                <span>
                  <span className="font-medium">Allow normal or route order toggle</span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    Cashier chooses normal shop sale or route order with markup per sale.
                  </span>
                </span>
              </label>
            </>
          ) : null}
        </fieldset>
      ) : null}
      <Toggle
        label="Allow product discounts"
        description="Applies product discount rules on POS lines automatically. The discount field is read-only unless manual entry is enabled below."
        checked={salesForm.allow_discounts}
        onChange={(v) =>
          setSalesForm((f) => ({
            ...f,
            allow_discounts: v,
            allow_edit_line_discount: v ? f.allow_edit_line_discount : false,
            allow_pos_edit_line_discount: v ? f.allow_pos_edit_line_discount : false,
          }))
        }
      />
      <Toggle
        label="Enable discount for approvals"
        description="When enabled, staff without Apply discounts without approval can still create orders, but discounts go to managers for approve or reject. Discount giving permissions appear under Admin → Roles. Managers receive notifications, and Approvals shows a pending count."
        checked={Boolean(
          salesForm.discount_approval_enabled_mobile || salesForm.discount_approval_enabled_backoffice,
        )}
        onChange={(v) =>
          setSalesForm((f) =>
            applyDiscountApprovalFormUpdates(f, {
              mobile: v,
              backoffice: v,
            }),
          )
        }
      />
      {salesForm.discount_approval_enabled_mobile || salesForm.discount_approval_enabled_backoffice ? (
        <>
          <Toggle
            label="Discount approval — backoffice"
            description="When enabled, staff on Sales → Create order and external POS enter line discounts for manager review, and manual line discount on those surfaces is turned on. Does not control mobile. ERP Pending approval / Editable queues appear when either this or mobile approval is on."
            checked={salesForm.discount_approval_enabled_backoffice}
            onChange={(v) =>
              setSalesForm((f) =>
                applyDiscountApprovalFormUpdates(f, {
                  mobile: f.discount_approval_enabled_mobile,
                  backoffice: v,
                }),
              )
            }
          />
          <Toggle
            label="Discount approval — mobile"
            description="When enabled, the mobile app shows the line discount field and Pending approval / Needs changes on the dashboard. Turning this off hides those on mobile even if ERP manual line discount is on. Backoffice still shows discounts on receipts/invoices, the order edit popup, and ERP approval queues so admins can approve or revise those mobile orders."
            checked={salesForm.discount_approval_enabled_mobile}
            onChange={(v) =>
              setSalesForm((f) =>
                applyDiscountApprovalFormUpdates(f, {
                  mobile: v,
                  backoffice: f.discount_approval_enabled_backoffice,
                }),
              )
            }
          />
        </>
      ) : null}
      {salesForm.discount_approval_enabled_mobile || salesForm.discount_approval_enabled_backoffice ? (
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-muted)] px-4 py-3">
          <p className="theme-heading text-sm font-medium">Who can approve discounts?</p>
          <p className="theme-subtext mt-1 text-xs">
            Assign{" "}
            <span className="font-medium text-slate-700">
              Administration → Discount approvals → Approve
            </span>{" "}
            on the approver&apos;s role under Admin → Roles. Users with the legacy{" "}
            <span className="font-medium text-slate-700">Sales → Order actions → Approve</span>{" "}
            permission can also approve discount requests. Enabling either channel shows the Pending
            approval and Editable order queues in ERP. Mobile only shows those buttons when mobile
            approval is on.
          </p>
        </div>
      ) : null}
      <Toggle
        label="Allow manual line discount on create order"
        description="Sales → Create new order (ERP only). Lets staff type a discount when adding a line. Does not show on the mobile app — use Discount approval — mobile for that. When backoffice discount approval is enabled, this is turned on and managers must approve before it applies."
        checked={salesForm.allow_edit_line_discount}
        disabled={!salesForm.allow_discounts && !salesForm.discount_approval_enabled_backoffice}
        onChange={(v) => setSalesForm((f) => ({ ...f, allow_edit_line_discount: v }))}
      />
      {hasPosSales ? (
        <Toggle
          label="Allow manual line discount on external POS"
          description="External POS cashier terminal (/pos). Lets cashiers type a discount when adding a line. When backoffice discount approval is enabled, this is turned on and managers must approve before it applies."
          checked={salesForm.allow_pos_edit_line_discount}
          disabled={!salesForm.allow_discounts && !salesForm.discount_approval_enabled_backoffice}
          onChange={(v) => setSalesForm((f) => ({ ...f, allow_pos_edit_line_discount: v }))}
        />
      ) : null}
      <Toggle
        label="Enable full order discount"
        description="Shows a discount field on the cart total before checkout (external POS and Sales → Create order). Not available to staff when discount-for-approval is enabled."
        checked={salesForm.enable_order_discount}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_order_discount: v }))}
      />
      <Toggle
        label="Enable vouchers"
        description="Allows payment vouchers at POS and voucher management. Create payment vouchers under Sales → Vouchers."
        checked={salesForm.enable_vouchers}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_vouchers: v }))}
      />
      {hasCustomers ? (
        <Toggle
          label="Enable redeemable points"
          description="Registered customers with a loyalty card earn points on completed orders and can redeem by mobile at POS."
          checked={salesForm.enable_redeemable_points}
          onChange={(v) => setSalesForm((f) => ({ ...f, enable_redeemable_points: v }))}
        />
      ) : null}
      {hasCustomers && salesForm.enable_redeemable_points ? (
        <>
          <Field label="KES spent per point earned">
            <input
              type="number"
              min="0"
              step="any"
              className={`${inputClassName()} w-32`}
              value={salesForm.points_earn_per_kes}
              onChange={(e) => setSalesForm((f) => ({ ...f, points_earn_per_kes: e.target.value }))}
            />
            <p className="mt-1 text-xs text-slate-500">e.g. 1000 means a 5,000 KES order earns 5 points.</p>
          </Field>
          <Field label="KES value per point when redeeming">
            <input
              type="number"
              min="0"
              step="any"
              className={`${inputClassName()} w-32`}
              value={salesForm.point_cash_value}
              onChange={(e) => setSalesForm((f) => ({ ...f, point_cash_value: e.target.value }))}
            />
            <p className="mt-1 text-xs text-slate-500">How much each point is worth as payment at checkout.</p>
          </Field>
        </>
      ) : null}
      <Toggle
        label="Editable unit price on create order"
        description="Backoffice create order (Sales → Create new order). When off, unit price is fixed and Enter on quantity adds the line to the cart."
        checked={salesForm.allow_edit_unit_price}
        onChange={(v) =>
          setSalesForm((f) => ({
            ...f,
            allow_edit_unit_price: v,
            allow_pos_edit_unit_price: v ? f.allow_pos_edit_unit_price : false,
          }))
        }
      />
      {hasPosSales && salesForm.allow_edit_unit_price ? (
        <Toggle
          label="Also allow editable unit price on external POS"
          description="When off, external POS cashiers use catalogue prices only. Backoffice create order setting above still applies."
          checked={salesForm.allow_pos_edit_unit_price}
          onChange={(v) => setSalesForm((f) => ({ ...f, allow_pos_edit_unit_price: v }))}
        />
      ) : null}
      <Toggle
        label="Enable VAT / tax"
        description="When off, VAT is not calculated on new sales, purchases, or hospitality checks, and VAT is hidden on receipts, invoices, and product forms across web and mobile."
        checked={salesForm.enable_vat !== false}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_vat: v }))}
      />
      {salesForm.enable_vat !== false ? (
        <Field label="Default tax rate (%)">
          <input
            type="number"
            min="0"
            max="100"
            step="0.01"
            className={`${inputClassName()} w-32`}
            value={salesForm.default_tax_rate}
            onChange={(e) => setSalesForm((f) => ({ ...f, default_tax_rate: e.target.value }))}
          />
        </Field>
      ) : null}
    </div>
  );
}

function PaymentFieldsTab({
  salesForm,
  setSalesForm,
  terminology,
  hasPosSales,
  hasCustomers,
  mpesaPlatformEnabled,
  equityPlatformEnabled,
  creditCheckoutEnabled,
}) {
  return (
    <div className="space-y-3">
      <Toggle
        label={`${terminology.customerBalances} and credit reports`}
        description={`Show ${terminology.customerBalances}, unpaid/partially paid order queues, and debtor/receivables reports. Turning this off also disables new credit sales at checkout; existing orders remain available in All Orders.`}
        checked={salesForm.enable_shop_debtors}
        onChange={(v) =>
          setSalesForm((f) => ({
            ...f,
            enable_shop_debtors: v,
            ...(v ? {} : { enable_credit_payment: false }),
          }))
        }
      />
      <p className="text-xs text-slate-500">
        Controls which payment methods are available across the organization: Collect payment,
        expenses, supplier payments, External POS checkout, and related forms.
        {hasPosSales ? " External POS also uses these fields for amount entry." : ""}
      </p>
      <Toggle
        label="Cash amount field"
        description="Turn off when this organization does not take cash. Collect payment, expenses, supplier payments, and External POS then stop offering Cash."
        checked={salesForm.enable_cash_amount !== false}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_cash_amount: v }))}
      />
      <CustomRecordingPaymentMethods
        cashEnabled={salesForm.enable_cash_amount !== false}
        onCashActiveChange={(active) =>
          setSalesForm((f) => ({ ...f, enable_cash_amount: active }))
        }
      />
      {creditCheckoutEnabled ? (
        !hasCustomers ? (
          <p className="text-xs text-slate-500">
            Enable the Customers module to show a credit customer search field at checkout.
          </p>
        ) : (
          <Toggle
            label="Credit customer field at direct checkout"
            description={`External POS and Create order: the only credit path is this credit customer field (I). Selecting a customer always saves a fully unpaid credit sale — cash and other tenders are ignored. This is disabled when ${terminology.customerBalancesSentence} and credit reports is off.`}
            checked={salesForm.enable_shop_debtors && salesForm.enable_credit_payment}
            disabled={!salesForm.enable_shop_debtors}
            onChange={(v) =>
              setSalesForm((f) => ({
                ...f,
                enable_credit_payment: f.enable_shop_debtors && v,
              }))
            }
          />
        )
      ) : null}
      <Toggle
        label="Allow collecting small payments"
        description="Backoffice only (Sales → Orders → Collect payment / Make payment). Staff can record less than the full balance — e.g. KES 500 on a KES 5,000 debtor order — and leave the rest outstanding. Does not apply to External POS: there, credit is only via the credit customer field (I) and is always fully unpaid. Turn off to require settling the full balance in one go."
        checked={salesForm.allow_credit_pay_now}
        onChange={(v) => setSalesForm((f) => ({ ...f, allow_credit_pay_now: v }))}
      />
      <Toggle
        label="Payment date field"
        description={`Backoffice only (Sales → Orders → Collect payment / Make payment, and ${terminology.customerBalancesSentence}). Staff can set the payment date when recording against an unpaid balance. Direct checkout (External POS and Create order) always uses today's date.`}
        checked={salesForm.enable_payment_date}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_payment_date: v }))}
      />
      {mpesaPlatformEnabled ? (
        <>
          <Toggle
            label="M-Pesa amount field"
            checked={salesForm.enable_mpesa_amount}
            onChange={(v) => setSalesForm((f) => ({ ...f, enable_mpesa_amount: v }))}
          />
          <Toggle
            label="M-Pesa code field"
            description="Transaction code; required when an M-Pesa amount is entered."
            checked={salesForm.enable_mpesa_code}
            onChange={(v) => setSalesForm((f) => ({ ...f, enable_mpesa_code: v }))}
          />
        </>
      ) : null}
      <Toggle
        label="Bank type dropdown"
        description="Use a bank select list with amount and reference fields instead of separate bank amount inputs."
        checked={salesForm.enable_bank_select}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_bank_select: v }))}
      />
      {equityPlatformEnabled ? (
        <Toggle
          label={salesForm.enable_bank_select ? "Equity Bank (in dropdown)" : "Equity Bank amount"}
          description={
            salesForm.enable_bank_select
              ? "Include Equity Bank in the bank dropdown."
              : "Separate Equity amount field when recording payment."
          }
          checked={salesForm.enable_equity_bank}
          onChange={(v) => setSalesForm((f) => ({ ...f, enable_equity_bank: v }))}
        />
      ) : null}
      <Toggle
        label={salesForm.enable_bank_select ? "KCB (in dropdown)" : "KCB amount"}
        description={
          salesForm.enable_bank_select
            ? "Include KCB in the bank dropdown."
            : "Separate KCB amount field when recording payment."
        }
        checked={salesForm.enable_kcb_bank}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_kcb_bank: v }))}
      />
      <Toggle
        label={salesForm.enable_bank_select ? "Other bank (in dropdown)" : "Other bank amount"}
        description={
          salesForm.enable_bank_select
            ? "Include a configurable third bank in the dropdown."
            : "Separate other-bank amount field when recording payment."
        }
        checked={salesForm.enable_other_bank}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_other_bank: v }))}
      />
      {salesForm.enable_other_bank ? (
        <Field label="Other bank name">
          <input
            type="text"
            className={inputClassName()}
            value={salesForm.other_bank_name}
            onChange={(e) => setSalesForm((f) => ({ ...f, other_bank_name: e.target.value }))}
            placeholder="e.g. Co-operative Bank"
          />
        </Field>
      ) : null}
      <Toggle
        label="Bank amount field"
        description="Bank type, amount, and reference number (dropdown mode only)."
        checked={salesForm.enable_bank_amount}
        disabled={!salesForm.enable_bank_select}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_bank_amount: v }))}
      />
      <Toggle
        label="Cheque amount field"
        checked={salesForm.enable_cheque}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_cheque: v }))}
      />
      <Toggle
        label="Cheque number field"
        description="Required when a cheque amount is entered."
        checked={salesForm.enable_cheque_number}
        disabled={!salesForm.enable_cheque}
        onChange={(v) => setSalesForm((f) => ({ ...f, enable_cheque_number: v }))}
      />
    </div>
  );
}

function TillsCheckoutSettingsTab({
  salesForm,
  setSalesForm,
  hasPosSales,
  posCheckoutEnabled,
}) {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h3 className="theme-heading text-sm font-medium">Cash tills</h3>
        <Toggle
          label="Require till float on backoffice create order"
          description="When on, staff using Sales → Create order must open a till session and declare operating float before checkout. When off (default), backoffice checkout still works without a till — but if the cashier already has an open POS session, that sale is counted on the same X / Z / End of Day report until the session is closed."
          checked={salesForm.require_backoffice_till_float}
          onChange={(v) => setSalesForm((f) => ({ ...f, require_backoffice_till_float: v }))}
        />
        {hasPosSales ? (
          <Toggle
            label="Hide expected cash at till close"
            description="When a till session is closed, staff enter the cash they counted without seeing the system's expected drawer balance. After close, variance appears on the Z report."
            checked={salesForm.blind_till_close}
            onChange={(v) => setSalesForm((f) => ({ ...f, blind_till_close: v }))}
          />
        ) : null}
      </div>

      {hasPosSales ? (
        <div className="space-y-3">
          <h3 className="theme-heading text-sm font-medium">External POS terminal</h3>
          {!posCheckoutEnabled ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
              External POS is configured for <strong>save order</strong> (no checkout on create).
              Checkout payment options below apply when checkout-on-create is enabled by the platform.
            </p>
          ) : null}
          <Toggle
            label="Enable barcode scanner"
            description="Scan SKU/barcode to add qty 1 directly to the cart on POS."
            checked={salesForm.enable_barcode_scanner}
            onChange={(v) => setSalesForm((f) => ({ ...f, enable_barcode_scanner: v }))}
          />
          <Toggle
            label="Open next order after receipt prints"
            description="After F10 Complete, skip “Press Ok to Continue”. When the receipt has printed, External POS starts the next order automatically. If printing fails, the cashier still confirms with Ok. Off by default."
            checked={salesForm.enable_pos_auto_continue_after_print}
            onChange={(v) =>
              setSalesForm((f) => ({ ...f, enable_pos_auto_continue_after_print: v }))
            }
          />
        </div>
      ) : null}

      <div className="space-y-3">
        <h3 className="theme-heading text-sm font-medium">Customer details</h3>
        <Toggle
          label="Request customer name on save / checkout"
          description="When enabled, prompt for a walk-in name or an existing customer on Backoffice order checkout, External POS save / hold / checkout, and CentrixAsMobile sales. Backoffice Create order always requests a name on save."
          checked={salesForm.enable_checkout_customer_name}
          onChange={(v) =>
            setSalesForm((f) => ({
              ...f,
              enable_checkout_customer_name: v,
              ...(!v ? { enable_checkout_customer_phone: false } : {}),
            }))
          }
        />
        <Toggle
          label="Request customer phone number"
          description="When enabled, also request and validate a phone number wherever the customer name is requested."
          checked={salesForm.enable_checkout_customer_phone}
          disabled={!salesForm.enable_checkout_customer_name}
          onChange={(v) =>
            setSalesForm((f) => ({
              ...f,
              enable_checkout_customer_phone:
                Boolean(f.enable_checkout_customer_name) && v,
            }))
          }
        />
      </div>
    </div>
  );
}

export function SalesSettingsPanel({
  capabilities,
  saving,
  setSaving,
  setError,
  setMessage,
  onAfterSave,
  platformManaged = false,
}) {
  const terminology = businessTerminology(capabilities);
  const { settingsPath } = useSettingsApi();
  const afterSave = useSettingsAfterSave(onAfterSave);
  const [salesForm, setSalesForm] = useState(EMPTY_SALES_ORGANIZATION_FORM);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("checkout");

  const modules = capabilities?.modules ?? {};
  const hasPosSales = Boolean(modules["sales.pos"]);
  const hasCustomers = Boolean(modules.customers_suppliers);
  const mpesaPlatformEnabled = isPlatformMpesaStkEnabled(capabilities);
  const equityPlatformEnabled = isPlatformEquityBankEnabled(capabilities);
  const posCheckoutEnabled = isPlatformPosCheckoutOnCreateEnabled(capabilities);
  const backofficeCheckoutEnabled = isPlatformCheckoutOnCreateEnabled(capabilities);

  const visibleTabs = useMemo(
    () => SALES_SETTINGS_TABS.filter((tab) => !tab.requiresPosSales || hasPosSales),
    [hasPosSales],
  );

  const onSectionChange = useSettingsSectionUrl(activeTab, setActiveTab, visibleTabs);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const salesRes = await apiRequest(settingsPath("sales"));
      setSalesForm(
        sanitizeSalesOrganizationFormForModules(salesOrganizationFormFromApi(salesRes), capabilities),
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: mount / path only
  }, [setError, settingsPath]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest(settingsPath("sales"), {
        method: "PATCH",
        body: salesOrganizationPayloadFromForm(salesForm, capabilities),
      });
      await afterSave?.();
      setMessage("Sales settings saved.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave}>
      <section className="theme-panel rounded-xl border p-6 shadow-sm">
        <h2 className="text-lg font-medium text-slate-900">Sales settings</h2>
        <p className="mt-1 text-sm text-slate-500">
          Day-to-day pricing, payment recording, till close, barcode scanner, and order customer prompts.
          Customer SMS/email alerts are under Messaging → Customer alerts. Color themes stay under
          Administration → Centrix ERP Themes.
        </p>

        {loading ? (
          <p className="mt-4 text-sm text-slate-500">Loading…</p>
        ) : (
          <div className="mt-5 space-y-5">
            <PlatformConfiguredSalesSummary capabilities={capabilities} />
            {platformManaged ? (
              <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h3 className="text-sm font-semibold text-slate-900">Orders list defaults</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Platform-only: initial date range and sort when staff open Sales → Orders and workflow
                  queues, plus the separate default window for {terminology.customerBalances} (Unpaid / Partial / Paid).
                </p>
                <div className="mt-4">
                  <OrdersListDefaultsFields
                    value={salesForm}
                    onChange={setSalesForm}
                    idPrefix="settings-orders-list"
                    workflow={getSalesOrderQueueWorkflow(capabilities, "backend")}
                    includeMobile={isOrgMobileSalesEnabled(capabilities)}
                    includeWhatsapp={isPlatformWhatsappEnabled(capabilities)}
                    businessCategory={capabilities?.business_category}
                  />
                </div>
              </section>
            ) : null}
            <SalesSettingsTabBar tabs={visibleTabs} activeTab={activeTab} onTabChange={onSectionChange} />

            {activeTab === "checkout" ? (
              <CheckoutPricingTab
                salesForm={salesForm}
                setSalesForm={setSalesForm}
                hasCustomers={hasCustomers}
                hasPosSales={hasPosSales}
              />
            ) : null}

            {activeTab === "formulas" ? (
              <MarkupPricingFormulasPanel salesForm={salesForm} setSalesForm={setSalesForm} />
            ) : null}

            {activeTab === "payment" ? (
              <PaymentFieldsTab
                salesForm={salesForm}
                setSalesForm={setSalesForm}
                terminology={terminology}
                hasPosSales={hasPosSales}
                hasCustomers={hasCustomers}
                mpesaPlatformEnabled={mpesaPlatformEnabled}
                equityPlatformEnabled={equityPlatformEnabled}
                creditCheckoutEnabled={posCheckoutEnabled || backofficeCheckoutEnabled}
              />
            ) : null}

            {activeTab === "pos" ? (
              <TillsCheckoutSettingsTab
                salesForm={salesForm}
                setSalesForm={setSalesForm}
                hasPosSales={hasPosSales}
                posCheckoutEnabled={posCheckoutEnabled}
              />
            ) : null}
          </div>
        )}

        <div className="mt-6">
          <PrimaryButton type="submit" disabled={loading || saving} showIcon={false}>
            {saving ? "Saving…" : "Save"}
          </PrimaryButton>
        </div>
      </section>
    </form>
  );
}
