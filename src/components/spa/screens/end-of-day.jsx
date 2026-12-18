"use client";

import { useEffect, useState } from "react";
import { Card, PageHeader, SpaFilters, toolbarControlClass } from "@/components/spa/ui";
import { fetchSpaServiceReport } from "@/lib/spa/api";
import { ksh, todayISO } from "@/lib/spa/format";
import { summarizeSpaEndOfDay } from "@/lib/spa/end-of-day";

export function EndOfDayScreen() {
  const [day, setDay] = useState(todayISO());
  const [branchId, setBranchId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetchSpaServiceReport(day, day, {
      branchId: branchId || undefined,
      staffId: staffId || undefined,
    })
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "End of day could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [branchId, day, reload, staffId]);

  const summary = summarizeSpaEndOfDay(report);
  const branches = Array.isArray(report?.branches) ? report.branches : [];
  const staffOptions = Array.isArray(report?.staff_options) ? report.staff_options : [];

  return (
    <div>
      <PageHeader title="End of day" detail="Daily service and product takings, staff commission, and each person’s share.">
        <button
          type="button"
          className="theme-secondary-btn rounded-lg px-3 py-2 text-sm font-medium"
          onClick={() => setReload((current) => current + 1)}
        >
          Refresh
        </button>
      </PageHeader>
      <SpaFilters>
        <label className="grid gap-1 text-sm">
          <span className="theme-subtext text-xs font-medium">Day</span>
          <input
            type="date"
            className={toolbarControlClass}
            value={day}
            max={todayISO()}
            aria-label="End of day date"
            onChange={(event) => setDay(event.target.value)}
          />
        </label>
        {report?.can_choose_branch && branches.length > 1 ? (
          <label className="grid gap-1 text-sm">
            <span className="theme-subtext text-xs font-medium">Branch</span>
            <select
              className={toolbarControlClass}
              value={branchId}
              onChange={(event) => {
                setBranchId(event.target.value);
                setStaffId("");
              }}
            >
              <option value="">All branches</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.name}</option>
              ))}
            </select>
          </label>
        ) : null}
        {report?.can_choose_staff ? (
          <label className="grid gap-1 text-sm">
            <span className="theme-subtext text-xs font-medium">Staff</span>
            <select
              className={toolbarControlClass}
              value={staffId}
              onChange={(event) => setStaffId(event.target.value)}
            >
              <option value="">All staff</option>
              {staffOptions.map((person) => (
                <option key={person.id} value={person.id}>{person.name}</option>
              ))}
            </select>
          </label>
        ) : null}
      </SpaFilters>

      {loading ? <p className="theme-subtext py-6 text-sm">Loading daily close…</p> : null}
      {error ? (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          <button type="button" className="font-medium underline" onClick={() => setReload((current) => current + 1)}>
            Retry
          </button>
        </div>
      ) : null}
      {!loading && !error && report ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Takings" value={ksh(summary.takings)} />
            <Metric label="Services" value={ksh(summary.services)} />
            <Metric label="Products" value={ksh(summary.products)} />
            <Metric label="Commission" value={ksh(summary.commission)} />
          </section>
          <section className="mt-4 space-y-3">
            <h2 className="theme-heading text-base font-semibold">Staff close</h2>
            {summary.staff.length === 0 ? (
              <Card><p className="theme-subtext text-sm">No one sold a service or a product on this day.</p></Card>
            ) : summary.staff.map((person) => (
              <Card key={person.id}>
                <h3 className="theme-heading font-semibold">{person.name || "Staff"}</h3>
                <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <Metric label="Services" value={ksh(person.services)} />
                  <Metric label="Products" value={ksh(person.products)} />
                  <Metric label="Tips" value={ksh(person.tips)} />
                  <Metric label="Commission" value={ksh(person.commission)} />
                  <Metric label="Shop keeps" value={ksh(person.shopKeeps)} />
                  <Metric label="Person keeps" value={ksh(person.personKeeps)} />
                </div>
              </Card>
            ))}
          </section>
          {summary.unassigned > 0 ? (
            <p className="theme-subtext mt-4 text-sm">
              Unassigned services {ksh(summary.unassigned)}. Assign staff on the ticket so the amount lands on the right person.
            </p>
          ) : null}
          {summary.tips > 0 ? (
            <p className="theme-subtext mt-2 text-sm">
              Tips {ksh(summary.tips)} are included with the person who took the ticket.
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <Card>
      <dt className="theme-subtext text-xs uppercase tracking-wide">{label}</dt>
      <dd className="theme-heading mt-1 text-lg font-semibold tabular-nums">{value}</dd>
    </Card>
  );
}
