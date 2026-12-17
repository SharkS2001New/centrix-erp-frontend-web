"use client";

import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { ksh, todayISO } from "@/lib/spa/format";
import {
  fetchSpaPayrollHistory,
  fetchSpaPayrollHistoryDetail,
  fetchSpaPayrollSheet,
  processSpaPayroll,
  recordSpaCashAdvance,
  recordSpaDeduction,
} from "@/lib/spa/api";
import { apiRequest } from "@/lib/api";
import { jsPDF } from "jspdf";

function monthStart() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
}

export function SalaryScreen() {
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayISO());
  const [sheet, setSheet] = useState(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [form, setForm] = useState(null);
  const [history, setHistory] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyDetail, setHistoryDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  async function load(nextFrom = from, nextTo = to) {
    setLoading(true);
    try {
      setSheet(await fetchSpaPayrollSheet(nextFrom, nextTo));
    } catch (error) {
      toast.error(error?.message || "Salary could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  async function loadHistory(page = 1) {
    setHistoryLoading(true);
    try {
      setHistory(await fetchSpaPayrollHistory({ page }));
    } catch (error) {
      toast.error(error?.message || "Payroll history could not be loaded.");
    } finally {
      setHistoryLoading(false);
    }
  }

  useEffect(() => {
    void load();
    void loadHistory();
    // The dates are explicit inputs; the first load uses their initial values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const staff = sheet?.staff || [];
  const totals = sheet?.totals || {};
  const status = sheet?.run?.status || "";

  async function processPayments() {
    setWorking(true);
    try {
      await processSpaPayroll(from, to);
      toast.success("Payments processed for the whole team.");
      await load();
      await loadHistory(Number(history?.current_page) || 1);
    } catch (error) {
      toast.error(error?.message || "Payments could not be processed.");
    } finally {
      setWorking(false);
    }
  }

  async function markPaid() {
    if (!sheet?.run?.id) return;
    setWorking(true);
    try {
      await apiRequest(`/payroll/runs/${sheet.run.id}/mark-paid`, { method: "POST", body: {} });
      toast.success("Payments marked paid.");
      await load();
      await loadHistory(Number(history?.current_page) || 1);
    } catch (error) {
      toast.error(error?.message || "Payments could not be marked paid.");
    } finally {
      setWorking(false);
    }
  }

  async function saveAdjustment(event) {
    event.preventDefault();
    const amount = Number(form.amount);
    if (!form.employeeId || !(amount > 0) || (form.kind === "deduction" && !form.name.trim())) return;
    setWorking(true);
    try {
      if (form.kind === "deduction") {
        await recordSpaDeduction({ employee_id: Number(form.employeeId), name: form.name.trim(), amount, notes: form.note });
      } else {
        await recordSpaCashAdvance({ employee_id: Number(form.employeeId), amount, advance_date: to, notes: form.note });
      }
      setForm(null);
      toast.success(form.kind === "deduction" ? "Deduction recorded." : "Cash advance recorded.");
      await load();
    } catch (error) {
      toast.error(error?.message || "That could not be saved.");
    } finally {
      setWorking(false);
    }
  }

  async function showHistoryDetail(runId) {
    setDetailLoading(true);
    try {
      setHistoryDetail(await fetchSpaPayrollHistoryDetail(runId));
    } catch (error) {
      toast.error(error?.message || "Payroll details could not be loaded.");
    } finally {
      setDetailLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="theme-heading text-xl font-semibold">Salary</h1>
        <p className="theme-subtext text-sm">Salary and service commission for the dates that are open. One payment covers the whole team.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="theme-subtext mb-1 block">From</span>
          <input type="date" className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-2" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="text-sm">
          <span className="theme-subtext mb-1 block">To</span>
          <input type="date" className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-2" value={to} min={from} max={todayISO()} onChange={(event) => setTo(event.target.value)} />
        </label>
        <button type="button" className="rounded-xl border border-[var(--theme-border)] px-4 py-2 text-sm font-medium" onClick={() => void load(from, to)}>Show</button>
        <button type="button" className="rounded-xl border border-[var(--theme-border)] px-4 py-2 text-sm font-medium" disabled={!staff.length} onClick={() => setForm({ kind: "deduction", employeeId: String(staff[0].id), name: "", amount: "", note: "" })}>Record deduction</button>
        <button type="button" className="rounded-xl border border-[var(--theme-border)] px-4 py-2 text-sm font-medium" disabled={!staff.length} onClick={() => setForm({ kind: "advance", employeeId: String(staff[0].id), name: "", amount: "", note: "" })}>Cash advance</button>
      </div>
      {status === "paid" ? (
        <p className="text-sm font-semibold text-[var(--theme-accent-text)]">These dates are already paid.</p>
      ) : status === "processed" ? (
        <button type="button" className="rounded-xl bg-[#12385F] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50" disabled={working} onClick={() => void markPaid()}>Mark payments paid</button>
      ) : (
        <button type="button" className="rounded-xl bg-[#12385F] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50" disabled={working || !staff.length} onClick={() => void processPayments()}>
          {working ? "Working…" : `Process payments ${ksh(totals.net)}`}
        </button>
      )}
      {form ? (
        <form className="grid gap-3 rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4 sm:grid-cols-2" onSubmit={saveAdjustment}>
          <h2 className="theme-heading sm:col-span-2 text-base font-semibold">{form.kind === "deduction" ? "Deduction" : "Cash advance"}</h2>
          <label className="text-sm">
            <span className="theme-subtext mb-1 block">Staff</span>
            <select className="w-full rounded-xl border border-[var(--theme-border)] bg-transparent px-3 py-2" value={form.employeeId} onChange={(event) => setForm({ ...form, employeeId: event.target.value })}>
              {staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
          {form.kind === "deduction" ? (
            <label className="text-sm">
              <span className="theme-subtext mb-1 block">What is this deduction?</span>
              <input className="w-full rounded-xl border border-[var(--theme-border)] bg-transparent px-3 py-2" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
          ) : null}
          <label className="text-sm">
            <span className="theme-subtext mb-1 block">Amount</span>
            <input className="w-full rounded-xl border border-[var(--theme-border)] bg-transparent px-3 py-2" inputMode="decimal" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
          </label>
          <label className="text-sm">
            <span className="theme-subtext mb-1 block">Note</span>
            <input className="w-full rounded-xl border border-[var(--theme-border)] bg-transparent px-3 py-2" value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" className="rounded-xl bg-[#12385F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={working}>Save</button>
            <button type="button" className="rounded-xl px-4 py-2 text-sm" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      ) : null}
      {loading && !sheet ? <p className="theme-subtext text-sm">Loading salary…</p> : null}
      <div className="overflow-x-auto rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)]">
        <table className="min-w-full text-sm">
          <thead className="theme-subtext text-left">
            <tr>
              <th className="px-3 py-2 font-medium">Staff</th>
              <th className="px-3 py-2 font-medium">Salary</th>
              <th className="px-3 py-2 font-medium">Commission</th>
              <th className="px-3 py-2 font-medium">Deductions</th>
              <th className="px-3 py-2 font-medium">Cash advances</th>
              <th className="px-3 py-2 font-medium">To pay</th>
            </tr>
          </thead>
          <tbody>
            {staff.map((person) => (
              <tr key={person.id} className="border-t border-[var(--theme-border)]">
                <td className="px-3 py-2 font-medium">{person.name}</td>
                <td className="px-3 py-2 tabular-nums">{ksh(person.salary)}</td>
                <td className="px-3 py-2 tabular-nums">{ksh(person.commission)}</td>
                <td className="px-3 py-2 tabular-nums">{ksh(person.deductions)}</td>
                <td className="px-3 py-2 tabular-nums">{ksh(person.cash_advances)}</td>
                <td className="px-3 py-2 font-semibold tabular-nums">{ksh(person.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && staff.length === 0 ? <p className="theme-subtext px-3 py-6 text-sm">No staff are on record for these dates.</p> : null}
      </div>
      <section className="space-y-3">
        <h2 className="theme-heading text-base font-semibold">Payroll history</h2>
        <div className="overflow-x-auto rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)]">
          <table className="min-w-full text-sm">
            <thead className="theme-subtext text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Period</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Staff</th>
                <th className="px-3 py-2 font-medium">Gross</th>
                <th className="px-3 py-2 font-medium">Net</th>
                <th className="px-3 py-2 font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {(Array.isArray(history?.data) ? history.data : []).map((run) => (
                <tr key={run.id} className="border-t border-[var(--theme-border)]">
                  <td className="px-3 py-2">{run.period_start} – {run.period_end}</td>
                  <td className="px-3 py-2 capitalize">{run.status}</td>
                  <td className="px-3 py-2">{run.employee_count}</td>
                  <td className="px-3 py-2 tabular-nums">{ksh(run.total_gross)}</td>
                  <td className="px-3 py-2 tabular-nums">{ksh(run.total_net)}</td>
                  <td className="px-3 py-2">
                    <button type="button" className="font-medium text-[var(--theme-accent-text)]" onClick={() => void showHistoryDetail(run.id)}>View details</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {historyLoading ? <p className="theme-subtext px-3 py-4 text-sm">Loading payroll history…</p> : null}
          {!historyLoading && !(history?.data || []).length ? <p className="theme-subtext px-3 py-4 text-sm">No payroll runs yet.</p> : null}
          <div className="flex items-center justify-between border-t border-[var(--theme-border)] px-3 py-2 text-sm">
            <span className="theme-subtext">Page {history?.current_page || 1} of {history?.last_page || 1}</span>
            <div className="flex gap-2">
              <button type="button" className="rounded-lg border border-[var(--theme-border)] px-3 py-1 disabled:opacity-40" disabled={historyLoading || !history || Number(history.current_page) <= 1} onClick={() => void loadHistory(Number(history.current_page) - 1)}>Previous</button>
              <button type="button" className="rounded-lg border border-[var(--theme-border)] px-3 py-1 disabled:opacity-40" disabled={historyLoading || !history || Number(history.current_page) >= Number(history.last_page)} onClick={() => void loadHistory(Number(history.current_page) + 1)}>Next</button>
            </div>
          </div>
        </div>
      </section>
      {detailLoading ? <p className="theme-subtext text-sm">Loading payroll details…</p> : null}
      {historyDetail ? (
        <section className="space-y-3 rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="theme-heading font-semibold">Payroll details</h2>
              <p className="theme-subtext text-sm">{historyDetail.run.period_start} – {historyDetail.run.period_end} · {historyDetail.run.status}</p>
            </div>
            <div className="flex gap-2">
              <button type="button" className="rounded-xl border border-[var(--theme-border)] px-3 py-2 text-sm" onClick={() => downloadPayrollCsv(historyDetail)}>Export CSV</button>
              <button type="button" className="rounded-xl border border-[var(--theme-border)] px-3 py-2 text-sm" onClick={() => downloadPayrollPdf(historyDetail)}>Export PDF</button>
              <button type="button" className="rounded-xl px-3 py-2 text-sm" onClick={() => setHistoryDetail(null)}>Close</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="theme-subtext text-left">
                <tr>
                  <th className="px-2 py-2 font-medium">Staff</th>
                  <th className="px-2 py-2 font-medium">Salary</th>
                  <th className="px-2 py-2 font-medium">Commission</th>
                  <th className="px-2 py-2 font-medium">NSSF</th>
                  <th className="px-2 py-2 font-medium">SHIF</th>
                  <th className="px-2 py-2 font-medium">Housing levy</th>
                  <th className="px-2 py-2 font-medium">PAYE</th>
                  <th className="px-2 py-2 font-medium">Deductions</th>
                  <th className="px-2 py-2 font-medium">Net pay</th>
                </tr>
              </thead>
              <tbody>
                {(historyDetail.lines || []).map((line) => (
                  <tr key={line.employee_id} className="border-t border-[var(--theme-border)]">
                    <td className="px-2 py-2 font-medium">{line.employee_name}</td>
                    <td className="px-2 py-2 tabular-nums">{ksh(line.salary)}</td>
                    <td className="px-2 py-2 tabular-nums">{ksh(line.commission)}</td>
                    <td className="px-2 py-2 tabular-nums">{ksh(line.nssf)}</td>
                    <td className="px-2 py-2 tabular-nums">{ksh(line.shif)}</td>
                    <td className="px-2 py-2 tabular-nums">{ksh(line.housing_levy)}</td>
                    <td className="px-2 py-2 tabular-nums">{ksh(line.paye)}</td>
                    <td className="px-2 py-2 tabular-nums">{ksh(line.deductions)}</td>
                    <td className="px-2 py-2 font-semibold tabular-nums">{ksh(line.net_pay)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function downloadPayrollCsv(detail) {
  const rows = [
    ["Staff", "Salary", "Commission", "Gross pay", "NSSF", "SHIF", "Housing levy", "PAYE", "Other deductions", "Total deductions", "Net pay"],
    ...(detail.lines || []).map((line) => [
      line.employee_name,
      line.salary,
      line.commission,
      line.gross_pay,
      line.nssf,
      line.shif,
      line.housing_levy,
      line.paye,
      line.other_deductions,
      line.deductions,
      line.net_pay,
    ]),
  ];
  const csv = rows.map((row) => row.map((value) =>
    `"${String(value ?? "").replaceAll('"', '""')}"`,
  ).join(",")).join("\r\n");
  downloadFile(
    `spa-payroll-${detail.run.period_start || detail.run.id}.csv`,
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
}

function downloadPayrollPdf(detail) {
  const pdf = new jsPDF();
  const run = detail.run;
  pdf.text("Spa payroll", 14, 16);
  pdf.text(`Period: ${run.period_start} – ${run.period_end}`, 14, 24);
  pdf.text(`Status: ${run.status} · Net: ${ksh(run.total_net)}`, 14, 32);
  let y = 44;
  for (const line of detail.lines || []) {
    const text = pdf.splitTextToSize(`${line.employee_name}: salary ${ksh(line.salary)}, commission ${ksh(line.commission)}, NSSF ${ksh(line.nssf)}, SHIF ${ksh(line.shif)}, housing levy ${ksh(line.housing_levy)}, PAYE ${ksh(line.paye)}, deductions ${ksh(line.deductions)}, net ${ksh(line.net_pay)}`, 180);
    if (y + 9 * text.length > 275) {
      pdf.addPage();
      y = 18;
    }
    pdf.text(text, 14, y);
    y += 9 * text.length;
  }
  pdf.save(`spa-payroll-${run.period_start || run.id}.pdf`);
}

function downloadFile(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
