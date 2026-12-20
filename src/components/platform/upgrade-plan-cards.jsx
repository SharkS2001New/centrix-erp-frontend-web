"use client";

import { useEffect, useState } from "react";
import {
  formatBillingMoney,
  licensableWorkspacesForIndustry,
  STANDALONE_APP_IDS,
  workspaceApplicationLabel,
} from "@/lib/platform-billing";

export function quoteMonths(unit, months, minMonths, percent) {
  const count = Math.min(36, Math.max(1, Number(months) || 1));
  const gross = Math.round(unit * count * 100) / 100;
  const applied = count > minMonths && percent > 0 ? Math.min(100, percent) : 0;
  const discount = Math.round((gross * applied) / 100 * 100) / 100;
  return {
    months: count,
    gross,
    discount,
    percent: applied,
    amount: Math.round((gross - discount) * 100) / 100,
  };
}

/** Monthly / Yearly price switch. Not a tab — same packages, yearly prices when on. */
export function YearlyBillingSwitch({ yearly = false, onChange, className = "" }) {
  return (
    <div className={`mx-auto mt-7 flex items-center justify-center gap-3 ${className}`}>
      <span className={`text-sm font-medium ${yearly ? "text-[var(--theme-text-subtle)]" : "text-[var(--theme-text)]"}`}>
        Monthly
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={yearly}
        aria-label="Pay yearly"
        onClick={() => onChange?.(!yearly)}
        className={`relative h-8 w-14 shrink-0 rounded-full transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-primary)] ${
          yearly ? "bg-[var(--theme-primary)]" : "bg-[var(--theme-surface-subtle)] shadow-[inset_0_0_0_1px_var(--theme-border)]"
        }`}
      >
        <span
          className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition ${
            yearly ? "left-7" : "left-1"
          }`}
        />
      </button>
      <span className={`text-sm font-medium ${yearly ? "text-[var(--theme-text)]" : "text-[var(--theme-text-subtle)]"}`}>
        Yearly
      </span>
    </div>
  );
}

/** @deprecated Prefer YearlyBillingSwitch. Kept for older screens that still pass tab options. */
export function BillingIntervalTabs({ value, onChange }) {
  const yearly = value === "yearly";
  return (
    <YearlyBillingSwitch
      yearly={yearly}
      onChange={(on) => onChange(on ? "yearly" : "monthly")}
    />
  );
}

export function featureTitle(feature) {
  const text = String(feature ?? "").trim();
  const cut = text.indexOf(":");
  if (cut > 1 && cut < 48) return text.slice(0, cut).trim();
  return text;
}

export function prepaidOffer(plan, discount) {
  const unit = Number(plan.monthly_price) || 0;
  const minMonths = Number(plan.discount_min_months ?? discount.min_months ?? discount.minMonths ?? 3);
  const percent = Number(plan.discount_percent ?? discount.percent ?? 0);
  const quote = quoteMonths(unit, 12, minMonths, percent);
  return {
    plan,
    billing: "monthly",
    months: 12,
    amount: quote.amount,
    gross: quote.gross,
    discount: quote.discount,
    percent: quote.percent,
    kind: "prepaid",
    currency: plan.currency || "KES",
  };
}

export function annualizedMonthlyOffer(plan, discount) {
  return {
    ...prepaidOffer(plan, discount),
    billing: "yearly",
    kind: "year_locked",
  };
}

export function onceOffer(plan) {
  return {
    plan,
    billing: "yearly",
    months: 12,
    amount: Number(plan.yearly_price) || 0,
    gross: Number(plan.yearly_price) || 0,
    discount: 0,
    percent: 0,
    kind: "once",
    currency: plan.currency || "KES",
  };
}

export function installmentOffer(plan) {
  const months = Math.max(1, Number(plan.installment_interval_months) || 1);
  const amount = Number(plan.installment_amount) || 0;
  return {
    plan,
    billing: "installment",
    months,
    amount,
    gross: amount * (12 / months),
    discount: 0,
    percent: 0,
    kind: "installment",
    currency: plan.currency || "KES",
  };
}

export function monthOffer(plan) {
  return {
    plan,
    billing: "monthly",
    months: 1,
    amount: Number(plan.monthly_price) || 0,
    gross: Number(plan.monthly_price) || 0,
    discount: 0,
    percent: 0,
    kind: "month",
    currency: plan.currency || "KES",
  };
}

function CurrentBadge() {
  return (
    <span className="rounded-full bg-[var(--theme-primary)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-primary-fg)]">
      Current
    </span>
  );
}

function planCtaLabel(plan, fallbackAction = "buy_now") {
  const custom = String(plan?.cta_label ?? "").trim();
  if (custom) return custom;
  const action = plan?.cta_action || fallbackAction;
  return {
    buy_now: "Pay Now",
    start_now: "Subscribe Now",
    view_details: "View details",
    contact_sales: "Contact sales",
  }[action] || "Subscribe Now";
}

export function PlanGroup({ title, hint, offers, currentName, currentPlanId = null, onPay, preview = false, canPay = true, allowCurrentPlanPurchase = false, onMove, moving = false, manage = null, leading = null, trailing = null }) {
  const trail = Array.isArray(trailing) ? trailing.filter(Boolean) : (trailing ? [trailing] : []);
  const count = (leading ? 1 : 0) + offers.length + trail.length;
  const width = count <= 1
    ? "mx-auto max-w-sm"
    : count === 2
      ? "mx-auto max-w-4xl md:grid-cols-2"
      : count === 3
        ? "md:grid-cols-2 xl:grid-cols-3"
        : "sm:grid-cols-2 xl:grid-cols-4";
  return (
    <section>
      {title ? <h2 className="theme-heading text-sm font-semibold">{title}</h2> : null}
      {hint ? <p className="theme-subtext mt-1 text-sm">{hint}</p> : null}
      <div className={`grid items-stretch gap-4 ${title ? "mt-4" : ""} ${width}`}>
        {leading ? <div className="flex h-full flex-col">{leading}</div> : null}
        {offers.map((offer, index) => {
          const current = Boolean(
            (currentPlanId && Number(offer.plan.id) === Number(currentPlanId))
            || (currentName && offer.plan.name === currentName),
          );
          return (
            <div key={`${offer.kind}-${offer.plan.id}`} className="flex h-full flex-col">
              <PlanCard
                offer={offer}
                current={current}
                recommended={Boolean(offer.plan.is_recommended) && !current}
                onPay={onPay}
                preview={preview}
                canPay={canPay}
                allowCurrentPlanPurchase={allowCurrentPlanPurchase}
                manage={manage}
              />
              {onMove ? (
                <div className="mt-2 flex justify-between gap-2 text-xs font-medium">
                  <button
                    type="button"
                    className="text-[#185FA5] disabled:text-slate-300"
                    disabled={moving || index === 0}
                    onClick={() => onMove(offers, index, -1)}
                  >
                    Move left
                  </button>
                  <button
                    type="button"
                    className="text-[#185FA5] disabled:text-slate-300"
                    disabled={moving || index === offers.length - 1}
                    onClick={() => onMove(offers, index, 1)}
                  >
                    Move right
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
        {trail.map((node, index) => (
          <div key={`trail-${index}`} className="flex h-full flex-col">{node}</div>
        ))}
      </div>
    </section>
  );
}

export function ManagedFreePlanCard({
  modules = [],
  access = { workspace_keys: [], feature_keys: {} },
  name = "Package 1",
  onNameChange,
  industries = [],
  industry = "",
  onIndustry,
  busy = false,
  onChange,
  onSave,
  allowUnpaidLogin = true,
  unpaidLoginBusy = false,
  onUnpaidLoginChange,
}) {
  const included = modules
    .filter((entry) => (access.workspace_keys ?? []).includes(entry.id))
    .map(workspaceApplicationLabel);
  const points = included.length > 0 ? included : ["Dashboard"];
  const fieldClass = "w-full rounded-lg border border-transparent bg-transparent px-2 py-1 outline-none hover:border-[var(--theme-border)] focus:border-[var(--theme-primary)] focus:bg-[var(--theme-surface)]";
  return (
    <article className="flex h-full flex-1 flex-col rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-6 shadow-sm">
      <p className="theme-subtext text-sm">Free</p>
      <input
        className={`${fieldClass} theme-heading mt-2 text-2xl font-semibold tracking-tight`}
        value={name}
        aria-label="Free plan name"
        placeholder="Package 1"
        onChange={(event) => onNameChange?.(event.target.value)}
      />
      <p className="theme-subtext mt-2 min-h-[3.75rem] text-sm leading-5">
        Open Centrix without paying. Choose the modules and features this free plan includes.
      </p>
      <p className="theme-heading mt-5 text-4xl font-semibold tracking-tight">{formatBillingMoney(0, "KES")}</p>
      <p className="theme-subtext mt-1 text-sm">No charge.</p>
      <button type="button" disabled className="theme-secondary-btn mt-5 w-full rounded-full px-4 py-2.5 text-sm font-semibold disabled:cursor-default disabled:opacity-70">
        Free
      </button>
      <div className="mt-4 rounded-xl border border-[var(--theme-border)] px-3 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--theme-text)]">Sign in without payment</p>
            <p className="theme-subtext mt-1 text-xs leading-5">
              {allowUnpaidLogin
                ? "Organisations with no trial and no paid plan can sign in and only see the modules checked below. A trial still opens the package they are trying."
                : "Organisations with no trial and no paid plan cannot sign in until they pay. A trial still opens the package they are trying."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={allowUnpaidLogin}
            disabled={unpaidLoginBusy || !onUnpaidLoginChange}
            onClick={() => onUnpaidLoginChange?.(!allowUnpaidLogin)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-60 ${
              allowUnpaidLogin ? "theme-primary-btn" : "theme-secondary-btn"
            }`}
          >
            {allowUnpaidLogin ? "On" : "Off"}
          </button>
        </div>
      </div>
      {industries.length > 1 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {industries.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`rounded-full px-3 py-1 text-xs font-medium ${industry === item.id ? "bg-[var(--theme-primary)] text-[var(--theme-primary-fg)]" : "bg-[var(--theme-surface-subtle)] text-[var(--theme-text)]"}`}
              onClick={() => onIndustry?.(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
      <PlanApplicationSelector
        modules={modules}
        workspaceKeys={access.workspace_keys ?? []}
        featureKeys={access.feature_keys ?? {}}
        onChange={onChange}
        summary="Modules and features this free plan opens"
        hint={`The organisation sees only the checked modules on ${name || "Package 1"}. Open a module to leave features out.`}
      />
      <p className="theme-heading mt-6 text-sm font-medium">What&apos;s included</p>
      <ul className="mt-3 space-y-2.5 text-sm leading-5">
        {points.map((point) => (
          <li key={point} className="flex gap-2.5">
            <span className="theme-subtext">✓</span>
            <span>{point}</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled={busy || !onSave}
        onClick={onSave}
        className="theme-secondary-btn mt-5 w-full rounded-full px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
      >
        {busy ? "Saving…" : "Save card"}
      </button>
    </article>
  );
}

export function FreePlanCard({ pages = [], name = "Package 1", current = false, preview = false }) {
  const points = (pages.length ? pages : ["Dashboard"]).map((page) => String(page)).filter(Boolean);
  const title = String(name || "Package 1").trim() || "Package 1";
  return (
    <article className={`flex h-full flex-1 flex-col rounded-2xl border p-6 shadow-sm ${
      current
        ? "border-[var(--theme-primary)] bg-[color-mix(in_srgb,var(--theme-primary)_7%,var(--theme-surface))]"
        : "border-[var(--theme-border)] bg-[var(--theme-surface)]"
    }`}>
      <div className="flex items-center justify-between gap-3">
        <p className="theme-subtext text-sm">Free</p>
        {current ? <CurrentBadge /> : <span />}
      </div>
      <h2 className="theme-heading mt-2 text-2xl font-semibold tracking-tight">{title}</h2>
      <p className="theme-subtext mt-2 min-h-[3.75rem] text-sm leading-5">
        Open Centrix without paying. The platform administrator chooses which screens this includes.
      </p>
      <p className="theme-heading mt-5 text-4xl font-semibold tracking-tight">
        {formatBillingMoney(0, "KES")}
      </p>
      <p className="theme-subtext mt-1 text-sm">No charge.</p>
      <button
        type="button"
        disabled
        className={`theme-secondary-btn mt-5 w-full rounded-full px-4 py-2.5 text-sm font-semibold disabled:cursor-default disabled:opacity-70 ${
          preview ? "pointer-events-none" : ""
        }`}
      >
        {current ? "Your current plan" : "Free"}
      </button>
      <p className="theme-heading mt-6 text-sm font-medium">What&apos;s included</p>
      <ul className="mt-3 space-y-2.5 text-sm leading-5">
        {points.map((point) => (
          <li key={point} className="flex gap-2.5">
            <span className="theme-subtext">✓</span>
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

export function OneTimeQuoteCard({ preview = false, canPay = true, busy = false, onQuote, notice = "" }) {
  return (
    <article className="flex h-full flex-1 flex-col rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-6 shadow-sm">
      <p className="theme-subtext text-sm">Enterprise</p>
      <h2 className="theme-heading mt-2 text-2xl font-semibold tracking-tight">Enterprise</h2>
      <p className="theme-subtext mt-2 min-h-[3.75rem] text-sm leading-5">
        For organisations that need a custom Centrix package, limits, or support.
      </p>
      <p className="theme-heading mt-5 text-4xl font-semibold tracking-tight">Let&apos;s talk</p>
      <p className="theme-subtext mt-1 text-sm">Custom pricing for your organisation.</p>
      {preview || canPay ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (!preview) onQuote?.();
          }}
          className={`theme-secondary-btn mt-5 w-full rounded-full px-4 py-2.5 text-sm font-semibold disabled:opacity-70 ${
            preview ? "pointer-events-none" : ""
          }`}
        >
          {busy ? "Sending…" : "Contact us"}
        </button>
      ) : null}
      <p className="theme-heading mt-6 text-sm font-medium">What&apos;s included</p>
      <ul className="mt-3 space-y-2.5 text-sm leading-5">
        <li className="flex gap-2.5"><span className="theme-subtext">✓</span><span>Everything in the paid packages</span></li>
        <li className="flex gap-2.5"><span className="theme-subtext">✓</span><span>Custom pricing and limits</span></li>
        <li className="flex gap-2.5"><span className="theme-subtext">✓</span><span>Priority support from Centrix</span></li>
        <li className="flex gap-2.5"><span className="theme-subtext">✓</span><span>A quote is emailed to the platform administrator</span></li>
        <li className="flex gap-2.5"><span className="theme-subtext">✓</span><span>You stay on your current plan until you accept the price</span></li>
      </ul>
      {notice ? <p className="theme-subtext mt-4 text-sm leading-5">{notice}</p> : null}
    </article>
  );
}

function PlanCard({
  offer,
  current,
  recommended,
  onPay,
  preview,
  canPay = true,
  allowCurrentPlanPurchase = false,
  manage = null,
}) {
  if (manage) {
    return (
      <ManagedPlanCard
        offer={offer}
        recommended={recommended}
        saving={manage.savingId === offer.plan.id}
        modules={modulesForPlan(manage.catalog, offer.plan)}
        onSave={(draft) => manage.onSave(offer.plan, draft)}
        onRemove={() => manage.onRemove(offer.plan)}
        onPreview={(snapshot) => manage.onPreview?.(snapshot)}
      />
    );
  }
  const features = (offer.plan.features ?? []).map(featureTitle).filter(Boolean);
  const yearly = offer.kind !== "month";
  const perMonth = yearly ? offer.amount / 12 : null;
  return (
    <article className={`flex h-full flex-1 flex-col rounded-2xl border p-6 shadow-sm ${
      current || recommended
        ? "border-[var(--theme-primary)] bg-[color-mix(in_srgb,var(--theme-primary)_7%,var(--theme-surface))]"
        : "border-[var(--theme-border)] bg-[var(--theme-surface)]"
    }`}>
      <div className="flex items-center justify-between gap-3">
        <p className="theme-subtext text-sm">
          {offer.kind === "year_locked"
            ? "Yearly · 12 months"
            : offer.kind === "prepaid"
            ? "12 months"
            : offer.kind === "year_sub"
              ? "Yearly subscription"
              : offer.kind === "once"
                ? "Yearly one-time"
                : offer.kind === "installment"
                  ? `Every ${offer.months} ${offer.months === 1 ? "month" : "months"}`
                : "Monthly"}
        </p>
        {current ? <CurrentBadge /> : recommended ? <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-primary)]">Recommended</span> : <span />}
      </div>
      <h2 className="theme-heading mt-2 text-2xl font-semibold tracking-tight">{offer.plan.name}</h2>
      <p className="theme-subtext mt-2 min-h-[3.75rem] line-clamp-3 text-sm leading-5">{offer.plan.description || "\u00a0"}</p>
      <p className="theme-heading mt-5 text-4xl font-semibold tracking-tight">
        {formatBillingMoney(offer.amount, offer.currency)}
        <span className="theme-subtext text-base font-normal">
          {offer.kind === "installment"
            ? ` / ${offer.months} ${offer.months === 1 ? "month" : "months"}`
            : yearly ? " / year" : " / month"}
        </span>
      </p>
      {offer.kind === "year_locked" ? (
        <p className="theme-subtext mt-1 text-sm">
          Renewal amount set by your platform administrator.
        </p>
      ) : offer.kind === "prepaid" && offer.discount > 0 ? (
        <p className="theme-subtext mt-1 text-sm">
          <span className="line-through">{formatBillingMoney(offer.gross, offer.currency)}</span>
          <span className="ml-2 text-[var(--theme-primary)]">Save {offer.percent}%</span>
        </p>
      ) : offer.kind === "installment" ? (
        <p className="theme-subtext mt-1 text-sm">
          {formatBillingMoney(offer.gross, offer.currency)} total per year
        </p>
      ) : offer.kind === "once" && offer.plan.renewal_enabled !== false && Number(offer.plan.renewal_price) > 0 ? (
        <p className="theme-subtext mt-1 text-sm">
          Renews at {formatBillingMoney(offer.plan.renewal_price, offer.currency)}
        </p>
      ) : yearly ? (
        <p className="theme-subtext mt-1 text-sm">{formatBillingMoney(perMonth, offer.currency)} / month</p>
      ) : (
        <p className="mt-1 text-sm">&nbsp;</p>
      )}
      {preview || canPay ? (
      <button
        type="button"
        disabled={current && !allowCurrentPlanPurchase}
        onClick={() => {
          if (!preview) onPay(offer);
        }}
        className={`mt-5 w-full rounded-full px-4 py-2.5 text-sm font-semibold disabled:cursor-default disabled:opacity-70 ${
          preview ? "pointer-events-none" : ""
        } ${recommended ? "theme-primary-btn" : "theme-secondary-btn"}`}
      >
        {current
          ? allowCurrentPlanPurchase ? "Pay Now" : "Your current plan"
          : planCtaLabel(offer.plan)}
      </button>
      ) : null}
      {features.length > 0 ? (
        <>
          <p className="theme-heading mt-6 text-sm font-medium">What&apos;s included</p>
          <ul className="mt-3 space-y-2.5 text-sm leading-5">
            {features.map((feature) => (
              <li key={feature} className="flex gap-2.5">
                <span className="theme-subtext">✓</span>
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </article>
  );
}

function cardDraft(offer, modules = []) {
  const access = initialPackageAccess(offer.plan, modules);
  const yearly = ["once", "year_sub", "installment", "year_locked"].includes(offer.kind);
  const price = yearly ? offer.plan.yearly_price : offer.plan.monthly_price;
  const features = Array.isArray(offer.plan.feature_details) && offer.plan.feature_details.length > 0
    ? offer.plan.feature_details.map((row) => ({
      label: String(row?.label ?? ""),
      detail: String(row?.detail ?? ""),
    }))
    : [{ label: "", detail: "" }];
  return {
    name: offer.plan.name ?? "",
    description: offer.plan.description ?? "",
    price: price == null ? "" : String(price),
    renewal_price: offer.plan.renewal_price != null
      ? String(offer.plan.renewal_price)
      : (yearly ? String(price ?? "") : ""),
    renewal_enabled: offer.plan.renewal_enabled !== false,
    grace_period_days: offer.plan.grace_period_days != null
      ? String(offer.plan.grace_period_days)
      : "0",
    installment_interval_months: offer.plan.installment_interval_months != null
      ? String(offer.plan.installment_interval_months)
      : "1",
    installment_amount: offer.plan.installment_amount != null
      ? String(offer.plan.installment_amount)
      : "",
    seat_limit: String(Math.max(
      1,
      Number(offer.plan.seat_limit) || 1,
      Number(offer.plan.minimum_seat_count) || 1,
      String(offer.plan.name ?? "").trim().toLowerCase() === "shop starter" ? 10 : 1,
    )),
    minimum_seat_count: String(Math.max(
      1,
      Number(offer.plan.minimum_seat_count) || 1,
      String(offer.plan.name ?? "").trim().toLowerCase() === "shop starter" ? 10 : 1,
    )),
    trial_days: offer.plan.trial_days != null ? String(offer.plan.trial_days) : "14",
    yearly_billing: offer.plan.yearly_billing === "installments"
      ? "installments"
      : offer.kind === "year_sub" || offer.plan.yearly_billing === "subscription"
        ? "subscription"
        : "one_time",
    features,
    is_active: offer.plan.is_active !== false,
    is_recommended: Boolean(offer.plan.is_recommended),
    cta_action: offer.plan.cta_action || "buy_now",
    cta_label: offer.plan.cta_label ?? "",
    workspace_keys: access.workspace_keys,
    feature_keys: access.feature_keys,
    section_keys: Array.isArray(offer.plan.section_keys) ? [...offer.plan.section_keys] : [],
  };
}

function ManagedPlanCard({ offer, modules = [], saving, onSave, onRemove, onPreview }) {
  const [draft, setDraft] = useState(() => cardDraft(offer, modules));
  const yearlyCard = ["once", "year_sub", "installment"].includes(offer.kind);
  const yearSub = draft.yearly_billing === "subscription" && yearlyCard;
  const installmentMonths = Math.max(1, Number(draft.installment_interval_months) || 1);
  const installmentAmount = Number(draft.installment_amount) || 0;
  const installments = draft.yearly_billing === "installments" && yearlyCard;
  const yearlyOnce = yearlyCard && !yearSub && !installments;
  const prepaid = offer.kind === "prepaid";
  const annualTotal = installmentAmount * (12 / installmentMonths);
  const unit = installments ? annualTotal : Number(draft.price) || 0;
  const quotedYear = quoteMonths(
    unit,
    12,
    Number(offer.plan.discount_min_months ?? 3),
    Number(offer.plan.discount_percent ?? 0),
  );
  const yearTotal = quotedYear.amount;
  const featureKey = (offer.plan.feature_details ?? [])
    .map((row) => `${row?.label ?? ""}|${row?.detail ?? ""}`)
    .join("\n");
  const workspaceKey = (offer.plan.workspace_keys ?? []).join("|");
  const sectionKey = (offer.plan.section_keys ?? []).join("|");
  const licensedFeatureKey = JSON.stringify(offer.plan.feature_keys ?? null);
  const moduleKey = modules.map((entry) => entry.id).join("|");

  useEffect(() => {
    setDraft(cardDraft(offer, modules));
    // Primitive keys only, so typing in the card is not reset on each parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    offer.plan.id,
    offer.plan.name,
    offer.plan.description,
    offer.plan.monthly_price,
    offer.plan.yearly_price,
    offer.plan.renewal_price,
    offer.plan.renewal_enabled,
    offer.plan.grace_period_days,
    offer.plan.installment_interval_months,
    offer.plan.installment_amount,
    offer.plan.seat_limit,
    offer.plan.minimum_seat_count,
    offer.plan.trial_days,
    offer.plan.yearly_billing,
    offer.plan.is_active,
    offer.plan.is_recommended,
    offer.plan.cta_action,
    offer.plan.cta_label,
    offer.kind,
    featureKey,
    workspaceKey,
    sectionKey,
    licensedFeatureKey,
    moduleKey,
  ]);

  const fieldClass = "w-full rounded-lg border border-transparent bg-transparent px-2 py-1 outline-none hover:border-[var(--theme-border)] focus:border-[var(--theme-primary)] focus:bg-[var(--theme-surface)]";

  return (
    <article className={`flex h-full flex-1 flex-col rounded-2xl border p-6 shadow-sm ${
      draft.is_recommended
        ? "border-[var(--theme-primary)] bg-[color-mix(in_srgb,var(--theme-primary)_7%,var(--theme-surface))]"
        : "border-[var(--theme-border)] bg-[var(--theme-surface)]"
    } ${draft.is_active ? "" : "opacity-80"}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="theme-subtext text-sm">
          {prepaid
            ? "12 months"
            : installments
              ? `Every ${installmentMonths} ${installmentMonths === 1 ? "month" : "months"}`
              : yearSub ? "Yearly subscription" : yearlyOnce ? "Yearly one-time" : "Monthly"}
        </p>
        <div className="flex items-center gap-2">
          {draft.is_active ? null : <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Hidden</span>}
          {draft.is_recommended ? <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-primary)]">Recommended</span> : null}
        </div>
      </div>
      <input
        className={`${fieldClass} theme-heading mt-2 text-2xl font-semibold tracking-tight`}
        value={draft.name}
        aria-label="Plan name"
        onChange={(event) => setDraft((current) => {
          const name = event.target.value;
          if (name.trim().toLowerCase() !== "shop starter") return { ...current, name };
          return {
            ...current,
            name,
            seat_limit: String(Math.max(10, Number(current.seat_limit) || 1)),
            minimum_seat_count: "10",
          };
        })}
      />
      <textarea
        className={`${fieldClass} theme-subtext mt-2 min-h-[4.5rem] resize-y text-sm leading-5`}
        value={draft.description}
        aria-label="Plan description"
        onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
      />
      {prepaid ? (
        <p className="theme-heading mt-5 text-4xl font-semibold tracking-tight">
          {formatBillingMoney(yearTotal, offer.currency)}
          <span className="theme-subtext text-base font-normal"> / year</span>
        </p>
      ) : null}
      <label className="mt-3 block">
        <span className="theme-subtext text-xs">{yearlyCard ? "Yearly price" : "Monthly price"}</span>
        <span className="mt-1 flex items-baseline gap-2">
          <input
            className={`${fieldClass} theme-heading w-40 text-3xl font-semibold tracking-tight`}
            inputMode="decimal"
            aria-label={yearlyCard ? "Yearly price" : "Monthly price"}
            value={installments ? String(annualTotal || "") : draft.price}
            readOnly={installments}
            onChange={(event) => setDraft((current) => ({ ...current, price: event.target.value }))}
          />
          <span className="theme-subtext text-sm">{yearlyCard ? "KES / year" : "KES / month"}</span>
        </span>
      </label>
      {yearlyCard ? (
        <div className="mt-3 space-y-2">
          <p className="theme-subtext text-xs">Yearly billing</p>
          <div className="flex flex-wrap gap-2">
            {[
              { id: "one_time", label: "One-time payment" },
              { id: "subscription", label: "Yearly subscription" },
              { id: "installments", label: "Installments" },
            ].map((option) => (
              <button
                key={option.id}
                type="button"
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  draft.yearly_billing === option.id
                    ? "bg-[var(--theme-primary)] text-[var(--theme-primary-fg)]"
                    : "bg-[var(--theme-surface-subtle)] text-[var(--theme-text)]"
                }`}
                onClick={() => setDraft((current) => ({ ...current, yearly_billing: option.id }))}
              >
                {option.label}
              </button>
            ))}
          </div>
          {draft.yearly_billing === "one_time" ? (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={draft.renewal_enabled}
                  onChange={(event) => setDraft((current) => ({ ...current, renewal_enabled: event.target.checked }))}
                />
                Offer a yearly renewal
              </label>
              {draft.renewal_enabled ? (
                <label className="block">
                  <span className="theme-subtext text-xs">Agreed renewal amount (KES)</span>
                  <input
                    className={`${fieldClass} mt-1 w-40 text-sm font-medium`}
                    inputMode="decimal"
                    value={draft.renewal_price}
                    placeholder={draft.price || "Renewal"}
                    onChange={(event) => setDraft((current) => ({ ...current, renewal_price: event.target.value }))}
                  />
                </label>
              ) : null}
            </>
          ) : null}
          {installments ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="theme-subtext text-xs">Charge every</span>
                <select
                  className={`${fieldClass} mt-1`}
                  value={draft.installment_interval_months}
                  onChange={(event) => setDraft((current) => ({ ...current, installment_interval_months: event.target.value }))}
                >
                  {[1, 2, 3, 4, 6, 12].map((months) => (
                    <option key={months} value={months}>{months} {months === 1 ? "month" : "months"}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="theme-subtext text-xs">Amount per installment (KES)</span>
                <input
                  className={`${fieldClass} mt-1 text-sm font-medium`}
                  inputMode="decimal"
                  value={draft.installment_amount}
                  onChange={(event) => setDraft((current) => ({ ...current, installment_amount: event.target.value }))}
                />
              </label>
              <label className="block">
                <span className="theme-subtext text-xs">Annual renewal after installments are complete (KES)</span>
                <input
                  className={`${fieldClass} mt-1 text-sm font-medium`}
                  inputMode="decimal"
                  value={draft.renewal_price}
                  onChange={(event) => setDraft((current) => ({ ...current, renewal_price: event.target.value }))}
                />
              </label>
              <p className="theme-subtext text-xs sm:col-span-2">
                {formatBillingMoney(annualTotal, offer.currency)} total per year. Each payment grants access for its interval.
              </p>
            </div>
          ) : null}
          {yearSub ? (
            <p className="theme-subtext text-xs">The yearly price above is charged at the start of each annual term.</p>
          ) : null}
        </div>
      ) : (
        <p className="theme-subtext mt-2 text-xs">The monthly price is the renewal amount.</p>
      )}
      <label className="mt-3 block">
        <span className="theme-subtext text-xs">Seats on this package</span>
        <input
          className={`${fieldClass} mt-1 w-24 text-sm font-medium`}
          inputMode="numeric"
          min={draft.name.trim().toLowerCase() === "shop starter" ? "10" : draft.minimum_seat_count}
          value={draft.seat_limit}
          onChange={(event) => setDraft((current) => ({ ...current, seat_limit: event.target.value }))}
        />
      </label>
      <label className="mt-3 block">
        <span className="theme-subtext text-xs">Minimum users</span>
        <input
          className={`${fieldClass} mt-1 w-24 text-sm font-medium`}
          inputMode="numeric"
          min={draft.name.trim().toLowerCase() === "shop starter" ? "10" : "1"}
          value={draft.minimum_seat_count}
          onChange={(event) => setDraft((current) => ({ ...current, minimum_seat_count: event.target.value }))}
          readOnly={draft.name.trim().toLowerCase() === "shop starter"}
        />
      </label>
      <label className="mt-3 block">
        <span className="theme-subtext text-xs">Maximum trial days</span>
        <input
          className={`${fieldClass} mt-1 w-24 text-sm font-medium`}
          inputMode="numeric"
          min="1"
          max="365"
          value={draft.trial_days}
          onChange={(event) => setDraft((current) => ({ ...current, trial_days: event.target.value }))}
        />
        <span className="theme-subtext mt-1 block text-xs">When a shop is put on trial of this package, the trial cannot exceed this many days. After that they move to the free plan.</span>
      </label>
      <label className="mt-3 block">
        <span className="theme-subtext text-xs">Grace period after payment due date</span>
        <select
          className={`${fieldClass} mt-1 w-40 text-sm font-medium`}
          value={draft.grace_period_days}
          onChange={(event) => setDraft((current) => ({ ...current, grace_period_days: event.target.value }))}
        >
          {[0, 1, 2, 3].map((days) => (
            <option key={days} value={days}>
              {days === 0 ? "No grace period" : `${days} ${days === 1 ? "day" : "days"}`}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-3 block">
        <span className="theme-subtext text-xs">Plan card button text</span>
        <input
          className={`${fieldClass} mt-1 text-sm font-medium`}
          maxLength={48}
          value={draft.cta_label}
          placeholder={planCtaLabel({ cta_action: draft.cta_action })}
          aria-label="Plan card button text"
          onChange={(event) => setDraft((current) => ({ ...current, cta_label: event.target.value }))}
        />
      </label>
      <label className="mt-4 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.is_active}
          onChange={(event) => setDraft((current) => ({ ...current, is_active: event.target.checked }))}
        />
        Published on the subscription screen
      </label>
      <label className="mt-2 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={Boolean(draft.is_recommended)}
          onChange={(event) => setDraft((current) => ({ ...current, is_recommended: event.target.checked }))}
        />
        Recommended
      </label>
      <PlanApplicationSelector
        modules={modules}
        workspaceKeys={draft.workspace_keys}
        featureKeys={draft.feature_keys}
        onChange={(access) => setDraft((current) => ({ ...current, ...access }))}
      />
      <p className="theme-heading mt-6 text-sm font-medium">What&apos;s included</p>
      <ul className="mt-3 space-y-2">
        {draft.features.map((row, index) => (
          <li key={index} className="flex items-start gap-2">
            <span className="theme-subtext mt-2">✓</span>
            <span className="min-w-0 flex-1">
              <input
                className={`${fieldClass} text-sm`}
                value={row.label}
                placeholder="Point on the card"
                aria-label={`Card point ${index + 1}`}
                onChange={(event) => setDraft((current) => {
                  const features = [...current.features];
                  features[index] = { ...features[index], label: event.target.value };
                  return { ...current, features };
                })}
              />
              <input
                className={`${fieldClass} theme-subtext text-xs`}
                value={row.detail}
                placeholder="Short detail, optional"
                aria-label={`Detail for point ${index + 1}`}
                onChange={(event) => setDraft((current) => {
                  const features = [...current.features];
                  features[index] = { ...features[index], detail: event.target.value };
                  return { ...current, features };
                })}
              />
            </span>
            <button
              type="button"
              className="mt-1 text-xs text-red-700"
              onClick={() => setDraft((current) => ({
                ...current,
                features: current.features.filter((_, item) => item !== index),
              }))}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="mt-3 text-left text-sm font-medium text-[#185FA5]"
        onClick={() => setDraft((current) => ({
          ...current,
          features: [...current.features, { label: "", detail: "" }],
        }))}
      >
        Add a point
      </button>
      <button
        type="button"
        onClick={() => onPreview(previewSnapshot(
          offer,
          draft,
          installments ? installmentAmount : prepaid ? yearTotal : unit,
        ))}
        className={`mt-5 w-full rounded-full px-4 py-2.5 text-sm font-semibold ${
          draft.is_recommended ? "theme-primary-btn" : "theme-secondary-btn"
        }`}
      >
        {planCtaLabel(draft, draft.cta_action)}
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => onSave(draft)}
        className="theme-secondary-btn mt-3 w-full rounded-full px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
      >
        {saving ? "Saving…" : "Save card"}
      </button>
      <button type="button" className="mt-3 text-sm text-red-700" onClick={onRemove}>
        Remove plan
      </button>
    </article>
  );
}

function previewSnapshot(offer, draft, amount) {
  const features = (draft.features ?? [])
    .map((row) => {
      const label = String(row?.label ?? "").trim();
      if (!label) return "";
      const detail = String(row?.detail ?? "").trim();
      return detail ? `${label}: ${detail}` : label;
    })
    .filter(Boolean);
  return {
    kind: offer.kind,
    amount,
    currency: offer.currency || offer.plan.currency || "KES",
    installment_interval_months: Number(draft.installment_interval_months) || 1,
    plan: {
      name: String(draft.name ?? "").trim() || offer.plan.name,
      description: draft.description ?? "",
      features,
    },
  };
}

function addDays(date, days) {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

function formatDay(date) {
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function PaymentSimulation({ snapshot, shortCode, onClose }) {
  const [paid, setPaid] = useState(false);
  const [receipt] = useState(() => `SIM${String(Date.now()).slice(-8)}`);
  const [startedAt] = useState(() => new Date());
  const yearlyKind = snapshot.kind === "once" || snapshot.kind === "year_sub";
  const days = snapshot.kind === "installment"
    ? Math.max(1, Number(snapshot.installment_interval_months) || 1) * 30
    : yearlyKind ? 365 : snapshot.kind === "prepaid" ? 360 : 30;
  const endsAt = addDays(startedAt, days);
  const product = snapshot.kind === "year_sub"
    ? "Yearly subscription"
    : snapshot.kind === "once"
      ? "Yearly one-time"
      : snapshot.kind === "prepaid"
        ? "12 months paid in advance"
        : snapshot.kind === "installment"
          ? `Every ${snapshot.installment_interval_months} months`
        : "Monthly subscription";
  const features = Array.isArray(snapshot.plan?.features) ? snapshot.plan.features : [];

  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto bg-slate-950/40 p-4" role="dialog" aria-modal="true" aria-labelledby="payment-simulation-title">
      <div className="theme-panel mx-auto my-8 max-w-lg rounded-2xl border p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-primary)]">Payment simulation</p>
            <h2 id="payment-simulation-title" className="theme-heading mt-1 text-xl font-semibold">
              {paid ? "Payment received" : snapshot.plan?.name || "Plan"}
            </h2>
          </div>
          <button type="button" className="theme-subtext text-sm" onClick={onClose}>Close</button>
        </div>
        <p className="theme-subtext mt-3 text-sm leading-6">
          This is what an organisation sees after M-Pesa confirms this payment. No prompt is sent and no organisation is charged.
        </p>
        <dl className="mt-5 space-y-3 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="theme-subtext">{product}</dt>
            <dd className="font-semibold">{formatBillingMoney(snapshot.amount, snapshot.currency || "KES")}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="theme-subtext">Paybill</dt>
            <dd className="font-mono">{shortCode || "Not set"}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="theme-subtext">Account</dt>
            <dd>Organisation code</dd>
          </div>
        </dl>
        {paid ? (
          <div className="mt-5 rounded-xl border border-[var(--theme-primary)] bg-[color-mix(in_srgb,var(--theme-primary)_8%,transparent)] p-4 text-sm leading-6">
            <p>M-Pesa receipt <span className="font-mono font-semibold">{receipt}</span></p>
            <p className="mt-2">{snapshot.plan?.name} becomes the active plan.</p>
            <p className="mt-2">Paid period: {formatDay(startedAt)} to {formatDay(endsAt)}.</p>
            {features.length > 0 ? (
              <ul className="mt-3 space-y-1">
                {features.map((feature) => (
                  <li key={feature}>✓ {feature}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          <button type="button" className="theme-primary-btn mt-6 w-full rounded-full px-4 py-2.5 text-sm font-semibold" onClick={() => setPaid(true)}>
            Complete payment
          </button>
        )}
      </div>
    </div>
  );
}

export function modulesForPlan(catalog, plan) {
  const industry = plan?.industry || "commerce";
  const fromCatalog = catalog?.[industry];
  if (Array.isArray(fromCatalog) && fromCatalog.length > 0) return fromCatalog;
  return licensableWorkspacesForIndustry(industry).map((workspace) => ({
    ...workspace,
    features: [],
  }));
}

export function initialPackageAccess(plan, modules = []) {
  const list = Array.isArray(modules) ? modules : [];
  const known = new Set(list.map((entry) => entry.id));
  const stored = plan?.feature_keys && typeof plan.feature_keys === "object" && !Array.isArray(plan.feature_keys)
    ? plan.feature_keys
    : null;
  const selected = new Set(
    stored
      ? Object.keys(stored)
      : (Array.isArray(plan?.workspace_keys) ? plan.workspace_keys : []),
  );
  const workspace_keys = [...selected].filter((id) => known.size === 0 || known.has(id));
  const feature_keys = {};
  for (const entry of list) {
    if (!workspace_keys.includes(entry.id)) continue;
    const picked = Array.isArray(stored?.[entry.id]) ? stored[entry.id] : null;
    const available = (entry.features ?? []).map((feature) => feature.id);
    feature_keys[entry.id] = picked && picked.length > 0
      ? picked.filter((id) => available.includes(id))
      : available;
  }
  return { workspace_keys, feature_keys };
}

export function PlanAccessFields({
  modules = [],
  workspaceKeys = [],
  featureKeys = {},
  featureModuleIds = null,
  onChange,
  summary = "Modules and features this payment opens",
  hint = "The organisation sees only the checked modules after they pay. Open a module to leave features out. External POS, the mobile app, and the manager app are modules here.",
}) {
  function emit(nextKeys, nextFeatures) {
    onChange({ workspace_keys: nextKeys, feature_keys: nextFeatures });
  }

  function toggleModule(entry) {
    const on = workspaceKeys.includes(entry.id);
    if (on) {
      const nextFeatures = { ...featureKeys };
      delete nextFeatures[entry.id];
      emit(workspaceKeys.filter((id) => id !== entry.id), nextFeatures);
      return;
    }
    emit(
      [...workspaceKeys, entry.id],
      { ...featureKeys, [entry.id]: (entry.features ?? []).map((feature) => feature.id) },
    );
  }

  function toggleFeature(entry, featureId) {
    const current = featureKeys[entry.id] ?? [];
    const next = current.includes(featureId)
      ? current.filter((id) => id !== featureId)
      : [...current, featureId];
    if (next.length === 0) {
      const nextFeatures = { ...featureKeys };
      delete nextFeatures[entry.id];
      emit(workspaceKeys.filter((id) => id !== entry.id), nextFeatures);
      return;
    }
    emit(workspaceKeys, { ...featureKeys, [entry.id]: next });
  }

  return (
    <details className="mt-4 rounded-xl border border-[var(--theme-border)] px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">{summary}</summary>
      <p className="theme-subtext mt-2 text-xs leading-5">{hint}</p>
      <ul className="mt-2 space-y-2">
        {modules.map((entry) => {
          const on = workspaceKeys.includes(entry.id);
          const selected = featureKeys[entry.id] ?? [];
          const canConfigureFeatures =
            featureModuleIds === null || featureModuleIds.includes(entry.id);
          const groups = [];
          for (const feature of entry.features ?? []) {
            const label = feature.group || entry.label;
            const group = groups.find((row) => row.label === label);
            if (group) group.features.push(feature);
            else groups.push({ label, features: [feature] });
          }
          return (
            <li key={entry.id}>
              <label className="flex cursor-pointer items-start gap-2 py-1 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={on}
                  onChange={() => toggleModule(entry)}
                />
                <span>
                  <span className="font-medium">{entry.label}</span>
                  {entry.id === "admin" ? (
                    <span className="ml-1 text-xs text-emerald-700">(included free)</span>
                  ) : null}
                  {entry.description ? <span className="theme-subtext mt-0.5 block text-xs">{entry.description}</span> : null}
                </span>
              </label>
              {on && canConfigureFeatures && groups.length > 0 ? (
                <div className="mt-1 max-h-48 space-y-2 overflow-y-auto pl-6">
                  {groups.map((group) => (
                    <div key={group.label}>
                      <p className="theme-subtext text-[11px] font-medium uppercase tracking-wide">{group.label}</p>
                      <ul className="grid grid-cols-1 gap-0.5 sm:grid-cols-2">
                        {group.features.map((feature) => (
                          <li key={feature.id}>
                            <label className="flex cursor-pointer items-center gap-2 py-0.5 text-xs">
                              <input
                                type="checkbox"
                                checked={selected.includes(feature.id)}
                                onChange={() => toggleFeature(entry, feature.id)}
                              />
                              {feature.label}
                            </label>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

const WEB_FEATURE_MODULE_IDS = ["backoffice", "hospitality_backoffice", "spa", "driving"];

export function PlanApplicationSelector({
  modules = [],
  workspaceKeys = [],
  featureKeys = {},
  onChange,
  featureModuleIds = WEB_FEATURE_MODULE_IDS,
  webHint = "Select the web modules included. Backoffice opens its sidebar sections; industry-specific web modules are listed here too.",
}) {
  const labeledModules = modules.map((module) => ({
    ...module,
    label: workspaceApplicationLabel(module),
  }));
  const webModules = labeledModules.filter((module) => !STANDALONE_APP_IDS.includes(module.id));
  const mobileAppModules = labeledModules
    .filter((module) => STANDALONE_APP_IDS.includes(module.id))
    .sort((a, b) => STANDALONE_APP_IDS.indexOf(a.id) - STANDALONE_APP_IDS.indexOf(b.id));

  function toggleMobileApp(module) {
    const selected = new Set(workspaceKeys);
    const nextFeatures = { ...featureKeys };
    if (selected.has(module.id)) {
      selected.delete(module.id);
      delete nextFeatures[module.id];
    } else {
      selected.add(module.id);
      nextFeatures[module.id] = (module.features ?? []).map((feature) => feature.id);
    }
    onChange?.({ workspace_keys: [...selected], feature_keys: nextFeatures });
  }

  return (
    <div className="space-y-2">
      <PlanAccessFields
        modules={webModules}
        workspaceKeys={workspaceKeys}
        featureKeys={featureKeys}
        featureModuleIds={featureModuleIds}
        onChange={onChange}
        summary="Centrix Web"
        hint={webHint}
      />
      {mobileAppModules.length > 0 ? (
        <ul className="space-y-1 rounded-lg border border-slate-200 p-2">
          {mobileAppModules.map((module) => (
            <li key={module.id}>
              <label className="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 text-sm hover:bg-slate-50">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={workspaceKeys.includes(module.id)}
                  onChange={() => toggleMobileApp(module)}
                />
                <span>
                  <span className="font-medium">{module.label}</span>
                  {module.description ? (
                    <span className="theme-subtext mt-0.5 block text-xs">{module.description}</span>
                  ) : null}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
