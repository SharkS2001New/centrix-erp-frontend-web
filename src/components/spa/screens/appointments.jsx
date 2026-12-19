"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppNavLink } from "@/components/layout/app-nav-link";
import { RecordFormActions, RecordFormDialog, useRecordExit } from "@/components/record-form-page";
import { toast } from "@/lib/toast";
import { datePart, formatLong, formatTime, minutesOf, todayISO } from "@/lib/spa/format";
import { useSpa } from "@/lib/spa/store";
import { useAppRouter } from "@/lib/use-app-router";
import { Badge, Button, Empty, Field, SpaContextMenu, SpaFilters, SpaSelect, inputClass, primaryLinkClass, textAreaClass, toolbarControlClass } from "@/components/spa/ui";

const START = 8 * 60;
const END = 19 * 60;
const DAY_HOURS = (END - START) / 60;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function bookingHref(draft) {
  if (draft.id) return `/spa/appointments/${encodeURIComponent(draft.id)}/edit`;
  const query = new URLSearchParams();
  if (draft.start) query.set("start", draft.start);
  if (draft.staffId) query.set("staff", draft.staffId);
  const suffix = query.toString();
  return suffix ? `/spa/appointments/new?${suffix}` : "/spa/appointments/new";
}

export function AppointmentsScreen() {
  const spa = useSpa();
  const params = useSearchParams();
  const router = useAppRouter();
  const [view, setView] = useState("day");
  const [date, setDate] = useState(todayISO());
  const [menu, setMenu] = useState(null);
  const [depositAppointment, setDepositAppointment] = useState(null);
  const [hourPx, setHourPx] = useState(40);
  const frameRef = useRef(null);
  const laneRef = useRef(null);
  const dayClick = useRef(null);
  const visible = spa.appointments.filter((item) =>
    item.status !== "cancelled" || item.depositAvailableAmount > 0,
  );
  const staffColumns = spa.staff.length
    ? spa.staff
    : [...new Map(
        spa.appointments
          .filter((item) => item.staffId)
          .map((item) => [item.staffId, { id: item.staffId, name: item.staffName || "Staff member" }]),
      ).values()];
  if (
    spa.appointments.some((item) => !item.staffId) ||
    (staffColumns.length === 0 && view !== "week")
  ) {
    staffColumns.push({ id: "", name: "Unassigned" });
  }

  useEffect(() => {
    if (params.get("new") === "1") router.replace("/spa/appointments/new");
  }, [params, router]);

  const days = useMemo(() => {
    const start = new Date(`${date}T12:00:00`);
    if (view === "month") {
      const first = new Date(start.getFullYear(), start.getMonth(), 1);
      const gridStart = new Date(first);
      gridStart.setDate(1 - first.getDay());
      return Array.from({ length: 42 }, (_, index) => {
        const day = new Date(gridStart);
        day.setDate(gridStart.getDate() + index);
        return todayISO(day);
      });
    }
    if (view === "week") {
      const monday = new Date(start);
      const offset = (monday.getDay() + 6) % 7;
      monday.setDate(monday.getDate() - offset);
      return Array.from({ length: 7 }, (_, index) => {
        const day = new Date(monday);
        day.setDate(monday.getDate() + index);
        return todayISO(day);
      });
    }
    return [date];
  }, [date, view]);

  const period = view === "month" ? days.filter((iso) => iso.slice(0, 7) === date.slice(0, 7)) : days;
  const periodItems = visible.filter((item) => period.includes(datePart(item.start)));
  const counts = {
    booked: periodItems.filter((item) => item.status === "booked").length,
    checked_in: periodItems.filter((item) => item.status === "checked_in").length,
    in_progress: periodItems.filter((item) => item.status === "in_progress").length,
    completed: periodItems.filter((item) => item.status === "completed").length,
  };
  const nowTop = nowOffset(view === "month" ? "" : view === "week" ? (days.includes(todayISO()) ? todayISO() : "") : date, hourPx);
  const columns = view === "week" ? days : staffColumns;
  const columnCount = Math.max(columns.length, 1);

  useLayoutEffect(() => {
    const node = frameRef.current;
    const scroller = scrollParent(node);
    if (!node || !scroller) return undefined;
    const fit = () => {
      const style = window.getComputedStyle(scroller);
      const available = scroller.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
      if (available > 160) node.style.height = `${Math.floor(available)}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const node = laneRef.current;
    if (!node || view === "month") return undefined;
    const measure = () => {
      const next = Math.round((node.clientHeight / DAY_HOURS) * 10) / 10;
      if (next > 8) setHourPx((current) => (current === next ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [view, date, columnCount]);

  if (!spa.ready) {
    return <Empty title="Loading appointments" detail="Connecting to the Spa operations service…" />;
  }
  if (spa.apiError) {
    return <Empty title="Appointments unavailable" detail={spa.apiError} />;
  }

  return (
    <div ref={frameRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="mb-2 flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="theme-heading text-xl font-medium">Bookings</h1>
          <p className="theme-subtext truncate text-sm">{periodTitle(view, date, days)} · {spa.branch}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="theme-panel flex rounded-lg p-1 shadow-sm">
            {["day", "week", "month"].map((option) => (
              <button key={option} type="button" className={`rounded-md px-2.5 py-1.5 text-sm capitalize sm:px-3 ${view === option ? "bg-[var(--theme-primary)] text-white" : "theme-subtext"}`} onClick={() => setView(option)}>{option}</button>
            ))}
          </div>
          <AppNavLink href="/spa/appointments/new" className={primaryLinkClass}>New booking</AppNavLink>
        </div>
      </div>
      <div className="shrink-0">
      <SpaFilters>
        <button type="button" className="theme-secondary-btn h-[38px] rounded-lg px-3 text-sm" onClick={() => setDate((current) => shiftDate(current, view, -1))}>Previous</button>
        <input type="date" className={toolbarControlClass} value={date} aria-label="Calendar date" onChange={(event) => setDate(event.target.value)} />
        <button type="button" className="theme-secondary-btn h-[38px] rounded-lg px-3 text-sm" onClick={() => setDate((current) => shiftDate(current, view, 1))}>Next</button>
        <button type="button" className="theme-secondary-btn h-[38px] rounded-lg px-3 text-sm" onClick={() => setDate(todayISO())}>Today</button>
      </SpaFilters>
      </div>
      <div className="mb-2 flex shrink-0 flex-wrap items-center gap-2">
        <CountChip label="Booked" value={counts.booked} />
        <CountChip label="Checked in" value={counts.checked_in} />
        <CountChip label="In service" value={counts.in_progress} />
        <CountChip label="Completed" value={counts.completed} />
        <span className="theme-subtext hidden self-center text-xs sm:inline">Double-click or right-click an open time to book.</span>
      </div>

      {view === "month" ? (
        <MonthBoard
          days={days}
          month={date.slice(0, 7)}
          selected={date}
          appointments={visible}
          staff={spa.staff}
          clients={spa.clients}
          onOpen={(iso) => {
            window.clearTimeout(dayClick.current);
            dayClick.current = window.setTimeout(() => {
              setDate(iso);
              setView("day");
            }, 220);
          }}
          onCreate={(iso, event) => {
            event.preventDefault();
            event.stopPropagation();
            window.clearTimeout(dayClick.current);
            router.push(bookingHref(blank(iso)));
          }}
          onMenu={(iso, event) => {
            event.preventDefault();
            setMenu({ x: event.clientX, y: event.clientY, items: [{ label: "New appointment", onSelect: () => router.push(bookingHref(blank(iso))) }] });
          }}
        />
      ) : (
        <div className="theme-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border shadow-sm">
          <div className="grid shrink-0" style={{ gridTemplateColumns: `2.5rem repeat(${columnCount}, minmax(0, 1fr))` }}>
            <div className="border-b border-[var(--theme-border)]" />
            {columns.map((item) => (
              <BoardHead key={typeof item === "string" ? item : item.id} column={item} count={periodItems.filter((row) => view === "week" ? datePart(row.start) === item : row.staffId === item.id).length} />
            ))}
          </div>
          <div ref={laneRef} className="min-h-0 flex-1 overflow-hidden">
            <div className="grid h-full" style={{ gridTemplateColumns: `2.5rem repeat(${columnCount}, minmax(0, 1fr))` }}>
              <div className="relative h-full bg-[var(--theme-surface-muted)]">
                {guideMarks(hourPx).filter((mark) => mark.major && mark.top < hourPx * DAY_HOURS - 8).map((mark) => (
                  <div key={mark.top} className="theme-subtext absolute right-1 text-[10px] tabular-nums" style={{ top: mark.top + 2 }}>{mark.label}</div>
                ))}
                {nowTop != null ? <div className="absolute right-1 z-10 -translate-y-1/2 rounded-full bg-rose-500 px-1 py-0.5 text-[9px] font-medium text-white" style={{ top: nowTop }}>Now</div> : null}
              </div>
              {columns.map((column) => (
                <ScheduleColumn
                  key={typeof column === "string" ? column : column.id}
                  column={column}
                  view={view}
                  date={date}
                  hour={hourPx}
                  items={visible.filter((item) => view === "week" ? datePart(item.start) === column : item.staffId === column.id && datePart(item.start) === date)}
                  nowTop={nowTop}
                  clients={spa.clients}
                  services={spa.services}
                  staff={spa.staff}
                  onBook={(draft) => router.push(bookingHref(draft))}
                  onEdit={(item) => router.push(bookingHref(item))}
                  onCheckIn={async (item) => {
                    const error = await spa.setAppointmentStatus(item.id, "checked_in");
                    if (error) toast.error(error);
                    else toast.success("Client checked in and added to the queue.");
                  }}
                  onStart={async (item) => {
                    const error = await spa.setAppointmentStatus(item.id, "in_progress");
                    if (error) toast.error(error);
                    else toast.success("Service started.");
                  }}
                  onCheckout={(item) => router.push(`/spa/pos?appointment=${encodeURIComponent(item.id)}`)}
                  onDeposit={setDepositAppointment}
                  onCancel={async (item) => {
                    const error = await spa.setAppointmentStatus(item.id, "cancelled");
                    if (error) toast.error(error);
                    else toast.success("Appointment cancelled.");
                  }}
                  onMenu={(event, items) => setMenu({ x: event.clientX, y: event.clientY, items })}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      <SpaContextMenu menu={menu} onClose={() => setMenu(null)} items={menu?.items ?? []} />
      {depositAppointment ? (
        <AppointmentDepositDialog
          appointment={depositAppointment}
          onClose={() => setDepositAppointment(null)}
        />
      ) : null}
    </div>
  );
}

function ScheduleColumn({ column, view, date, hour, items, nowTop, clients, services, staff, onBook, onEdit, onCancel, onCheckIn, onStart, onCheckout, onDeposit, onMenu }) {
  return (
    <div
      className="relative h-full min-h-0 overflow-hidden border-l border-[var(--theme-border)] bg-[var(--theme-surface)]"
      onDoubleClick={(event) => {
        if (event.target.closest("[data-appointment]")) return;
        onBook(slotFromClick(event, column, view, date, hour));
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        const booking = event.target.closest("[data-appointment]");
        if (booking) {
          const item = items.find((row) => row.id === booking.getAttribute("data-appointment"));
          if (!item) return;
          const actions = [{ label: "Edit appointment", onSelect: () => onEdit(item) }];
          if (item.status === "booked") {
            actions.push({ label: "Check in", onSelect: () => onCheckIn?.(item) });
            actions.push({ label: "Start service", onSelect: () => onStart?.(item) });
          } else if (item.status === "checked_in") {
            actions.push({ label: "Start service", onSelect: () => onStart?.(item) });
          }
          if (["booked", "checked_in", "in_progress"].includes(item.status)) {
            actions.push({ label: "POS/SALE", onSelect: () => onCheckout?.(item) });
          }
          if (
            item.clientId &&
            item.depositRequiredAmount > item.depositReceivedAmount &&
            !["cancelled", "completed", "no_show"].includes(item.status)
          ) {
            actions.push({ label: "Record deposit payment", onSelect: () => onDeposit?.(item) });
          }
          if (
            ["cancelled", "no_show"].includes(item.status) &&
            item.depositAvailableAmount > 0
          ) {
            actions.push({ label: "Resolve deposit credit", onSelect: () => onDeposit?.(item) });
          }
          if (item.status !== "cancelled" && item.status !== "completed") {
            actions.push({ label: "Cancel booking", onSelect: () => onCancel(item) });
          }
          onMenu(event, actions);
          return;
        }
        const draft = slotFromClick(event, column, view, date, hour);
        onMenu(event, [{ label: "New appointment", onSelect: () => onBook(draft) }]);
      }}
    >
      {guideMarks(hour).map((mark) => (
        <div key={mark.top} className={`pointer-events-none absolute inset-x-0 border-t border-[var(--theme-border)] ${mark.major ? "" : "border-dashed opacity-50"}`} style={{ top: mark.top }} />
      ))}
      {nowTop != null && (view === "week" ? column === todayISO() : true) ? <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-rose-500" style={{ top: nowTop }} /> : null}
      {items.map((item) => (
        <AppointmentCard
          key={item.id}
          item={item}
          hour={hour}
          client={clients.find((row) => row.id === item.clientId) || { name: item.customerName }}
          service={services.find((row) => row.id === item.serviceId)}
          color={staff.find((row) => row.id === item.staffId)?.color || "#DBEAFE"}
          onOpen={() => onEdit(item)}
        />
      ))}
    </div>
  );
}

function CountChip({ label, value }) {
  return (
    <span className="theme-panel inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm shadow-sm">
      <span className="font-semibold tabular-nums">{value}</span>
      <span className="theme-subtext">{label}</span>
    </span>
  );
}

function BoardHead({ column, count }) {
  if (typeof column === "string") {
    const today = column === todayISO();
    const day = new Date(`${column}T12:00:00`);
    return (
      <div className={`border-b border-l border-[var(--theme-border)] px-1 py-1.5 text-center ${today ? "bg-[color-mix(in_srgb,var(--theme-primary)_8%,transparent)]" : ""}`}>
        <p className={`truncate text-[11px] font-semibold ${today ? "text-[var(--theme-accent-text)]" : ""}`}>{day.toLocaleDateString("en-KE", { weekday: "short" })} {day.getDate()}</p>
        <p className="theme-subtext truncate text-[10px]">{count}</p>
      </div>
    );
  }
  return (
    <div className="border-b border-l border-[var(--theme-border)] px-2 py-1.5">
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: column.color || "#93C5FD" }} />
        <span className="truncate text-xs font-semibold sm:text-sm">{column.name}</span>
      </div>
      <p className="theme-subtext mt-0.5 truncate text-[10px] sm:text-xs">{count}</p>
    </div>
  );
}

function AppointmentCard({ item, client, service, color, hour, onOpen }) {
  const top = ((minutesOf(item.start) - START) / 60) * hour;
  const height = Math.max(Math.min(16, hour * 0.45), (item.duration / 60) * hour - 2);
  const quiet = item.status === "completed" || item.status === "no_show";
  return (
    <button
      type="button"
      data-appointment={item.id}
      className="absolute inset-x-0.5 z-[1] overflow-hidden rounded-md px-1 py-0.5 text-left text-slate-900 shadow-sm ring-1 ring-black/5 sm:inset-x-1"
      style={{
        top: top + 3,
        height,
        background: color,
        borderLeft: `3px solid color-mix(in srgb, ${color} 35%, #1e293b)`,
        opacity: quiet ? 0.7 : 1,
      }}
      onClick={onOpen}
      onDoubleClick={(event) => { event.stopPropagation(); onOpen(); }}
    >
      <p className="truncate text-xs font-semibold leading-4">{client?.name || "Client"}</p>
      {height >= 40 ? (
        <p className="truncate text-[11px] leading-4 text-slate-700">
          {service?.name || item.serviceName || "Service"}{height < 62 ? ` · ${formatTime(item.start)}` : ""}
        </p>
      ) : null}
      {height >= 62 ? <p className="truncate text-[10px] leading-4 text-slate-600">{formatTime(item.start)} · {statusLabel(item.status)}</p> : null}
    </button>
  );
}

function MonthBoard({ days, month, selected, appointments, staff, clients, onOpen, onCreate, onMenu }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="mb-1 grid shrink-0 grid-cols-7 gap-1 text-center text-[10px] font-medium uppercase tracking-wide sm:text-[11px]">
        {WEEKDAYS.map((day) => <div key={day} className="theme-subtext">{day}</div>)}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6 gap-1">
        {days.map((iso) => {
          const items = appointments.filter((item) => datePart(item.start) === iso);
          const outside = iso.slice(0, 7) !== month;
          const today = iso === todayISO();
          return (
            <button
              key={iso}
              type="button"
              className={`theme-panel h-full min-h-0 overflow-hidden rounded-lg border p-1 text-left ${iso === selected ? "border-[var(--theme-primary)]" : ""} ${outside ? "opacity-45" : ""}`}
              onClick={() => onOpen(iso)}
              onDoubleClick={(event) => onCreate(iso, event)}
              onContextMenu={(event) => onMenu(iso, event)}
            >
              <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-semibold ${today ? "bg-[var(--theme-primary)] text-white" : ""}`}>{Number(iso.slice(8))}</span>
              {items.length > 0 ? <span className="theme-subtext mt-1 block text-[10px] font-medium sm:hidden">{items.length}</span> : null}
              <span className="mt-1 hidden space-y-1 sm:block">
                {items.slice(0, 3).map((item) => {
                  const color = staff.find((row) => row.id === item.staffId)?.color || "#DBEAFE";
                  const name = clients.find((row) => row.id === item.clientId)?.name || item.customerName || "Client";
                  return (
                    <span key={item.id} className="block truncate rounded px-1 py-0.5 text-[10px] text-slate-900" style={{ background: color }}>
                      {String(item.start).slice(11, 16)} {name.split(" ")[0]}
                    </span>
                  );
                })}
                {items.length > 3 ? <span className="theme-subtext block text-[10px]">+{items.length - 3} more</span> : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function scrollParent(node) {
  let current = node?.parentElement;
  while (current) {
    const overflow = window.getComputedStyle(current).overflowY;
    if (overflow === "auto" || overflow === "scroll") return current;
    current = current.parentElement;
  }
  return node?.parentElement ?? null;
}

function compactHour(hour) {
  const suffix = hour >= 12 ? "p" : "a";
  const face = hour % 12 || 12;
  return `${face}${suffix}`;
}

function guideMarks(hour) {
  const marks = [];
  for (let index = 0; index < DAY_HOURS; index += 1) {
    marks.push({
      top: index * hour,
      major: true,
      label: compactHour(8 + index),
    });
    if (hour >= 36) marks.push({ top: index * hour + hour / 2, major: false, label: "" });
  }
  return marks;
}

function periodTitle(view, date, days) {
  if (view === "week" && days.length > 1) {
    const start = new Date(`${days[0]}T12:00:00`);
    const end = new Date(`${days[days.length - 1]}T12:00:00`);
    const sameMonth = start.getMonth() === end.getMonth();
    const startLabel = sameMonth ? String(start.getDate()) : start.toLocaleDateString("en-KE", { day: "numeric", month: "short" });
    const endLabel = end.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });
    return `${startLabel} – ${endLabel}`;
  }
  if (view === "month") {
    return new Date(`${date}T12:00:00`).toLocaleDateString("en-KE", { month: "long", year: "numeric" });
  }
  return formatLong(date);
}

function nowOffset(iso, hour) {
  if (iso !== todayISO()) return null;
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < START || minutes > END) return null;
  return ((minutes - START) / 60) * hour;
}

function shiftDate(iso, view, direction) {
  const next = new Date(`${iso}T12:00:00`);
  if (view === "month") next.setMonth(next.getMonth() + direction);
  else if (view === "week") next.setDate(next.getDate() + direction * 7);
  else next.setDate(next.getDate() + direction);
  return todayISO(next);
}

function statusLabel(value) {
  switch (value) {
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
      return String(value || "").replaceAll("_", " ");
  }
}

function blank(date) {
  return { customerName: "", customerPhone: "", staffId: "", serviceId: "", resourceId: "", roomId: "", chairId: "", start: `${date}T09:00`, duration: 30, status: "booked", notes: "", depositRequiredAmount: 0 };
}

function slotFromClick(event, column, view, date, hour) {
  const rect = event.currentTarget.getBoundingClientRect();
  const minutes = START + Math.max(0, Math.floor((event.clientY - rect.top) / hour)) * 60;
  const clamped = Math.min(END - 30, Math.max(START, minutes));
  const hours = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mins = String(clamped % 60).padStart(2, "0");
  const day = view === "week" ? column : date;
  return {
    ...blank(day),
    staffId: view === "week" ? "" : column.id,
    start: `${day}T${hours}:${mins}`,
  };
}

export function AppointmentFormScreen({ id }) {
  const spa = useSpa();
  const params = useSearchParams();
  const existing = id ? spa.appointments.find((item) => item.id === id) : null;
  const title = id ? "Edit appointment" : "New appointment";
  const { exitTo } = useRecordExit(title);
  const [form, setForm] = useState(() => existing || {
    ...blank((params.get("start") || "").slice(0, 10) || todayISO()),
    start: params.get("start") || `${todayISO()}T09:00`,
    staffId: params.get("staff") || "",
  });
  const [clientSearch, setClientSearch] = useState("");
  useEffect(() => {
    if (!id || !existing) return;
    setForm((current) => current.id === existing.id ? current : existing);
  }, [existing, id]);
  useEffect(() => {
    const client = spa.clients.find((item) => item.id === form.clientId);
    if (client) setClientSearch(clientOptionLabel(client));
  }, [form.clientId, spa.clients]);
  useEffect(() => {
    if (id || existing) return;
    const start = params.get("start");
    const staff = params.get("staff");
    if (!start && !staff) return;
    setForm((current) => {
      if ((!start || current.start === start) && (!staff || current.staffId === staff)) return current;
      return {
        ...current,
        ...(start ? { start } : {}),
        ...(staff ? { staffId: staff } : {}),
      };
    });
  }, [existing, id, params]);
  const set = (key) => (event) => {
    const value = event.target.value;
    if (key === "customerName" || key === "customerPhone") {
      setClientSearch("");
      setForm((current) => ({ ...current, [key]: value, clientId: "" }));
      return;
    }
    setForm((current) => ({ ...current, [key]: value }));
  };
  function chooseClient(value) {
    const client = spa.clients.find((item) => clientOptionLabel(item) === value);
    setClientSearch(value);
    setForm((current) => ({
      ...current,
      clientId: client?.id || "",
      ...(client ? { customerName: client.name, customerPhone: client.phone } : {}),
    }));
  }
  if (!spa.ready) return <Empty title="Loading appointment" detail="Connecting to the Spa operations service…" />;
  if (spa.apiError) return <Empty title="Appointment unavailable" detail={spa.apiError} />;
  if (id && !existing) return <Empty title="Appointment not found" detail="It may have been removed or is unavailable to your account." />;
  async function save(event) {
    event.preventDefault();
    const error = await spa.saveAppointment(form);
    if (error) toast.error(error);
    else {
      toast.success(form.id ? "Appointment updated." : "Appointment booked.");
      exitTo("/spa/appointments");
    }
  }
  return (
    <>
    <AppointmentsScreen />
    <RecordFormDialog title={title} backHref="/spa/appointments">
      <form onSubmit={save}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Find existing client by name or phone">
          <input
            className={inputClass}
            list="spa-appointment-clients"
            value={clientSearch}
            onChange={(event) => chooseClient(event.target.value)}
            placeholder="Search clients"
          />
          <datalist id="spa-appointment-clients">
            {spa.clients.map((client) => (
              <option key={client.id} value={clientOptionLabel(client)} />
            ))}
          </datalist>
        </Field>
        <Field label="Client name"><input className={inputClass} required value={form.customerName || ""} onChange={set("customerName")} /></Field>
        <Field label="Client phone"><input className={inputClass} value={form.customerPhone || ""} onChange={set("customerPhone")} /></Field>
        <Field label="Service"><SpaSelect value={form.serviceId} placeholder="Select" onChange={(event) => {
          const service = spa.services.find((item) => item.id === event.target.value);
          setForm((current) => ({ ...current, serviceId: event.target.value, duration: service?.duration || current.duration }));
        }} options={[{ value: "", label: "Select" }, ...spa.services.filter((item) => item.active).map((item) => ({ value: item.id, label: item.name }))]} /></Field>
        <Field label="Deposit required (optional)">
          <input
            className={inputClass}
            type="number"
            min="0"
            step="0.01"
            value={form.depositRequiredAmount ?? 0}
            onChange={set("depositRequiredAmount")}
          />
          <span className="theme-subtext mt-1 block text-xs">A saved client is required. Any positive payment confirms the booking.</span>
        </Field>
        <Field label="Staff (optional)"><SpaSelect value={form.staffId || ""} onChange={set("staffId")} options={[{ value: "", label: "Unassigned" }, ...spa.staff.map((item) => ({ value: item.id, label: item.name }))]} /></Field>
        <Field label="Starts"><input className={inputClass} type="datetime-local" value={String(form.start).slice(0, 16)} onChange={(event) => setForm((current) => ({ ...current, start: event.target.value }))} /></Field>
        <Field label="Service duration (minutes)"><input className={inputClass} type="number" value={form.duration} readOnly /></Field>
        <Field label="Status"><SpaSelect value={form.status} onChange={set("status")} options={[{ value: "booked", label: "Booked" }, { value: "in_progress", label: "In progress" }, { value: "completed", label: "Completed" }, { value: "no_show", label: "No show" }]} /></Field>
        <Field label="Station / room"><SpaSelect value={form.resourceId || form.roomId || form.chairId || ""} onChange={(event) => setForm((current) => ({ ...current, resourceId: event.target.value, roomId: "", chairId: "" }))} options={[{ value: "", label: "None" }, ...(spa.resources || []).filter((item) => item.status === "active").map((resource) => ({ value: resource.id, label: `${resource.name} (${resource.type})` }))]} /></Field>
      </div>
      <Field label="Notes"><textarea className={`${textAreaClass} mt-3`} rows={2} value={form.notes} onChange={set("notes")} /></Field>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <RecordFormActions backHref="/spa/appointments" className="flex flex-wrap gap-2" />
        {form.id ? <Button variant="danger" onClick={async () => {
          const error = await spa.setAppointmentStatus(form.id, "cancelled");
          if (error) toast.error(error);
          else {
            toast.success("Appointment cancelled.");
            exitTo("/spa/appointments");
          }
        }}>Cancel booking</Button> : null}
      </div>
      {form.id ? <p className="mt-3 text-xs text-slate-500"><Badge tone="blue">{String(form.status).replace("_", " ")}</Badge> Change the time above to reschedule.</p> : null}
      {form.id && Number(form.depositRequiredAmount) > 0 ? (
        <p className="theme-subtext mt-2 text-sm">
          Deposit: {Number(form.depositReceivedAmount || 0).toFixed(2)} received of {Number(form.depositRequiredAmount).toFixed(2)}
          {form.depositAvailableAmount > 0 ? ` · ${Number(form.depositAvailableAmount).toFixed(2)} available` : ""}
        </p>
      ) : null}
      </form>
    </RecordFormDialog>
    </>
  );
}

function AppointmentDepositDialog({ appointment, onClose }) {
  const spa = useSpa();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [dispositionAction, setDispositionAction] = useState("");
  const [dispositionNotes, setDispositionNotes] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    spa.fetchAppointmentDeposits(appointment.id).then((result) => {
      if (!active) return;
      if (result?.error) setError(result.error);
      else {
        setSummary(result);
        setMethodId(String(result.payment_methods?.[0]?.id || ""));
        setAmount(String(Math.max(0, Number(result.required_amount) - Number(result.received_amount))));
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, [appointment.id, spa]);
  const selectedMethod = summary?.payment_methods?.find((method) => String(method.id) === methodId);
  async function save(event) {
    event.preventDefault();
    setSaving(true);
    if (dispositionAction) {
      const message = await spa.disposeAppointmentDeposit(appointment.id, {
        action: dispositionAction,
        amount: summary?.available_amount,
        paymentMethodId: dispositionAction === "refund" ? methodId : null,
        reference,
        notes: dispositionNotes,
      });
      if (message) {
        setError(message);
        setSaving(false);
        return;
      }
      toast.success(dispositionAction === "refund" ? "Deposit refund recorded." : "Deposit forfeiture recorded.");
      onClose();
      return;
    }
    const message = await spa.receiveAppointmentDeposit(appointment.id, {
      amount,
      paymentMethodId: methodId,
      reference,
      idempotencyKey: globalThis.crypto?.randomUUID?.(),
    });
    if (message) {
      setError(message);
      setSaving(false);
      return;
    }
    toast.success("Deposit payment recorded; the booking is confirmed.");
    onClose();
  }
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/45 p-4" role="presentation" onMouseDown={onClose}>
      <form className="theme-panel w-full max-w-lg rounded-2xl border p-5 shadow-xl" role="dialog" aria-modal="true" aria-label="Record booking deposit" onSubmit={save} onMouseDown={(event) => event.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="theme-heading text-lg font-semibold">Record deposit</h2>
            <p className="theme-subtext mt-1 text-sm">{appointment.customerName} · {appointment.serviceName}</p>
          </div>
          <button type="button" className="theme-secondary-btn rounded-lg px-3 py-1.5 text-sm" onClick={onClose}>Close</button>
        </div>
        {loading ? <p className="theme-subtext text-sm">Loading deposit details…</p> : null}
        {summary ? <p className="theme-subtext mb-3 text-sm">Required {Number(summary.required_amount).toFixed(2)} · Received {Number(summary.received_amount).toFixed(2)} · Available credit {Number(summary.available_amount).toFixed(2)}</p> : null}
        {summary?.status === "manager_decision_pending" ? (
          <div className="theme-panel mb-4 rounded-lg border p-3">
            <p className="theme-heading text-sm font-medium">Manager decision required</p>
            <p className="theme-subtext mt-1 text-xs">This cancelled/no-show deposit remains client credit until you record a refund or forfeiture.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={`rounded-lg px-3 py-2 text-sm ${dispositionAction === "refund" ? "theme-primary-btn" : "theme-secondary-btn"}`} onClick={() => setDispositionAction(dispositionAction === "refund" ? "" : "refund")}>Record refund</button>
              <button type="button" className={`rounded-lg px-3 py-2 text-sm ${dispositionAction === "forfeit" ? "theme-primary-btn" : "theme-secondary-btn"}`} onClick={() => setDispositionAction(dispositionAction === "forfeit" ? "" : "forfeit")}>Forfeit deposit</button>
            </div>
          </div>
        ) : null}
        {error ? <p role="alert" className="mb-3 text-sm text-red-600">{error}</p> : null}
        {summary?.status !== "manager_decision_pending" && !dispositionAction ? <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount">
            <input className={inputClass} type="number" min="0.01" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} />
          </Field>
          <Field label="Payment method">
            <select className={inputClass} required value={methodId} onChange={(event) => setMethodId(event.target.value)}>
              <option value="">Select method</option>
              {(summary?.payment_methods || []).map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
            </select>
          </Field>
          <Field label={`Reference${selectedMethod?.requires_reference ? " (required)" : " (optional)"}`}>
            <input className={inputClass} required={Boolean(selectedMethod?.requires_reference)} value={reference} onChange={(event) => setReference(event.target.value)} />
          </Field>
        </div> : dispositionAction ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {dispositionAction === "refund" ? (
              <>
                <Field label="Refund method">
                  <select className={inputClass} required value={methodId} onChange={(event) => setMethodId(event.target.value)}>
                    <option value="">Select method</option>
                    {(summary?.payment_methods || []).map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
                  </select>
                </Field>
                <Field label="Refund reference (optional)">
                  <input className={inputClass} value={reference} onChange={(event) => setReference(event.target.value)} />
                </Field>
              </>
            ) : null}
            <Field label="Decision notes">
              <input className={inputClass} required value={dispositionNotes} onChange={(event) => setDispositionNotes(event.target.value)} placeholder="Reason and approval details" />
            </Field>
          </div>
        ) : null}
        <div className="mt-5 flex justify-end">
          <button className="theme-primary-btn rounded-lg px-4 py-2 text-sm font-medium" disabled={saving || loading || (!dispositionAction && summary?.status === "manager_decision_pending") || (!dispositionAction && !methodId) || (dispositionAction === "refund" && !methodId)}>
            {saving ? "Saving…" : dispositionAction ? "Record manager decision" : summary?.status === "manager_decision_pending" ? "Choose a manager decision" : "Record payment"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function WalkInFormScreen() {
  const spa = useSpa();
  const { exitTo } = useRecordExit("Walk-in");
  const [form, setForm] = useState({ name: "", phone: "", serviceId: spa.services[0]?.id || "", clientId: "" });
  const [clientSearch, setClientSearch] = useState("");
  function chooseClient(value) {
    const client = spa.clients.find((item) => clientOptionLabel(item) === value);
    setClientSearch(value);
    setForm((current) => ({
      ...current,
      clientId: client?.id || "",
      ...(client ? { name: client.name, phone: client.phone } : {}),
    }));
  }
  async function save(event) {
    event.preventDefault();
    const error = await spa.addWalkIn(form);
    if (error) toast.error(error);
    else {
      toast.success("Added to the walk-in queue.");
      exitTo("/spa/appointments");
    }
  }
  if (!spa.ready) return <Empty title="Loading queue" detail="Connecting to the Spa operations service…" />;
  if (spa.apiError) return <Empty title="Queue unavailable" detail={spa.apiError} />;
  return (
    <>
    <AppointmentsScreen />
    <RecordFormDialog title="Walk-in" backHref="/spa/appointments">
      <form onSubmit={save}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Find existing client by name or phone">
          <input
            className={inputClass}
            list="spa-walk-in-clients"
            value={clientSearch}
            onChange={(event) => chooseClient(event.target.value)}
            placeholder="Search clients"
          />
          <datalist id="spa-walk-in-clients">
            {spa.clients.map((client) => (
              <option key={client.id} value={clientOptionLabel(client)} />
            ))}
          </datalist>
        </Field>
        <Field label="Name"><input className={inputClass} value={form.name} onChange={(event) => {
          setClientSearch("");
          setForm((current) => ({ ...current, name: event.target.value, clientId: "" }));
        }} /></Field>
        <Field label="Phone"><input className={inputClass} value={form.phone} onChange={(event) => {
          setClientSearch("");
          setForm((current) => ({ ...current, phone: event.target.value, clientId: "" }));
        }} /></Field>
        <Field label="Service"><SpaSelect value={form.serviceId} onChange={(event) => setForm({ ...form, serviceId: event.target.value })} options={spa.services.map((item) => ({ value: item.id, label: item.name }))} /></Field>
      </div>
      <RecordFormActions backHref="/spa/appointments" submitLabel="Add to queue" />
      </form>
    </RecordFormDialog>
    </>
  );
}

function clientOptionLabel(client) {
  return `${client.name} - ${client.phone}`;
}

