"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { CatalogPageShell } from "@/components/catalog/catalog-shared";
import { formatBillingDate, formatBillingMoney, planModuleLabels } from "@/lib/platform-billing";
import { licenseAccessMode, normalizeAvailableBillingCycles, rememberLicenceReturn, subscriptionRenewalOpen } from "@/lib/organization-license";
import { annualizedMonthlyOffer } from "@/components/platform/upgrade-plan-cards";

function money(amount, currency = "KES") {
  if (amount == null || amount === "") return "Price not published";
  return formatBillingMoney(amount, currency);
}

export default function OrganizationBillingPage() {
  const { organizationLicense, isOrgAdmin } = useAuth();
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiRequest("/erp/organization/billing");
      setPayload(res.data ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load billing.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const license = payload?.license ?? organizationLicense;
  const mode = licenseAccessMode(license);
  const availableBillingCycles = normalizeAvailableBillingCycles({
    billing_cycle_preference:
      payload?.billing_cycle_preference ?? license?.billing_cycle_preference,
    available_billing_cycles:
      payload?.available_billing_cycles ?? license?.available_billing_cycles,
  });
  const canBillMonthly = availableBillingCycles.includes("monthly");
  const canBillYearly = availableBillingCycles.includes("yearly");
  const plans = Array.isArray(payload?.plans) ? payload.plans : [];
  const monthlyPlans = canBillMonthly ? plans.filter((plan) => Number(plan.monthly_price) > 0) : [];
  const annualPlans = canBillYearly ? plans.filter((plan) => Number(plan.yearly_price) > 0) : [];
  const yearlyLocked = canBillYearly && !canBillMonthly;
  const durationDiscount = payload?.duration_discount ?? license?.duration_discount ?? { percent: 0, min_months: 3 };
  const annualOptions = [
    ...annualPlans.map((plan) => ({ plan, price: Number(plan.yearly_price) })),
    ...(yearlyLocked
      ? plans
        .filter((plan) => !["annual", "yearly"].includes(plan.interval) && Number(plan.monthly_price) > 0)
        .map((plan) => ({
          plan,
          price: annualizedMonthlyOffer(plan, durationDiscount).amount,
        }))
      : []),
  ];
  const subscription = payload?.subscription;
  const usage = payload?.usage ?? { users: 0, branches: 0 };
  const invoices = Array.isArray(payload?.invoices) ? payload.invoices : [];
  const payments = Array.isArray(payload?.payments) ? payload.payments : [];
  const tokenBalance = Number(license?.token_balance ?? 0);
  const seatLimit = Number(subscription?.seat_limit) > 0 ? Number(subscription.seat_limit) : null;
  const activeModel =
    subscription?.interval === "yearly" ? "annual" : mode === "full" || mode === "trial" ? "monthly" : null;
  const features = subscription?.plan_name
    ? (subscription.plan?.features ?? plans.find((plan) => plan.name === subscription.plan_name)?.features ?? [])
    : [];
  const modules = planModuleLabels(subscription?.modules ?? license?.modules ?? []);
  const managedPlan = subscription?.plan && subscription.plan.self_serve === false;

  return (
    <CatalogPageShell
      title="Billing & subscription"
      subtitle={managedPlan
        ? "View the plan and renewal details configured for your organization."
        : "Choose how this organisation pays for Centrix. Prices come from the plans a platform administrator has published."}
    >
      {loading ? <p className="text-sm text-slate-500">Loading billing…</p> : null}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      {!loading && !error ? (
        managedPlan ? (
          <ManagedPlanSummary
            subscription={subscription}
            license={license}
            features={features}
            modules={modules}
            renewOpen={Boolean(isOrgAdmin?.()) && subscriptionRenewalOpen(license)}
          />
        ) : (
        <div className="space-y-6">
          <section className={`grid gap-4 ${canBillMonthly && canBillYearly ? "lg:grid-cols-2" : ""}`}>
            {canBillMonthly ? (
              <ModelCard
                title="Monthly"
                billing="monthly"
                active={activeModel === "monthly"}
                price={monthlyPlans[0] ? money(monthlyPlans[0].monthly_price, monthlyPlans[0].currency) : "No monthly plan"}
                period={monthlyPlans.length > 1 ? `${monthlyPlans.length} published plans` : "per month"}
                summary={monthlyPlans[0]?.description || "A monthly plan keeps Centrix open for the features published on that plan."}
                points={planPoints(monthlyPlans)}
                action="Choose a monthly plan"
              />
            ) : null}
            {canBillYearly ? (
              <ModelCard
                title="Annual"
                billing="yearly"
                active={activeModel === "annual"}
                price={annualOptions[0] ? money(annualOptions[0].price, annualOptions[0].plan.currency) : "No yearly price"}
                period="per year"
                summary={yearlyLocked
                  ? "Monthly packages are charged upfront for 12 months. A platform administrator sets the renewal amount."
                  : "A yearly price is taken from a published plan."}
                points={annualOptions.length > 0
                  ? annualOptions.slice(0, 4).map(({ plan, price: annualPrice }) => `${plan.name} · ${money(annualPrice, plan.currency)}`)
                  : ["A platform administrator publishes this price on Self-serve plans."]}
                action="Choose a yearly plan"
              />
            ) : null}
          </section>

          <section className="theme-panel rounded-xl border shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Your subscription</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {subscription?.plan_name || (mode === "token" ? "Token balance" : "No active plan")}
                </p>
              </div>
              <StatusPill
                mode={mode}
                status={subscription?.status || license?.status}
                freeLabel={license?.current_package || license?.free_plan?.name || "Package 1"}
              />
            </div>
            <div className="grid gap-4 px-5 py-4 md:grid-cols-3">
              <Fact
                label={subscription?.next_payment_amount != null ? "Next payment due" : "Subscription ends"}
                value={formatBillingDate(subscription?.next_payment_expected_at || subscription?.current_period_end || license?.expires_at)}
              />
              <Fact
                label="Amount"
                value={
                  subscription?.next_payment_amount != null
                    ? money(subscription.next_payment_amount, subscription.currency)
                    : subscription?.amount != null
                      ? money(subscription.amount, subscription.currency)
                      : "—"
                }
              />
              <Fact label="Tokens remaining" value={String(tokenBalance)} />
            </div>
            <div className="grid gap-4 border-t border-slate-100 px-5 py-4 md:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Included</h3>
                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                  {features.length > 0
                    ? features.map((line) => <li key={line}>{line}</li>)
                    : modules.length > 0
                      ? modules.map((line) => <li key={line}>{line}</li>)
                      : <li>Features appear here after a plan with written details is applied.</li>}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Usage</h3>
                <UsageRow label="Users" used={usage.users} limit={seatLimit} />
                <UsageRow label="Branches" used={usage.branches} />
              </div>
            </div>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <RecordTable
              title="Invoices"
              empty="No Centrix invoices for this organisation yet."
              rows={invoices.map((row) => ({
                id: row.id,
                primary: row.number || `Invoice ${row.id}`,
                secondary: formatBillingDate(row.date),
                amount: money(row.total, row.currency),
                status: row.status,
              }))}
            />
            <RecordTable
              title="Payments"
              empty="No Paybill payments have been applied to this organisation yet."
              rows={payments.map((row) => ({
                id: row.id,
                primary: row.reference || row.product || "Payment",
                secondary: [
                  formatBillingDate(row.at),
                  row.coverage_period_start && row.coverage_period_end
                    ? `Covers ${formatBillingDate(row.coverage_period_start)} – ${formatBillingDate(row.coverage_period_end)}`
                    : null,
                ].filter(Boolean).join(" · "),
                amount: money(row.amount),
                status: row.status,
              }))}
            />
          </section>
        </div>
        )
      ) : null}
    </CatalogPageShell>
  );
}

function ManagedPlanSummary({ subscription, license, features, modules, renewOpen }) {
  const plan = subscription.plan;
  const endDate = subscription.current_period_end || license?.expires_at;
  const interval = subscription.billing_cycle || (plan.interval === "yearly" || plan.interval === "annual" ? "yearly" : "monthly");
  const cycle = interval === "yearly" ? "year" : "month";
  const price = subscription.next_payment_amount ?? subscription.renewal_price ?? subscription.amount;
  const paymentInterval = Number(subscription.next_payment_interval_months || 0);
  const paymentCadence = paymentInterval > 1 && paymentInterval < 12
    ? `every ${paymentInterval} month${paymentInterval === 1 ? "" : "s"}`
    : `per ${cycle}`;
  const status = subscription.status || license?.status;
  const daysRemaining = license?.days_remaining;

  return (
    <section className="theme-panel max-w-3xl rounded-xl border p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current organization plan</p>
          <h2 className="mt-1 text-xl font-semibold text-slate-900">{plan.name}</h2>
          {plan.description ? <p className="mt-2 max-w-2xl text-sm text-slate-600">{plan.description}</p> : null}
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium capitalize text-emerald-800">
          {String(status || "active").replaceAll("_", " ")}
        </span>
      </div>

      <dl className="mt-6 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
        <PlanDetail label="Next payment" value={`${money(price, subscription.currency || plan.currency)} ${paymentCadence}`} />
        <PlanDetail label="Next payment due" value={formatBillingDate(subscription.next_payment_expected_at || endDate)} />
        <PlanDetail label="Billing cycle" value={interval === "yearly" ? "Yearly" : "Monthly"} />
        {subscription.seat_count != null ? (
          <PlanDetail label="Licensed seats" value={String(subscription.seat_count)} />
        ) : null}
        {plan.seat_limit != null ? <PlanDetail label="Seat limit" value={String(plan.seat_limit)} /> : null}
      </dl>

      {features.length || modules.length ? (
        <div className="mt-5 border-t border-slate-100 pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Included in this plan</h3>
          <ul className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
            {(features.length ? features : modules).map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      ) : null}

      {renewOpen ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
          <div>
            <p className="font-semibold text-amber-950">Renew Your License Now</p>
            <p className="mt-1 text-sm text-amber-900">
              {daysRemaining < 0
                ? "Your subscription has expired. Renew to continue on this plan."
                : `Your subscription expires in ${daysRemaining} day${daysRemaining === 1 ? "" : "s"}. Renew to keep this plan active.`}
            </p>
          </div>
          <Link
            href="/subscribe?renew=1"
            onClick={() => rememberLicenceReturn("/billing")}
            className="theme-primary-btn inline-flex items-center rounded-lg px-4 py-2 text-sm font-semibold"
          >
            Renew Your License Now
          </Link>
        </div>
      ) : null}
    </section>
  );
}

function PlanDetail({ label, value }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-slate-900">{value || "—"}</dd>
    </div>
  );
}

function planPoints(plans, priceKey = "monthly_price") {
  if (plans.length === 0) return ["A platform administrator publishes this price on Self-serve plans."];
  return plans.slice(0, 4).map((plan) => `${plan.name} · ${money(plan[priceKey], plan.currency)}`);
}

function ModelCard({ title, billing, price, period, summary, points, action, active }) {
  return (
    <article className={`theme-panel flex flex-col rounded-xl border p-5 shadow-sm ${active ? "ring-2 ring-[#185FA5]" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {active ? <span className="text-xs font-medium text-[#185FA5]">Current</span> : null}
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">{price}</p>
      <p className="text-xs text-slate-500">{period}</p>
      <p className="mt-3 text-sm text-slate-600">{summary}</p>
      <ul className="mt-3 flex-1 space-y-1 text-sm text-slate-700">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <Link href={`/subscribe?billing=${billing}`} onClick={() => rememberLicenceReturn("/billing")} className="theme-primary-btn mt-4 inline-flex w-fit items-center rounded-lg px-4 py-2 text-sm font-medium">
        {action}
      </Link>
    </article>
  );
}

function StatusPill({ mode, status, freeLabel = "Package 1" }) {
  const label = mode === "token" ? "Tokens" : mode === "trial" ? "Trial" : mode === "full" ? "Active" : mode === "expired" || mode === "free" ? freeLabel : "Not subscribed";
  return (
    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
      {label}{status ? ` · ${status}` : ""}
    </span>
  );
}

function Fact({ label, value }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-sm font-medium text-slate-900">{value}</p>
    </div>
  );
}

function UsageRow({ label, used, limit = null }) {
  const width = limit ? Math.min(100, Math.round((Number(used) / limit) * 100)) : null;
  return (
    <div className="mt-2">
      <div className="flex justify-between text-sm text-slate-700">
        <span>{label}</span>
        <span>{limit ? `${used} / ${limit}` : used}</span>
      </div>
      {width != null ? (
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-[#185FA5]" style={{ width: `${width}%` }} />
        </div>
      ) : null}
    </div>
  );
}

function RecordTable({ title, empty, rows }) {
  return (
    <div className="theme-panel rounded-xl border shadow-sm">
      <h2 className="border-b border-slate-100 px-5 py-3 text-sm font-semibold text-slate-900">{title}</h2>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <div>
                <p className="font-medium text-slate-900">{row.primary}</p>
                <p className="text-xs text-slate-500">{row.secondary}{row.status ? ` · ${row.status}` : ""}</p>
              </div>
              <p className="font-medium text-slate-900">{row.amount}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
