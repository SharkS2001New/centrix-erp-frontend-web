"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api";
import { downloadExcelFromRows } from "@/lib/spreadsheet";
import { toast } from "@/lib/toast";
import { useAuth } from "@/contexts/auth-context";
import { useConfirm } from "@/lib/use-confirm";
import {
  casualLaborerWeekStatus,
  casualWeekStatus,
  earningsForWeekday,
  hasCasualWeekActivity,
  mondayOf,
  weeksForMonth,
} from "@/lib/casual-payments";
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
  textAreaClass,
} from "@/components/spa/ui";

function mapLaborer(row) {
  const branches = Array.isArray(row.branches) ? row.branches : [];
  return {
    id: Number(row.id),
    fullName: String(row.full_name || ""),
    phone: String(row.phone || ""),
    idNumber: String(row.id_number || ""),
    levelId: row.level_id ? Number(row.level_id) : "",
    levelName: String(row.level_name || ""),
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

function monthValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function datesBetween(start, end) {
  const rows = [];
  const cursor = new Date(`${start}T00:00:00`);
  const last = new Date(`${end}T00:00:00`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(last.getTime()) || cursor > last) {
    return rows;
  }
  while (cursor <= last && rows.length < 93) {
    rows.push(dateOnly(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return rows;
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

function payoutStatusTone(status) {
  if (status === "Paid") return "green";
  if (status === "Unpaid") return "amber";
  if (status === "Partially paid") return "blue";
  return "slate";
}

export function ServiceLaborersScreen({
  enableCasualPayments = false,
  casualPaymentsOnly = false,
}) {
  const confirm = useConfirm();
  const { isOrgWide, isOrgAdmin, hasPermission, capabilities } = useAuth();
  const casualEarningsSetting = capabilities?.casual_earnings_enabled;
  const casualPaymentsEnabled = enableCasualPayments && (
    casualEarningsSetting == null ||
    casualEarningsSetting === true ||
    casualEarningsSetting === 1 ||
    casualEarningsSetting === "1" ||
    String(casualEarningsSetting).toLowerCase() === "true"
  );
  const showCasualPayments = casualPaymentsOnly && casualPaymentsEnabled;
  const showBranchAssignment = casualPaymentsEnabled;
  const canManageOrgWide = isOrgWide();
  const canPayWholeOrg = isOrgWide() && isOrgAdmin();
  const canPayCasuals = isOrgAdmin() ||
    hasPermission("admin.manage") ||
    hasPermission("accounting.manage") ||
    hasPermission("centrix_as_mobile.casual_payouts.create");
  const [laborers, setLaborers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ fullName: "", phone: "", idNumber: "", levelId: "", branchIds: [], isOrgWide: false });
  const [levels, setLevels] = useState([]);
  const [levelName, setLevelName] = useState("");
  const [periodStart, setPeriodStart] = useState(() => dateOnly(mondayOf(new Date())));
  const [periodEnd, setPeriodEnd] = useState(() => dateOnly(new Date()));
  const [branchId, setBranchId] = useState(null);
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
  const [monthStart, setMonthStart] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [paymentWeeks, setPaymentWeeks] = useState([]);
  const [paymentScope, setPaymentScope] = useState("branch");
  const [selectedWeekStart, setSelectedWeekStart] = useState("");
  const [customDateOpen, setCustomDateOpen] = useState(false);
  const [customDate, setCustomDate] = useState("");
  const [selectedWeekday, setSelectedWeekday] = useState("");
  const [paymentDetails, setPaymentDetails] = useState(null);
  const [selectedLaborer, setSelectedLaborer] = useState(null);
  const [laborerDetailsPage, setLaborerDetailsPage] = useState(null);
  const [selectedPayoutWeek, setSelectedPayoutWeek] = useState(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [earningModalOpen, setEarningModalOpen] = useState(false);
  const [payoutModalOpen, setPayoutModalOpen] = useState(false);
  const [payoutMode, setPayoutMode] = useState("laborer");
  const [expenseOptions, setExpenseOptions] = useState(null);
  const [earningForm, setEarningForm] = useState({
    laborerId: "",
    workDate: "",
    amount: "",
    description: "",
  });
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
      const branchesResponse = showBranchAssignment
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
      const levelsResponse = await apiRequest("/sales/service-laborer-levels");
      setLevels(Array.isArray(levelsResponse?.data) ? levelsResponse.data : []);
      const response = await apiRequest("/sales/service-laborers", {
        searchParams: {
          include_inactive: 1,
          ...(paymentScope === "organization" ? { scope: "organization" } : {}),
          ...(paymentScope === "branch" && selectedBranchId ? { branch_id: selectedBranchId } : {}),
        },
      });
      if (!Array.isArray(response?.data)) {
        throw new Error("Unexpected service casuals response.");
      }
      setLaborers(response.data.map(mapLaborer));
      setBranches(branchRows);
      setBranchId(selectedBranchId);
      if (showCasualPayments && (paymentScope === "organization" || selectedBranchId)) {
        const summary = await apiRequest("/sales/service-laborer-payments", {
          searchParams: {
            period_start: periodStart,
            period_end: periodEnd,
            scope: paymentScope,
            ...(paymentScope === "branch" ? { branch_id: selectedBranchId } : {}),
          },
        });
        if (!Array.isArray(summary?.data) || !Array.isArray(summary?.days) || !summary?.summary) {
          throw new Error("Unexpected casual payments response.");
        }
        setPaymentWeeks([{
          weekStart: new Date(`${periodStart}T00:00:00`),
          weekEnd: new Date(`${periodEnd}T00:00:00`),
          weekNumber: 1,
          summary: { ...summary.summary, branches: summary.branches || [] },
          data: summary.data,
          days: summary.days,
        }]);
      } else {
        setPaymentWeeks([]);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load casuals.";
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [branchId, paymentScope, periodEnd, periodStart, showBranchAssignment, showCasualPayments]);

  useEffect(() => {
    void loadLaborers();
  }, [loadLaborers]);

  const visibleLaborers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return laborers.filter((laborer) =>
      !term ||
      laborer.fullName.toLowerCase().includes(term) ||
      laborer.phone.toLowerCase().includes(term) ||
      laborer.idNumber.toLowerCase().includes(term),
    );
  }, [laborers, search]);
  const activeBranches = useMemo(
    () => branches.filter((branch) =>
      branch.is_active == null || !["0", "false"].includes(String(branch.is_active).toLowerCase()),
    ),
    [branches],
  );
  const weeksWithActivity = useMemo(
    () => paymentWeeks.filter((week) => hasCasualWeekActivity(week.summary)),
    [paymentWeeks],
  );
  const visiblePaymentWeeks = paymentWeeks;
  const weekdayEntries = useMemo(
    () => selectedWeekday
      ? earningsForWeekday(visiblePaymentWeeks, selectedWeekday)
      : [],
    [selectedWeekday, visiblePaymentWeeks],
  );

  function startCreate() {
    setEditing(null);
    setForm({
      fullName: "",
      phone: "",
      idNumber: "",
      levelId: levels[0]?.id ? String(levels[0].id) : "",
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
      idNumber: laborer.idNumber,
      levelId: laborer.levelId ? String(laborer.levelId) : "",
      branchIds: laborer.branchIds,
      isOrgWide: laborer.isOrgWide,
    });
    setModalOpen(true);
  }

  async function save(event) {
    event.preventDefault();
    const fullName = form.fullName.trim();
    if (!fullName) {
      toast.error("Enter the casual name.");
      return;
    }
    if (!form.phone.trim() || !form.idNumber.trim() || !form.levelId) {
      toast.error("Enter the casual phone number, ID number, and level.");
      return;
    }
    if (showBranchAssignment && !form.isOrgWide && form.branchIds.length === 0) {
      toast.error("Select at least one branch or make the casual organization-wide.");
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
          phone: form.phone.trim(),
          id_number: form.idNumber.trim(),
          level_id: Number(form.levelId),
          ...(showBranchAssignment
            ? {
                branch_ids: form.isOrgWide ? [] : form.branchIds,
                is_org_wide: form.isOrgWide,
                ...(editing ? { is_active: editing.active } : {}),
              }
            : {}),
        },
      });
      toast.success(editing ? "Casual updated." : "Casual added.");
      setModalOpen(false);
      setEditing(null);
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save casual.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteLaborer(laborer) {
    const confirmed = await confirm({
      title: "Delete casual?",
      message: `Delete ${laborer.fullName || "this casual"} from service selling? This deactivates the casual; historical sales are retained.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed) return;

    try {
      await apiRequest(`/sales/service-laborers/${laborer.id}`, { method: "DELETE" });
      toast.success("Casual deleted and marked inactive.");
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete casual.");
    }
  }

  async function activate(laborer) {
    try {
      await apiRequest(`/sales/service-laborers/${laborer.id}`, {
        method: "PATCH",
        body: { is_active: true },
      });
      toast.success("Casual activated.");
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not activate casual.");
    }
  }

  async function saveLevel(event) {
    event.preventDefault();
    const name = levelName.trim();
    if (!name) {
      toast.error("Enter the casual level name.");
      return;
    }
    setSaving(true);
    try {
      await apiRequest("/sales/service-laborer-levels", {
        method: "POST",
        body: { name },
      });
      setLevelName("");
      toast.success("Casual level added.");
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save casual level.");
    } finally {
      setSaving(false);
    }
  }

  async function loadPaymentDetails(laborerId = selectedLaborer?.id, detailsWeekStart = weekStart) {
    if (!laborerId || (paymentScope === "branch" && !branchId)) return;
    setPaymentLoading(true);
    try {
      const details = await apiRequest(`/sales/service-laborers/${laborerId}/payments`, {
        searchParams: {
          period_start: periodStart,
          period_end: periodEnd,
          scope: paymentScope,
          ...(paymentScope === "branch" ? { branch_id: branchId } : {}),
        },
      });
      if (!Array.isArray(details?.earnings) || !Array.isArray(details?.payouts)) {
        throw new Error("Unexpected casual payment details response.");
      }
      setPaymentDetails(details);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load payment history.");
    } finally {
      setPaymentLoading(false);
    }
  }

  async function openPayments(laborer, detailsWeekStart = weekStart) {
    if (paymentScope === "branch" && !branchId) {
      toast.error("Select a branch to view casual payments.");
      return;
    }
    setWeekStart(new Date(detailsWeekStart));
    setSelectedLaborer(laborer);
    setPaymentDetails(null);
    if (casualPaymentsOnly) {
      setLaborerDetailsPage({
        laborer,
        weekStart: new Date(detailsWeekStart),
      });
    } else {
      setPaymentModalOpen(true);
    }
    await loadPaymentDetails(laborer.id, detailsWeekStart);
  }

  function closeLaborerDetails() {
    setLaborerDetailsPage(null);
    setPaymentDetails(null);
  }

  function startDailyEarning(laborer = null) {
    if (paymentScope !== "branch" || !branchId) {
      toast.error("Select a branch before recording a daily amount.");
      return;
    }
    const today = dateOnly(new Date());
    const workDate = today < periodStart ? periodStart : today > periodEnd ? periodEnd : today;
    setSelectedLaborer(laborer);
    setEarningForm({
      laborerId: laborer ? String(laborer.id) : "",
      workDate,
      amount: "",
      description: "",
    });
    setEarningModalOpen(true);
  }

  async function openPayout(mode = "laborer", payoutWeek = null) {
    try {
      if (!canPayCasuals) {
        toast.error("You do not have permission to pay casual wages.");
        return;
      }
      if (paymentScope === "branch" && !branchId) {
        toast.error("Select a branch before recording a payout.");
        return;
      }
      if (paymentScope === "organization" && mode !== "weekly") {
        toast.error("Select a branch to record an individual payout.");
        return;
      }
      if (mode === "weekly" && !payoutWeek) {
        throw new Error("Select a week before recording a payout.");
      }

      let options = expenseOptions;
      if (mode === "weekly" && paymentScope === "organization") {
        const dueBranches = (payoutWeek?.summary?.branches || []).filter(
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
          const defaultPaymentMethodId = "";
          if (!methods.length) {
            throw new Error(`Configure a payment method for ${branch.branch_name}.`);
          }
          return {
            branchId: Number(branch.branch_id),
            branchName: String(branch.branch_name || `Branch ${branch.branch_id}`),
            methods,
            defaultPaymentMethodId,
            categories: Array.isArray(response?.data) ? response.data : [],
            casualCategory: response?.casual_payment_category || null,
          };
        }));
        const casualCategory = branchPaymentMethods
          .map((branch) => branch.casualCategory)
          .find((category) => Number(category?.id || 0) > 0);
        const categories = casualCategory ? [casualCategory] : [];
        if (!categories.length) {
          throw new Error("Casual payments category is not available.");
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
        const defaultSharedMethodKey = "";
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
        const casualCategory = response?.casual_payment_category || null;
        const categories = casualCategory ? [casualCategory] : [];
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
          defaultPaymentMethodId: "",
          defaultPaymentMethodMode: "branch",
        };
        if (!categories.length || !methods.length) {
          throw new Error("Configure Casual payments and a payment method first.");
        }
        setExpenseOptions(options);
      }

      const available = mode === "weekly"
        ? Number(payoutWeek?.summary?.available_to_pay || 0)
        : Number(paymentDetails?.summary?.available_to_pay || 0);
      setPayoutMode(mode);
      setSelectedPayoutWeek(payoutWeek);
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
    const laborerId = Number(earningForm.laborerId || selectedLaborer?.id || 0);
    if (!Number.isInteger(laborerId) || laborerId <= 0) {
      toast.error("Select a casual.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter an amount greater than zero.");
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/sales/service-laborers/${laborerId}/earnings`, {
        method: "POST",
        body: {
          branch_id: branchId,
          work_date: earningForm.workDate,
          amount,
          description: earningForm.description.trim() || null,
        },
      });
      toast.success("Daily casual amount recorded.");
      setEarningModalOpen(false);
      await Promise.all([
        selectedLaborer ? loadPaymentDetails(laborerId) : Promise.resolve(),
        loadLaborers(),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record earnings.");
    } finally {
      setSaving(false);
    }
  }

  async function savePayout(event) {
    event.preventDefault();
    if (!canPayCasuals) {
      toast.error("You do not have permission to pay casual wages.");
      return;
    }
    const amount = Number(payoutForm.amount);
    const available = payoutMode === "weekly"
      ? Number(selectedPayoutWeek?.summary?.available_to_pay || 0)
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
    if (paymentScope !== "organization" && !payoutForm.paymentMethodId) {
      toast.error("Select the payment method used for this casual payout.");
      return;
    }
    if (
      payoutMode === "weekly" &&
      paymentScope === "organization" &&
      payoutForm.paymentMethodMode === "per_branch" &&
      Object.values(payoutForm.branchPaymentMethodIds || {}).some((value) => !value)
    ) {
      toast.error("Select the payment method used for each branch.");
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
          period_start: periodStart,
          period_end: periodEnd,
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
      setSelectedPayoutWeek(null);
      await Promise.all([
        payoutMode === "laborer" ? loadPaymentDetails() : Promise.resolve(),
        loadLaborers(),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record payout.");
    } finally {
      setSaving(false);
    }
  }

  function renderWeekdayPayments() {
    if (!weekdayEntries.length) {
      return (
        <p className="theme-subtext mt-4 text-sm">
          No casual earnings found for this weekday.
        </p>
      );
    }
    return weekdayEntries.map(({ week, day, laborers: dailyLaborers }) => (
      <section
        key={`${dateOnly(week.weekStart)}-${day.date}`}
        className="theme-panel mt-4 rounded-lg border p-3"
      >
        <h3 className="theme-heading mb-3 font-semibold">
          {day.day_name} · {formatDate(day.date)}
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead>
              <tr className="theme-subtext border-b text-xs">
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Casual</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {dailyLaborers.map((row, index) => {
                const worker = week.data.find(
                  (entry) => Number(entry.laborer_id) === Number(row.laborer_id),
                );
                const status = worker
                  ? casualLaborerWeekStatus(worker)
                  : "Unpaid";
                return (
                  <tr key={`${row.branch_id}-${row.laborer_id}`} className="border-b last:border-b-0">
                    <td className="px-3 py-2">{index + 1}.</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="theme-heading font-medium underline-offset-2 hover:underline"
                        onClick={() => openPayments({
                          id: Number(row.laborer_id),
                          fullName: String(row.full_name || "Casual"),
                          phone: String(worker?.phone || ""),
                          active: worker?.is_active !== false,
                        }, week.weekStart)}
                      >
                        {row.full_name || "Casual"}
                      </button>
                      {paymentScope === "organization" && row.branch_name ? (
                        <span className="theme-subtext ml-2 text-xs">{row.branch_name}</span>
                      ) : null}
                    </td>
                    <td className="theme-heading px-3 py-2 text-right">{money(row.earned_total)}</td>
                    <td className="px-3 py-2"><Badge tone={payoutStatusTone(status)}>{status}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    ));
  }

  if (casualPaymentsOnly && laborerDetailsPage) {
    const detailsWeekStart = laborerDetailsPage.weekStart;
    const earnings = Array.isArray(paymentDetails?.earnings)
      ? paymentDetails.earnings
      : [];
    const amountByDate = new Map();
    const descriptionsByDate = new Map();
    for (const earning of earnings) {
      const date = String(earning.work_date || "").slice(0, 10);
      if (date) {
        amountByDate.set(
          date,
          (amountByDate.get(date) || 0) + Number(earning.amount || 0),
        );
        const description = String(earning.description || "").trim();
        if (description) {
          const descriptions = descriptionsByDate.get(date) || new Set();
          descriptions.add(description);
          descriptionsByDate.set(date, descriptions);
        }
      }
    }
    const dailyRows = datesBetween(periodStart, periodEnd).map((key) => {
      const date = new Date(`${key}T00:00:00`);
      return {
        key,
        label: date.toLocaleDateString(undefined, { weekday: "long" }),
        amount: amountByDate.get(key) || 0,
        description: [...(descriptionsByDate.get(key) || [])].join(" · "),
      };
    });
    const weeklyStatus = paymentDetails
      ? casualLaborerWeekStatus(paymentDetails.summary)
      : "Loading";
    const statusTone = weeklyStatus === "Paid"
      ? "green"
      : weeklyStatus === "Unpaid"
        ? "amber"
        : weeklyStatus === "Partially paid"
          ? "blue"
          : "slate";

    return (
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" onClick={closeLaborerDetails}>
            ← Back to casual payments
          </Button>
          <PageHeader
            title={laborerDetailsPage.laborer.fullName || "Casual"}
            detail={`${formatDate(periodStart)} – ${formatDate(periodEnd)}`}
          />
        </div>
        {paymentLoading ? (
          <p className="theme-subtext py-8 text-center text-sm">Loading payment details…</p>
        ) : paymentDetails ? (
          <>
            <section className="theme-panel rounded-xl border p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="theme-heading text-lg font-semibold">
                    {paymentDetails.laborer?.full_name || laborerDetailsPage.laborer.fullName}
                  </h2>
                  <p className="theme-subtext mt-1 text-sm">
                    {paymentDetails.laborer?.phone || laborerDetailsPage.laborer.phone || "No phone number"}
                    {paymentDetails.laborer?.id_number ? ` · ID ${paymentDetails.laborer.id_number}` : ""}
                    {paymentScope === "organization" ? " · All branches" : ""}
                  </p>
                  <Badge tone={paymentDetails.laborer?.is_active ? "green" : "slate"}>
                    {paymentDetails.laborer?.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>
                <Badge tone={statusTone}>{weeklyStatus}</Badge>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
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
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button onClick={() => startDailyEarning(selectedLaborer, detailsWeekStart)}>
                    Record daily amount
                  </Button>
                  {canPayCasuals ? (
                    <Button
                      variant="teal"
                      disabled={Number(paymentDetails.summary?.available_to_pay || 0) <= 0}
                      onClick={() => void openPayout()}
                    >
                      Settle available wages
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </section>
            <section className="theme-panel rounded-xl border p-4 shadow-sm">
              <h2 className="theme-heading mb-1 font-semibold">Days in this pay period</h2>
              <p className="theme-subtext mb-3 text-xs">
                Settlement status applies to the selected dates; payouts are not allocated to individual days.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <thead>
                    <tr className="theme-subtext border-b text-xs">
                      <th className="px-3 py-2">Day</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2 text-right">Amount earned</th>
                      <th className="px-3 py-2">Period payout status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyRows.map((row) => (
                      <tr key={row.key} className="border-b last:border-b-0">
                        <td className="theme-heading px-3 py-2 font-medium">{row.label}</td>
                        <td className="theme-subtext px-3 py-2">
                          <span>{formatDate(row.key)}</span>
                          {row.description ? (
                            <span className="theme-subtext block text-xs">{row.description}</span>
                          ) : null}
                        </td>
                        <td className="theme-heading px-3 py-2 text-right">{money(row.amount)}</td>
                        <td className="px-3 py-2">
                          <Badge tone={row.amount > 0 ? statusTone : "slate"}>
                            {row.amount > 0 ? weeklyStatus : "No earnings"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="theme-panel rounded-xl border p-4 shadow-sm">
              <h2 className="theme-heading mb-2 font-semibold">Payout transactions</h2>
              {paymentDetails.payouts.length ? (
                <div className="divide-y">
                  {paymentDetails.payouts.map((payout) => (
                    <div key={payout.id} className="flex justify-between gap-3 py-2 text-sm">
                      <div>
                        <p className="theme-heading">{formatDate(payout.paid_on)}</p>
                        <p className="theme-subtext">
                          {payout.status === "pending" ? "Awaiting expense approval" : payout.status}
                          {payout.payment_method_name ? ` · ${payout.payment_method_name}` : ""}
                        </p>
                      </div>
                      <strong>{money(payout.amount)}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="theme-subtext text-sm">No payouts recorded for this period.</p>
              )}
            </section>
          </>
        ) : (
          <Empty
            title="Payment details unavailable"
            detail="Retry loading this casual's records."
            action={<Button variant="ghost" onClick={() => void loadPaymentDetails(
              laborerDetailsPage.laborer.id,
              detailsWeekStart,
            )}>Try again</Button>}
          />
        )}
      </section>
    );
  }

  async function exportPaymentList(format) {
    const rows = (paymentWeeks[0]?.data || [])
      .filter((row) => Number(row.available_to_pay || 0) > 0)
      .map((row) => [
        row.full_name || "",
        row.id_number || "",
        row.phone || "",
        Number(row.available_to_pay || 0).toFixed(2),
      ]);
    if (!rows.length) {
      toast.error("There are no unpaid casual amounts to export.");
      return;
    }
    const header = ["Name", "ID", "Phone number", "Amount"];
    if (format === "excel") {
      await downloadExcelFromRows(
        `casual-payment-list-${periodStart}-to-${periodEnd}.xlsx`,
        "Casual payments",
        [header, ...rows],
      );
      return;
    }
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    doc.setFontSize(14);
    doc.text(`Casual payment list · ${periodStart} to ${periodEnd}`, 40, 40);
    doc.setFontSize(10);
    let y = 68;
    doc.text(header.join("    "), 40, y);
    y += 18;
    for (const row of rows) {
      if (y > 780) {
        doc.addPage();
        y = 40;
      }
      doc.text(row.join("    "), 40, y);
      y += 16;
    }
    doc.save(`casual-payment-list-${periodStart}-to-${periodEnd}.pdf`);
  }

  return (
    <div>
      <PageHeader
        title={casualPaymentsOnly ? "Casual payments" : "Casuals"}
        detail={casualPaymentsOnly
          ? "Choose the pay dates, export the payment list, and settle casual wages."
          : "Register casuals with name, phone, ID number, and level. These records are separate from HR employees."}
      >
        {casualPaymentsOnly ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              disabled={!laborers.some((laborer) => laborer.active)}
              onClick={() => startDailyEarning(null, new Date(`${periodEnd}T00:00:00`))}
            >
              Record payment
            </Button>
            {canPayCasuals ? (
              <Button
                variant="teal"
                disabled={!paymentWeeks.some((week) => Number(week.summary?.available_to_pay || 0) > 0)}
                onClick={() => void openPayout("weekly", paymentWeeks[0])}
              >
                Mark as Paid
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => void exportPaymentList("excel")}>Export Excel</Button>
            <Button variant="ghost" onClick={() => void exportPaymentList("pdf")}>Export PDF</Button>
          </div>
        ) : (
          <button type="button" className={primaryLinkClass} onClick={startCreate}>Add casual</button>
        )}
      </PageHeader>
      {casualPaymentsOnly && !casualPaymentsEnabled ? (
        <Empty
          title="Casual payments are disabled"
          detail="Enable casual earnings in the platform settings for this organization."
        />
      ) : null}
      {casualPaymentsOnly && loadError ? (
        <Empty
          title="Could not load casual payments"
          detail={loadError}
          action={<Button variant="ghost" onClick={() => void loadLaborers()}>Try again</Button>}
        />
      ) : null}
      {showCasualPayments && !loadError ? (
        <section className="theme-panel mb-4 rounded-xl border p-4 shadow-sm">
          <div className="grid gap-4 md:grid-cols-[minmax(14rem,1fr)_minmax(15rem,1fr)_minmax(14rem,1fr)]">
            <Field label="Payment scope">
              <select
                className={inputClass}
                value={paymentScope === "organization" ? "organization" : branchId || ""}
                onChange={(event) => {
                  setExpenseOptions(null);
                  setPaymentWeeks([]);
                  setPaymentScope(event.target.value === "organization" ? "organization" : "branch");
                  if (event.target.value !== "organization") {
                    setBranchId(event.target.value ? Number(event.target.value) : null);
                  } else {
                    setBranchId(null);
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
            <Field label="From">
              <input
                type="date"
                className={inputClass}
                value={periodStart}
                onChange={(event) => setPeriodStart(event.target.value)}
              />
            </Field>
            <Field label="To">
              <input
                type="date"
                className={inputClass}
                value={periodEnd}
                onChange={(event) => setPeriodEnd(event.target.value)}
              />
            </Field>
          </div>
          {visiblePaymentWeeks.length ? visiblePaymentWeeks.map((week) => {
            const summary = week.summary;
            const workers = week.data
              .filter((row) => Number(row.earned_total || 0) > 0)
              .sort((a, b) => String(a.full_name || "").localeCompare(String(b.full_name || "")));
            const status = casualWeekStatus(summary);
            return (
              <details key={dateOnly(week.weekStart)} className="theme-panel mt-4 rounded-lg border p-4">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
                  <span>
                    <span className="theme-heading font-semibold">
                      {formatDate(periodStart)} – {formatDate(periodEnd)}
                    </span>
                    <span className="theme-subtext mt-1 block text-sm">
                      Total payouts: <strong className="theme-heading">{money(summary.earned_total)}</strong>
                    </span>
                  </span>
                  <Badge tone={payoutStatusTone(status)}>{status}</Badge>
                  <span className="theme-subtext text-lg" aria-hidden="true">+</span>
                </summary>
                <div className="mt-4">
                  {workers.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[35rem] text-left text-sm">
                        <thead>
                          <tr className="theme-subtext border-b text-xs">
                            <th className="px-3 py-2">#</th>
                            <th className="px-3 py-2">Casual</th>
                            <th className="px-3 py-2">ID</th>
                            <th className="px-3 py-2 text-right">Amount earned</th>
                            <th className="px-3 py-2 text-right">Available</th>
                            <th className="px-3 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {workers.map((worker, index) => {
                        const laborer = {
                          id: Number(worker.laborer_id),
                          fullName: String(worker.full_name || "Casual"),
                          phone: String(worker.phone || ""),
                          active: worker.is_active !== false && worker.is_active !== 0,
                        };
                        return (
                          <tr key={worker.laborer_id} className="border-b last:border-b-0">
                            <td className="px-3 py-2">{index + 1}.</td>
                            <td className="px-3 py-2">
                              <button
                                type="button"
                                className="theme-heading font-medium underline-offset-2 hover:underline"
                                onClick={() => void openPayments(laborer, week.weekStart)}
                              >
                                {worker.full_name}
                              </button>
                              <button
                                type="button"
                                className="theme-subtext ml-2 text-xs underline underline-offset-2"
                                onClick={() => void openPayments(laborer, week.weekStart)}
                              >
                                Details
                              </button>
                            </td>
                            <td className="theme-subtext px-3 py-2">{worker.id_number || "—"}</td>
                            <td className="theme-heading px-3 py-2 text-right">{money(worker.earned_total)}</td>
                            <td className="px-3 py-2 text-right">{money(worker.available_to_pay)}</td>
                            <td className="px-3 py-2">
                              <Badge tone={payoutStatusTone(casualLaborerWeekStatus(worker))}>
                                {casualLaborerWeekStatus(worker)}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="theme-subtext text-sm">No daily casual amounts recorded for this period.</p>
                  )}
                  <p className="theme-subtext mt-3 text-xs">
                    Payouts are recorded as expenses and may require approval.
                  </p>
                  {paymentScope === "organization" && summary.branches?.length ? (
                    <div className="theme-panel mt-3 rounded-lg border p-3">
                      <h4 className="theme-heading mb-2 text-sm font-semibold">Branch balances</h4>
                      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                        {summary.branches.map((branch) => (
                          <div key={branch.branch_id} className="flex items-center justify-between gap-3 text-sm">
                            <span className="theme-heading">{branch.branch_name}</span>
                            <span className="theme-subtext">Available {money(branch.available_to_pay)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </details>
            );
          }) : (
            <p className="theme-subtext mt-3 text-sm">
              {paymentScope === "branch" && !branchId
                ? "Select a branch to view monthly earnings and payouts."
                : selectedWeekday
                  ? `No casual earnings found for ${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][Number(selectedWeekday) - 1]}.`
                  : "No earnings or payouts for the selected period. Use Record payment to add a daily amount."}
            </p>
          )}
        </section>
      ) : null}
      {!casualPaymentsOnly ? (
        <>
      <div className="mb-4">
        <form onSubmit={saveLevel} className="theme-panel mb-4 flex flex-wrap items-end gap-2 rounded-lg border p-3">
          <Field label="Add casual level">
            <input className={inputClass} value={levelName} onChange={(event) => setLevelName(event.target.value)} maxLength={80} placeholder="Pro, Intern, or another level" />
          </Field>
          <Button type="submit" disabled={saving}>Save level</Button>
          <p className="theme-subtext w-full text-xs">
            {levels.length ? levels.map((level) => level.name).join(" · ") : "Pro and Intern are added automatically."}
          </p>
        </form>
        <SpaSearch aria-label="Search casuals" placeholder="Search name, phone, or ID" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {loading ? (
        <p className="theme-subtext py-8 text-center text-sm">Loading casuals…</p>
      ) : loadError ? (
        <Empty
          title="Could not load casuals"
          detail={loadError}
          action={<Button variant="ghost" onClick={() => void loadLaborers()}>Try again</Button>}
        />
      ) : visibleLaborers.length === 0 ? (
        <Empty
          title={laborers.length ? "No matching casuals" : "No casuals registered"}
          detail={laborers.length ? "Try another name, phone, or ID number." : "Add a casual to make them selectable in POS service sales."}
          action={!laborers.length ? <button type="button" className={primaryLinkClass} onClick={startCreate}>Add casual</button> : null}
        />
      ) : (
        <Table
          columns={showBranchAssignment
            ? ["Name", "Phone", "ID", "Level", "Branches", "Status", ""]
            : ["Name", "Phone", "ID", "Level", "Status", ""]}
          rows={visibleLaborers}
          rowKey={(laborer) => laborer.id}
          card={(laborer) => (
            <>
              <p className="theme-heading font-semibold">{laborer.fullName}</p>
              <p className="theme-subtext mt-1 text-sm">{laborer.phone || "No phone number"}{laborer.idNumber ? ` · ID ${laborer.idNumber}` : ""}{laborer.levelName ? ` · ${laborer.levelName}` : ""}</p>
              {showBranchAssignment ? (
                <>
                  <p className="theme-subtext mt-1 text-sm">
                    {laborer.isOrgWide ? "All organization branches" : laborer.branchNames.join(", ") || "No branches assigned"}
                  </p>
                </>
              ) : null}
              <div className="mt-3 flex items-center justify-between">
                <Badge tone={laborer.active ? "green" : "slate"}>{laborer.active ? "Active" : "Inactive"}</Badge>
                <div className="flex gap-2">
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
              <td className="px-4 py-3">{laborer.idNumber || "—"}</td>
              <td className="px-4 py-3">{laborer.levelName || "—"}</td>
              {showBranchAssignment ? <td className="px-4 py-3">{laborer.isOrgWide ? "All branches" : laborer.branchNames.join(", ") || "—"}</td> : null}
              <td className="px-4 py-3"><Badge tone={laborer.active ? "green" : "slate"}>{laborer.active ? "Active" : "Inactive"}</Badge></td>
              <td className="px-4 py-3 text-right">
                <Button variant="ghost" onClick={() => startEdit(laborer)}>Edit</Button>
                {laborer.active ? <Button className="ml-2" variant="danger" onClick={() => void deleteLaborer(laborer)}>Delete</Button> : null}
                {!laborer.active ? <Button className="ml-2" variant="teal" onClick={() => void activate(laborer)}>Activate</Button> : null}
              </td>
            </tr>
          )}
        />
      )}
      {modalOpen ? (
        <Modal title={editing ? "Edit casual" : "Add casual"} onClose={() => setModalOpen(false)}>
          <form onSubmit={save} className="space-y-4">
            <Field label="Full name">
              <input className={inputClass} value={form.fullName} onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))} autoFocus required maxLength={150} />
            </Field>
            <Field label="Phone number">
              <input className={inputClass} type="tel" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} required maxLength={50} />
            </Field>
            <Field label="ID number">
              <input className={inputClass} value={form.idNumber} onChange={(event) => setForm((current) => ({ ...current, idNumber: event.target.value }))} required maxLength={50} />
            </Field>
            <Field label="Level">
              <select className={inputClass} value={form.levelId} onChange={(event) => setForm((current) => ({ ...current, levelId: event.target.value }))} required>
                <option value="">Select level</option>
                {levels.filter((level) => level.is_active !== false).map((level) => (
                  <option key={level.id} value={level.id}>{level.name}</option>
                ))}
              </select>
            </Field>
            {showBranchAssignment ? (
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
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save casual"}</Button>
            </div>
          </form>
        </Modal>
      ) : null}
        </>
      ) : null}
      {showCasualPayments && paymentModalOpen && selectedLaborer ? (
        <Modal
          title={`${selectedLaborer.fullName} · payments`}
          onClose={() => setPaymentModalOpen(false)}
          wide
        >
          <div className="space-y-4">
            <p className="theme-subtext text-sm">
              {formatDate(periodStart)} – {formatDate(periodEnd)}. Daily amounts are earned wages; settlements are recorded separately as expenses.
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
                    <Button onClick={() => startDailyEarning(selectedLaborer)}>
                      Add daily amount
                    </Button>
                    {canPayCasuals ? (
                      <Button
                        variant="teal"
                        disabled={Number(paymentDetails.summary?.available_to_pay || 0) <= 0}
                        onClick={() => void openPayout()}
                      >
                        Settle available wages
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <p className="theme-subtext text-sm">
                    Switch to a branch to add earnings or settle this casual individually.
                  </p>
                )}
                <div className="grid gap-4 md:grid-cols-2">
                  <section className="theme-panel rounded-lg border p-3">
                    <h3 className="theme-heading mb-2 font-semibold">Daily casual amounts</h3>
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
                    )) : <p className="theme-subtext py-2 text-sm">No earnings recorded for this period.</p>}
                  </section>
                  <section className="theme-panel rounded-lg border p-3">
                    <h3 className="theme-heading mb-2 font-semibold">Payouts</h3>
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
                    )) : <p className="theme-subtext py-2 text-sm">No payouts recorded for this period.</p>}
                  </section>
                </div>
              </>
            ) : (
              <Empty
                title="Payment history unavailable"
                detail="Retry loading this casual's records."
                action={<Button variant="ghost" onClick={() => void loadPaymentDetails()}>Try again</Button>}
              />
            )}
          </div>
        </Modal>
      ) : null}
      {showCasualPayments && paymentScope === "branch" && earningModalOpen ? (
        <Modal title="Record daily casual amount" onClose={() => setEarningModalOpen(false)}>
          <form onSubmit={saveEarning} className="space-y-5">
            <Field label="Casual">
              <select
                className={inputClass}
                value={earningForm.laborerId || selectedLaborer?.id || ""}
                onChange={(event) => {
                  setSelectedLaborer(
                    laborers.find((laborer) => String(laborer.id) === event.target.value) || null,
                  );
                  setEarningForm((current) => ({ ...current, laborerId: event.target.value }));
                }}
                required
              >
                <option value="">Select a casual</option>
                {laborers.filter((laborer) => laborer.active).map((laborer) => (
                  <option key={laborer.id} value={laborer.id}>{laborer.fullName}</option>
                ))}
              </select>
            </Field>
            <Field label="Work date">
              <input
                className={inputClass}
                type="date"
                min={periodStart}
                max={periodEnd}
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
              <textarea
                className={`${textAreaClass} min-h-24 resize-y`}
                value={earningForm.description}
                placeholder="Describe the work done by the casual"
                rows={3}
                onChange={(event) => setEarningForm((current) => ({ ...current, description: event.target.value }))}
                maxLength={200}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEarningModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save amount"}</Button>
            </div>
          </form>
        </Modal>
      ) : null}
      {showCasualPayments && canPayCasuals && payoutModalOpen && expenseOptions ? (
        <Modal
          title={payoutMode === "weekly"
            ? paymentScope === "organization"
              ? "Mark organization-wide wages as paid"
              : "Mark period wages as paid"
            : "Settle period wages"}
          onClose={() => {
            setPayoutModalOpen(false);
            setSelectedPayoutWeek(null);
          }}
        >
          <form onSubmit={savePayout} className="space-y-4">
            <p className="theme-subtext text-sm">
              {payoutMode === "weekly"
                ? paymentScope === "organization"
                  ? `This records payments across active organization branches for ${formatDate(dateOnly(selectedPayoutWeek.weekStart))} – ${formatDate(dateOnly(selectedPayoutWeek.weekEnd))}.`
                  : `This records payments for all casuals with an unpaid balance for ${formatDate(dateOnly(selectedPayoutWeek.weekStart))} – ${formatDate(dateOnly(selectedPayoutWeek.weekEnd))}.`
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
                <span className="theme-subtext">Unpaid amount for this period: </span>
                <strong className="theme-heading">
                  {money(selectedPayoutWeek?.summary?.available_to_pay)}
                </strong>
                <p className="theme-subtext mt-1 text-xs">
                  {paymentScope === "organization"
                    ? "Separate payout and expense entries will be created for each casual and branch."
                    : "A separate payout and expense entry will be created for each casual."}
                </p>
              </div>
            )}
            <Field label="Expense category">
              <input
                className={inputClass}
                value={expenseOptions.categories[0]?.group_name || expenseOptions.categories[0]?.name || "Casual payments"}
                readOnly
              />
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
                          <option value="">Select payment method</option>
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
                  <option value="">Select payment method</option>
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
