import { PLATFORM_BILLING_MODULES } from "@/lib/platform-invoices";
import { parseApiDateValue } from "@/lib/dashboard-dates";
import { industryById, industryForProfile } from "@/lib/erp-industries";
import {
  PROVISIONABLE_WORKSPACES,
  appIdsForIndustry,
  filterWorkspacesByIndustry,
} from "@/lib/workspace-modules";

/** @typedef {"monthly" | "annual"} BillingInterval */
/** @typedef {"org" | "user"} LicenseBasis */
/** @typedef {"draft" | "sent" | "accepted" | "active" | "expired" | "void"} ContractStatus */
/** @typedef {"quote" | "contract"} ContractKind */
/** @typedef {"trialing" | "active" | "past_due" | "cancelled" | "paused" | "expired"} SubscriptionStatus */

export const PLAN_INTERVALS = [
  { id: "monthly", label: "Monthly" },
  { id: "annual", label: "Yearly" },
];

export function billingIntervalLabel(interval) {
  const id = interval === "yearly" ? "annual" : interval;
  return PLAN_INTERVALS.find((row) => row.id === id)?.label?.toLowerCase() ?? (interval || "monthly");
}

/** Industry for a tenant from its deployment profile (or an explicit industry field). */
export function organizationIndustry(organization) {
  if (organization?.industry) return String(organization.industry);
  return industryForProfile(organization?.deployment_profile);
}

/**
 * Payment packages that match the organisation's industry and, for trials,
 * the plan's optional setup-profile restriction.
 * Keeps the current plan in the list even when it is inactive or from another industry.
 */
export function plansForOrganizationIndustry(plans, organization, { keepPlanId = null, trialOnly = false } = {}) {
  const industry = organizationIndustry(organization);
  const profile = String(organization?.deployment_profile ?? "");
  const list = Array.isArray(plans) ? plans : [];
  const matched = list.filter((plan) => {
    if ((plan.industry || "commerce") !== industry) return false;
    if (!trialOnly) return true;
    const trialProfiles = Array.isArray(plan.trial_profile_keys) ? plan.trial_profile_keys : [];
    return trialProfiles.length === 0 || (profile !== "" && trialProfiles.includes(profile));
  });
  const keep =
    keepPlanId != null ? list.find((plan) => String(plan.id) === String(keepPlanId)) : null;
  const out = [...matched].sort((a, b) => {
    const aSelf = a.self_serve ? 0 : 1;
    const bSelf = b.self_serve ? 0 : 1;
    if (aSelf !== bSelf) return aSelf - bSelf;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
  if (keep && !out.some((plan) => String(plan.id) === String(keep.id))) {
    out.unshift(keep);
  }
  return out;
}

export function organizationIndustryLabel(organization) {
  return industryById(organizationIndustry(organization))?.label ?? "this industry";
}

/** Yearly one-time vs yearly subscription. Monthly packages ignore this. */
export function planYearlyBilling(plan) {
  if (!plan) return null;
  const yearly = plan.interval === "yearly" || plan.interval === "annual";
  if (!yearly) return null;
  return ["subscription", "installments"].includes(plan.yearly_billing)
    ? plan.yearly_billing
    : "one_time";
}

export function planBillingLabel(plan) {
  const mode = planYearlyBilling(plan);
  if (mode === "one_time") return "Yearly · one-time";
  if (mode === "subscription") return "Yearly · subscription";
  if (mode === "installments") return "Yearly · installments";
  return "Monthly · subscription";
}

/**
 * Seats and money terms taken from a payment package.
 * Monthly / yearly subscription: package amount is the renewal amount.
 * Yearly one-time: yearly price now, agreed renewal amount later.
 */
export function commercialTermsFromPlan(plan) {
  const seats = Math.max(
    1,
    Number(plan?.seat_limit) || 1,
    Number(plan?.minimum_seat_count) || 1,
    String(plan?.name ?? "").trim().toLowerCase() === "shop starter" ? 10 : 1,
  );
  const mode = planYearlyBilling(plan);
  if (!mode) {
    const amount = Number(plan?.monthly_price ?? plan?.renewal_price ?? plan?.price) || 0;
    return {
      billing_cycle: "monthly",
      first_payment_price: amount,
      renewal_price: amount,
      amount,
      seat_count: seats,
    };
  }
  const yearAmount = Number(plan?.yearly_price ?? plan?.price) || 0;
  if (mode === "installments") {
    const amount = Number(plan?.installment_amount) || 0;
    return {
      billing_cycle: "yearly",
      first_payment_price: amount,
      renewal_price: amount,
      amount,
      seat_count: seats,
    };
  }
  if (mode === "subscription") {
    return {
      billing_cycle: "yearly",
      first_payment_price: yearAmount,
      renewal_price: yearAmount,
      amount: yearAmount,
      seat_count: seats,
    };
  }
  const renewal = plan?.renewal_enabled === false
    ? 0
    : Number(plan?.renewal_price ?? yearAmount) || 0;
  return {
    billing_cycle: "yearly",
    first_payment_price: yearAmount,
    renewal_price: renewal,
    amount: yearAmount,
    seat_count: seats,
  };
}

/** Compact label for plan pickers: name · billing · price. */
export function platformPlanOptionLabel(plan) {
  if (!plan) return "";
  const terms = commercialTermsFromPlan(plan);
  const mode = planYearlyBilling(plan);
  const price =
    mode === "one_time"
      ? `${formatBillingMoney(terms.first_payment_price, plan.currency)} once · renew ${formatBillingMoney(terms.renewal_price, plan.currency)}`
      : mode === "installments"
        ? `${formatBillingMoney(terms.renewal_price, plan.currency)} every ${Number(plan.installment_interval_months) || 1} months`
      : `${formatBillingMoney(terms.renewal_price, plan.currency)}/${terms.billing_cycle === "yearly" ? "year" : "month"}`;
  return `${plan.name} · ${planBillingLabel(plan)} · ${price}`;
}

/** Org-wide flat fee vs per named user / seat. */
export const LICENSE_BASIS_OPTIONS = [
  {
    id: "org",
    label: "Organization-based",
    description: "One fee for the whole company regardless of how many users sign in.",
  },
  {
    id: "user",
    label: "User-based (per seat)",
    description: "Fee scales with licensed seats / named users.",
  },
];

/** Centrix applications that can be licensed (full catalog — filter with licensableWorkspacesForIndustry). */
export const LICENSABLE_WORKSPACES = PROVISIONABLE_WORKSPACES.map((ws) => ({
  id: ws.id,
  label: ws.label,
  description: ws.description,
})).concat(
  {
    id: "centrix_as_mobile",
    label: "Centrix ERP AS Mobile App",
    description: "Standalone Centrix AS Mobile shop app. Can be licensed without Backoffice.",
  },
  {
    id: "mobile",
    label: "CentrixSales App",
    description: "Centrix sales app for mobile teams.",
  },
  {
    id: "manager",
    label: "Centrix Managers App",
    description: "Centrix mobile app for managers.",
  },
);

export const STANDALONE_APP_IDS = ["centrix_as_mobile", "mobile", "manager"];

const STANDALONE_APP_LABELS = {
  centrix_as_mobile: "Centrix ERP AS Mobile App",
  mobile: "CentrixSales App",
  manager: "Centrix Managers App",
};

export function workspaceApplicationLabel(workspace) {
  return STANDALONE_APP_LABELS[workspace?.id] ?? workspace?.label ?? "";
}

export function workspaceProductGroups(workspaceKeys = []) {
  const labels = new Map(
    LICENSABLE_WORKSPACES.map((workspace) => [workspace.id, workspaceApplicationLabel(workspace)]),
  );
  const selected = [...new Set((workspaceKeys ?? []).map((key) => String(key).trim()).filter(Boolean))];
  const web = selected
    .filter((id) => !STANDALONE_APP_IDS.includes(id))
    .map((id) => labels.get(id))
    .filter(Boolean);
  const mobileApps = STANDALONE_APP_IDS
    .filter((id) => selected.includes(id))
    .map((id) => labels.get(id))
    .filter(Boolean);

  return [
    ...(web.length ? [{ id: "centrix_web", label: "Centrix Web", applications: web }] : []),
    ...(mobileApps.length
      ? [{ id: "mobile_apps", label: "Mobile apps", applications: mobileApps }]
      : []),
  ];
}

export function workspaceProductSummary(workspaceKeys = []) {
  return workspaceProductGroups(workspaceKeys)
    .map((group) => `${group.label}: ${group.applications.join(", ")}`)
    .join(" · ");
}

/**
 * License checkboxes for a tenant industry — never mix Hotel shells with Retail & Distribution.
 * @param {"commerce" | "hospitality" | string | null | undefined} industryId
 */
export function licensableWorkspacesForIndustry(industryId) {
  const allowed = new Set(appIdsForIndustry(industryId));
  return filterWorkspacesByIndustry(LICENSABLE_WORKSPACES, industryId).filter((ws) =>
    allowed.has(ws.id),
  );
}

export const SUBSCRIPTION_STATUSES = [
  { id: "trialing", label: "Trialing" },
  { id: "active", label: "Active" },
  { id: "past_due", label: "Overdue" },
  { id: "paused", label: "Paused" },
  { id: "expired", label: "Expired" },
  { id: "cancelled", label: "Cancelled" },
];

export const CONTRACT_KINDS = [
  {
    id: "quote",
    label: "Quote",
    description:
      "A priced proposal you send before the customer commits. They can accept it; you then provision and invoice. Not yet a binding long-term agreement.",
  },
  {
    id: "contract",
    label: "Contract",
    description:
      "The signed commercial agreement (terms, licence, renewal). Use after a quote is accepted, or when the customer is already committed.",
  },
];

export function contractKindHelp(kind) {
  return CONTRACT_KINDS.find((row) => row.id === kind)?.description ?? "";
}

export const CONTRACT_STATUSES = [
  { id: "draft", label: "Draft" },
  { id: "sent", label: "Sent" },
  { id: "accepted", label: "Accepted" },
  { id: "active", label: "Active" },
  { id: "expired", label: "Expired" },
  { id: "void", label: "Void" },
];

export const SUBSCRIPTION_STATUS_STYLES = {
  trialing: "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200",
  active: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200",
  past_due: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200",
  paused: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100",
  expired: "bg-red-100 text-red-900 dark:bg-red-500/20 dark:text-red-100",
  cancelled: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300",
};

export const CONTRACT_STATUS_STYLES = {
  draft: "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
  sent: "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200",
  accepted: "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200",
  active: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200",
  expired: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100",
  void: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200",
};

/**
 * Default SaaS agreement clauses aligned with Kenyan commercial practice:
 * parties & PIN, scope, licence, fees, Data Protection Act 2019, governing law (Kenya).
 * Super-admin can edit freely before send.
 */
export function defaultKenyaPlatformContractTerms({
  licenseBasis = "org",
  interval = "monthly",
  firstPayment = null,
  renewalPayment = null,
  currency = "KES",
} = {}) {
  const intervalLabel =
    interval === "annual" || interval === "yearly" ? "yearly" : "monthly";
  const licenseLine =
    licenseBasis === "user"
      ? "Licence is granted on a named-user / seat basis. The Customer shall not exceed the licensed seat count without a written variation and corresponding fees."
      : "Licence is granted on an organization-wide basis for the Customer’s registered company code, covering authorised users within that organization.";

  const feeLines = [
    firstPayment != null && firstPayment !== ""
      ? `Initial / first-time payment: ${currency} ${Number(firstPayment).toLocaleString("en-KE")}.`
      : "Initial / first-time payment: as stated in the commercial schedule of this agreement.",
    renewalPayment != null && renewalPayment !== ""
      ? `Renewal payment (${intervalLabel}): ${currency} ${Number(renewalPayment).toLocaleString("en-KE")}.`
      : `Renewal payment (${intervalLabel}): as stated in the commercial schedule of this agreement.`,
  ].join("\n");

  return `SOFTWARE AS A SERVICE (SaaS) AGREEMENT — CENTRIX ERP

1. PARTIES
This Agreement is entered into between the Provider (ALPAC SOFTWARE SOLUTIONS, or as named in the “Provider” block) and the Customer named in the “Customer” block, including each party’s Kenya Revenue Authority PIN where stated.

2. DEFINITIONS
“Platform” means the Centrix ERP cloud software and related applications (including Backoffice, External POS, Distribution, Accounting, Human Resources, and Administration, as selected). “Services” means hosted access, standard support, and updates described herein.

3. SCOPE OF SERVICES
The Provider grants the Customer a non-exclusive, non-transferable right to access and use the selected Centrix applications for the Customer’s internal business operations in Kenya, subject to this Agreement and applicable law.

4. LICENCE BASIS
${licenseLine}
Administration workspace access for company setup is included without separate licence fee unless otherwise agreed in writing.

5. FEES AND PAYMENT
${feeLines}
Fees are exclusive of applicable VAT unless expressly stated as inclusive. Invoices are payable in Kenya Shillings (KES) within the period stated on the invoice. Late payment may result in suspension after written notice.

6. TAX COMPLIANCE
Each party shall comply with Kenyan tax obligations. Where the Provider is required to charge VAT, a tax invoice will be issued. The Customer’s KRA PIN shall be stated for invoicing where required.

7. DATA PROTECTION
The parties shall process personal data in accordance with the Data Protection Act, No. 24 of 2019 (Kenya) and any regulations thereunder. The Customer remains the data controller for its business data; the Provider acts as a processor for hosting and support, and shall implement appropriate technical and organisational measures.

8. CONFIDENTIALITY
Each party shall keep confidential the other party’s non-public business and technical information, except where disclosure is required by law or with prior written consent.

9. SERVICE LEVELS AND SUPPORT
The Provider shall use reasonable efforts to maintain Platform availability and provide standard support during agreed business hours. Scheduled maintenance will be notified in advance where practicable.

10. TERM AND TERMINATION
This Agreement runs for the initial term stated herein and renews per the renewal schedule unless either party gives written notice of non-renewal before the renewal date, or terminates for material breach uncured within thirty (30) days of written notice.

11. LIMITATION OF LIABILITY
Except for fraud, wilful misconduct, or death/personal injury caused by negligence, each party’s aggregate liability under this Agreement is limited to the fees paid by the Customer in the twelve (12) months preceding the claim. Neither party is liable for indirect or consequential loss.

12. GOVERNING LAW AND DISPUTES
This Agreement is governed by the laws of Kenya. The parties shall attempt amicable settlement; failing which, disputes shall be subject to the courts of Kenya (Nairobi).

13. ENTIRE AGREEMENT
This document (including schedules, quotes, and invoices referenced herein) constitutes the entire agreement and supersedes prior negotiations on the same subject. Amendments must be in writing and signed or accepted electronically by authorised representatives.

By accepting this quote/contract, the Customer confirms authority to bind the organization and agrees to these terms.`;
}

export function emptyPlanForm(overrides = {}) {
  return {
    name: "",
    code: "",
    industry: "commerce",
    trial_profile_keys: [],
    setup_profile_keys: [],
    description: "",
    interval: "monthly",
    yearly_billing: "one_time",
    license_basis: "org",
    price: "",
    first_payment_price: "",
    renewal_price: "",
    renewal_enabled: true,
    grace_period_days: "0",
    monthly_price: "",
    yearly_price: "",
    installment_interval_months: "1",
    installment_amount: "",
    currency: "KES",
    seat_limit: "",
    minimum_seat_count: "1",
    workspace_keys: [],
    feature_keys: {},
    module_keys: [],
    section_keys: [],
    feature_details: [],
    is_active: true,
    cta_label: "",
    auto_invoice_template_id: "",
    ...overrides,
  };
}

export function planRecordToForm(record) {
  if (!record) return emptyPlanForm();
  const renewal =
    record.renewal_price != null ? record.renewal_price : record.price;
  const first =
    record.first_payment_price != null ? record.first_payment_price : record.price;
  return {
    name: record.name ?? "",
    code: record.code ?? "",
    industry: record.industry || "commerce",
    trial_profile_keys: Array.isArray(record.trial_profile_keys) ? [...record.trial_profile_keys] : [],
    setup_profile_keys: Array.isArray(record.setup_profile_keys) ? [...record.setup_profile_keys] : [],
    description: record.description ?? "",
    interval: record.interval ?? "monthly",
    yearly_billing: record.yearly_billing || "one_time",
    license_basis: record.license_basis === "user" ? "user" : "org",
    price: renewal != null ? String(renewal) : "",
    first_payment_price: first != null ? String(first) : "",
    renewal_price: renewal != null ? String(renewal) : "",
    renewal_enabled: record.renewal_enabled !== false,
    grace_period_days: record.grace_period_days != null ? String(record.grace_period_days) : "0",
    monthly_price: record.monthly_price != null ? String(record.monthly_price) : "",
    yearly_price: record.yearly_price != null ? String(record.yearly_price) : "",
    installment_interval_months: record.installment_interval_months != null
      ? String(record.installment_interval_months)
      : "1",
    installment_amount: record.installment_amount != null ? String(record.installment_amount) : "",
    currency: record.currency ?? "KES",
    seat_limit: record.seat_limit != null ? String(record.seat_limit) : "",
    workspace_keys: Array.isArray(record.workspace_keys)
      ? [...record.workspace_keys]
      : [],
    feature_keys:
      record.feature_keys && typeof record.feature_keys === "object" && !Array.isArray(record.feature_keys)
        ? record.feature_keys
        : {},
    module_keys: Array.isArray(record.module_keys) ? [...record.module_keys] : [],
    section_keys: Array.isArray(record.section_keys) ? [...record.section_keys] : [],
    feature_details: Array.isArray(record.feature_details)
      ? record.feature_details.map((row) => ({
          label: row?.label ?? "",
          detail: row?.detail ?? "",
        }))
      : [],
    is_active: record.is_active !== false,
    minimum_seat_count: record.minimum_seat_count != null
      ? String(record.minimum_seat_count)
      : (String(record.name ?? "").trim().toLowerCase() === "shop starter" ? "10" : "1"),
    cta_label: record.cta_label ?? "",
    auto_invoice_template_id: record.auto_invoice_template_id
      ? String(record.auto_invoice_template_id)
      : "",
  };
}

function optionalMoney(value) {
  if (value === "" || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function planFormToPayload(form) {
  const yearly = ["annual", "yearly"].includes(form.interval);
  const yearlyBilling = yearly
    ? ["subscription", "installments"].includes(form.yearly_billing)
      ? form.yearly_billing
      : "one_time"
    : null;
  const installmentMonths = Number(form.installment_interval_months) || 1;
  const installmentAmount = Number(form.installment_amount) || 0;
  const yearlyPrice = yearlyBilling === "installments"
    ? Math.round(installmentAmount * (12 / installmentMonths) * 100) / 100
    : optionalMoney(form.yearly_price);
  const renewalEnabled = yearlyBilling === "one_time"
    ? form.renewal_enabled !== false
    : true;
  const renewal = yearlyBilling === "installments"
    ? (optionalMoney(form.renewal_price) ?? yearlyPrice ?? 0)
    : yearlyBilling === "subscription"
      ? (yearlyPrice ?? 0)
      : yearlyBilling === "one_time" && !renewalEnabled
        ? 0
        : Number(form.renewal_price || form.price) || 0;
  const first = yearlyBilling === "installments"
    ? installmentAmount
    : yearlyBilling === "subscription"
      ? (yearlyPrice ?? 0)
      : Number(form.first_payment_price || form.renewal_price || form.price) || 0;
  return {
    name: form.name.trim(),
    code: form.code.trim() || null,
    industry: form.industry || "commerce",
    trial_profile_keys: form.trial_profile_keys ?? [],
    setup_profile_keys: form.setup_profile_keys ?? [],
    description: form.description.trim() || null,
    interval: form.interval || "monthly",
    yearly_billing: yearlyBilling,
    license_basis: form.license_basis === "user" ? "user" : "org",
    price: renewal,
    first_payment_price: first,
    renewal_price: renewal,
    renewal_enabled: renewalEnabled,
    grace_period_days: Math.min(3, Math.max(0, Number(form.grace_period_days) || 0)),
    installment_interval_months: yearlyBilling === "installments" ? installmentMonths : null,
    installment_amount: yearlyBilling === "installments" ? installmentAmount : null,
    monthly_price: optionalMoney(form.monthly_price),
    yearly_price: yearlyPrice,
    currency: form.currency || "KES",
    seat_limit:
      form.license_basis === "user"
        ? form.seat_limit === ""
          ? null
          : Number(form.seat_limit)
        : form.seat_limit === ""
          ? null
          : Number(form.seat_limit),
    minimum_seat_count: Math.max(
      1,
      Number(form.minimum_seat_count) || 1,
      String(form.name ?? "").trim().toLowerCase() === "shop starter" ? 10 : 1,
    ),
    workspace_keys: (form.workspace_keys ?? []).filter((id) =>
      licensableWorkspacesForIndustry(form.industry || "commerce").some((ws) => ws.id === id),
    ),
    feature_keys: form.feature_keys ?? {},
    module_keys: form.module_keys ?? [],
    section_keys: (form.industry || "commerce") === "commerce" ? (form.section_keys ?? []) : [],
    feature_details: (form.feature_details ?? [])
      .map((row) => ({
        label: String(row?.label ?? "").trim(),
        detail: String(row?.detail ?? "").trim() || null,
      }))
      .filter((row) => row.label !== ""),
    is_active: form.is_active !== false,
    cta_label: String(form.cta_label ?? "").trim() || null,
    auto_invoice_template_id: form.auto_invoice_template_id
      ? Number(form.auto_invoice_template_id)
      : null,
  };
}

export function emptyContractForm(overrides = {}) {
  const today = new Date().toISOString().slice(0, 10);
  return {
    kind: "quote",
    status: "draft",
    organization_id: "",
    plan_id: "",
    title: "",
    reference: "",
    valid_until: "",
    start_date: today,
    end_date: "",
    currency: "KES",
    interval: "monthly",
    license_basis: "org",
    amount: "",
    first_payment_price: "",
    renewal_price: "",
    seat_count: "1",
    workspace_keys: [],
    module_keys: [],
    customer_name: "",
    customer_email: "",
    customer_phone: "",
    customer_address: "",
    customer_tax_pin: "",
    terms: defaultKenyaPlatformContractTerms(),
    notes: "",
    ...overrides,
  };
}

export function contractRecordToForm(record) {
  if (!record) return emptyContractForm();
  const renewal =
    record.renewal_price != null ? record.renewal_price : record.amount;
  const first =
    record.first_payment_price != null ? record.first_payment_price : record.amount;
  return {
    kind: record.kind ?? "quote",
    status: record.status ?? "draft",
    organization_id: record.organization_id ? String(record.organization_id) : "",
    plan_id: record.plan_id ? String(record.plan_id) : "",
    title: record.title ?? "",
    reference: record.reference ?? "",
    valid_until: record.valid_until?.slice?.(0, 10) ?? record.valid_until ?? "",
    start_date: record.start_date?.slice?.(0, 10) ?? record.start_date ?? "",
    end_date: record.end_date?.slice?.(0, 10) ?? record.end_date ?? "",
    currency: record.currency ?? "KES",
    interval: record.interval === "annual" || record.interval === "yearly" ? "annual" : "monthly",
    license_basis: record.license_basis === "user" ? "user" : "org",
    amount: renewal != null ? String(renewal) : "",
    first_payment_price: first != null ? String(first) : "",
    renewal_price: renewal != null ? String(renewal) : "",
    seat_count: record.seat_count != null ? String(record.seat_count) : "1",
    workspace_keys: Array.isArray(record.workspace_keys)
      ? [...record.workspace_keys]
      : [],
    module_keys: Array.isArray(record.module_keys) ? [...record.module_keys] : [],
    customer_name: record.customer_name ?? "",
    customer_email: record.customer_email ?? "",
    customer_phone: record.customer_phone ?? "",
    customer_address: record.customer_address ?? "",
    customer_tax_pin: record.customer_tax_pin ?? "",
    terms: record.terms || defaultKenyaPlatformContractTerms(),
    notes: record.notes ?? "",
  };
}

export function contractFormToPayload(form) {
  const renewal = Number(form.renewal_price || form.amount) || 0;
  const first = Number(form.first_payment_price || form.renewal_price || form.amount) || 0;
  return {
    kind: form.kind || "quote",
    status: form.status || "draft",
    organization_id: form.organization_id ? Number(form.organization_id) : null,
    plan_id: form.plan_id ? Number(form.plan_id) : null,
    title: form.title.trim(),
    reference: form.reference.trim() || null,
    valid_until: form.valid_until || null,
    start_date: form.start_date || null,
    end_date: form.end_date || null,
    currency: form.currency || "KES",
    interval: form.interval === "annual" || form.interval === "yearly" ? "annual" : "monthly",
    license_basis: form.license_basis === "user" ? "user" : "org",
    amount: renewal,
    first_payment_price: first,
    renewal_price: renewal,
    seat_count: Number(form.seat_count) || 1,
    workspace_keys: form.workspace_keys ?? [],
    module_keys: form.module_keys ?? [],
    customer_name: form.customer_name?.trim() || null,
    customer_email: form.customer_email?.trim() || null,
    customer_phone: form.customer_phone?.trim() || null,
    customer_address: form.customer_address?.trim() || null,
    customer_tax_pin: form.customer_tax_pin?.trim() || null,
    terms: form.terms.trim() || null,
    notes: form.notes.trim() || null,
  };
}

export function formatBillingMoney(amount, currency = "KES") {
  const n = Number(amount);
  const value = Number.isFinite(n) ? n : 0;
  return `${currency} ${value.toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function formatBillingDate(value) {
  if (!value) return "—";
  const d = parseApiDateValue(value);
  if (!d) return String(value);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Licence period: date, and the hour when one was saved. */
export function formatBillingDateTime(value) {
  if (!value) return "—";
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return formatBillingDate(raw);
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return formatBillingDate(value);
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Value for an input type="datetime-local". Date-only ends at 23:59. */
export function toLicenceDateTimeLocal(value, { end = false } = {}) {
  if (!value) return "";
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return `${raw}T${end ? "23:59" : "00:00"}`;
  }
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 16);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function planModuleLabels(moduleKeys = []) {
  const byKey = new Map(PLATFORM_BILLING_MODULES.map((m) => [m.key, m.label]));
  return (moduleKeys ?? []).map((key) => byKey.get(key) ?? key);
}

export function workspaceLabels(workspaceKeys = []) {
  const byKey = new Map(LICENSABLE_WORKSPACES.map((w) => [w.id, w.label]));
  return (workspaceKeys ?? []).map((key) => byKey.get(key) ?? key);
}

export function licenseBasisLabel(basis) {
  return LICENSE_BASIS_OPTIONS.find((row) => row.id === basis)?.label ?? basis ?? "—";
}

export function subscriptionStatusLabel(status) {
  return SUBSCRIPTION_STATUSES.find((row) => row.id === status)?.label ?? status ?? "—";
}

export function contractStatusLabel(status) {
  return CONTRACT_STATUSES.find((row) => row.id === status)?.label ?? status ?? "—";
}

export function contractKindLabel(kind) {
  return CONTRACT_KINDS.find((row) => row.id === kind)?.label ?? kind ?? "—";
}

/** Resolve display prices for an org subscription / agreement. */
export function resolveAgreementPrices(source = {}) {
  const currency = source.currency ?? source.plan?.currency ?? "KES";
  const renewal =
    source.renewal_price ??
    source.plan?.renewal_price ??
    source.amount ??
    source.plan?.price ??
    null;
  const first =
    source.first_payment_price ??
    source.plan?.first_payment_price ??
    renewal;
  return {
    currency,
    first_payment_price: first,
    renewal_price: renewal,
    license_basis: source.license_basis ?? source.plan?.license_basis ?? "org",
    interval:
      source.interval === "annual" ||
      source.interval === "yearly" ||
      source.plan?.interval === "annual" ||
      source.plan?.interval === "yearly"
        ? "annual"
        : source.interval ?? source.plan?.interval ?? "monthly",
  };
}

/** Configured amount used by the platform admin's offline licence payment form. */
export function manualLicencePaymentAmount(subscription) {
  const amount = Number(
    subscription?.renewal_price ??
      subscription?.plan?.renewal_price ??
      subscription?.plan?.installment_amount ??
      subscription?.plan?.yearly_price ??
      subscription?.amount ??
      0,
  );
  return Number.isFinite(amount) ? amount : 0;
}

/** Trial subscriptions with a paid plan can receive their first offline payment. */
export function isManualLicencePaymentEligible(subscription) {
  return manualLicencePaymentAmount(subscription) > 0;
}

/** True when subscription should show as overdue in UI. */
export function isSubscriptionOverdue(sub) {
  if (!sub) return false;
  if (sub.status === "past_due") return true;
  if (sub.status === "cancelled" || sub.status === "paused") return false;
  if (!sub.current_period_end) return false;
  const raw = String(sub.current_period_end).trim();
  const end = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T23:59:59`)
    : new Date(raw.includes("T") ? raw : raw.replace(" ", "T"));
  return !Number.isNaN(end.getTime()) && end.getTime() <= Date.now() && sub.status === "active";
}

function nestedPlatformInvoice(sub, relationKey, idKey) {
  const nested = sub?.[relationKey];
  if (nested?.id) return nested;
  const id = sub?.[idKey];
  return id ? { id } : null;
}

/**
 * Initial (first payment) and renewal invoices linked to a platform subscription.
 * @param {object | null | undefined} sub
 */
export function resolveSubscriptionInvoices(sub) {
  if (!sub) return { initial: null, renewal: null };

  let initial = nestedPlatformInvoice(sub, "initial_invoice", "initial_invoice_id");
  let renewal = nestedPlatformInvoice(sub, "invoice", "invoice_id");

  // Legacy rows: one invoice_id before initial_invoice_id existed.
  if (!initial?.id && renewal?.id && !sub.initial_invoice_id) {
    const inv = sub.invoice;
    if (inv?.id) {
      const prices = resolveAgreementPrices(sub);
      const total = Number(inv.total ?? 0);
      const first = Number(prices.first_payment_price ?? 0);
      const renewalAmt = Number(prices.renewal_price ?? 0);
      if (first > 0 && Math.abs(total - first) < 0.01) {
        initial = inv;
        if (renewalAmt > 0 && Math.abs(total - renewalAmt) >= 0.01) {
          renewal = null;
        }
      } else if (renewalAmt > 0 && Math.abs(total - renewalAmt) < 0.01) {
        initial = null;
        renewal = inv;
      } else {
        initial = inv;
        renewal = null;
      }
    }
  }

  return { initial, renewal };
}

/** @param {object | null | undefined} invoice */
export function platformInvoiceLabel(invoice) {
  if (!invoice?.id) return null;
  return invoice.invoice_number || `Invoice #${invoice.id}`;
}
