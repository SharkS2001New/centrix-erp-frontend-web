"use client";

import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { ksh, todayISO } from "@/lib/spa/format";
import { fetchSpaPayrollSheet, processSpaPayroll, recordSpaCashAdvance, recordSpaDeduction } from "@/lib/spa/api";
import { apiRequest } from "@/lib/api";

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

  useEffect(() => {
    void load();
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
    </div>
  );
}
