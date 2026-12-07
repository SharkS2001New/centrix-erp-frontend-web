"use client";

import { notifyError, notifySuccess } from "@/lib/notify";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useBranchScope } from "@/hooks/use-branch-scope";
import { BranchFilterField } from "@/components/catalog/branch-filter-field";
import { P } from "@/lib/permission-codes";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { useBlockingWait } from "@/lib/use-blocking-wait";
import {
  CatalogPageShell,
  Field,
  FormDrawer,
  IconButton,
  PrimaryButton,
  SearchableSelect,
  SecondaryButton,
  StatCard,
  inputClassName,
} from "@/components/catalog/catalog-shared";
import { CatalogListExport } from "@/components/catalog/catalog-list-export";
import { HrPageActions } from "@/components/hr/hr-list-toolbar";
import { PAYROLL_RUN_EXPORT_COLUMNS } from "@/lib/catalog-list-exports";
import {
  EMPTY_PAY_PERIOD_FORM,
  EMPTY_PAYROLL_RUN_FORM,
  PayrollRunStatusBadge,
  buildPayPeriodBody,
  composeEmployeeDisplayName,
  formatHrKes,
  formatHrKesFull,
  formatPeriodRange,
  isAdminUser,
  payrollRunCanDelete,
  payrollRunDeleteLockHint,
  payrollRunIsCompleted,
  payrollRunIsProcessed,
  payrollRunAwaitingApproval,
  periodLabel,
  payPeriodStatusLabel,
  resolvePayPeriodStatus,
  StatutoryDeductionsPanel,
  suggestCurrentPayPeriodForm,
} from "@/components/hr/hr-shared";
import {
  mergeHrPayrollSettings,
  payrollGraceDays,
  payrollRunFormDefaults,
} from "@/lib/hr-settings";
import { useConfirm } from "@/lib/use-confirm";
import { useListRefreshUi } from "@/lib/list-refresh-ui";

export function HrPayrollScreen({ basePath = "/hr/payroll" }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { user, capabilities, hasPermission } = useAuth();
  const {
    branches: scopeBranches,
    effectiveBranchId,
    lockedBranchId,
    showBranchFilter,
  } = useBranchScope();
  const organizationId = user?.organization_id ?? capabilities?.organization_id;
  const admin = isAdminUser(user);
  const canDeletePayrollRuns =
    admin || hasPermission(P.hr.manage) || hasPermission(P.hr.payroll.delete);
  const { runBlockingTask, overlayNode: deleteWaitOverlay, busy: deleteBusy } = useBlockingWait(
    "Deleting payroll…",
  );

  const [tab, setTab] = useState("runs");
  const [branchFilter, setBranchFilter] = useState("");
  const [runs, setRuns] = useState([]);
  const [periods, setPeriods] = useState([]);
  const [payrollEligibleCount, setPayrollEligibleCount] = useState(0);
  const [departments, setDepartments] = useState([]);
  const [runEmployees, setRunEmployees] = useState([]);
  const [runEmpSearch, setRunEmpSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [runDrawerOpen, setRunDrawerOpen] = useState(false);
  const [runForm, setRunForm] = useState(EMPTY_PAYROLL_RUN_FORM);
  const [runAvailablePeriods, setRunAvailablePeriods] = useState([]);
  const [runSaving, setRunSaving] = useState(false);
  const [runPreparing, setRunPreparing] = useState(false);
  const [runError, setRunError] = useState(null);

  const [periodDrawerOpen, setPeriodDrawerOpen] = useState(false);
  const [periodForm, setPeriodForm] = useState(EMPTY_PAY_PERIOD_FORM);
  const [periodSaving, setPeriodSaving] = useState(false);
  const [periodError, setPeriodError] = useState(null);
  const [runSchedule, setRunSchedule] = useState(null);
  const [deletingRunId, setDeletingRunId] = useState(null);
  const [deletingPeriodId, setDeletingPeriodId] = useState(null);

  const hrSettings = useMemo(
    () => mergeHrPayrollSettings(capabilities?.module_settings),
    [capabilities?.module_settings],
  );

  const graceDays = useMemo(
    () => payrollGraceDays(capabilities?.module_settings, runSchedule),
    [capabilities?.module_settings, runSchedule],
  );

  const loadRuns = useCallback(async () => {
    setListLoading(true);
    try {
      const runsRes = await apiRequest("/payroll-runs", {
        searchParams: {
          per_page: 200,
          ...(branchFilter ? { "filter[branch_id]": branchFilter } : {}),
        },
      });
      setRuns(runsRes.data ?? []);
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to load payroll");
    } finally {
      setListLoading(false);
      setLoading(false);
    }
  }, [branchFilter]);

  const loadMeta = useCallback(async () => {
    try {
      const [periodsRes, summaryRes, deptRes, scheduleRes] = await Promise.all([
        apiRequest("/pay-periods", { searchParams: { per_page: 50 } }),
        apiRequest("/employees/summary").catch(() => null),
        apiRequest("/departments", { searchParams: { per_page: 100 } }),
        apiRequest("/payroll/run-schedule").catch(() => null),
      ]);
      setPeriods(periodsRes.data ?? []);
      if (scheduleRes) setRunSchedule(scheduleRes);
      setPayrollEligibleCount(Number(summaryRes?.payroll_eligible ?? summaryRes?.active ?? 0));
      setDepartments(deptRes.data ?? []);
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to load payroll meta");
    }
  }, []);

  const loadData = useCallback(async () => {
    await Promise.all([loadRuns(), loadMeta()]);
  }, [loadRuns, loadMeta]);

  useTabAwareDataLoad(loadRuns);
  useTabAwareDataLoad(loadMeta);

  const refreshData = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadData();
    } finally {
      setRefreshing(false);
    }
  }, [loadData]);

  const listRefresh = useListRefreshUi({
    loading: false,
    listLoading: loading || listLoading,
    hasRows: runs.length > 0 || periods.length > 0,
  });
  const tableLoading = listRefresh.showInitialLoading;

  const orgPeriods = useMemo(() => {
    if (!organizationId) return periods;
    return periods.filter((p) => Number(p.organization_id) === Number(organizationId));
  }, [periods, organizationId]);

  const periodById = useMemo(() => new Map(orgPeriods.map((p) => [p.id, p])), [orgPeriods]);

  const stats = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const monthRuns = runs.filter((r) => {
      const period = periodById.get(r.pay_period_id);
      const ref = period?.period_start ?? r.run_date;
      const d = new Date(ref);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    });
    const monthTotal = monthRuns.reduce((sum, r) => sum + Number(r.total_net ?? 0), 0);
    const pendingApproval = runs.filter((r) => payrollRunAwaitingApproval(r.status)).length;
    const awaitingPayment = runs.filter((r) => payrollRunIsProcessed(r.status)).length;
    const paid = runs.filter((r) => payrollRunIsCompleted(r.status)).length;
    return {
      monthTotal,
      employees: payrollEligibleCount,
      pendingApproval,
      awaitingPayment,
      paid,
    };
  }, [runs, payrollEligibleCount, periodById]);

  const sortedRuns = useMemo(
    () =>
      [...runs].sort(
        (a, b) =>
          new Date(periodById.get(b.pay_period_id)?.period_start ?? b.run_date).getTime() -
          new Date(periodById.get(a.pay_period_id)?.period_start ?? a.run_date).getTime(),
      ),
    [runs, periodById],
  );

  const sortedPeriods = useMemo(
    () =>
      [...orgPeriods].sort(
        (a, b) => new Date(b.period_start).getTime() - new Date(a.period_start).getTime(),
      ),
    [orgPeriods],
  );

  const runEmployeesInScope = useMemo(() => {
    const deptId = runForm.department_id ? String(runForm.department_id) : "";
    if (!deptId) return runEmployees;
    return runEmployees.filter((e) => String(e.department_id ?? "") === deptId);
  }, [runEmployees, runForm.department_id]);

  const runExcludeCandidates = useMemo(() => {
    const q = runEmpSearch.trim().toLowerCase();
    if (!q) return runEmployeesInScope;
    return runEmployeesInScope.filter((e) =>
      composeEmployeeDisplayName(e).toLowerCase().includes(q),
    );
  }, [runEmployeesInScope, runEmpSearch]);

  const excludedEmployeeSet = useMemo(
    () => new Set((runForm.exclude_employee_ids ?? []).map(String)),
    [runForm.exclude_employee_ids],
  );

  const scheduleEnforced =
    typeof runSchedule?.enforce_month_end_run_schedule === "boolean"
      ? runSchedule.enforce_month_end_run_schedule
      : hrSettings.enforce_month_end_run_schedule !== false;

  const ensurePayPeriodForRun = useCallback(async (branchId) => {
    if (!organizationId) {
      throw new Error("Your user account has no organization. Contact an administrator.");
    }
    const res = await apiRequest("/pay-periods/ensure-runnable", {
      method: "POST",
      body: branchId ? { branch_id: Number(branchId) } : {},
    });
    const ensured = res.data ?? res.periods ?? [];
    const schedule = res.schedule ?? runSchedule;
    setRunSchedule(schedule);
    setPeriods((prev) => {
      const byId = new Map(prev.map((p) => [p.id, p]));
      for (const p of ensured) byId.set(p.id, p);
      return [...byId.values()];
    });
    return ensured;
  }, [organizationId, runSchedule]);

  async function prepareRunForBranch(branchId) {
    setRunPreparing(true);
    setRunError(null);
    setRunAvailablePeriods([]);
    try {
      const [available, empRes] = await Promise.all([
        ensurePayPeriodForRun(branchId),
        apiRequest("/employees", {
          searchParams: {
            per_page: 200,
            fields: "lean",
            is_active: 1,
            ...(branchId ? { "filter[branch_id]": branchId } : {}),
          },
        }).catch(() => ({ data: [] })),
      ]);
      const employees = (empRes.data ?? []).filter(
        (e) =>
          String(e?.employment_status ?? "active") === "active" &&
          e?.is_active !== false &&
          Number(e?.base_salary ?? 0) > 0,
      );
      setRunEmployees(employees);
      setRunAvailablePeriods(available);
      setRunForm((previous) => ({
        ...previous,
        pay_period_id: String(available[0]?.id ?? ""),
      }));
    } catch (error) {
      setRunError(error instanceof Error ? error.message : "Could not prepare payroll for this branch.");
    } finally {
      setRunPreparing(false);
    }
  }

  async function openGenerateDrawer() {
    setRunError(null);
    setRunEmpSearch("");
    setRunAvailablePeriods([]);
    const branchId = showBranchFilter
      ? branchFilter || effectiveBranchId || ""
      : lockedBranchId || "";
    setRunForm({
      ...EMPTY_PAYROLL_RUN_FORM,
      ...payrollRunFormDefaults(capabilities?.module_settings),
      include_all_employees: true,
      exclude_employee_ids: [],
      branch_id: branchId,
    });
    setRunDrawerOpen(true);
    if (branchId || !showBranchFilter) {
      await prepareRunForBranch(branchId);
    }
  }

  function openAddPeriodModal() {
    setPeriodError(null);
    setPeriodForm(suggestCurrentPayPeriodForm());
    setPeriodDrawerOpen(true);
  }

  async function deletePeriod(period) {
    if (deleteBusy) return;
    const runsCount = period.payroll_runs_count ?? 0;
    if (runsCount > 0) {
      notifyError(
        `Cannot delete ${periodLabel(period)}: ${runsCount} payroll run(s) are linked. Delete those runs first.`,
      );
      return;
    }
    const ok = await confirm({
      title: "Delete pay period",
      message: `Delete pay period ${periodLabel(period)} (${formatPeriodRange(period)})? This cannot be undone.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    setDeletingPeriodId(period.id);
    try {
      await runBlockingTask(
        () => apiRequest(`/pay-periods/${period.id}`, { method: "DELETE" }),
        {
          message: "Deleting pay period…",
          detail: "Please wait — do not click again.",
        },
      );
      notifySuccess("Pay period deleted.");
      await loadData();
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Failed to delete pay period");
    } finally {
      setDeletingPeriodId(null);
    }
  }

  async function deleteRun(run) {
    if (deleteBusy) return;
    if (!payrollRunCanDelete(run)) {
      notifyError(payrollRunDeleteLockHint(run) ?? "This payroll run can no longer be deleted.");
      return;
    }
    const period = periodById.get(run.pay_period_id) ?? run.pay_period;
    const label = periodLabel(period);
    const ok = await confirm({
      title: "Delete payroll run",
      message: `Delete payroll run for ${label}? Payroll lines are removed and attendance, overtime, leave, and advance deductions for that cycle are reopened (records are kept for reports).`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    setDeletingRunId(run.id);
    try {
      await runBlockingTask(
        () => apiRequest(`/payroll-runs/${run.id}`, { method: "DELETE" }),
        {
          message: "Deleting payroll run…",
          detail: "Reopening attendance and deductions for that cycle. Please wait.",
        },
      );
      notifySuccess("Payroll run deleted.");
      await loadData();
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Delete failed");
    } finally {
      setDeletingRunId(null);
    }
  }

  async function generatePayroll(e) {
    e.preventDefault();
    if (!runForm.pay_period_id) {
      setRunError("Please select a pay period.");
      return;
    }
    if (showBranchFilter && !runForm.branch_id) {
      setRunError("Please select a branch for this payroll run.");
      return;
    }
    const excludeIds = runForm.include_all_employees
      ? []
      : (runForm.exclude_employee_ids ?? [])
          .map((id) => Number(id))
          .filter((id) => Number.isFinite(id) && id > 0);
    if (!runForm.include_all_employees && excludeIds.length === 0) {
      setRunError("Select at least one employee to exclude, or turn on Include all employees.");
      return;
    }
    setRunSaving(true);
    setRunError(null);
    try {
      const created = await apiRequest("/payroll-runs", {
        method: "POST",
        body: {
          pay_period_id: Number(runForm.pay_period_id),
          ...(runForm.branch_id ? { branch_id: Number(runForm.branch_id) } : {}),
          run_date: runForm.run_date,
          total_gross: 0,
          total_net: 0,
        },
      });
      const processOptions = {
        department_id: runForm.department_id ? Number(runForm.department_id) : null,
        exclude_employee_ids: excludeIds,
        include_allowances: runForm.include_allowances,
        include_other_deductions: runForm.include_employee_deductions,
        include_deductions: runForm.include_employee_deductions,
        include_overtime: hrSettings.include_overtime_in_payroll ? runForm.include_overtime : false,
        use_attendance_proration: runForm.use_attendance_proration,
      };
      setRunDrawerOpen(false);
      setRunEmpSearch("");
      setRunForm({
        ...EMPTY_PAYROLL_RUN_FORM,
        ...payrollRunFormDefaults(capabilities?.module_settings),
      });
      setRunAvailablePeriods([]);
      if (created.status === "pending_approval") {
        router.push(`${basePath}/runs/${created.id}`);
        return;
      }
      try {
        sessionStorage.setItem(
          `payroll-auto-process-${created.id}`,
          JSON.stringify(processOptions),
        );
      } catch {
        /* ignore quota */
      }
      router.push(`${basePath}/runs/${created.id}?process=1`);
    } catch (err) {
      setRunError(err instanceof ApiError ? err.message : "Failed to generate payroll");
    } finally {
      setRunSaving(false);
    }
  }

  async function createPeriod(e) {
    e.preventDefault();
    if (!organizationId) {
      setPeriodError("Your user account has no organization. Contact an administrator.");
      return;
    }
    setPeriodSaving(true);
    setPeriodError(null);
    try {
      await apiRequest("/pay-periods", {
        method: "POST",
        body: buildPayPeriodBody(periodForm, organizationId),
      });
      await loadData();
      setPeriodDrawerOpen(false);
      setPeriodForm(EMPTY_PAY_PERIOD_FORM);
    } catch (err) {
      setPeriodError(err instanceof ApiError ? err.message : "Failed to create pay period");
    } finally {
      setPeriodSaving(false);
    }
  }

  return (
    <>
    {deleteWaitOverlay}
    <CatalogPageShell
      title="Payroll runs"
      subtitle="Monthly payrolls and payments — open a run to review, approve, or pay"
      action={
        <HrPageActions>
          <SecondaryButton onClick={() => void refreshData()} disabled={loading || refreshing}>
            {refreshing ? "Refreshing…" : "Refresh"}
          </SecondaryButton>
          {tab === "runs" ? (
            <CatalogListExport
              title="Payroll runs"
              apiPath="/payroll-runs"
              columns={PAYROLL_RUN_EXPORT_COLUMNS}
              totalCount={runs.length}
              getSearchParams={() => ({
                per_page: 200,
                ...(branchFilter ? { "filter[branch_id]": branchFilter } : {}),
              })}
              disabled={loading}
            />
          ) : (
            <CatalogListExport
              title="Pay periods"
              apiPath="/pay-periods"
              columns={[
                { key: "period_label", label: "Period" },
                { key: "start_date", label: "Start" },
                { key: "end_date", label: "End" },
                { key: "is_closed", label: "Closed" },
              ]}
              totalCount={periods.length}
              getSearchParams={() => ({ per_page: 200 })}
              disabled={loading}
            />
          )}
          {tab === "runs" ? (
            <PrimaryButton
              onClick={openGenerateDrawer}
              disabled={runPreparing}
            >
              {runPreparing ? "Preparing…" : "Run payroll"}
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={openAddPeriodModal}>Add period</PrimaryButton>
          )}
        </HrPageActions>
      }
      banner={
        !loading && tab === "runs" ? (
          <div className="mb-6 space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
              <StatCard label="Current month" value={formatHrKesFull(stats.monthTotal)} />
              <StatCard label="Employees" value={stats.employees.toLocaleString()} />
              <StatCard label="Pending approval" value={stats.pendingApproval.toLocaleString()} />
              <StatCard label="Awaiting payment" value={stats.awaitingPayment.toLocaleString()} />
              <StatCard label="Paid runs" value={stats.paid.toLocaleString()} />
            </div>
          </div>
        ) : null
      }
    >
      <div className="mb-4 inline-flex rounded-lg border border-slate-200 bg-white p-1">
        <button
          type="button"
          onClick={() => setTab("runs")}
          className={`rounded-md px-4 py-2 text-sm font-medium transition ${
            tab === "runs" ? "bg-[#185FA5] text-white" : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          Payroll runs
        </button>
        <button
          type="button"
          onClick={() => setTab("periods")}
          className={`rounded-md px-4 py-2 text-sm font-medium transition ${
            tab === "periods" ? "bg-[#185FA5] text-white" : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          Pay periods
        </button>
      </div>

      {tab === "runs" && showBranchFilter ? (
        <div className="mb-4 max-w-xs">
          <BranchFilterField
            value={branchFilter}
            onChange={setBranchFilter}
            branches={scopeBranches}
          />
        </div>
      ) : null}

      {tableLoading ? (
        <p className="text-sm text-slate-500">Loading payroll…</p>
      ) : tab === "runs" ? (
        <div className={`theme-panel theme-table-shell overflow-hidden rounded-xl shadow-sm ${listRefresh.contentClassName}`}>
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-[15px] font-medium text-slate-900">Payments by month</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Open a payroll run to view the sheet, export, approve, or mark as paid.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] border-collapse text-sm">
              <thead>
                <tr className="theme-table-head-row text-left text-xs font-medium">
                  <th className="px-4 py-2.5">Period</th>
                  <th className="px-4 py-2.5 text-right">Employees</th>
                  <th className="px-4 py-2.5 text-right">Gross</th>
                  <th className="px-4 py-2.5 text-right">Net</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="w-[100px] px-4 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody>
                {sortedRuns.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                      No payroll runs yet.
                    </td>
                  </tr>
                ) : (
                  sortedRuns.map((run) => {
                    const period = periodById.get(run.pay_period_id) ?? run.pay_period;
                    const count = run.employee_count ?? run.lines_count ?? "—";
                    return (
                      <tr
                        key={run.id}
                        className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50"
                      >
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {periodLabel(period)}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-800">{count}</td>
                        <td className="px-4 py-3 text-right text-slate-800">
                          {formatHrKes(run.total_gross)}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-slate-800">
                          {formatHrKes(run.total_net)}
                        </td>
                        <td className="px-4 py-3">
                          <PayrollRunStatusBadge status={run.status} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1">
                            <IconButton
                              label="View"
                              onClick={() => router.push(`${basePath}/runs/${run.id}`)}
                            >
                              <ViewIcon />
                            </IconButton>
                            {canDeletePayrollRuns && payrollRunCanDelete(run) ? (
                              <IconButton
                                label={deletingRunId === run.id ? "Deleting…" : "Delete run"}
                                disabled={deleteBusy}
                                onClick={() => deleteRun(run)}
                              >
                                <TrashIcon />
                              </IconButton>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="theme-panel theme-table-shell overflow-hidden rounded-xl shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-[15px] font-medium text-slate-900">Pay periods</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Delete only when no payroll runs exist for that period. Overtime links are cleared
              automatically.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="theme-table-head-row text-left text-xs font-medium">
                  <th className="px-4 py-2.5">Period</th>
                  <th className="px-4 py-2.5">Dates</th>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5 text-right">Payroll runs</th>
                  <th className="px-4 py-2.5">Status</th>
                  {admin ? <th className="w-[70px] px-4 py-2.5">Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {sortedPeriods.length === 0 ? (
                  <tr>
                    <td colSpan={admin ? 6 : 5} className="px-4 py-12 text-center text-slate-500">
                      No pay periods yet.
                    </td>
                  </tr>
                ) : (
                  sortedPeriods.map((period) => {
                    const runsCount = Number(period.payroll_runs_count ?? 0);
                    const canDeletePeriod = admin && runsCount === 0;
                    const periodStatus = resolvePayPeriodStatus(period, runs);
                    return (
                      <tr
                        key={period.id}
                        className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50"
                      >
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {periodLabel(period)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{formatPeriodRange(period)}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          {period.period_code}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-800">
                          {runsCount > 0 ? runsCount : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                              periodStatus === "open"
                                ? "bg-[#EAF3DE] text-[#27500A]"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {payPeriodStatusLabel(periodStatus)}
                          </span>
                        </td>
                        {admin ? (
                          <td className="px-4 py-3">
                            {canDeletePeriod ? (
                              <IconButton
                                label={deletingPeriodId === period.id ? "Deleting…" : "Delete pay period"}
                                disabled={deleteBusy}
                                onClick={() => deletePeriod(period)}
                              >
                                <TrashIcon />
                              </IconButton>
                            ) : (
                              <span
                                className="text-xs text-slate-400"
                                title="Delete linked payroll runs first"
                              >
                                —
                              </span>
                            )}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <FormDrawer
        title="Run payroll"
        open={runDrawerOpen}
        onClose={() => setRunDrawerOpen(false)}
        onSubmit={(e) => {
          if (runPreparing) {
            e.preventDefault();
            return;
          }
          if (showBranchFilter && !runForm.branch_id) {
            e.preventDefault();
            setRunError("Please select a branch for this payroll run.");
            return;
          }
          if (runAvailablePeriods.length === 0) {
            e.preventDefault();
            setRunDrawerOpen(false);
            return;
          }
          generatePayroll(e);
        }}
        saving={runSaving}
        error={runError}
        submitLabel={
          runPreparing
            ? "Preparing…"
            : showBranchFilter && !runForm.branch_id
              ? "Select branch"
              : runAvailablePeriods.length
                ? "Generate"
                : "Close"
        }
        wide
      >
        {showBranchFilter ? (
          <Field label="Payroll branch">
            <SearchableSelect
              value={runForm.branch_id}
              onChange={(branchId) => {
                setRunForm((previous) => ({
                  ...previous,
                  branch_id: branchId,
                  pay_period_id: "",
                  department_id: "",
                  exclude_employee_ids: [],
                }));
                setRunEmployees([]);
                setRunAvailablePeriods([]);
                if (branchId) void prepareRunForBranch(branchId);
              }}
              required
              className={inputClassName()}
              placeholder="Select the branch for this payroll run"
              options={[
                { value: "", label: "Select a branch" },
                ...scopeBranches.map((branch) => ({
                  value: String(branch.id),
                  label: branch.branch_name,
                })),
              ]}
            />
          </Field>
        ) : null}
        <Field label="Pay period">
          {showBranchFilter && !runForm.branch_id ? (
            <p className="text-sm text-slate-500">Select a branch to load its eligible pay period.</p>
          ) : runPreparing ? (
            <p className="text-sm text-slate-500">Loading branch payroll data…</p>
          ) : runAvailablePeriods.length === 0 ? (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900">
              <p className="font-medium">No pay period can be processed today.</p>
              <p>
                {runSchedule?.next_window?.message ||
                  (scheduleEnforced
                    ? `Use the last day of this month for the current period, or days 1–${graceDays} of a month to run the previous month.`
                    : "Create a pay period for the current or a past month, then try again.")}
              </p>
            </div>
          ) : (
            <>
              <SearchableSelect
                value={runForm.pay_period_id}
                onChange={(v) => setRunForm((p) => ({ ...p, pay_period_id: v }))}
                required
                className={inputClassName()}
                placeholder="Select the period to run"
                options={runAvailablePeriods.map((p) => ({
                  value: String(p.id),
                  label: `${periodLabel(p)} (${formatPeriodRange(p)})`,
                }))}
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Only the next unpaid pay period is shown. Run each month in order — periods
                cannot be skipped.
              </p>
            </>
          )}
        </Field>
        <Field label="Department">
          <SearchableSelect
            value={runForm.department_id}
            onChange={(v) =>
              setRunForm((p) => {
                const nextDept = v;
                const allowed = new Set(
                  runEmployees
                    .filter((e) => !nextDept || String(e.department_id ?? "") === String(nextDept))
                    .map((e) => String(e.id)),
                );
                return {
                  ...p,
                  department_id: nextDept,
                  exclude_employee_ids: (p.exclude_employee_ids ?? []).filter((id) =>
                    allowed.has(String(id)),
                  ),
                };
              })
            }
            className={inputClassName()}
            options={[
              { value: "", label: "All departments" },
              ...departments.map((d) => ({
                value: String(d.id),
                label: d.department_name,
              })),
            ]}
          />
        </Field>
        <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={runForm.include_all_employees !== false}
            onChange={(e) =>
              setRunForm((p) => ({
                ...p,
                include_all_employees: e.target.checked,
                exclude_employee_ids: e.target.checked ? [] : p.exclude_employee_ids ?? [],
              }))
            }
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <span className="font-medium">Include all employees</span>
            <span className="mt-0.5 block text-slate-500">
              Every eligible employee in the scope above is paid. Uncheck to pick people who should
              not be on this payroll.
            </span>
          </span>
        </label>
        {runForm.include_all_employees === false ? (
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-800">Exclude from this run</p>
              <span className="text-xs text-slate-500">
                {excludedEmployeeSet.size} selected
                {runEmployeesInScope.length
                  ? ` · ${runEmployeesInScope.length} in scope`
                  : ""}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={runEmpSearch}
                onChange={(e) => setRunEmpSearch(e.target.value)}
                placeholder="Search employees…"
                className={`${inputClassName()} w-72 max-w-full sm:w-80`}
              />
              <button
                type="button"
                onClick={() =>
                  setRunForm((p) => ({
                    ...p,
                    exclude_employee_ids: [
                      ...new Set([
                        ...(p.exclude_employee_ids ?? []).map(String),
                        ...runExcludeCandidates.map((e) => String(e.id)),
                      ]),
                    ],
                  }))
                }
                className="text-xs font-medium text-[#185FA5] hover:underline"
              >
                Select shown
              </button>
              <button
                type="button"
                onClick={() => setRunForm((p) => ({ ...p, exclude_employee_ids: [] }))}
                className="text-xs font-medium text-slate-600 hover:underline"
              >
                Clear
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto rounded-md border border-slate-200 bg-white">
              {runExcludeCandidates.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-slate-500">
                  No eligible employees found
                  {runForm.department_id ? " in this department" : ""}.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {runExcludeCandidates.map((emp) => {
                    const id = String(emp.id);
                    const checked = excludedEmployeeSet.has(id);
                    return (
                      <li key={id}>
                        <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setRunForm((p) => {
                                const cur = new Set((p.exclude_employee_ids ?? []).map(String));
                                if (cur.has(id)) cur.delete(id);
                                else cur.add(id);
                                return { ...p, exclude_employee_ids: [...cur] };
                              })
                            }
                            className="rounded border-slate-300"
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {composeEmployeeDisplayName(emp)}
                          </span>
                          {emp.employee_code ? (
                            <span className="shrink-0 font-mono text-xs text-slate-400">
                              {emp.employee_code}
                            </span>
                          ) : null}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Ticked employees are skipped on Generate. Everyone else in scope still gets paid.
            </p>
          </div>
        ) : null}
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={runForm.include_allowances}
            onChange={(e) =>
              setRunForm((p) => ({ ...p, include_allowances: e.target.checked }))
            }
            className="rounded border-slate-300"
          />
          Include allowances (from HR → Allowances when set)
        </label>
        <Field label="Deductions">
          <StatutoryDeductionsPanel />
        </Field>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={runForm.use_attendance_proration}
            onChange={(e) =>
              setRunForm((p) => ({ ...p, use_attendance_proration: e.target.checked }))
            }
            disabled={hrSettings.require_attendance_for_payroll}
            className="rounded border-slate-300"
          />
          <span>
            Prorate payable from scheduled shift days (PAYE, NSSF, SHA still use full monthly gross)
            {hrSettings.require_attendance_for_payroll ? (
              <span className="text-xs text-slate-500"> — required by organization settings</span>
            ) : null}
          </span>
        </label>
        {hrSettings.include_overtime_in_payroll ? (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={runForm.include_overtime}
              onChange={(e) =>
                setRunForm((p) => ({ ...p, include_overtime: e.target.checked }))
              }
              className="rounded border-slate-300"
            />
            Include approved overtime in gross (pending overtime stays out until HR approves it)
          </label>
        ) : (
          <p className="text-xs text-slate-500">Overtime is excluded — disabled in HR organization settings.</p>
        )}
        {hrSettings.include_other_deductions_in_payroll ? (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={runForm.include_employee_deductions}
              onChange={(e) =>
                setRunForm((p) => ({ ...p, include_employee_deductions: e.target.checked }))
              }
              className="rounded border-slate-300"
            />
            Include other deductions (SACCO
            {hrSettings.enable_cash_advance_deductions && hrSettings.deduct_cash_advances_on_payroll
              ? ", cash advances"
              : ""}{" "}
            — full amounts, not prorated)
          </label>
        ) : (
          <p className="text-xs text-slate-500">
            Other payroll deductions are excluded — disabled in HR organization settings.
          </p>
        )}
        <p className="text-xs text-slate-500">
          SACCO and similar types must use Apply to all employees or be assigned under Deductions.
          {hrSettings.enable_cash_advance_deductions && hrSettings.deduct_cash_advances_on_payroll
            ? " Cash advances clear the remaining balance each run (as much as net pay allows; leftover stays for the next cycle)."
            : ""}{" "}
          Only employees with a work shift are included.
        </p>
      </FormDrawer>

      <FormDrawer
        title="Add pay period"
        open={periodDrawerOpen}
        onClose={() => {
          setPeriodDrawerOpen(false);
          setPeriodError(null);
        }}
        onSubmit={createPeriod}
        saving={periodSaving}
        error={periodError}
        submitLabel="Create period"
      >
        <Field label="Period code">
          <input
            type="text"
            value={periodForm.period_code}
            onChange={(e) => setPeriodForm((p) => ({ ...p, period_code: e.target.value }))}
            required
            className={inputClassName()}
            placeholder="2026-06"
          />
        </Field>
        <Field label="Start date">
          <input
            type="date"
            value={periodForm.period_start}
            onChange={(e) => setPeriodForm((p) => ({ ...p, period_start: e.target.value }))}
            required
            className={inputClassName()}
          />
        </Field>
        <Field label="End date">
          <input
            type="date"
            value={periodForm.period_end}
            onChange={(e) => setPeriodForm((p) => ({ ...p, period_end: e.target.value }))}
            required
            className={inputClassName()}
          />
        </Field>
      </FormDrawer>
    </CatalogPageShell>
    </>
  );
}

function ViewIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

