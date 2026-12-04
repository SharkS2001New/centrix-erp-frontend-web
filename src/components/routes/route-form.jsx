"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Field,
  getSaleTimestamp,
  inputClassName,
  isInCalendarWeek,
  isSameCalendarDay,
  isSameCalendarMonth,
  SearchableSelect,
} from "@/components/catalog/catalog-shared";
import { ReceiptPaymentDetailsEditor } from "@/components/admin/receipt-payment-details-editor";
import { useAuth } from "@/contexts/auth-context";
import { fetchBranchesCached } from "@/lib/reference-data-cache";
import {
  receiptPaymentDetailsFromApi,
  receiptPaymentDetailsToPayload,
} from "@/lib/receipt-payment-details";
import { calendarDateInTimezone } from "@/lib/datetime";
import { selectedGlobalBranchId } from "@/lib/global-branch";
import { useGlobalBranchId } from "@/hooks/use-global-branch-id";
import { formatOrgCurrencyCompact } from "@/lib/format";

export const EMPTY_ROUTE_FORM = {
  branch_id: "",
  route_name: "",
  direction: "",
  route_markup_price: "0",
  is_active: true,
  receipt_payment_details: null,
  use_route_payment_details: false,
  mpesa_paybill_account_id: "",
  equity_bank_account_id: "",
};

export function routeToForm(route) {
  const details = route.receipt_payment_details
    ? receiptPaymentDetailsFromApi(route.receipt_payment_details)
    : null;
  return {
    branch_id: route.branch_id != null ? String(route.branch_id) : "",
    route_name: route.route_name ?? "",
    direction: route.direction ?? "",
    route_markup_price:
      route.route_markup_price != null ? String(route.route_markup_price) : "0",
    is_active: route.is_active !== false,
    receipt_payment_details: details,
    use_route_payment_details: Boolean(details),
    mpesa_paybill_account_id:
      route.mpesa_paybill_account_id != null
        ? String(route.mpesa_paybill_account_id)
        : "",
    equity_bank_account_id:
      route.equity_bank_account_id != null
        ? String(route.equity_bank_account_id)
        : "",
  };
}

export function buildRouteBody(form) {
  const body = {
    route_name: form.route_name.trim(),
    direction: form.direction.trim() || null,
    route_markup_price: parseInt(form.route_markup_price, 10) || 0,
    is_active: form.is_active,
  };

  if (form.branch_id) {
    body.branch_id = Number(form.branch_id);
  }

  body.mpesa_paybill_account_id = form.mpesa_paybill_account_id
    ? Number(form.mpesa_paybill_account_id)
    : null;
  body.equity_bank_account_id = form.equity_bank_account_id
    ? Number(form.equity_bank_account_id)
    : null;

  if (form.use_route_payment_details && form.receipt_payment_details) {
    // Preserve multi-method blocks (paybill / till / bank) for receipt print.
    body.receipt_payment_details = receiptPaymentDetailsToPayload(
      form.receipt_payment_details,
    );
  } else {
    body.receipt_payment_details = null;
  }

  return body;
}

export function updateRouteFormField(form, key, value) {
  return { ...form, [key]: value };
}

export function defaultRouteBranchId(
  user,
  branches,
  isOrgWide = false,
  globalBranchId = selectedGlobalBranchId(),
) {
  const isAdmin = Boolean(user?.is_admin || user?.is_super_admin);
  if (isAdmin && globalBranchId) return globalBranchId;
  if (!isAdmin && user?.branch_id != null) return String(user.branch_id);
  if (branches.length === 1) return String(branches[0].id);
  if (isOrgWide) return "";
  if (user?.branch_id != null) return String(user.branch_id);
  return "";
}

export function resolveRouteFormBranchId(form, branches, user, isOrgWide = false) {
  if (form?.branch_id) return String(form.branch_id);
  return defaultRouteBranchId(user, branches, isOrgWide);
}

/** Only admins can choose among multiple route branches. */
export function shouldShowRouteBranchSelect(branches, canSwitchBranches) {
  if (!branches || branches.length <= 1) return false;
  return typeof canSwitchBranches === "function"
    ? canSwitchBranches()
    : Boolean(canSwitchBranches);
}

export function RouteFormFields({
  form,
  onChange,
  onPatch,
  branches = [],
  paybillAccounts = [],
  equityAccounts = [],
  showBranchSelect = false,
  branchesLoading = false,
}) {
  function applyPatch(updates) {
    if (onPatch) {
      onPatch(updates);
      return;
    }
    Object.entries(updates).forEach(([key, value]) => onChange(key, value));
  }

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 md:grid-cols-2">
      {showBranchSelect ? (
        <div className="md:col-span-2">
          <Field label="Branch" required>
            {branchesLoading ? (
              <p className="text-sm text-slate-500">Loading branches…</p>
            ) : (
              <SearchableSelect
                value={form.branch_id}
                onChange={(v) => onChange("branch_id", v)}
                required
                className={inputClassName()}
                placeholder="Select branch"
                options={branches.map((branch) => ({
                  value: String(branch.id),
                  label: `${branch.branch_name}${branch.branch_code ? ` (${branch.branch_code})` : ""}`,
                }))}
              />
            )}
          </Field>
        </div>
      ) : form.branch_id ? (
        <div className="md:col-span-2">
          <Field label="Branch">
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
              {branches.find((branch) => String(branch.id) === String(form.branch_id))?.branch_name ??
                `Branch #${form.branch_id}`}
            </p>
          </Field>
        </div>
      ) : null}

      <div className="md:col-span-2">
        <Field label="Route name">
          <input
            type="text"
            value={form.route_name}
            onChange={(e) => onChange("route_name", e.target.value)}
            required
            className={inputClassName()}
            placeholder="CBD Route"
          />
        </Field>
      </div>

      <Field label="Region">
        <input
          type="text"
          value={form.direction}
          onChange={(e) => onChange("direction", e.target.value)}
          className={inputClassName()}
          placeholder="Nairobi CBD"
        />
      </Field>

      <Field label="Markup price (KES)">
        <input
          type="number"
          value={form.route_markup_price}
          onChange={(e) => onChange("route_markup_price", e.target.value)}
          min="0"
          className={inputClassName()}
        />
      </Field>

      <div className="md:col-span-2">
        <span className="mb-2 block text-xs font-medium text-slate-500">Status</span>
        <div className="flex flex-wrap gap-4">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-800">
            <input
              type="radio"
              name="route_status"
              checked={form.is_active}
              onChange={() => onChange("is_active", true)}
              className="border-slate-300 text-[#185FA5] focus:ring-[#185FA5]"
            />
            Active
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-800">
            <input
              type="radio"
              name="route_status"
              checked={!form.is_active}
              onChange={() => onChange("is_active", false)}
              className="border-slate-300 text-[#185FA5] focus:ring-[#185FA5]"
            />
            Inactive
          </label>
        </div>
      </div>

      <div className="md:col-span-2">
        <Field label="M-Pesa paybill for this route">
          <SearchableSelect
            value={form.mpesa_paybill_account_id ?? ""}
            onChange={(v) => onChange("mpesa_paybill_account_id", v)}
            options={[
              { value: "", label: "Use shop / organization default" },
              ...paybillAccounts.map((row) => ({
                value: String(row.id),
                label: `${row.name} (${row.primary_short_code})`,
              })),
            ]}
            placeholder="Select paybill"
          />
        </Field>
        <p className="mt-1 text-xs text-slate-500">
          C2B payments to this paybill only reconcile to orders on this route. Configure paybills under
          Admin → Finance → M-Pesa.
        </p>
      </div>

      <div className="md:col-span-2">
        <Field label="Equity Bank account for this route">
          <SearchableSelect
            value={form.equity_bank_account_id ?? ""}
            onChange={(v) => onChange("equity_bank_account_id", v)}
            options={[
              { value: "", label: "Use shop / organization default" },
              ...equityAccounts.map((row) => ({
                value: String(row.id),
                label: `${row.name} (${row.primary_account_number})`,
              })),
            ]}
            placeholder="Select Equity account"
          />
        </Field>
        <p className="mt-1 text-xs text-slate-500">
          Equity callbacks to this account only reconcile to orders on this route. Configure accounts under
          Admin → Equity Bank accounts.
        </p>
      </div>

      <div className="md:col-span-2">
        <label className="mb-2 flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
          <input
            type="checkbox"
            className="mt-1"
            checked={Boolean(form.use_route_payment_details)}
            onChange={(e) => {
              const checked = e.target.checked;
              const updates = { use_route_payment_details: checked };
              if (checked && !form.receipt_payment_details) {
                updates.receipt_payment_details = {
                  title: "Payment details",
                  blocks: [
                    {
                      title: "",
                      lines: [
                        { label: "M-Pesa Paybill", value: "" },
                        { label: "Account no.", value: "" },
                      ],
                    },
                  ],
                  lines: [
                    { label: "M-Pesa Paybill", value: "" },
                    { label: "Account no.", value: "" },
                  ],
                  note: "",
                };
              }
              applyPatch(updates);
            }}
          />
          <span>
            <span className="block text-sm font-medium text-slate-900">
              Override payment instructions for this route
            </span>
            <span className="mt-0.5 block text-xs text-slate-500">
              When set, thermal receipts and A4 invoices for this route print these payment details
              instead of the organization defaults. Other routes are unchanged.
            </span>
          </span>
        </label>
        {form.use_route_payment_details ? (
          <div className="mt-3">
            <ReceiptPaymentDetailsEditor
              value={form.receipt_payment_details}
              onChange={(value) => onChange("receipt_payment_details", value)}
              idPrefix={`route-${form.route_name || "new"}`}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function useRouteFormResources() {
  const { user, isOrgWide, isOrgAdmin } = useAuth();
  const globalBranchId = useGlobalBranchId();
  const orgWide = isOrgWide();
  const [branches, setBranches] = useState([]);
  const [paybillAccounts, setPaybillAccounts] = useState([]);
  const [equityAccounts, setEquityAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await fetchBranchesCached(user?.organization_id);
      let scoped = list ?? [];
      if (!isOrgWide() && user?.branch_id) {
        scoped = scoped.filter((branch) => Number(branch.id) === Number(user.branch_id));
      }
      setBranches(scoped);
      const { apiRequest } = await import("@/lib/api");
      try {
        const res = await apiRequest("/mpesa-paybill-accounts", { loading: false });
        setPaybillAccounts(Array.isArray(res?.data) ? res.data : []);
      } catch {
        setPaybillAccounts([]);
      }
      try {
        const res = await apiRequest("/equity-bank-accounts", { loading: false });
        setEquityAccounts(Array.isArray(res?.data) ? res.data : []);
      } catch {
        setEquityAccounts([]);
      }
    } catch (e) {
      setBranches([]);
      setLoadError(e instanceof Error ? e.message : "Could not load branches");
    } finally {
      setLoading(false);
    }
  }, [user?.organization_id, user?.branch_id, isOrgWide]);

  useEffect(() => {
    void load();
  }, [load]);

  const showBranchSelect = useMemo(
    () => shouldShowRouteBranchSelect(branches, isOrgAdmin),
    [branches, isOrgAdmin],
  );

  const defaultBranch = useMemo(
    () => defaultRouteBranchId(user, branches, orgWide, globalBranchId),
    [branches, globalBranchId, orgWide, user],
  );

  return {
    user,
    isOrgWide: orgWide,
    branches,
    paybillAccounts,
    equityAccounts,
    loading,
    loadError,
    showBranchSelect,
    defaultBranch,
  };
}

export function RouteFormCard({ children, onSubmit, actions }) {
  return (
    <form
      onSubmit={onSubmit}
      className="max-w-4xl theme-panel rounded-xl border p-6 shadow-sm"
    >
      {children}
      {actions}
    </form>
  );
}

export function countCustomersByRoute(customers) {
  const map = new Map();
  for (const c of customers) {
    const routeId = normalizeRouteId(c.route_id);
    if (routeId != null && !c.deleted_at) {
      map.set(routeId, (map.get(routeId) ?? 0) + 1);
    }
  }
  return map;
}

export function normalizeRouteId(routeId) {
  if (routeId == null || routeId === "") return null;
  const num = Number(routeId);
  return Number.isFinite(num) ? num : null;
}

export function effectiveSaleRouteId(sale) {
  return normalizeRouteId(sale?.route_id) ?? normalizeRouteId(sale?.customer?.route_id);
}

const ROUTE_SALE_EXCLUDED_STATUSES = new Set(["cancelled", "expired", "held"]);

export function isActiveRouteSale(sale) {
  return (
    effectiveSaleRouteId(sale) != null &&
    !sale?.deleted_at &&
    !ROUTE_SALE_EXCLUDED_STATUSES.has(String(sale?.status ?? "").toLowerCase())
  );
}

export function isCompletedRouteSale(sale) {
  return isActiveRouteSale(sale) && sale.status === "completed";
}

export function isToday(value) {
  if (!value) return false;
  const d = new Date(value);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function countTodayDeliveries(sales, routeId) {
  const normalizedRouteId = normalizeRouteId(routeId);
  return sales.filter(
    (s) =>
      effectiveSaleRouteId(s) === normalizedRouteId &&
      !s.deleted_at &&
      s.status === "completed" &&
      (isToday(s.delivery_date) || isToday(s.completed_at) || isToday(s.created_at)),
  ).length;
}

export function isSaleInPeriod(sale, period, reference = new Date()) {
  const ts = getSaleTimestamp(sale);
  if (!ts) return false;
  if (period === "day") return isSameCalendarDay(ts, reference);
  if (period === "week") return isInCalendarWeek(ts, reference);
  if (period === "month") return isSameCalendarMonth(ts, reference);
  return true;
}

export function isSaleInDateRange(sale, fromDate, toDate) {
  const ts = getSaleTimestamp(sale);
  if (!ts) return false;
  if (!fromDate && !toDate) return true;
  const day = calendarDateInTimezone(ts);
  if (!day) return false;
  if (fromDate && day < fromDate) return false;
  if (toDate && day > toDate) return false;
  return true;
}

/** @returns {Map<number, { total: number, count: number }>} */
export function aggregateSalesByRoute(sales, period = "day") {
  const map = new Map();
  for (const sale of sales) {
    const routeId = effectiveSaleRouteId(sale);
    if (!isActiveRouteSale(sale) || !isSaleInPeriod(sale, period) || routeId == null) continue;
    const cur = map.get(routeId) ?? { total: 0, count: 0 };
    cur.total += Number(sale.order_total ?? 0);
    cur.count += 1;
    map.set(routeId, cur);
  }
  return map;
}

/** @returns {Map<number, { total: number, count: number }>} */
export function aggregateSalesByRouteInRange(sales, fromDate, toDate) {
  const map = new Map();
  for (const sale of sales) {
    const routeId = effectiveSaleRouteId(sale);
    if (!isActiveRouteSale(sale) || !isSaleInDateRange(sale, fromDate, toDate) || routeId == null) {
      continue;
    }
    const cur = map.get(routeId) ?? { total: 0, count: 0 };
    cur.total += Number(sale.order_total ?? 0);
    cur.count += 1;
    map.set(routeId, cur);
  }
  return map;
}

export function sumRouteSales(map) {
  let total = 0;
  let count = 0;
  for (const { total: t, count: c } of map.values()) {
    total += t;
    count += c;
  }
  return { total, count };
}

export function formatRouteKes(value) {
  return formatOrgCurrencyCompact(value);
}
