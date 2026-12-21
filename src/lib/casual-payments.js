export function mondayOf(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

export function weeksForMonth(monthStart) {
  const firstDay = new Date(monthStart.getFullYear(), monthStart.getMonth(), 1);
  const lastDay = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
  const weeks = [];
  for (let weekStart = mondayOf(firstDay); weekStart <= lastDay; weekStart.setDate(weekStart.getDate() + 7)) {
    const start = new Date(weekStart);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    weeks.push({ weekStart: start, weekEnd: end, weekNumber: weeks.length + 1 });
  }
  return weeks.reverse();
}

export function casualWeekStatus(summary) {
  if (Number(summary?.pending_total || 0) > 0) return "Pending approval";
  if (Number(summary?.available_to_pay || 0) > 0) {
    return Number(summary?.paid_total || 0) > 0 ? "Partially paid" : "Unpaid";
  }
  if (Number(summary?.earned_total || 0) > 0) return "Paid";
  return "No payouts";
}

export function hasCasualWeekActivity(summary) {
  return [
    "earned_total",
    "paid_total",
    "pending_total",
    "outstanding_total",
    "available_to_pay",
  ].some((key) => Number(summary?.[key] || 0) > 0);
}

export function casualLaborerWeekStatus(summary) {
  const earned = Number(summary?.earned_total || 0);
  const paid = Number(summary?.paid_total || 0);
  const pending = Number(summary?.pending_total || 0);
  if (earned <= 0) return "No earnings";
  if (pending > 0) return "Pending approval";
  if (Number(summary?.available_to_pay || 0) <= 0) return "Paid";
  if (paid > 0) return "Partially paid";
  return "Unpaid";
}

export function earningsForWeekday(weeks, weekday) {
  return weeks.flatMap((week) =>
    (Array.isArray(week.days) ? week.days : [])
      .filter((day) => {
        const date = new Date(`${String(day.date || "").slice(0, 10)}T00:00:00`);
        return !Number.isNaN(date.getTime()) &&
          (date.getDay() || 7) === Number(weekday);
      })
      .map((day) => ({
        week,
        day,
        laborers: Array.isArray(day.laborers)
          ? day.laborers.filter((laborer) => Number(laborer.earned_total || 0) > 0)
          : [],
      }))
      .filter((entry) => entry.laborers.length > 0),
  );
}
