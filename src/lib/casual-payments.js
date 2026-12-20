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
  if (Number(summary?.available_to_pay || 0) > 0) return "Unpaid";
  if (Number(summary?.pending_total || 0) > 0) return "Pending approval";
  if (Number(summary?.earned_total || 0) > 0) return "Paid";
  return "No payouts";
}
