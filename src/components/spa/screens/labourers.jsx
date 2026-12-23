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

function defaultLoanDeduction(loanBalance, installment, wageAmount) {
  const balance = Number(loanBalance || 0);
  const due = Number(installment || 0);
  const wages = Number(wageAmount || 0);
  if (balance <= 0 || due <= 0 || wages <= 0) return 0;
  return Math.min(balance, due, wages);
}

function expensePaymentMethods(response) {
  return Array.isArray(response?.payment_methods)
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
    saleItemId: "",
    laborerAmounts: {},
  });
  const [soldServices, setSoldServices] = useState([]);
  const [payoutForm, setPayoutForm] = useState({
    paidOn: "",
    amount: "",
    expenseGroupId: "",
    paymentMethodId: "",
    sharedMethodKey: "",
    paymentMethodMode: "branch",
    branchPaymentMethodIds: {},
    waiveLoanDeduction: false,
    loanDeductionAmount: "",
    laborerLoanDeductions: {},
  });
  const [statementOpen, setStatementOpen] = useState(false);
  const [statementTitle, setStatementTitle] = useState("");
  const [statement, setStatement] = useState(null);
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [loanLaborer, setLoanLaborer] = useState(null);
  const [loanMethods, setLoanMethods] = useState([]);
  const [loanQuote, setLoanQuote] = useState(null);
  const [loanForm, setLoanForm] = useState({
    branchId: "",
    issuedOn: "",
    amount: "",
    installmentAmount: "",
    interestEnabled: false,
    interestRate: "",
    interestPeriod: "monthly",
    paymentMethodId: "",
    note: "",
  });
  const [repayModalOpen, setRepayModalOpen] = useState(false);
  const [repayLaborer, setRepayLaborer] = useState(null);
  const [repayBalance, setRepayBalance] = useState(0);
  const [repayMethods, setRepayMethods] = useState([]);
  const [repayForm, setRepayForm] = useState({
    branchId: "",
    repaidOn: "",
    amount: "",
    paymentMethodId: "",
    note: "",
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
      saleItemId: "",
      laborerAmounts: laborer ? { [String(laborer.id)]: "" } : {},
    });
    setSoldServices([]);
    setEarningModalOpen(true);
    void loadSoldServices(workDate);
  }

  async function loadSoldServices(workDate) {
    if (!branchId || !workDate) {
      setSoldServices([]);
      return;
    }
    try {
      const response = await apiRequest("/sales/sold-services", {
        searchParams: { branch_id: branchId, date: workDate },
      });
      const rows = Array.isArray(response?.data) ? response.data : [];
      setSoldServices(rows);
      if (rows[0]) {
        applySoldService(rows[0]);
      }
    } catch (error) {
      setSoldServices([]);
      toast.error(error instanceof Error ? error.message : "Could not load services sold on this date.");
    }
  }

  function applySoldService(service) {
    const amounts = {};
    for (const casual of Array.isArray(service?.casuals) ? service.casuals : []) {
      if (casual?.service_laborer_id) {
        amounts[String(casual.service_laborer_id)] = casual.amount == null ? "" : String(casual.amount);
      }
    }
    setEarningForm((current) => ({
      ...current,
      saleItemId: String(service.sale_item_id),
      laborerAmounts: amounts,
    }));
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
      const laborerLoanRows = mode === "weekly"
        ? (payoutWeek?.data || []).filter((row) => Number(row.available_to_pay || 0) > 0 && Number(row.loan_balance || 0) > 0)
        : [];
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
        waiveLoanDeduction: false,
        loanDeductionAmount: mode === "laborer"
          ? defaultLoanDeduction(
              paymentDetails?.summary?.loan_balance,
              paymentDetails?.summary?.loan_installment,
              available,
            ).toFixed(2)
          : "",
        laborerLoanDeductions: Object.fromEntries(
          laborerLoanRows.map((row) => [
            String(row.laborer_id),
            {
              waive: false,
              amount: defaultLoanDeduction(row.loan_balance, row.loan_installment, row.available_to_pay).toFixed(2),
            },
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
    const saleItemId = Number(earningForm.saleItemId || 0);
    const selectedService = soldServices.find((row) => String(row.sale_item_id) === String(earningForm.saleItemId));
    const recorded = new Set((selectedService?.recorded_laborer_ids || []).map((id) => Number(id)));
    const laborers = Object.entries(earningForm.laborerAmounts || {})
      .map(([id, amount]) => ({
        service_laborer_id: Number(id),
        amount: Number(amount),
      }))
      .filter((row) => row.service_laborer_id > 0 && !recorded.has(row.service_laborer_id));
    if (!Number.isInteger(saleItemId) || saleItemId <= 0) {
      toast.error("Choose the service sold today.");
      return;
    }
    if (laborers.length === 0 || laborers.some((row) => !Number.isFinite(row.amount) || row.amount <= 0)) {
      toast.error("Select each casual and enter an amount greater than zero.");
      return;
    }
    setSaving(true);
    try {
      await apiRequest("/sales/service-laborer-earnings", {
        method: "POST",
        body: {
          branch_id: branchId,
          work_date: earningForm.workDate,
          sale_item_id: saleItemId,
          laborers,
        },
      });
      toast.success("Daily casual amount recorded.");
      setEarningModalOpen(false);
      await Promise.all([
        selectedLaborer ? loadPaymentDetails(selectedLaborer.id) : Promise.resolve(),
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
    const laborerLoanDeductions = Object.entries(payoutForm.laborerLoanDeductions || {}).map(
      ([laborerId, instruction]) => ({
        laborer_id: Number(laborerId),
        waive_loan_deduction: Boolean(instruction?.waive),
        ...(!instruction?.waive && instruction?.amount !== ""
          ? { loan_deduction_amount: Number(instruction.amount) }
          : {}),
      }),
    );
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
                  laborer_loan_deductions: laborerLoanDeductions,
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
                  laborer_loan_deductions: laborerLoanDeductions,
                }
            : {
                scope: "branch",
                branch_id: branchId,
                payment_method_id: Number(payoutForm.paymentMethodId),
                ...(payoutMode === "laborer" ? {
                  amount,
                  waive_loan_deduction: Boolean(payoutForm.waiveLoanDeduction),
                  ...(!payoutForm.waiveLoanDeduction && payoutForm.loanDeductionAmount !== ""
                    ? { loan_deduction_amount: Number(payoutForm.loanDeductionAmount) }
                    : {}),
                } : {
                  laborer_loan_deductions: laborerLoanDeductions,
                }),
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

  async function openLoan(laborer) {
    try {
      if (!canPayCasuals) {
        toast.error("You do not have permission to give casual loans.");
        return;
      }
      const preferredBranchId = Number(branchId || laborer.branchIds?.[0] || branches[0]?.id || 0);
      if (!preferredBranchId) {
        toast.error("Select a branch before giving a casual loan.");
        return;
      }
      const response = await apiRequest("/mobile/expense-options", {
        searchParams: { branch_id: preferredBranchId },
      });
      const methods = expensePaymentMethods(response);
      if (!methods.length) {
        throw new Error("Configure a payment method before giving a casual loan.");
      }
      setLoanLaborer(laborer);
      setLoanMethods(methods);
      setLoanQuote(null);
      setLoanForm({
        branchId: String(preferredBranchId),
        issuedOn: dateOnly(new Date()),
        amount: "",
        installmentAmount: "",
        interestEnabled: false,
        interestRate: "",
        interestPeriod: "monthly",
        paymentMethodId: "",
        note: "",
      });
      setLoanModalOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the loan form.");
    }
  }

  async function refreshLoanQuote(nextForm = loanForm) {
    const amount = Number(nextForm.amount);
    const installment = Number(nextForm.installmentAmount);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(installment) || installment <= 0) {
      setLoanQuote(null);
      return;
    }
    if (nextForm.interestEnabled && !(Number(nextForm.interestRate) > 0)) {
      setLoanQuote(null);
      return;
    }
    try {
      const response = await apiRequest("/sales/service-laborer-loans/quote", {
        method: "POST",
        body: {
          amount,
          installment_amount: installment,
          interest_enabled: Boolean(nextForm.interestEnabled),
          ...(nextForm.interestEnabled
            ? {
                interest_rate: Number(nextForm.interestRate),
                interest_period: nextForm.interestPeriod,
              }
            : {}),
        },
      });
      setLoanQuote(response?.data || null);
    } catch (error) {
      setLoanQuote(null);
      toast.error(error instanceof Error ? error.message : "Could not calculate the loan total.");
    }
  }

  async function saveLoan(event) {
    event.preventDefault();
    if (!loanLaborer) return;
    const amount = Number(loanForm.amount);
    const installment = Number(loanForm.installmentAmount);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(installment) || installment <= 0) {
      toast.error("Enter the loan amount and the installment deducted from each casual payment.");
      return;
    }
    if (!loanForm.paymentMethodId) {
      toast.error("Select the payment method used to give this loan.");
      return;
    }
    if (loanForm.interestEnabled && !(Number(loanForm.interestRate) > 0)) {
      toast.error("Enter the loan interest percentage.");
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/sales/service-laborers/${loanLaborer.id}/loans`, {
        method: "POST",
        body: {
          branch_id: Number(loanForm.branchId),
          issued_on: loanForm.issuedOn,
          amount,
          installment_amount: installment,
          interest_enabled: Boolean(loanForm.interestEnabled),
          interest_rate: loanForm.interestEnabled ? Number(loanForm.interestRate) : null,
          interest_period: loanForm.interestEnabled ? loanForm.interestPeriod : null,
          payment_method_id: Number(loanForm.paymentMethodId),
          note: loanForm.note.trim() || null,
        },
      });
      toast.success("Casual loan recorded. The installment will be deducted from later payments.");
      setLoanModalOpen(false);
      await Promise.all([
        selectedLaborer?.id === loanLaborer.id ? loadPaymentDetails() : Promise.resolve(),
        loadLaborers(),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record the casual loan.");
    } finally {
      setSaving(false);
    }
  }

  async function openRepayment(laborer) {
    try {
      if (!canPayCasuals) {
        toast.error("You do not have permission to record casual loan repayments.");
        return;
      }
      const preferredBranchId = Number(branchId || laborer.branchIds?.[0] || branches[0]?.id || 0);
      if (!preferredBranchId) {
        toast.error("Select a branch before recording a loan repayment.");
        return;
      }
      const [options, loans] = await Promise.all([
        apiRequest("/mobile/expense-options", { searchParams: { branch_id: preferredBranchId } }),
        apiRequest(`/sales/service-laborers/${laborer.id}/loans`, { searchParams: { branch_id: preferredBranchId } }),
      ]);
      const methods = expensePaymentMethods(options);
      const balance = Number(loans?.loan_balance || 0);
      if (!methods.length) {
        throw new Error("Configure a payment method before recording a loan repayment.");
      }
      if (!(balance > 0)) {
        toast.error("This casual has no loan balance still being serviced.");
        return;
      }
      setRepayLaborer(laborer);
      setRepayBalance(balance);
      setRepayMethods(methods);
      setRepayForm({
        branchId: String(preferredBranchId),
        repaidOn: dateOnly(new Date()),
        amount: balance.toFixed(2),
        paymentMethodId: "",
        note: "",
      });
      setRepayModalOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the loan repayment form.");
    }
  }

  async function saveRepayment(event) {
    event.preventDefault();
    if (!repayLaborer) return;
    const amount = Number(repayForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter the repayment amount.");
      return;
    }
    if (amount > repayBalance + 0.001) {
      toast.error("The repayment cannot exceed the loan balance still being serviced.");
      return;
    }
    if (!repayForm.paymentMethodId) {
      toast.error("Select the payment method used for this repayment.");
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/sales/service-laborers/${repayLaborer.id}/loan-repayments`, {
        method: "POST",
        body: {
          branch_id: Number(repayForm.branchId),
          repaid_on: repayForm.repaidOn,
          amount,
          payment_method_id: Number(repayForm.paymentMethodId),
          note: repayForm.note.trim() || null,
        },
      });
      toast.success("Loan repayment recorded.");
      setRepayModalOpen(false);
      await Promise.all([
        selectedLaborer?.id === repayLaborer.id ? loadPaymentDetails() : Promise.resolve(),
        loadLaborers(),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record the loan repayment.");
    } finally {
      setSaving(false);
    }
  }

  async function openPeriodStatement() {
    try {
      const response = await apiRequest("/sales/service-laborer-payments/statement", {
        searchParams: {
          period_start: periodStart,
          period_end: periodEnd,
          scope: paymentScope,
          ...(paymentScope === "branch" ? { branch_id: branchId } : {}),
        },
      });
      setStatement(response);
      setStatementTitle("Casual payment statement");
      setStatementOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the casual payment statement.");
    }
  }

  async function openLaborerStatement() {
    if (!selectedLaborer?.id) return;
    try {
      const response = await apiRequest(`/sales/service-laborers/${selectedLaborer.id}/statement`, {
        searchParams: {
          period_start: periodStart,
          period_end: periodEnd,
          scope: paymentScope,
          ...(paymentScope === "branch" ? { branch_id: branchId } : {}),
        },
      });
      setStatement(response);
      setStatementTitle(`${selectedLaborer.fullName || "Casual"} statement`);
      setStatementOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the casual statement.");
    }
  }

  async function exportStatement(format) {
    if (!statement) return;
    const individual = Array.isArray(statement.lines);
    const header = individual
      ? ["Date", "Detail", "Amount", "Unpaid wages", "Loan balance"]
      : ["Casual", "Earned", "Paid", "Cash paid", "Unpaid wages", "Loans issued", "Loan balance"];
    const rows = individual
      ? statement.lines.map((line) => [
          line.date || "",
          line.description || "",
          Number(line.amount || 0).toFixed(2),
          Number(line.unpaid_wages || 0).toFixed(2),
          Number(line.loan_balance || 0).toFixed(2),
        ])
      : (statement.data || []).map((row) => [
          row.full_name || "",
          Number(row.earned || 0).toFixed(2),
          Number(row.paid || 0).toFixed(2),
          Number(row.cash_paid || 0).toFixed(2),
          Number(row.unpaid_wages || 0).toFixed(2),
          Number(row.loans_issued || 0).toFixed(2),
          Number(row.loan_balance || 0).toFixed(2),
        ]);
    if (format === "excel") {
      await downloadExcelFromRows(
        `${individual ? "casual-statement" : "casual-payment-statement"}-${periodStart}-to-${periodEnd}.xlsx`,
        "Casual statement",
        [header, ...rows],
      );
      return;
    }
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    doc.setFontSize(14);
    doc.text(`${statementTitle} · ${periodStart} to ${periodEnd}`, 40, 40);
    doc.setFontSize(9);
    let y = 68;
    doc.text(header.join("    "), 40, y);
    y += 16;
    for (const row of rows) {
      if (y > 780) {
        doc.addPage();
        y = 40;
      }
      doc.text(row.join("    "), 40, y);
      y += 14;
    }
    doc.save(`${individual ? "casual-statement" : "casual-payment-statement"}-${periodStart}-to-${periodEnd}.pdf`);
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
                  ["Loan balance", paymentDetails.summary?.loan_balance],
                  ["Loan installment", paymentDetails.summary?.loan_installment],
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
                      Pay now
                    </Button>
                  ) : null}
                  {canPayCasuals && selectedLaborer?.active ? (
                    <Button variant="ghost" onClick={() => void openLoan(selectedLaborer)}>
                      Give loan
                    </Button>
                  ) : null}
                  {canPayCasuals && selectedLaborer?.active && Number(paymentDetails.summary?.loan_balance || 0) > 0 ? (
                    <Button variant="ghost" onClick={() => void openRepayment(selectedLaborer)}>
                      Record repayment
                    </Button>
                  ) : null}
                  <Button variant="ghost" onClick={() => void openLaborerStatement()}>
                    Statement
                  </Button>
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
                          {Number(payout.loan_deduction || 0) > 0
                            ? ` · Loan deducted ${money(payout.loan_deduction)} · Cash ${money(payout.net_amount)}`
                            : ""}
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
            <Button variant="ghost" onClick={() => void openPeriodStatement()}>Payment statement</Button>
            <Button variant="ghost" onClick={() => void exportPaymentList("excel")}>Export Excel</Button>
            <Button variant="ghost" onClick={() => void exportPaymentList("pdf")}>Export PDF</Button>
          </div>
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            {casualPaymentsEnabled && canPayCasuals ? (
              <Button
                variant="teal"
                disabled={!laborers.some((laborer) => laborer.active)}
                onClick={() => {
                  const laborer = laborers.find((row) => row.active);
                  if (laborer) void openLoan(laborer);
                }}
              >
                Give loan
              </Button>
            ) : null}
            <button type="button" className={primaryLinkClass} onClick={startCreate}>Add casual</button>
          </div>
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
                      <table className="w-full min-w-[42rem] text-left text-sm">
                        <thead>
                          <tr className="theme-subtext border-b text-xs">
                            <th className="px-3 py-2">#</th>
                            <th className="px-3 py-2">Casual</th>
                            <th className="px-3 py-2">ID</th>
                            <th className="px-3 py-2 text-right">Amount earned</th>
                            <th className="px-3 py-2 text-right">Available</th>
                            <th className="px-3 py-2 text-right">Loan balance</th>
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
                            <td className="px-3 py-2 text-right">{money(worker.loan_balance)}</td>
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
                  {casualPaymentsEnabled && canPayCasuals && laborer.active ? (
                    <Button variant="teal" onClick={() => void openLoan(laborer)}>Give loan</Button>
                  ) : null}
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
                {casualPaymentsEnabled && canPayCasuals && laborer.active ? (
                  <Button className="mr-2" variant="teal" onClick={() => void openLoan(laborer)}>Give loan</Button>
                ) : null}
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
                    ["Loan balance", paymentDetails.summary?.loan_balance],
                    ["Loan installment", paymentDetails.summary?.loan_installment],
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
                        Pay now
                      </Button>
                    ) : null}
                    {canPayCasuals && selectedLaborer.active ? (
                      <Button variant="ghost" onClick={() => void openLoan(selectedLaborer)}>
                        Give loan
                      </Button>
                    ) : null}
                    {canPayCasuals && selectedLaborer.active && Number(paymentDetails.summary?.loan_balance || 0) > 0 ? (
                      <Button variant="ghost" onClick={() => void openRepayment(selectedLaborer)}>
                        Record repayment
                      </Button>
                    ) : null}
                    <Button variant="ghost" onClick={() => void openLaborerStatement()}>
                      Statement
                    </Button>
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
                            {Number(payout.loan_deduction || 0) > 0
                              ? ` · Loan deducted ${money(payout.loan_deduction)} · Cash ${money(payout.net_amount)}`
                              : ""}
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
            <Field label="Work date">
              <input
                className={inputClass}
                type="date"
                min={periodStart}
                max={periodEnd}
                value={earningForm.workDate}
                onChange={(event) => {
                  const workDate = event.target.value;
                  setEarningForm((current) => ({ ...current, workDate, saleItemId: "" }));
                  void loadSoldServices(workDate);
                }}
                required
              />
            </Field>
            <Field label="Service sold">
              <select
                className={inputClass}
                value={earningForm.saleItemId}
                onChange={(event) => {
                  const service = soldServices.find((row) => String(row.sale_item_id) === event.target.value);
                  if (service) applySoldService(service);
                }}
                required
              >
                <option value="">Choose the service sold</option>
                {soldServices.map((service) => (
                  <option key={service.sale_item_id} value={service.sale_item_id}>
                    {service.service_name} · {service.customer_name}
                  </option>
                ))}
              </select>
            </Field>
            {earningForm.saleItemId ? (
              <p className="theme-subtext text-sm">
                Customer: {soldServices.find((row) => String(row.sale_item_id) === String(earningForm.saleItemId))?.customer_name || "Walk-in"}
              </p>
            ) : null}
            <div className="space-y-2">
              <p className="text-sm font-medium">Casuals who did the job</p>
              {laborers.filter((laborer) => laborer.active).map((laborer) => {
                const selected = Object.prototype.hasOwnProperty.call(earningForm.laborerAmounts || {}, String(laborer.id));
                return (
                  <label key={laborer.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={(event) => {
                        setEarningForm((current) => {
                          const next = { ...(current.laborerAmounts || {}) };
                          if (event.target.checked) next[String(laborer.id)] = next[String(laborer.id)] || "";
                          else delete next[String(laborer.id)];
                          return { ...current, laborerAmounts: next };
                        });
                      }}
                    />
                    <span className="min-w-32">{laborer.fullName}</span>
                    {selected ? (
                      <input
                        className={inputClass}
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={earningForm.laborerAmounts[String(laborer.id)] ?? ""}
                        onChange={(event) =>
                          setEarningForm((current) => ({
                            ...current,
                            laborerAmounts: {
                              ...(current.laborerAmounts || {}),
                              [String(laborer.id)]: event.target.value,
                            },
                          }))
                        }
                        required
                      />
                    ) : null}
                  </label>
                );
              })}
            </div>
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
            ) : null}
            {payoutMode === "laborer" && Number(paymentDetails?.summary?.loan_balance || 0) > 0 ? (
              <section className="theme-panel space-y-3 rounded-lg border p-3">
                <p className="theme-heading text-sm font-semibold">
                  Loan balance {money(paymentDetails.summary.loan_balance)}
                  {Number(paymentDetails.summary.loan_installment || 0) > 0
                    ? ` · installment ${money(paymentDetails.summary.loan_installment)}`
                    : ""}
                </p>
                <label className="theme-heading flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={Boolean(payoutForm.waiveLoanDeduction)}
                    onChange={(event) => setPayoutForm((current) => ({
                      ...current,
                      waiveLoanDeduction: event.target.checked,
                    }))}
                  />
                  Waive loan deduction for this payment
                </label>
                {!payoutForm.waiveLoanDeduction ? (
                  <Field label="Loan deduction">
                    <input
                      className={inputClass}
                      type="number"
                      min="0"
                      step="0.01"
                      value={payoutForm.loanDeductionAmount}
                      onChange={(event) => setPayoutForm((current) => ({
                        ...current,
                        loanDeductionAmount: event.target.value,
                      }))}
                    />
                  </Field>
                ) : null}
                <p className="theme-subtext text-xs">
                  Cash to pay after the loan deduction: {money(
                    Math.max(
                      0,
                      Number(payoutForm.amount || 0) - (
                        payoutForm.waiveLoanDeduction ? 0 : Number(payoutForm.loanDeductionAmount || 0)
                      ),
                    ),
                  )}
                </p>
              </section>
            ) : payoutMode === "weekly" ? (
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
                {Object.keys(payoutForm.laborerLoanDeductions || {}).length ? (
                  <div className="mt-3 space-y-3">
                    <p className="theme-heading text-sm font-semibold">Loan deductions</p>
                    {Object.entries(payoutForm.laborerLoanDeductions).map(([laborerId, instruction]) => {
                      const worker = (selectedPayoutWeek?.data || []).find(
                        (row) => String(row.laborer_id) === String(laborerId),
                      );
                      return (
                        <div key={laborerId} className="theme-panel rounded-lg border p-3">
                          <p className="theme-heading text-sm font-medium">
                            {worker?.full_name || `Casual ${laborerId}`} · balance {money(worker?.loan_balance)}
                          </p>
                          <label className="theme-heading mt-2 flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={Boolean(instruction?.waive)}
                              onChange={(event) => setPayoutForm((current) => ({
                                ...current,
                                laborerLoanDeductions: {
                                  ...current.laborerLoanDeductions,
                                  [laborerId]: {
                                    ...current.laborerLoanDeductions[laborerId],
                                    waive: event.target.checked,
                                  },
                                },
                              }))}
                            />
                            Waive loan deduction for this payment
                          </label>
                          {!instruction?.waive ? (
                            <Field label="Loan deduction">
                              <input
                                className={inputClass}
                                type="number"
                                min="0"
                                step="0.01"
                                value={instruction?.amount || ""}
                                onChange={(event) => setPayoutForm((current) => ({
                                  ...current,
                                  laborerLoanDeductions: {
                                    ...current.laborerLoanDeductions,
                                    [laborerId]: {
                                      ...current.laborerLoanDeductions[laborerId],
                                      amount: event.target.value,
                                    },
                                  },
                                }))}
                              />
                            </Field>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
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
      {loanModalOpen && loanLaborer ? (
        <Modal title={`Give loan · ${loanLaborer.fullName}`} onClose={() => setLoanModalOpen(false)}>
          <form onSubmit={saveLoan} className="space-y-4">
            <Field label="Casual">
              <select
                className={inputClass}
                value={loanLaborer.id}
                onChange={(event) => {
                  const next = laborers.find((laborer) => String(laborer.id) === event.target.value);
                  if (next) setLoanLaborer(next);
                }}
              >
                {laborers.filter((laborer) => laborer.active).map((laborer) => (
                  <option key={laborer.id} value={laborer.id}>{laborer.fullName}</option>
                ))}
              </select>
            </Field>
            <Field label="Branch">
              <select
                className={inputClass}
                value={loanForm.branchId}
                onChange={async (event) => {
                  const nextBranchId = event.target.value;
                  setLoanForm((current) => ({ ...current, branchId: nextBranchId, paymentMethodId: "" }));
                  try {
                    const response = await apiRequest("/mobile/expense-options", {
                      searchParams: { branch_id: nextBranchId },
                    });
                    setLoanMethods(expensePaymentMethods(response));
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "Could not load payment methods.");
                  }
                }}
                required
              >
                <option value="">Select a branch</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.branch_name || branch.name || `Branch ${branch.id}`}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Issued on">
              <input
                className={inputClass}
                type="date"
                value={loanForm.issuedOn}
                onChange={(event) => setLoanForm((current) => ({ ...current, issuedOn: event.target.value }))}
                required
              />
            </Field>
            <Field label="Loan amount">
              <input
                className={inputClass}
                type="number"
                min="0.01"
                step="0.01"
                value={loanForm.amount}
                onChange={(event) => {
                  const next = { ...loanForm, amount: event.target.value };
                  setLoanForm(next);
                  void refreshLoanQuote(next);
                }}
                required
              />
            </Field>
            <Field label="Deduct from each casual payment">
              <input
                className={inputClass}
                type="number"
                min="0.01"
                step="0.01"
                value={loanForm.installmentAmount}
                onChange={(event) => {
                  const next = { ...loanForm, installmentAmount: event.target.value };
                  setLoanForm(next);
                  void refreshLoanQuote(next);
                }}
                required
              />
            </Field>
            <label className="theme-heading flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={loanForm.interestEnabled}
                onChange={(event) => {
                  const next = { ...loanForm, interestEnabled: event.target.checked };
                  setLoanForm(next);
                  void refreshLoanQuote(next);
                }}
              />
              This loan has interest
            </label>
            {loanForm.interestEnabled ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Interest percentage">
                  <input
                    className={inputClass}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={loanForm.interestRate}
                    onChange={(event) => {
                      const next = { ...loanForm, interestRate: event.target.value };
                      setLoanForm(next);
                      void refreshLoanQuote(next);
                    }}
                    required
                  />
                </Field>
                <Field label="Interest period">
                  <select
                    className={inputClass}
                    value={loanForm.interestPeriod}
                    onChange={(event) => {
                      const next = { ...loanForm, interestPeriod: event.target.value };
                      setLoanForm(next);
                      void refreshLoanQuote(next);
                    }}
                  >
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </Field>
              </div>
            ) : null}
            {loanQuote ? (
              <div className="theme-panel rounded-lg border p-3 text-sm">
                <p className="theme-heading font-semibold">
                  Expected to pay {money(loanQuote.expected_total)}
                </p>
                <p className="theme-subtext mt-1">
                  Principal {money(loanQuote.principal)}
                  {Number(loanQuote.interest_amount || 0) > 0
                    ? ` · interest ${money(loanQuote.interest_amount)}`
                    : ""}
                  {` · about ${loanQuote.estimated_payments} payments of ${money(loanQuote.installment_amount)}`}
                </p>
              </div>
            ) : (
              <p className="theme-subtext text-xs">
                Enter the amount and installment to see how much this casual is expected to pay by the end of repayment.
              </p>
            )}
            <Field label="Payment method">
              <select
                className={inputClass}
                value={loanForm.paymentMethodId}
                onChange={(event) => setLoanForm((current) => ({ ...current, paymentMethodId: event.target.value }))}
                required
              >
                <option value="">Select payment method</option>
                {loanMethods.map((method) => (
                  <option key={method.id} value={method.id}>{method.method_name || method.method_code}</option>
                ))}
              </select>
            </Field>
            <Field label="Note (optional)">
              <textarea
                className={`${textAreaClass} min-h-20 resize-y`}
                value={loanForm.note}
                onChange={(event) => setLoanForm((current) => ({ ...current, note: event.target.value }))}
                maxLength={200}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setLoanModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Give loan"}</Button>
            </div>
          </form>
        </Modal>
      ) : null}
      {repayModalOpen && repayLaborer ? (
        <Modal title={`Record repayment · ${repayLaborer.fullName}`} onClose={() => setRepayModalOpen(false)}>
          <form onSubmit={saveRepayment} className="space-y-4">
            <p className="theme-subtext text-sm">Loan balance still being serviced: {money(repayBalance)}</p>
            <Field label="Branch">
              <select
                className={inputClass}
                value={repayForm.branchId}
                onChange={async (event) => {
                  const nextBranchId = event.target.value;
                  setRepayForm((current) => ({ ...current, branchId: nextBranchId, paymentMethodId: "" }));
                  try {
                    const [options, loans] = await Promise.all([
                      apiRequest("/mobile/expense-options", { searchParams: { branch_id: nextBranchId } }),
                      apiRequest(`/sales/service-laborers/${repayLaborer.id}/loans`, { searchParams: { branch_id: nextBranchId } }),
                    ]);
                    setRepayMethods(expensePaymentMethods(options));
                    setRepayBalance(Number(loans?.loan_balance || 0));
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "Could not load repayment details.");
                  }
                }}
                required
              >
                <option value="">Select a branch</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.branch_name || branch.name || `Branch ${branch.id}`}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Repaid on">
              <input
                className={inputClass}
                type="date"
                value={repayForm.repaidOn}
                onChange={(event) => setRepayForm((current) => ({ ...current, repaidOn: event.target.value }))}
                required
              />
            </Field>
            <Field label="Amount">
              <input
                className={inputClass}
                type="number"
                min="0.01"
                step="0.01"
                max={repayBalance || undefined}
                value={repayForm.amount}
                onChange={(event) => setRepayForm((current) => ({ ...current, amount: event.target.value }))}
                required
              />
            </Field>
            <Field label="Payment method">
              <select
                className={inputClass}
                value={repayForm.paymentMethodId}
                onChange={(event) => setRepayForm((current) => ({ ...current, paymentMethodId: event.target.value }))}
                required
              >
                <option value="">Select a payment method</option>
                {repayMethods.map((method) => (
                  <option key={method.id} value={method.id}>{method.method_name || method.method_code}</option>
                ))}
              </select>
            </Field>
            <Field label="Note">
              <input
                className={inputClass}
                value={repayForm.note}
                onChange={(event) => setRepayForm((current) => ({ ...current, note: event.target.value }))}
                maxLength={200}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setRepayModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Record repayment"}</Button>
            </div>
          </form>
        </Modal>
      ) : null}
      {statementOpen && statement ? (
        <Modal title={statementTitle} onClose={() => setStatementOpen(false)} wide>
          <div className="space-y-4">
            <p className="theme-subtext text-sm">
              {formatDate(periodStart)} – {formatDate(periodEnd)}. Debt is the loan balance still being serviced.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={() => void exportStatement("excel")}>Export Excel</Button>
              <Button variant="ghost" onClick={() => void exportStatement("pdf")}>Export PDF</Button>
            </div>
            {Array.isArray(statement.lines) ? (
              <>
                <p className="text-sm">
                  Opening unpaid wages {money(statement.opening?.unpaid_wages)} · opening loan {money(statement.opening?.loan_balance)}
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[36rem] text-left text-sm">
                    <thead>
                      <tr className="theme-subtext border-b text-xs">
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Detail</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2 text-right">Unpaid wages</th>
                        <th className="px-3 py-2 text-right">Loan balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statement.lines.map((line) => (
                        <tr key={`${line.kind}-${line.id}`} className="border-b border-slate-50">
                          <td className="px-3 py-2">{formatDate(line.date)}</td>
                          <td className="px-3 py-2">{line.description}</td>
                          <td className="px-3 py-2 text-right">{money(line.amount)}</td>
                          <td className="px-3 py-2 text-right">{money(line.unpaid_wages)}</td>
                          <td className="px-3 py-2 text-right">{money(line.loan_balance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-sm font-semibold">
                  Closing unpaid wages {money(statement.closing?.unpaid_wages)} · closing loan {money(statement.closing?.loan_balance)}
                </p>
              </>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] text-left text-sm">
                  <thead>
                    <tr className="theme-subtext border-b text-xs">
                      <th className="px-3 py-2">Casual</th>
                      <th className="px-3 py-2 text-right">Earned</th>
                      <th className="px-3 py-2 text-right">Paid</th>
                      <th className="px-3 py-2 text-right">Cash paid</th>
                      <th className="px-3 py-2 text-right">Unpaid wages</th>
                      <th className="px-3 py-2 text-right">Loans issued</th>
                      <th className="px-3 py-2 text-right">Loan balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(statement.data || []).map((row) => (
                      <tr key={row.laborer_id} className="border-b border-slate-50">
                        <td className="px-3 py-2">{row.full_name}</td>
                        <td className="px-3 py-2 text-right">{money(row.earned)}</td>
                        <td className="px-3 py-2 text-right">{money(row.paid)}</td>
                        <td className="px-3 py-2 text-right">{money(row.cash_paid)}</td>
                        <td className="px-3 py-2 text-right">{money(row.unpaid_wages)}</td>
                        <td className="px-3 py-2 text-right">{money(row.loans_issued)}</td>
                        <td className="px-3 py-2 text-right">{money(row.loan_balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
