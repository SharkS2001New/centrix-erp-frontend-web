"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useAuth } from "@/contexts/auth-context";
import { useConfirm } from "@/lib/use-confirm";
import {
  Badge,
  Button,
  Empty,
  Field,
  Modal,
  PageHeader,
  SpaSearch,
  Table,
  inputClass,
  primaryLinkClass,
} from "@/components/spa/ui";

function mapLaborer(row) {
  const branches = Array.isArray(row.branches) ? row.branches : [];
  return {
    id: Number(row.id),
    fullName: String(row.full_name || ""),
    phone: String(row.phone || ""),
    active: row.is_active !== false && row.is_active !== 0,
    isOrgWide: row.is_org_wide === true || row.is_org_wide === 1 || row.is_org_wide === "1",
    branchIds: Array.isArray(row.branch_ids)
      ? row.branch_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0)
      : branches.map((branch) => Number(branch.id)).filter((id) => Number.isInteger(id) && id > 0),
    branchNames: branches.map((branch) => String(branch.branch_name || "")).filter(Boolean),
  };
}

function dateOnly(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function mondayOf(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
}

function money(value) {
  const amount = Number(value);
  return `KES ${Number.isFinite(amount) ? amount.toFixed(2) : "0.00"}`;
}

export function ServiceLaborersScreen({ enableCasualPayments = false }) {
  const confirm = useConfirm();
  const { isOrgWide, isOrgAdmin, capabilities } = useAuth();
  const casualEarningsSetting = capabilities?.casual_earnings_enabled;
  const showCasualPayments = enableCasualPayments && (
    casualEarningsSetting == null ||
    casualEarningsSetting === true ||
    casualEarningsSetting === 1 ||
    casualEarningsSetting === "1" ||
    String(casualEarningsSetting).toLowerCase() === "true"
  );
  const canManageOrgWide = isOrgWide();
  const canPayWholeOrg = isOrgWide() && isOrgAdmin();
  const [laborers, setLaborers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ fullName: "", phone: "", branchIds: [], isOrgWide: false });
  const [branchId, setBranchId] = useState(null);
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
  const [paymentSummary, setPaymentSummary] = useState(null);
  const [paymentScope, setPaymentScope] = useState("branch");
  const [paymentDays, setPaymentDays] = useState([]);
  const [weeklyLaborerFilter, setWeeklyLaborerFilter] = useState("");
  const [expandedDay, setExpandedDay] = useState("");
  const [paymentDetails, setPaymentDetails] = useState(null);
  const [selectedLaborer, setSelectedLaborer] = useState(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [earningModalOpen, setEarningModalOpen] = useState(false);
  const [payoutModalOpen, setPayoutModalOpen] = useState(false);
  const [payoutMode, setPayoutMode] = useState("laborer");
  const [expenseOptions, setExpenseOptions] = useState(null);
  const [weeklyTotals, setWeeklyTotals] = useState({});
  const [earningForm, setEarningForm] = useState({ workDate: "", amount: "", description: "" });
  const [payoutForm, setPayoutForm] = useState({
    paidOn: "",
    amount: "",
    expenseGroupId: "",
    paymentMethodId: "",
    sharedMethodKey: "",
    paymentMethodMode: "branch",
    branchPaymentMethodIds: {},
  });

  const loadLaborers = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const branchesResponse = showCasualPayments
        ? await apiRequest("/branches", { searchParams: { per_page: 200 } })
        : null;
      const branchRows = Array.isArray(branchesResponse?.data) ? branchesResponse.data : [];
      const activeBranchRows = branchRows.filter((branch) =>
        branch.is_active == null || !["0", "false"].includes(String(branch.is_active).toLowerCase()),
      );
      const selectedBranchId = activeBranchRows.some((branch) => Number(branch.id) === Number(branchId))
        ? Number(branchId)
        : activeBranchRows.length === 1
          ? Number(activeBranchRows[0].id)
          : null;
      const response = await apiRequest("/sales/service-laborers", {
        searchParams: {
          include_inactive: 1,
          ...(paymentScope === "organization" ? { scope: "organization" } : {}),
          ...(paymentScope === "branch" && selectedBranchId ? { branch_id: selectedBranchId } : {}),
        },
      });
      if (!Array.isArray(response?.data)) {
        throw new Error("Unexpected service labourers response.");
      }
      setLaborers(response.data.map(mapLaborer));
      setBranches(branchRows);
      setBranchId(selectedBranchId);
      if (showCasualPayments && (paymentScope === "organization" || selectedBranchId)) {
        const summary = await apiRequest("/sales/service-laborer-payments", {
          searchParams: {
            week_start: dateOnly(weekStart),
            scope: paymentScope,
            ...(paymentScope === "branch" ? { branch_id: selectedBranchId } : {}),
          },
        });
        if (!Array.isArray(summary?.data) || !Array.isArray(summary?.days) || !summary?.summary) {
          throw new Error("Unexpected weekly labour payments response.");
        }
        setPaymentSummary({ ...summary.summary, branches: summary.branches || [] });
        setPaymentDays(summary.days);
        setWeeklyTotals(Object.fromEntries(summary.data.map((row) => [Number(row.laborer_id), row])));
      } else {
        setPaymentSummary(null);
        setPaymentDays([]);
        setWeeklyTotals({});
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load labourers.";
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [branchId, paymentScope, showCasualPayments, weekStart]);

  useEffect(() => {
    void loadLaborers();
  }, [loadLaborers]);

  const visibleLaborers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return laborers.filter((laborer) =>
      !term ||
      laborer.fullName.toLowerCase().includes(term) ||
      laborer.phone.toLowerCase().includes(term),
    );
  }, [laborers, search]);
  const activeBranches = useMemo(
    () => branches.filter((branch) =>
      branch.is_active == null || !["0", "false"].includes(String(branch.is_active).toLowerCase()),
    ),
    [branches],
  );
  const weeklyDayRows = useMemo(() => {
    const filterId = Number(weeklyLaborerFilter) || 0;
    return paymentDays.map((day) => {
      const laborersForDay = Array.isArray(day.laborers) ? day.laborers : [];
      const selected = filterId
        ? laborersForDay.filter((row) => Number(row.laborer_id) === filterId)
        : laborersForDay;
      return {
        ...day,
        visibleLaborers: selected,
        visibleTotal: filterId
          ? selected.reduce((total, row) => total + Number(row.earned_total || 0), 0)
          : Number(day.earned_total || 0),
      };
    });
  }, [paymentDays, weeklyLaborerFilter]);
  const weekEnd = useMemo(() => {
    const end = new Date(weekStart);
    end.setDate(end.getDate() + 6);
    return end;
  }, [weekStart]);

  function startCreate() {
    setEditing(null);
    setForm({
      fullName: "",
      phone: "",
      branchIds: branchId ? [branchId] : branches.length === 1 ? [Number(branches[0].id)] : [],
      isOrgWide: false,
    });
    setModalOpen(true);
  }

  function startEdit(laborer) {
    setEditing(laborer);
    setForm({
      fullName: laborer.fullName,
      phone: laborer.phone,
      branchIds: laborer.branchIds,
      isOrgWide: laborer.isOrgWide,
    });
    setModalOpen(true);
  }

  async function save(event) {
    event.preventDefault();
    const fullName = form.fullName.trim();
    if (!fullName) {
      toast.error("Enter the labourer name.");
      return;
    }
    if (showCasualPayments && !form.isOrgWide && form.branchIds.length === 0) {
      toast.error("Select at least one branch or make the labourer organization-wide.");
      return;
    }
    setSaving(true);
    try {
      const endpoint = editing
        ? `/sales/service-laborers/${editing.id}`
        : "/sales/service-laborers";
      await apiRequest(endpoint, {
        method: editing ? "PATCH" : "POST",
        body: {
          full_name: fullName,
          phone: form.phone.trim() || null,
          ...(showCasualPayments
            ? {
                branch_ids: form.isOrgWide ? [] : form.branchIds,
                is_org_wide: form.isOrgWide,
                ...(editing ? { is_active: editing.active } : {}),
              }
            : {}),
        },
      });
      toast.success(editing ? "Labourer updated." : "Labourer added.");
      setModalOpen(false);
      setEditing(null);
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save labourer.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteLaborer(laborer) {
    const confirmed = await confirm({
      title: "Delete labourer?",
      message: `Delete ${laborer.fullName || "this labourer"} from service selling? This deactivates the labourer; historical sales are retained.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed) return;

    try {
      await apiRequest(`/sales/service-laborers/${laborer.id}`, { method: "DELETE" });
      toast.success("Labourer deleted and marked inactive.");
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete labourer.");
    }
  }

  async function activate(laborer) {
    try {
      await apiRequest(`/sales/service-laborers/${laborer.id}`, {
        method: "PATCH",
        body: { is_active: true },
      });
      toast.success("Labourer activated.");
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not activate labourer.");
    }
  }

  async function loadPaymentDetails(laborerId = selectedLaborer?.id) {
    if (!laborerId || (paymentScope === "branch" && !branchId)) return;
    setPaymentLoading(true);
    try {
      const details = await apiRequest(`/sales/service-laborers/${laborerId}/payments`, {
        searchParams: {
          week_start: dateOnly(weekStart),
          scope: paymentScope,
          ...(paymentScope === "branch" ? { branch_id: branchId } : {}),
        },
      });
      if (!Array.isArray(details?.earnings) || !Array.isArray(details?.payouts)) {
        throw new Error("Unexpected labourer payment details response.");
      }
      setPaymentDetails(details);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load payment history.");
    } finally {
      setPaymentLoading(false);
    }
  }

  async function openPayments(laborer) {
    if (paymentScope === "branch" && !branchId) {
      toast.error("Select a branch to view weekly labour payments.");
      return;
    }
    setSelectedLaborer(laborer);
    setPaymentDetails(null);
    setPaymentModalOpen(true);
    await loadPaymentDetails(laborer.id);
  }

  async function openPayout(mode = "laborer") {
    try {
      if (paymentScope === "branch" && !branchId) {
        toast.error("Select a branch before recording a payout.");
        return;
      }
      if (paymentScope === "organization" && mode !== "weekly") {
        toast.error("Select a branch to record an individual payout.");
        return;
      }

      let options = expenseOptions;
      if (mode === "weekly" && paymentScope === "organization") {
        const dueBranches = (paymentSummary?.branches || []).filter(
          (branch) => Number(branch.available_to_pay || 0) > 0,
        );
        if (!dueBranches.length) {
          throw new Error("There are no unpaid casual wages to settle.");
        }
        const branchPaymentMethods = await Promise.all(dueBranches.map(async (branch) => {
          const response = await apiRequest("/mobile/expense-options", {
            searchParams: { branch_id: branch.branch_id },
          });
          const methods = Array.isArray(response?.payment_methods)
            ? response.payment_methods.filter((method) => {
                const code = String(method.method_code || "").toUpperCase();
                return method.is_active !== false &&
                  method.is_active !== 0 &&
                  method.is_active !== "0" &&
                  !code.includes("CREDIT") &&
                  code !== "CHEQUE" &&
                  code !== "CHECK";
              })
            : [];
          const defaultMethodId = Number(response.cash_payment_method_id || 0);
          const defaultPaymentMethodId = methods.some((method) => Number(method.id) === defaultMethodId)
            ? defaultMethodId
            : Number(methods[0]?.id || 0);
          if (!methods.length) {
            throw new Error(`Configure a payment method for ${branch.branch_name}.`);
          }
          return {
            branchId: Number(branch.branch_id),
            branchName: String(branch.branch_name || `Branch ${branch.branch_id}`),
            methods,
            defaultPaymentMethodId,
            categories: Array.isArray(response?.data) ? response.data : [],
          };
        }));
        const categories = branchPaymentMethods[0]?.categories || [];
        if (!categories.length) {
          throw new Error("Configure an expense category first.");
        }
        const commonMethods = branchPaymentMethods[0].methods.flatMap((method) => {
          const key = String(method.method_name || method.method_code || "").trim().toLowerCase();
          if (!key) return [];
          const methodsByBranch = branchPaymentMethods.map((branch) =>
            branch.methods.find(
              (candidate) =>
                String(candidate.method_name || candidate.method_code || "").trim().toLowerCase() === key,
            ),
          );
          if (methodsByBranch.some((candidate) => !candidate)) return [];
          return [{
            ...method,
            key,
            branchPaymentMethodIds: Object.fromEntries(
              branchPaymentMethods.map((branch, index) => [
                branch.branchId,
                Number(methodsByBranch[index].id),
              ]),
            ),
          }];
        });
        const defaultSharedMethodKey =
          commonMethods.find((method) => String(method.method_code || "").toUpperCase() === "CASH")?.key
          || commonMethods[0]?.key
          || "";
        options = {
          categories,
          branchPaymentMethods,
          commonMethods,
          defaultCategoryId: Number(categories[0]?.id || 0),
          defaultSharedMethodKey,
          defaultPaymentMethodMode: commonMethods.length ? "shared" : "per_branch",
        };
        setExpenseOptions(options);
      } else if (!options) {
        const response = await apiRequest("/mobile/expense-options", {
          searchParams: { branch_id: branchId },
        });
        const categories = Array.isArray(response?.data) ? response.data : [];
        const methods = Array.isArray(response?.payment_methods)
          ? response.payment_methods.filter((method) => {
              const code = String(method.method_code || "").toUpperCase();
              return method.is_active !== false &&
                method.is_active !== 0 &&
                method.is_active !== "0" &&
                !code.includes("CREDIT") &&
                code !== "CHEQUE" &&
                code !== "CHECK";
            })
          : [];
        options = {
          categories,
          methods,
          branchPaymentMethods: [],
          commonMethods: [],
          defaultCategoryId: Number(categories[0]?.id || 0),
          defaultPaymentMethodId: methods.some(
            (method) => Number(method.id) === Number(response.cash_payment_method_id),
          )
            ? Number(response.cash_payment_method_id)
            : Number(methods[0]?.id || 0),
          defaultPaymentMethodMode: "branch",
        };
        if (!categories.length || !methods.length) {
          throw new Error("Configure an expense category and payment method first.");
        }
        setExpenseOptions(options);
      }

      const available = mode === "weekly"
        ? Number(paymentSummary?.available_to_pay || 0)
        : Number(paymentDetails?.summary?.available_to_pay || 0);
      setPayoutMode(mode);
      setPayoutForm({
        paidOn: dateOnly(new Date()),
        amount: available.toFixed(2),
        expenseGroupId: String(options.defaultCategoryId),
        paymentMethodId: String(options.defaultPaymentMethodId ?? ""),
        sharedMethodKey: String(options.defaultSharedMethodKey || ""),
        paymentMethodMode: options.defaultPaymentMethodMode,
        branchPaymentMethodIds: Object.fromEntries(
          (options.branchPaymentMethods || []).map((branch) => [
            branch.branchId,
            String(branch.defaultPaymentMethodId),
          ]),
        ),
      });
      setPayoutModalOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load expense options.");
    }
  }

  async function saveEarning(event) {
    event.preventDefault();
    const amount = Number(earningForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter an amount greater than zero.");
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/sales/service-laborers/${selectedLaborer.id}/earnings`, {
        method: "POST",
        body: {
          branch_id: branchId,
          work_date: earningForm.workDate,
          amount,
          description: earningForm.description.trim() || null,
        },
      });
      toast.success("Daily earnings recorded.");
      setEarningModalOpen(false);
      await Promise.all([loadPaymentDetails(), loadLaborers()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record earnings.");
    } finally {
      setSaving(false);
    }
  }

  async function savePayout(event) {
    event.preventDefault();
    const amount = Number(payoutForm.amount);
    const available = payoutMode === "weekly"
      ? Number(paymentSummary?.available_to_pay || 0)
      : Number(paymentDetails?.summary?.available_to_pay || 0);
    if (available <= 0 || (payoutMode === "laborer" &&
      (!Number.isFinite(amount) || amount <= 0 || amount > available))) {
      toast.error("Enter a payout amount within the available balance.");
      return;
    }
    const sharedMethod = payoutMode === "weekly" && paymentScope === "organization"
      ? expenseOptions?.commonMethods?.find((method) => method.key === payoutForm.sharedMethodKey)
      : null;
    if (
      payoutMode === "weekly" &&
      paymentScope === "organization" &&
      payoutForm.paymentMethodMode === "shared" &&
      !sharedMethod
    ) {
      toast.error("Choose one payment method available across the organization.");
      return;
    }
    setSaving(true);
    try {
      const response = await apiRequest(
        payoutMode === "weekly"
          ? "/sales/service-laborer-payments/payouts"
          : `/sales/service-laborers/${selectedLaborer.id}/payouts`,
        {
        method: "POST",
        body: {
          week_start: dateOnly(weekStart),
          paid_on: payoutForm.paidOn,
          expense_group_id: Number(payoutForm.expenseGroupId),
          ...(payoutMode === "weekly" && paymentScope === "organization"
            ? payoutForm.paymentMethodMode === "shared"
              ? {
                  scope: "organization",
                  payment_method_mode: "shared",
                  branch_payment_methods: Object.entries(sharedMethod.branchPaymentMethodIds).map(
                    ([branchIdValue, paymentMethodId]) => ({
                      branch_id: Number(branchIdValue),
                      payment_method_id: Number(paymentMethodId),
                    }),
                  ),
                }
              : {
                  scope: "organization",
                  payment_method_mode: "per_branch",
                  branch_payment_methods: Object.entries(payoutForm.branchPaymentMethodIds).map(
                    ([branchIdValue, paymentMethodId]) => ({
                      branch_id: Number(branchIdValue),
                      payment_method_id: Number(paymentMethodId),
                    }),
                  ),
                }
            : {
                scope: "branch",
                branch_id: branchId,
                payment_method_id: Number(payoutForm.paymentMethodId),
                ...(payoutMode === "laborer" ? { amount } : {}),
              }),
        },
      });
      toast.success(
        response?.pending_approval
          ? "Payout submitted for approval. It will count as paid when approved."
          : payoutMode === "weekly"
            ? paymentScope === "organization"
              ? "Organization-wide payouts recorded as expenses."
              : "Weekly payouts recorded as expenses."
            : "Payout recorded as an expense.",
      );
      setPayoutModalOpen(false);
      await Promise.all([loadPaymentDetails(), loadLaborers()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record payout.");
    } finally {
      setSaving(false);
    }
  }

  function changeWeek(offset) {
    setWeekStart((current) => {
      const next = new Date(current);
      next.setDate(next.getDate() + offset * 7);
      return next;
    });
  }

  return (
    <div>
      <PageHeader title="Service labourers" detail="Manage the people selectable when a service is sold. These records are separate from HR employees.">
        <button type="button" className={primaryLinkClass} onClick={startCreate}>Add labourer</button>
      </PageHeader>
      {showCasualPayments ? (
        <section className="theme-panel mb-4 rounded-xl border p-4 shadow-sm">
          <div className="grid gap-4 md:grid-cols-[minmax(14rem,1fr)_minmax(15rem,1fr)]">
            <Field label="Weekly payment scope">
              <select
                className={inputClass}
                value={paymentScope === "organization" ? "organization" : branchId || ""}
                onChange={(event) => {
                  setExpenseOptions(null);
                  setPaymentSummary(null);
                  setPaymentDays([]);
                  setWeeklyTotals({});
                  setPaymentScope(event.target.value === "organization" ? "organization" : "branch");
                  if (event.target.value !== "organization") {
                    setBranchId(event.target.value ? Number(event.target.value) : null);
                  }
                }}
              >
                <option value="">Select a branch</option>
                {canPayWholeOrg ? <option value="organization">Whole organization · all active branches</option> : null}
                {activeBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.branch_name || branch.name || `Branch ${branch.id}`}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Week">
              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={() => changeWeek(-1)} aria-label="Previous week">‹</Button>
                <input
                  type="date"
                  className={inputClass}
                  value={dateOnly(weekStart)}
                  onChange={(event) => {
                    if (event.target.value) setWeekStart(mondayOf(new Date(`${event.target.value}T00:00:00`)));
                  }}
                  aria-label="Choose a date in the week"
                />
                <Button variant="ghost" onClick={() => changeWeek(1)} aria-label="Next week">›</Button>
              </div>
            </Field>
          </div>
          {paymentSummary ? (
            <p className="theme-subtext mt-4 text-sm">
              Week: <strong className="theme-heading">{formatDate(dateOnly(weekStart))}</strong>
              {" – "}
              <strong className="theme-heading">{formatDate(dateOnly(weekEnd))}</strong>
            </p>
          ) : null}
          {paymentSummary ? (
            <>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {[
                ["Earned", paymentSummary.earned_total],
                ["Paid", paymentSummary.paid_total],
                ["Awaiting approval", paymentSummary.pending_total],
                ["Unpaid balance", paymentSummary.outstanding_total],
                ["Available to pay", paymentSummary.available_to_pay],
              ].map(([label, amount]) => (
                <div key={label} className="theme-panel rounded-lg border p-3">
                  <p className="theme-subtext text-xs">{label}</p>
                  <p className="theme-heading mt-1 font-semibold">{money(amount)}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
              <Field label="Filter weekly view by labourer">
                <select
                  className={inputClass}
                  value={weeklyLaborerFilter}
                  onChange={(event) => setWeeklyLaborerFilter(event.target.value)}
                >
                  <option value="">All labourers</option>
                  {laborers.map((laborer) => (
                    <option key={laborer.id} value={laborer.id}>{laborer.fullName}</option>
                  ))}
                </select>
              </Field>
              <Button
                variant="teal"
                disabled={Number(paymentSummary.available_to_pay || 0) <= 0}
                onClick={() => void openPayout("weekly")}
              >
                Pay now / Mark as paid
              </Button>
            </div>
            <p className="theme-subtext mt-2 text-xs">
              {paymentScope === "organization"
                ? "The weekly action records separate branch-scoped payouts and expenses. Use one payment method across the organization or choose one per branch; no money is transferred automatically."
                : "The weekly action records a payout and expense for each labourer using the selected payment method; it does not transfer money automatically."}
            </p>
            {paymentScope === "organization" && paymentSummary?.branches?.length ? (
              <section className="theme-panel mt-4 rounded-lg border p-3">
                <h3 className="theme-heading mb-2 font-semibold">Branch balances</h3>
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {paymentSummary.branches.map((branch) => (
                    <div key={branch.branch_id} className="flex items-center justify-between gap-3 text-sm">
                      <span className="theme-heading">{branch.branch_name}</span>
                      <span className="theme-subtext">
                        Available {money(branch.available_to_pay)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
            <section className="theme-panel mt-4 rounded-lg border p-3">
              <h3 className="theme-heading mb-2 font-semibold">Daily earnings · Monday to Sunday</h3>
              <div className="divide-y">
                {weeklyDayRows.map((day) => {
                  const isExpanded = expandedDay === day.date;
                  return (
                    <div key={day.date}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 py-3 text-left"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedDay(isExpanded ? "" : day.date)}
                      >
                        <span>
                          <strong className="theme-heading">{day.day_name}</strong>
                          <span className="theme-subtext ml-2 text-sm">{formatDate(day.date)}</span>
                        </span>
                        <span className="flex items-center gap-3">
                          <span className="theme-subtext text-xs">
                            {weeklyLaborerFilter
                              ? laborers.find((laborer) => String(laborer.id) === weeklyLaborerFilter)?.fullName || "Selected labourer"
                              : `${day.laborer_count} labourer${day.laborer_count === 1 ? "" : "s"}`}
                          </span>
                          <strong className="theme-heading">{money(day.visibleTotal)}</strong>
                          <span aria-hidden="true">{isExpanded ? "−" : "+"}</span>
                        </span>
                      </button>
                      {isExpanded ? (
                        <div className="border-t pb-2">
                          {day.visibleLaborers.length ? day.visibleLaborers.map((row) => {
                            const laborer = laborers.find((entry) => entry.id === Number(row.laborer_id))
                              || { id: Number(row.laborer_id), fullName: row.full_name };
                            return (
                              <div key={`${row.branch_id}-${row.laborer_id}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                                <span className="theme-heading">
                                  {row.full_name}
                                  {paymentScope === "organization" ? (
                                    <span className="theme-subtext ml-2 text-xs">{row.branch_name}</span>
                                  ) : null}
                                </span>
                                <span className="flex items-center gap-3">
                                  <strong>{money(row.earned_total)}</strong>
                                  <Button variant="ghost" onClick={() => void openPayments(laborer)}>
                                    View payments
                                  </Button>
                                </span>
                              </div>
                            );
                          }) : (
                            <p className="theme-subtext py-2 text-sm">
                              {weeklyLaborerFilter
                                ? "No earnings recorded for this labourer on this day."
                                : "No earnings recorded for this day."}
                            </p>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
            </>
          ) : (
            <p className="theme-subtext mt-3 text-sm">Select a branch to view weekly earnings and payouts.</p>
          )}
        </section>
      ) : null}
      <div className="mb-4">
        <SpaSearch aria-label="Search labourers" placeholder="Search name or phone" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {loading ? (
        <p className="theme-subtext py-8 text-center text-sm">Loading labourers…</p>
      ) : loadError ? (
        <Empty
          title="Could not load labourers"
          detail={loadError}
          action={<Button variant="ghost" onClick={() => void loadLaborers()}>Try again</Button>}
        />
      ) : visibleLaborers.length === 0 ? (
        <Empty
          title={laborers.length ? "No matching labourers" : "No labourers registered"}
          detail={laborers.length ? "Try another name or phone number." : "Add a service labourer to make them selectable in POS service sales."}
          action={!laborers.length ? <button type="button" className={primaryLinkClass} onClick={startCreate}>Add labourer</button> : null}
        />
      ) : (
        <Table
          columns={showCasualPayments
            ? ["Name", "Phone", "Branches", "Earned", "Paid", "Due", "Status", ""]
            : ["Name", "Phone", "Status", ""]}
          rows={visibleLaborers}
          rowKey={(laborer) => laborer.id}
          card={(laborer) => (
            <>
              <p className="theme-heading font-semibold">{laborer.fullName}</p>
              <p className="theme-subtext mt-1 text-sm">{laborer.phone || "No phone number"}</p>
              {showCasualPayments ? (
                <>
                  <p className="theme-subtext mt-1 text-sm">
                    {laborer.isOrgWide ? "All organization branches" : laborer.branchNames.join(", ") || "No branches assigned"}
                  </p>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
                    <span>Earned {money(weeklyTotals[laborer.id]?.earned_total)}</span>
                    <span>Paid {money(weeklyTotals[laborer.id]?.paid_total)}</span>
                    <span>Due {money(weeklyTotals[laborer.id]?.outstanding_total)}</span>
                  </div>
                </>
              ) : null}
              <div className="mt-3 flex items-center justify-between">
                <Badge tone={laborer.active ? "green" : "slate"}>{laborer.active ? "Active" : "Inactive"}</Badge>
                <div className="flex gap-2">
                  {showCasualPayments ? <Button variant="ghost" onClick={() => void openPayments(laborer)}>Weekly payments</Button> : null}
                  <Button variant="ghost" onClick={() => startEdit(laborer)}>Edit</Button>
                  {laborer.active ? <Button variant="danger" onClick={() => void deleteLaborer(laborer)}>Delete</Button> : null}
                  {!laborer.active ? <Button variant="teal" onClick={() => void activate(laborer)}>Activate</Button> : null}
                </div>
              </div>
            </>
          )}
          render={(laborer) => (
            <tr key={laborer.id} className="border-b border-slate-50">
              <td className="px-4 py-3 font-medium">{laborer.fullName}</td>
              <td className="px-4 py-3">{laborer.phone || "—"}</td>
              {showCasualPayments ? (
                <>
                  <td className="px-4 py-3">{laborer.isOrgWide ? "All branches" : laborer.branchNames.join(", ") || "—"}</td>
                  <td className="px-4 py-3">{money(weeklyTotals[laborer.id]?.earned_total)}</td>
                  <td className="px-4 py-3">{money(weeklyTotals[laborer.id]?.paid_total)}</td>
                  <td className="px-4 py-3">{money(weeklyTotals[laborer.id]?.outstanding_total)}</td>
                </>
              ) : null}
              <td className="px-4 py-3"><Badge tone={laborer.active ? "green" : "slate"}>{laborer.active ? "Active" : "Inactive"}</Badge></td>
              <td className="px-4 py-3 text-right">
                {showCasualPayments ? <Button variant="ghost" onClick={() => void openPayments(laborer)}>Payments</Button> : null}
                <Button variant="ghost" onClick={() => startEdit(laborer)}>Edit</Button>
                {laborer.active ? <Button className="ml-2" variant="danger" onClick={() => void deleteLaborer(laborer)}>Delete</Button> : null}
                {!laborer.active ? <Button className="ml-2" variant="teal" onClick={() => void activate(laborer)}>Activate</Button> : null}
              </td>
            </tr>
          )}
        />
      )}
      {modalOpen ? (
        <Modal title={editing ? "Edit labourer" : "Add labourer"} onClose={() => setModalOpen(false)}>
          <form onSubmit={save} className="space-y-4">
            <Field label="Full name">
              <input className={inputClass} value={form.fullName} onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))} autoFocus required maxLength={150} />
            </Field>
            <Field label="Phone (optional)">
              <input className={inputClass} type="tel" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} maxLength={50} />
            </Field>
            {showCasualPayments ? (
              <section className="theme-panel rounded-lg border p-3">
                <p className="theme-heading mb-2 text-sm font-semibold">Branch availability</p>
                <label className="theme-heading flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.isOrgWide}
                    disabled={!canManageOrgWide}
                    onChange={(event) => setForm((current) => ({ ...current, isOrgWide: event.target.checked }))}
                  />
                  <span>
                    Available across all organization branches
                    <span className="theme-subtext mt-0.5 block text-xs">Includes branches added later.</span>
                  </span>
                </label>
                {!canManageOrgWide ? (
                  <p className="theme-subtext mt-2 text-xs">
                    Only organization-wide users can change this setting.
                  </p>
                ) : null}
                {!form.isOrgWide ? (
                  <div className="mt-3 space-y-2">
                    {branches.map((branch) => {
                      const id = Number(branch.id);
                      return (
                        <label key={id} className="theme-heading flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={form.branchIds.includes(id)}
                            onChange={(event) => setForm((current) => ({
                              ...current,
                              branchIds: event.target.checked
                                ? [...new Set([...current.branchIds, id])]
                                : current.branchIds.filter((branchIdValue) => branchIdValue !== id),
                            }))}
                          />
                          {branch.branch_name || branch.name || `Branch ${id}`}
                        </label>
                      );
                    })}
                    {!branches.length ? <p className="theme-subtext text-sm">No active branches are available.</p> : null}
                  </div>
                ) : null}
              </section>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save labourer"}</Button>
            </div>
          </form>
        </Modal>
      ) : null}
      {showCasualPayments && paymentModalOpen && selectedLaborer ? (
        <Modal
          title={`${selectedLaborer.fullName} · weekly payments`}
          onClose={() => setPaymentModalOpen(false)}
          wide
        >
          <div className="space-y-4">
            <p className="theme-subtext text-sm">
              Week starting {formatDate(dateOnly(weekStart))}. Daily amounts are earned wages; settlements are recorded separately as expenses.
            </p>
            {paymentLoading ? (
              <p className="theme-subtext py-6 text-center text-sm">Loading payment history…</p>
            ) : paymentDetails ? (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ["Earned", paymentDetails.summary?.earned_total],
                    ["Paid", paymentDetails.summary?.paid_total],
                    ["Pending", paymentDetails.summary?.pending_total],
                    ["Available", paymentDetails.summary?.available_to_pay],
                  ].map(([label, amount]) => (
                    <div key={label} className="theme-panel rounded-lg border p-3">
                      <p className="theme-subtext text-xs">{label}</p>
                      <p className="theme-heading mt-1 font-semibold">{money(amount)}</p>
                    </div>
                  ))}
                </div>
                {paymentScope === "branch" ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => {
                        const today = new Date();
                        const end = new Date(weekStart);
                        end.setDate(end.getDate() + 6);
                        const workDate = today < weekStart ? weekStart : today > end ? end : today;
                        setEarningForm({ workDate: dateOnly(workDate), amount: "", description: "" });
                        setEarningModalOpen(true);
                      }}
                    >
                      Add daily earnings
                    </Button>
                    <Button
                      variant="teal"
                      disabled={Number(paymentDetails.summary?.available_to_pay || 0) <= 0}
                      onClick={() => void openPayout()}
                    >
                      Settle available wages
                    </Button>
                  </div>
                ) : (
                  <p className="theme-subtext text-sm">
                    Switch to a branch to add earnings or settle this labourer individually.
                  </p>
                )}
                <div className="grid gap-4 md:grid-cols-2">
                  <section className="theme-panel rounded-lg border p-3">
                    <h3 className="theme-heading mb-2 font-semibold">Daily earnings</h3>
                    {paymentDetails.earnings.length ? paymentDetails.earnings.map((earning) => (
                      <div key={earning.id} className="flex justify-between gap-3 border-t py-2 text-sm">
                        <div>
                          <p className="theme-heading">{formatDate(earning.work_date)}</p>
                          <p className="theme-subtext">
                            {earning.description || "Daily wages"}
                            {paymentScope === "organization" ? ` · ${earning.branch_name}` : ""}
                          </p>
                        </div>
                        <strong>{money(earning.amount)}</strong>
                      </div>
                    )) : <p className="theme-subtext py-2 text-sm">No earnings recorded for this week.</p>}
                  </section>
                  <section className="theme-panel rounded-lg border p-3">
                    <h3 className="theme-heading mb-2 font-semibold">Weekly payouts</h3>
                    {paymentDetails.payouts.length ? paymentDetails.payouts.map((payout) => (
                      <div key={payout.id} className="flex justify-between gap-3 border-t py-2 text-sm">
                        <div>
                          <p className="theme-heading">{formatDate(payout.paid_on)}</p>
                          <p className="theme-subtext">
                            {payout.status === "pending" ? "Awaiting expense approval" : payout.status}
                            {paymentScope === "organization" ? ` · ${payout.branch_name}` : ""}
                            {payout.payment_method_name ? ` · ${payout.payment_method_name}` : ""}
                          </p>
                        </div>
                        <strong>{money(payout.amount)}</strong>
                      </div>
                    )) : <p className="theme-subtext py-2 text-sm">No payouts recorded for this week.</p>}
                  </section>
                </div>
              </>
            ) : (
              <Empty
                title="Payment history unavailable"
                detail="Retry loading this labourer's weekly records."
                action={<Button variant="ghost" onClick={() => void loadPaymentDetails()}>Try again</Button>}
              />
            )}
          </div>
        </Modal>
      ) : null}
      {showCasualPayments && paymentScope === "branch" && earningModalOpen ? (
        <Modal title="Record daily earnings" onClose={() => setEarningModalOpen(false)}>
          <form onSubmit={saveEarning} className="space-y-4">
            <Field label="Work date">
              <input
                className={inputClass}
                type="date"
                min={dateOnly(weekStart)}
                max={dateOnly(new Date(weekStart.getTime() + 6 * 86400000))}
                value={earningForm.workDate}
                onChange={(event) => setEarningForm((current) => ({ ...current, workDate: event.target.value }))}
                required
              />
            </Field>
            <Field label="Amount earned">
              <input
                className={inputClass}
                type="number"
                min="0.01"
                step="0.01"
                value={earningForm.amount}
                onChange={(event) => setEarningForm((current) => ({ ...current, amount: event.target.value }))}
                required
              />
            </Field>
            <Field label="Note (optional)">
              <input
                className={inputClass}
                value={earningForm.description}
                onChange={(event) => setEarningForm((current) => ({ ...current, description: event.target.value }))}
                maxLength={200}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEarningModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save earnings"}</Button>
            </div>
          </form>
        </Modal>
      ) : null}
      {showCasualPayments && payoutModalOpen && expenseOptions ? (
        <Modal
          title={payoutMode === "weekly"
            ? paymentScope === "organization"
              ? "Mark organization-wide wages as paid"
              : "Mark weekly wages as paid"
            : "Settle weekly wages"}
          onClose={() => setPayoutModalOpen(false)}
        >
          <form onSubmit={savePayout} className="space-y-4">
            <p className="theme-subtext text-sm">
              {payoutMode === "weekly"
                ? paymentScope === "organization"
                  ? `This records payments across active organization branches for ${formatDate(dateOnly(weekStart))} – ${formatDate(dateOnly(weekEnd))}.`
                  : `This records payments for all labourers with an unpaid balance for ${formatDate(dateOnly(weekStart))} – ${formatDate(dateOnly(weekEnd))}.`
                : `Available to pay: ${money(paymentDetails?.summary?.available_to_pay)}. The payout will also be recorded in expenses.`}
            </p>
            <Field label="Paid on">
              <input
                className={inputClass}
                type="date"
                value={payoutForm.paidOn}
                onChange={(event) => setPayoutForm((current) => ({ ...current, paidOn: event.target.value }))}
                required
              />
            </Field>
            {payoutMode === "laborer" ? (
              <Field label="Payout amount">
                <input
                  className={inputClass}
                  type="number"
                  min="0.01"
                  max={paymentDetails?.summary?.available_to_pay || undefined}
                  step="0.01"
                  value={payoutForm.amount}
                  onChange={(event) => setPayoutForm((current) => ({ ...current, amount: event.target.value }))}
                  required
                />
              </Field>
            ) : (
              <div className="theme-panel rounded-lg border p-3 text-sm">
                <span className="theme-subtext">Weekly unpaid amount: </span>
                <strong className="theme-heading">{money(paymentSummary?.available_to_pay)}</strong>
                <p className="theme-subtext mt-1 text-xs">
                  {paymentScope === "organization"
                    ? "Separate payout and expense entries will be created for each labourer and branch."
                    : "A separate payout and expense entry will be created for each labourer."}
                </p>
              </div>
            )}
            <Field label="Expense category">
              <select
                className={inputClass}
                value={payoutForm.expenseGroupId}
                onChange={(event) => setPayoutForm((current) => ({ ...current, expenseGroupId: event.target.value }))}
                required
              >
                {expenseOptions.categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.group_name || category.name}</option>
                ))}
              </select>
            </Field>
            {payoutMode === "weekly" && paymentScope === "organization" ? (
              <>
                <Field label="Payment method selection">
                  <select
                    className={inputClass}
                    value={payoutForm.paymentMethodMode}
                    onChange={(event) => setPayoutForm((current) => ({
                      ...current,
                      paymentMethodMode: event.target.value,
                    }))}
                  >
                    <option value="shared" disabled={!expenseOptions.commonMethods.length}>
                      Use one method for all branches
                    </option>
                    <option value="per_branch">Choose a method for each branch</option>
                  </select>
                </Field>
                {!expenseOptions.commonMethods.length ? (
                  <p className="theme-subtext text-xs">
                    No single organization-wide method is available for every branch with unpaid wages. Choose a method per branch.
                  </p>
                ) : null}
                {payoutForm.paymentMethodMode === "shared" ? (
                  <Field label="Payment method for all branches">
                    <select
                      className={inputClass}
                      value={payoutForm.sharedMethodKey}
                      onChange={(event) => setPayoutForm((current) => ({
                        ...current,
                        sharedMethodKey: event.target.value,
                      }))}
                      required
                    >
                      {expenseOptions.commonMethods.map((method) => (
                        <option key={method.key} value={method.key}>{method.method_name || method.method_code}</option>
                      ))}
                    </select>
                  </Field>
                ) : (
                  <div className="space-y-3">
                    {expenseOptions.branchPaymentMethods.map((branch) => (
                      <Field key={branch.branchId} label={`Payment method · ${branch.branchName}`}>
                        <select
                          className={inputClass}
                          value={payoutForm.branchPaymentMethodIds[branch.branchId] || ""}
                          onChange={(event) => setPayoutForm((current) => ({
                            ...current,
                            branchPaymentMethodIds: {
                              ...current.branchPaymentMethodIds,
                              [branch.branchId]: event.target.value,
                            },
                          }))}
                          required
                        >
                          {branch.methods.map((method) => (
                            <option key={method.id} value={method.id}>{method.method_name || method.method_code}</option>
                          ))}
                        </select>
                      </Field>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <Field label="Payment method">
                <select
                  className={inputClass}
                  value={payoutForm.paymentMethodId}
                  onChange={(event) => setPayoutForm((current) => ({ ...current, paymentMethodId: event.target.value }))}
                  required
                >
                  {expenseOptions.methods.map((method) => (
                    <option key={method.id} value={method.id}>{method.method_name || method.method_code}</option>
                  ))}
                </select>
              </Field>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPayoutModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : payoutMode === "weekly" ? "Record as paid" : "Record payout"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
