"use client";

import { useEffect, useState } from "react";
import { fetchSpaServiceReport } from "@/lib/spa/api";
import { ksh, todayISO } from "@/lib/spa/format";
import { daysAgo, weekStart, monthStart } from "@/lib/spa/reports";
import { Button, Card, PageHeader, SpaFilters, pillClass, toolbarControlClass } from "@/components/spa/ui";

const SECTIONS = [
  ["overview", "Overview"],
  ["bookings", "Bookings"],
  ["staff", "Staff"],
  ["services", "Services"],
];

export function ReportsScreen() {
  const [section, setSection] = useState("overview");
  const [from, setFrom] = useState(todayISO(daysAgo(6)));
  const [to, setTo] = useState(todayISO());
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [branchId, setBranchId] = useState("");
  const [staffId, setStaffId] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (from > to) {
      setLoading(false);
      setError("Choose an end date on or after the start date.");
      return undefined;
    }
    setLoading(true);
    setError("");
    fetchSpaServiceReport(from, to, {
      branchId: branchId || undefined,
      staffId: staffId || undefined,
    })
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((reason) => {
        if (!cancelled) setError(reason?.message || "The service report could not be loaded.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, reload, branchId, staffId]);

  const payments = Array.isArray(report?.payments) ? report.payments : [];
  const staff = Array.isArray(report?.staff) ? report.staff : [];
  const services = Array.isArray(report?.top_services) ? report.top_services : [];

  return (
    <div>
      <PageHeader title="Reports" detail="Bookings, service takings, staff and tips from posted checkouts.">
        <Button variant="ghost" onClick={() => setReload((current) => current + 1)}>Refresh</Button>
      </PageHeader>
      <SpaFilters>
        <input className={toolbarControlClass} type="date" aria-label="From" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
        <input className={toolbarControlClass} type="date" aria-label="To" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
        <button type="button" className={pillClass(false)} onClick={() => { const day = todayISO(); setFrom(day); setTo(day); }}>Today</button>
        <button type="button" className={pillClass(false)} onClick={() => { const day = todayISO(); setFrom(weekStart(day)); setTo(day); }}>This week</button>
        <button type="button" className={pillClass(false)} onClick={() => { const day = todayISO(); setFrom(monthStart(day)); setTo(day); }}>This month</button>
        {report?.can_choose_branch && Array.isArray(report.branches) && report.branches.length > 1 ? (
          <select
            className={toolbarControlClass}
            aria-label="Branch"
            value={branchId}
            onChange={(event) => { setBranchId(event.target.value); setStaffId(""); }}
          >
            <option value="">All branches</option>
            {report.branches.map((branch) => (
              <option key={branch.id} value={branch.id}>{branch.name}</option>
            ))}
          </select>
        ) : null}
        {report?.can_choose_staff ? (
          <select
            className={toolbarControlClass}
            aria-label="Staff"
            value={staffId}
            onChange={(event) => setStaffId(event.target.value)}
          >
            <option value="">All staff</option>
            {(Array.isArray(report.staff_options) ? report.staff_options : []).map((person) => (
              <option key={person.id} value={person.id}>{person.name}</option>
            ))}
          </select>
        ) : null}
      </SpaFilters>
      <div className="mb-4 flex flex-wrap gap-2">
        {SECTIONS.map(([id, label]) => (
          <button key={id} type="button" className={pillClass(section === id)} onClick={() => setSection(id)}>{label}</button>
        ))}
      </div>
      {loading ? <p className="text-sm text-slate-500">Loading the service report…</p> : null}
      {error ? <p className="mb-4 text-sm text-red-600">{error}</p> : null}
      {!loading && !error && report ? (
        <>
          {section === "overview" || section === "bookings" ? (
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Metric label="Bookings" value={report.bookings} />
              <Metric label="Kept" value={report.kept} />
              <Metric label="No-shows" value={report.no_shows} />
              <Metric label="Cancelled" value={report.cancelled} />
              <Metric label="Walk-ins" value={report.walk_ins} />
              <Metric label="Still open" value={report.still_open} />
            </section>
          ) : null}
          {section === "overview" ? (
            <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Metric label="Service revenue" value={ksh(report.service_revenue)} />
              <Metric label="Tips" value={ksh(report.tips)} />
              <Metric label="Product extras" value={ksh(report.product_extras)} />
              <Metric label="Discounts" value={ksh(report.discounts)} />
              <Metric label="Takings" value={ksh(report.takings)} />
              <Metric label="Clients who came back" value={report.returning_clients} hint={`${report.clients_served} served`} />
            </section>
          ) : null}
          {section === "overview" ? (
            <Card className="mt-4">
              <h2 className="text-sm font-semibold">Payments</h2>
              <Rows
                empty="No checkouts in this range."
                rows={payments.map((row) => [row.method, ksh(row.amount)])}
              />
            </Card>
          ) : null}
          {section === "overview" || section === "staff" ? (
            <Card className="mt-4">
              <h2 className="text-sm font-semibold">Revenue by staff</h2>
              <Rows
                empty="No staff takings in this range."
                rows={staff.map((row) => [
                  row.name,
                  `${ksh(row.services)} · tip ${ksh(row.tips)} · commission ${ksh(row.commission)}`,
                ])}
              />
              {Number(report.unassigned) > 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  Unassigned services {ksh(report.unassigned)}. Set a staff member on the ticket so the takings land on the right person.
                </p>
              ) : null}
            </Card>
          ) : null}
          {section === "overview" || section === "services" ? (
            <Card className="mt-4">
              <h2 className="text-sm font-semibold">Top services</h2>
              <Rows
                empty="No services were checked out in this range."
                rows={services.map((row) => [row.name, `${row.count} · ${ksh(row.amount)}`])}
              />
            </Card>
          ) : null}
          <p className="mt-4 text-sm text-slate-500">
            Salary is paid when the payroll run is processed. What each person earned is already part of that salary.
          </p>
        </>
      ) : null}
    </div>
  );
}

function Metric({ label, value, hint }) {
  return (
    <Card>
      <p className="text-xs uppercase text-slate-400">{label}</p>
      <p className="mt-2 break-words text-xl font-semibold sm:text-2xl">{value}</p>
      {hint ? <p className="theme-subtext mt-1 text-xs">{hint}</p> : null}
    </Card>
  );
}

function Rows({ rows, empty }) {
  if (!rows.length) return <p className="theme-subtext mt-3 text-sm">{empty}</p>;
  return (
    <ul className="mt-3 space-y-2 text-sm">
      {rows.map(([label, value]) => (
        <li key={label} className="flex items-start justify-between gap-3">
          <span>{label}</span>
          <span className="text-right font-medium">{value}</span>
        </li>
      ))}
    </ul>
  );
}
