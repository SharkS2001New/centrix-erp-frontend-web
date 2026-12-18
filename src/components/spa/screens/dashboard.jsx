"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarPlus,
  ShoppingBag,
  UserPlus,
  Wallet,
  Users,
  Footprints,
  CalendarCheck,
  Play,
  Armchair,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
} from "lucide-react";
import { datePart, formatLong, formatTime, ksh, todayISO } from "@/lib/spa/format";
import { useAuth } from "@/contexts/auth-context";
import { isSpaFeatureEnabled } from "@/lib/org-settings-tabs";
import { useSpa } from "@/lib/spa/store";
import { toast } from "@/lib/toast";
import { Badge, Button, Card, Field, SpaSelect } from "@/components/spa/ui";

function greetingForHour(hour) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function serviceStatusLabel(status) {
  switch (status) {
    case "booked":
    case "scheduled":
      return "Booked";
    case "confirmed":
      return "Confirmed";
    case "checked_in":
    case "waiting":
      return "Waiting";
    case "called":
      return "Called";
    case "in_progress":
      return "In Service";
    case "completed":
      return "Completed";
    case "no_show":
      return "No-show";
    case "cancelled":
      return "Cancelled";
    default:
      return String(status || "").replaceAll("_", " ");
  }
}

export function DashboardScreen() {
  const spa = useSpa();
  const { user, capabilities } = useAuth();
  const [now, setNow] = useState(null);
  const firstName = String(user?.full_name || user?.username || "there").split(" ")[0];
  const today = todayISO();
  const hour = new Date().getHours();

  useEffect(() => {
    setNow(Date.now());
  }, []);

  const daySales = useMemo(() => spa.salesOn(today), [spa, today]);
  const salesTotal = useMemo(
    () => daySales.reduce((sum, sale) => sum + sale.total, 0),
    [daySales],
  );
  const appointments = useMemo(
    () => spa.appointments.filter((item) => datePart(item.start) === today && item.status !== "cancelled"),
    [spa.appointments, today],
  );
  const walkIns = useMemo(
    () => spa.walkIns.filter((item) => datePart(item.at) === today && item.status === "waiting"),
    [spa.walkIns, today],
  );
  const waitingQueue = useMemo(
    () => spa.walkIns.filter((item) => item.status === "waiting"),
    [spa.walkIns],
  );
  const servingQueue = useMemo(
    () => spa.walkIns.filter((item) => item.status === "serving"),
    [spa.walkIns],
  );
  const inProgress = useMemo(
    () => appointments.filter((item) => item.status === "in_progress"),
    [appointments],
  );
  const upcoming = useMemo(
    () =>
      appointments
        .filter((item) => item.status === "booked")
        .sort((a, b) => String(a.start).localeCompare(String(b.start))),
    [appointments],
  );
  const outstanding = useMemo(
    () => spa.expenses.filter((item) => item.status === "pending").reduce((sum, item) => sum + item.amount, 0),
    [spa.expenses],
  );

  const trend = useMemo(() => {
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (6 - index));
      const iso = todayISO(date);
      const total = spa.sales
        .filter((sale) => sale.status === "completed" && datePart(sale.at) === iso)
        .reduce((sum, sale) => sum + sale.total, 0);
      return { label: date.toLocaleDateString("en-KE", { weekday: "short" }), total };
    });
  }, [spa.sales]);

  const max = Math.max(...trend.map((item) => item.total), 1);
  const top = useMemo(() => {
    const serviceTotals = {};
    for (const sale of spa.sales) {
      if (sale.status !== "completed") continue;
      for (const line of sale.lines) {
        if (line.kind !== "service") continue;
        serviceTotals[line.name] = (serviceTotals[line.name] || 0) + line.price * line.qty;
      }
    }
    return Object.entries(serviceTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
  }, [spa.sales]);

  const points = trend
    .map((item, index) => {
      const x = trend.length === 1 ? 0 : (index / (trend.length - 1)) * 100;
      const y = 100 - (item.total / max) * 100;
      return `${x},${y}`;
    })
    .join(" ");

  const lowStock = useMemo(() => spa.lowStock(), [spa]);
  const busyStaff = useMemo(
    () => new Set(inProgress.map((item) => item.staffId).filter(Boolean)),
    [inProgress],
  );
  const availableStaff = useMemo(
    () => spa.staff.filter((person) => person.active !== false && !busyStaff.has(person.id)),
    [spa.staff, busyStaff],
  );
  const lateBookings = useMemo(() => {
    if (now == null) return [];
    return appointments.filter((item) => {
      if (item.status !== "booked" && item.status !== "confirmed") return false;
      const start = new Date(item.start).getTime();
      return Number.isFinite(start) && start < now;
    });
  }, [appointments, now]);
  const unassigned = useMemo(
    () => appointments.filter((item) => !item.staffId && item.status !== "completed"),
    [appointments],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0E2340] sm:text-2xl">
            {greetingForHour(hour)}, {firstName}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {spa.profile?.name || "Service workspace"} · {spa.branch}
          </p>
        </div>
        <p className="text-sm text-slate-500">{formatLong(today)}</p>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi
          label="Today's bookings"
          value={appointments.length}
          hint={`${upcoming.length} still booked`}
          icon={CalendarCheck}
          tint="bg-blue-50 text-blue-600"
        />
        <Kpi
          label="In queue"
          value={walkIns.length}
          hint={walkIns.length ? "Waiting to be seated" : "Queue clear"}
          icon={Footprints}
          tint="bg-amber-50 text-amber-600"
        />
        <Kpi
          label="In service"
          value={inProgress.length}
          hint="With a provider now"
          icon={Play}
          tint="bg-violet-50 text-violet-600"
        />
        <Kpi
          label="Available staff"
          value={availableStaff.length}
          hint={`${spa.staff.filter((person) => person.active !== false).length} on the team`}
          icon={Users}
          tint="bg-emerald-50 text-emerald-600"
        />
        <Kpi
          label="Today's revenue"
          value={ksh(salesTotal)}
          hint={`${daySales.length} checkout${daySales.length === 1 ? "" : "s"}`}
          icon={Wallet}
          tint="bg-sky-50 text-sky-700"
        />
      </section>

      <Card className="space-y-2">
        <h2 className="text-sm font-semibold text-[#0E2340]">Alerts</h2>
        {lateBookings.length === 0 && unassigned.length === 0 && lowStock.length === 0 && outstanding <= 0 ? (
          <p className="text-sm text-slate-500">No late bookings, unassigned visits, or low supplies.</p>
        ) : (
          <ul className="space-y-1 text-sm text-slate-600">
            {lateBookings.length > 0 ? <li>{lateBookings.length} booking{lateBookings.length === 1 ? "" : "s"} running late.</li> : null}
            {unassigned.length > 0 ? <li>{unassigned.length} booking{unassigned.length === 1 ? "" : "s"} with no staff member.</li> : null}
            {lowStock.length > 0 ? <li>{lowStock.length} suppl{lowStock.length === 1 ? "y is" : "ies are"} low.</li> : null}
            {outstanding > 0 ? <li>Pending expenses {ksh(outstanding)}.</li> : null}
          </ul>
        )}
      </Card>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0E2340]">Today&apos;s schedule</h2>
            {isSpaFeatureEnabled(capabilities, "appointments") ? (
              <Link href="/spa/appointments" className="text-xs font-medium text-[var(--theme-accent-text)]">
                Open calendar
              </Link>
            ) : null}
          </div>
          {inProgress.length === 0 && upcoming.length === 0 ? (
            <p className="text-sm text-slate-500">No bookings in service or still booked for today.</p>
          ) : (
            <ul className="space-y-2">
              {[...inProgress, ...upcoming.slice(0, 6)].map((item) => {
                const client = spa.clients.find((row) => row.id === item.clientId);
                const service = spa.services.find((row) => row.id === item.serviceId);
                const staff = spa.staff.find((row) => row.id === item.staffId);
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#0E2340]">
                        {client?.name || item.customerName || "Client"} · {formatTime(item.start)}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {service?.name || item.serviceName || "Service"}
                        {staff?.name || item.staffName ? ` · ${staff?.name || item.staffName}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          item.status === "in_progress"
                            ? "blue"
                            : item.status === "completed"
                              ? "green"
                              : "amber"
                        }
                      >
                        {serviceStatusLabel(item.status)}
                      </Badge>
                      {item.status === "booked" ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
                          onClick={async () => {
                            const error = await spa.setAppointmentStatus(item.id, "in_progress");
                            if (error) toast.error(error);
                            else toast.success("Service started.");
                          }}
                        >
                          <Play size={12} /> Start
                        </button>
                      ) : null}
                      {item.status === "in_progress" || item.status === "booked" ? (
                        <Link
                          href={`/spa/pos?appointment=${encodeURIComponent(item.id)}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <ShoppingBag size={12} /> POS/SALE
                        </Link>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {isSpaFeatureEnabled(capabilities, "appointments") ? (
              <Action href="/spa/appointments/new" icon={CalendarPlus} label="New booking" tint="bg-blue-50 text-blue-600" />
            ) : null}
            {isSpaFeatureEnabled(capabilities, "pos") ? (
              <Action href="/spa/pos" icon={ShoppingBag} label="POS/SALE" tint="bg-emerald-50 text-emerald-600" />
            ) : null}
            {isSpaFeatureEnabled(capabilities, "clients") ? (
              <Action href="/spa/clients/new" icon={UserPlus} label="New client" tint="bg-violet-50 text-violet-600" />
            ) : null}
            {isSpaFeatureEnabled(capabilities, "appointments") ? (
              <Action href="/spa/appointments/walk-in" icon={Footprints} label="Add walk-in" tint="bg-amber-50 text-amber-600" />
            ) : null}
            {isSpaFeatureEnabled(capabilities, "reports") ? (
              <Action href="/spa/end-of-day" icon={ClipboardCheck} label="End of day" tint="bg-sky-50 text-sky-600" />
            ) : null}
          </div>
        </Card>

        <Card id="queue" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0E2340]">Queue</h2>
            {isSpaFeatureEnabled(capabilities, "appointments") ? (
              <Link href="/spa/appointments/walk-in" className="text-xs font-medium text-[var(--theme-accent-text)]">
                Add guest
              </Link>
            ) : null}
          </div>
          {waitingQueue.length === 0 ? (
            <p className="text-sm text-slate-500">No one waiting. Walk-ins appear here until they are seated.</p>
          ) : (
            <ul className="space-y-3">
              {waitingQueue.map((guest, index) => (
                <WalkInSeatRow
                  key={guest.id}
                  guest={guest}
                  spa={spa}
                  canMoveUp={index > 0}
                  canMoveDown={index < waitingQueue.length - 1}
                  onMove={async (direction) => {
                    const next = [...waitingQueue];
                    const target = index + direction;
                    [next[index], next[target]] = [next[target], next[index]];
                    const error = await spa.reorderWalkIns(next.map((item) => item.id));
                    if (error) toast.error(error);
                  }}
                />
              ))}
            </ul>
          )}
          {servingQueue.length > 0 ? (
            <div className="border-t border-slate-100 pt-3">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">In service</h3>
              <ul className="space-y-2">
                {servingQueue.map((guest) => (
                  <li key={guest.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-white px-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-[#0E2340]">{guest.name}</span>
                      <span className="theme-subtext block truncate text-xs">
                        {guest.phone || "No phone"} · {guest.serviceName || "Walk-in"}
                      </span>
                    </span>
                    <Link
                      href={`/spa/pos?queue=${encodeURIComponent(guest.id)}`}
                      className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      POS/SALE
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.8fr)]">
        <Card>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0E2340]">Revenue trend</h2>
            <span className="text-xs text-slate-400">This week</span>
          </div>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="mt-4 h-40 w-full" role="img" aria-label="Service revenue this week">
            <polyline fill="none" stroke="#2563EB" strokeWidth="1.5" points={points} vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="mt-2 flex justify-between text-xs text-slate-400">
            {trend.map((item) => (
              <span key={item.label}>{item.label}</span>
            ))}
          </div>
        </Card>
        <Card>
          <h2 className="text-sm font-semibold text-[#0E2340]">Recent appointments</h2>
          <ul className="mt-3 space-y-3">
            {appointments.length === 0 ? (
              <li className="text-sm text-slate-500">No appointments today.</li>
            ) : (
              appointments.slice(0, 6).map((item) => {
                const client = spa.clients.find((row) => row.id === item.clientId);
                const service = spa.services.find((row) => row.id === item.serviceId);
                return (
                  <li key={item.id} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{client?.name || item.customerName || "Client"}</p>
                      <p className="truncate text-xs text-slate-500">
                        {service?.name || item.serviceName || "Service"} · {formatTime(item.start)}
                      </p>
                    </div>
                    <Badge
                      tone={
                        item.status === "completed" ? "green" : item.status === "in_progress" ? "blue" : "amber"
                      }
                    >
                      {serviceStatusLabel(item.status)}
                    </Badge>
                  </li>
                );
              })
            )}
          </ul>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="text-sm font-semibold text-[#0E2340]">Low supplies</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {lowStock.length === 0 ? (
              <li className="text-slate-500">Supply levels look fine.</li>
            ) : (
              lowStock.map((item) => (
                <li key={item.id} className="flex justify-between">
                  <span>{item.name}</span>
                  <span className="text-amber-700">{item.qty} left</span>
                </li>
              ))
            )}
          </ul>
          {isSpaFeatureEnabled(capabilities, "inventory") ? (
            <Link href="/spa/inventory" className="mt-3 inline-block text-sm font-medium text-[var(--theme-accent-text)]">
              View supplies
            </Link>
          ) : null}
        </Card>
        <Card>
          <h2 className="text-sm font-semibold text-[#0E2340]">Top services</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {top.length === 0 ? (
              <li className="text-slate-500">No completed services yet.</li>
            ) : (
              top.map(([name, total]) => (
                <li key={name} className="flex justify-between">
                  <span>{name}</span>
                  <span>{ksh(total)}</span>
                </li>
              ))
            )}
          </ul>
        </Card>
      </section>
    </div>
  );
}

function WalkInSeatRow({ guest, spa, canMoveUp, canMoveDown, onMove }) {
  const [staffId, setStaffId] = useState(spa.staff[0]?.id || "");
  const [chairId, setChairId] = useState(spa.features.chairs ? spa.chairs?.[0]?.id || "" : "");
  const service = spa.services.find((item) => item.id === guest.serviceId);

  return (
    <li className="rounded-xl border border-slate-100 bg-white px-3 py-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[#0E2340]">{guest.name}</p>
          <p className="truncate text-xs text-slate-500">
          {guest.phone || "No phone"} · {service?.name || guest.serviceName || "Any service"} · {formatTime(guest.at)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex flex-col">
            <button type="button" aria-label={`Move ${guest.name} up`} disabled={!canMoveUp} className="rounded p-1 text-slate-500 disabled:opacity-30" onClick={() => void onMove(-1)}>
              <ChevronUp size={14} />
            </button>
            <button type="button" aria-label={`Move ${guest.name} down`} disabled={!canMoveDown} className="rounded p-1 text-slate-500 disabled:opacity-30" onClick={() => void onMove(1)}>
              <ChevronDown size={14} />
            </button>
          </div>
          <Badge tone="amber">Waiting</Badge>
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <Field label="Staff">
          <SpaSelect
            value={staffId}
            onChange={(event) => setStaffId(event.target.value)}
            options={spa.staff.filter((s) => s.active !== false).map((item) => ({ value: item.id, label: item.name }))}
          />
        </Field>
        {spa.features.chairs ? (
          <Field label="Chair">
            <SpaSelect
              value={chairId}
              onChange={(event) => setChairId(event.target.value)}
              options={[
                { value: "", label: "Any chair" },
                ...(spa.chairs || []).map((item) => ({ value: item.id, label: item.name })),
              ]}
            />
          </Field>
        ) : (
          <div />
        )}
        <div className="flex items-end">
          <Button
            className="w-full sm:w-auto"
            onClick={async () => {
              const err = await spa.seatWalkIn(guest.id, staffId, chairId);
              if (typeof err === "string") {
                toast.error(err);
                return;
              }
              toast.success(`${guest.name} is seated.`);
            }}
          >
            <Armchair size={14} /> Seat
          </Button>
        </div>
      </div>
    </li>
  );
}

function Kpi({ label, value, hint, icon: Icon, tint }) {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
        <span className={`grid h-9 w-9 place-items-center rounded-xl ${tint}`}>
          <Icon size={16} />
        </span>
      </div>
      <p className="mt-3 break-words text-xl font-semibold text-[#0E2340] sm:text-2xl">{value}</p>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </Card>
  );
}

function Action({ href, icon: Icon, label, tint }) {
  return (
    <Link
      href={href}
      className="flex flex-col items-start gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-sm font-medium text-[#0E2340]"
    >
      <span className={`grid h-8 w-8 place-items-center rounded-lg ${tint}`}>
        <Icon size={16} />
      </span>
      {label}
    </Link>
  );
}
