"use client";

import { useEffect, useState } from "react";
import { AppNavLink } from "@/components/layout/app-nav-link";
import { RecordFormActions, RecordFormDialog, useRecordExit } from "@/components/record-form-page";
import { toast } from "@/lib/toast";
import { ksh, todayISO } from "@/lib/spa/format";
import { useSpa } from "@/lib/spa/store";
import { useAppRouter } from "@/lib/use-app-router";
import { Badge, Empty, Field, MobileFields, PageHeader, SpaContextMenu, SpaSelect, Table, inputClass, primaryLinkClass } from "@/components/spa/ui";
import { fetchSpaPayroll, fetchSpaStaffSchedule, fetchSpaWorkShifts, recordSpaPayout, saveSpaStaffSchedule } from "@/lib/spa/api";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SCHEDULE_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function StaffScreen() {
  const spa = useSpa();
  const router = useAppRouter();
  const [menu, setMenu] = useState(null);
  const [payroll, setPayroll] = useState(null);
  const [payout, setPayout] = useState(null);
  const [working, setWorking] = useState(false);
  const today = todayISO();
  const period = today.slice(0, 7);

  useEffect(() => {
    let cancelled = false;
    fetchSpaPayroll(period)
      .then((result) => {
        if (!cancelled) setPayroll(result);
      })
      .catch((error) => {
        if (!cancelled) toast.error(error?.message || "Staff pay could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [period]);

  const rows = (payroll?.staff || []).map((item) => ({
    person: spa.staff.find((staff) => staff.id === String(item.id)) || {
      id: String(item.id),
      name: item.name,
    },
    revenue: Number(item.takings) || 0,
    earned: Number(item.commission) || 0,
    commissionPaid: Number(item.commission_paid) || 0,
    commissionDue: Number(item.commission_due) || 0,
    salaryDue: Number(item.salary_due) || 0,
  }));

  async function savePayout(event) {
    event.preventDefault();
    const amount = Number(payout?.amount);
    if (!payout?.staffId || !Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter a payout amount greater than zero.");
      return;
    }
    setWorking(true);
    try {
      await recordSpaPayout({ ...payout, period, amount });
      toast.success(`${payout.kind === "salary" ? "Salary" : "Commission"} payout recorded.`);
      setPayout(null);
      setPayroll(await fetchSpaPayroll(period));
    } catch (error) {
      toast.error(error?.message || "The payout could not be recorded.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      <PageHeader title="Staff & commissions" detail="Manage staff, salaries, working hours, service earnings, and payouts.">
        <AppNavLink href="/spa/services" className="mr-3 text-sm font-medium text-[var(--theme-accent-text)]">Set service commissions</AppNavLink>
        <AppNavLink href="/spa/staff/new" className={primaryLinkClass}>Add staff</AppNavLink>
      </PageHeader>
      <div
          className="grid gap-3 md:grid-cols-2"
          onDoubleClick={(event) => {
            if (event.target.closest("article, button, select, input")) return;
            router.push("/spa/staff/new");
          }}
          onContextMenu={(event) => {
            if (event.target.closest("button, select, input")) return;
            event.preventDefault();
            setMenu({ x: event.clientX, y: event.clientY });
          }}
        >
          {spa.staff.map((person) => {
            const attendance = spa.attendance.find((row) => row.staffId === person.id && row.date === today);
            return (
              <article key={person.id} className="theme-panel rounded-xl border p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-semibold">{person.name}</h2>
                    <p className="text-sm text-slate-500">{person.role} · {person.phone}</p>
                    {person.salary != null ? (
                      <p className="mt-1 text-xs text-slate-500">Monthly salary: {ksh(person.salary)}</p>
                    ) : null}
                  </div>
                  <Badge tone={person.active ? "green" : "slate"}>{person.active ? "Active" : "Inactive"}</Badge>
                </div>
                <p className="mt-3 text-xs text-slate-500">Works {person.days.join(", ") || "No days set"}</p>
                <div className="mt-3">
                  <Field label="Today">
                    <SpaSelect aria-label={`Attendance for ${person.name}`} value={attendance?.status || "present"} onChange={(event) => spa.setAttendance(person.id, event.target.value)} options={[{ value: "present", label: "Present" }, { value: "late", label: "Late" }, { value: "off", label: "Off" }]} />
                  </Field>
                </div>
                <AppNavLink href={`/spa/staff/${person.id}/edit`} className="mt-3 inline-block text-sm font-medium text-[var(--theme-accent-text)]">Edit</AppNavLink>
                <StaffScheduleEditor person={person} />
              </article>
            );
          })}
        </div>
      <h2 className="theme-heading mb-3 mt-6 text-sm font-semibold">Staff pay · {period}</h2>
      <Table columns={["Staff", "Service revenue", "Commission", "Commission paid", "Commission due", "Salary due", "Payout"]} rows={rows} rowKey={(row) => row.person.id} onCreate={() => router.push("/spa/staff/new")} createLabel="Add staff" card={({ person, revenue, earned, commissionPaid, commissionDue, salaryDue }) => (
        <>
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">{person.name}</p>
            <Badge tone={commissionDue > 0 ? "amber" : "green"}>{commissionDue > 0 ? "Due" : "Paid"}</Badge>
          </div>
          <MobileFields rows={[{ label: "Service revenue", value: ksh(revenue) }, { label: "Commission", value: ksh(earned) }, { label: "Paid", value: ksh(commissionPaid) }, { label: "Commission due", value: ksh(commissionDue) }, { label: "Salary due", value: ksh(salaryDue) }]} />
          {commissionDue > 0 ? <button type="button" className="mt-3 rounded-xl bg-[#12385F] px-3 py-2 text-sm font-semibold text-white" onClick={() => setPayout({ staffId: person.id, kind: "commission", amount: String(commissionDue) })}>Pay commission</button> : null}
          {salaryDue > 0 ? <button type="button" className="ml-2 mt-3 rounded-xl border border-[var(--theme-border)] px-3 py-2 text-sm font-semibold" onClick={() => setPayout({ staffId: person.id, kind: "salary", amount: String(salaryDue) })}>Pay salary</button> : null}
        </>
      )} render={({ person, revenue, earned, commissionPaid, commissionDue, salaryDue }) => (
        <tr key={person.id} className="border-b border-slate-50">
          <td className="px-4 py-3 font-medium">{person.name}</td>
          <td className="px-4 py-3">{ksh(revenue)}</td>
          <td className="px-4 py-3">{ksh(earned)}</td>
          <td className="px-4 py-3">{ksh(commissionPaid)}</td>
          <td className="px-4 py-3">{ksh(commissionDue)}</td>
          <td className="px-4 py-3">{ksh(salaryDue)}</td>
          <td className="px-4 py-3">
            <div className="flex flex-wrap gap-2">
              {commissionDue > 0 ? <button type="button" className="text-sm font-medium text-[var(--theme-accent-text)]" onClick={() => setPayout({ staffId: person.id, kind: "commission", amount: String(commissionDue) })}>Pay commission</button> : null}
              {salaryDue > 0 ? <button type="button" className="text-sm font-medium text-[var(--theme-accent-text)]" onClick={() => setPayout({ staffId: person.id, kind: "salary", amount: String(salaryDue) })}>Pay salary</button> : null}
              {commissionDue <= 0 && salaryDue <= 0 ? <Badge tone="green">Paid</Badge> : null}
            </div>
          </td>
        </tr>
      )} />
      {payout ? (
        <form className="mt-4 grid gap-3 rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4 sm:grid-cols-2" onSubmit={savePayout}>
          <h2 className="theme-heading sm:col-span-2 text-base font-semibold">Record {payout.kind} payout · {period}</h2>
          <Field label="Amount (KSh)">
            <input className={inputClass} type="number" min="0.01" step="0.01" required value={payout.amount} onChange={(event) => setPayout({ ...payout, amount: event.target.value })} />
          </Field>
          <div className="flex items-end gap-2">
            <button type="submit" className="rounded-xl bg-[#12385F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={working}>{working ? "Saving…" : "Record payout"}</button>
            <button type="button" className="rounded-xl px-4 py-2 text-sm" disabled={working} onClick={() => setPayout(null)}>Cancel</button>
          </div>
        </form>
      ) : null}
      <SpaContextMenu menu={menu} onClose={() => setMenu(null)} items={[{ label: "Add staff", onSelect: () => router.push("/spa/staff/new") }]} />
    </div>
  );
}

function StaffScheduleEditor({ person }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function toggleSchedule() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setLoading(true);
    try {
      const current = await fetchSpaStaffSchedule(person.id);
      const byDay = new Map(current.days.map((day) => [Number(day.day_of_week), day]));
      setDays(SCHEDULE_DAYS.map((_, day) => {
        const row = byDay.get(day);
        return {
          day_of_week: day,
          is_working: Boolean(row?.is_working),
          start_time: row?.start_time || "09:00",
          end_time: row?.end_time || "17:00",
          break_start: row?.break_start || "",
          break_end: row?.break_end || "",
        };
      }));
    } catch (error) {
      toast.error(error?.message || "Working hours could not be loaded.");
      setOpen(false);
    } finally {
      setLoading(false);
    }
  }

  function updateDay(day, changes) {
    setDays((current) => current.map((item) =>
      item.day_of_week === day ? { ...item, ...changes } : item,
    ));
  }

  async function saveSchedule() {
    if (days.some((day) => day.is_working && (!day.start_time || !day.end_time))) {
      toast.error("Choose start and end times for each working day.");
      return;
    }
    if (days.some((day) => Boolean(day.break_start) !== Boolean(day.break_end))) {
      toast.error("Set both break times or leave both blank.");
      return;
    }
    setSaving(true);
    try {
      await saveSpaStaffSchedule(person.id, days);
      toast.success("Working hours saved.");
      setOpen(false);
    } catch (error) {
      toast.error(error?.message || "Working hours could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-3">
      <button type="button" className="text-sm font-medium text-[var(--theme-accent-text)]" onClick={() => void toggleSchedule()}>
        {open ? "Hide working hours" : "Working hours"}
      </button>
      {open ? (
        <div className="mt-3 space-y-3">
          {loading ? <p className="theme-subtext text-sm">Loading working hours…</p> : days.map((day) => (
            <div key={day.day_of_week} className="rounded-xl border border-[var(--theme-border)] p-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={day.is_working} onChange={(event) => updateDay(day.day_of_week, { is_working: event.target.checked })} />
                {SCHEDULE_DAYS[day.day_of_week]}
              </label>
              {day.is_working ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Field label="Start"><input className={inputClass} type="time" value={day.start_time} onChange={(event) => updateDay(day.day_of_week, { start_time: event.target.value })} /></Field>
                  <Field label="End"><input className={inputClass} type="time" value={day.end_time} onChange={(event) => updateDay(day.day_of_week, { end_time: event.target.value })} /></Field>
                  <Field label="Break starts"><input className={inputClass} type="time" value={day.break_start} onChange={(event) => updateDay(day.day_of_week, { break_start: event.target.value })} /></Field>
                  <Field label="Break ends"><input className={inputClass} type="time" value={day.break_end} onChange={(event) => updateDay(day.day_of_week, { break_end: event.target.value })} /></Field>
                </div>
              ) : null}
            </div>
          ))}
          {!loading ? <button type="button" className="rounded-xl bg-[#12385F] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} onClick={() => void saveSchedule()}>{saving ? "Saving…" : "Save working hours"}</button> : null}
        </div>
      ) : null}
    </div>
  );
}

export function StaffFormScreen({ id }) {
  const spa = useSpa();
  const existing = id ? spa.staff.find((item) => item.id === id) : null;
  const title = id ? "Edit staff" : "Add staff";
  const { exitTo } = useRecordExit(title);
  const [form, setForm] = useState(() => existing || { name: "", role: "Stylist", phone: "", salary: 0, shiftId: "", active: true, days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] });
  const [shifts, setShifts] = useState([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchSpaWorkShifts()
      .then((rows) => {
        if (!cancelled) setShifts(rows);
      })
      .catch((error) => {
        if (!cancelled) toast.error(error?.message || "Work shifts could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, []);
  if (id && !existing) return <Empty title="Staff member not found" detail="They may have been removed from this browser's sample data." />;
  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const error = await spa.saveStaff(form);
      if (error) {
        toast.error(error);
        return;
      }
      toast.success("Staff saved.");
      exitTo("/spa/staff");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
    <StaffScreen />
    <RecordFormDialog title={title} backHref="/spa/staff">
      <form onSubmit={save}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><input className={inputClass} required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
        <Field label="Role"><input className={inputClass} value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })} /></Field>
        <Field label="Phone"><input className={inputClass} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
        {form.salary != null ? (
          <Field label="Monthly salary (KSh)"><input className={inputClass} type="number" min="0" step="0.01" value={form.salary ?? 0} onChange={(event) => setForm({ ...form, salary: event.target.value })} /></Field>
        ) : null}
        <Field label="Work shift">
          <SpaSelect aria-label="Work shift" value={form.shiftId || ""} onChange={(event) => setForm({ ...form, shiftId: event.target.value })} options={[{ value: "", label: "Select a work shift" }, ...shifts.map((shift) => ({ value: shift.id, label: shift.name }))]} />
          {Number(form.salary) > 0 ? <p className="theme-subtext mt-1 text-xs">Required for payroll when salary is greater than zero.</p> : null}
        </Field>
      </div>
      <p className="theme-subtext mt-2 text-sm">Commission is set per service in the <AppNavLink href="/spa/services" className="font-medium text-[var(--theme-accent-text)]">Services catalogue</AppNavLink>, matching the mobile payroll calculation. The staff pay report attributes it to the person who performed the service.</p>
      <fieldset className="mt-3">
        <legend className="text-xs font-medium text-slate-500">Availability</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {DAYS.map((day) => (
            <label key={day} className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={(form.days || []).includes(day)} onChange={(event) => setForm((current) => ({
                ...current,
                days: event.target.checked ? [...(current.days || []), day] : current.days.filter((item) => item !== day),
              }))} />
              {day}
            </label>
          ))}
        </div>
      </fieldset>
      <RecordFormActions backHref="/spa/staff" />
      </form>
    </RecordFormDialog>
    </>
  );
}
