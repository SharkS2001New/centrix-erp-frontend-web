import { describe, expect, it } from "vitest";
import {
  casualLaborerWeekStatus,
  casualWeekStatus,
  earningsForWeekday,
  hasCasualWeekActivity,
  weeksForMonth,
} from "./casual-payments";

describe("casual payment month weeks", () => {
  it("uses whole Monday-to-Sunday settlement weeks around month boundaries", () => {
    const weeks = weeksForMonth(new Date(2025, 4, 1));

    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toMatchObject({
      weekStart: new Date(2025, 4, 26),
      weekEnd: new Date(2025, 5, 1),
      weekNumber: 5,
    });
    expect(weeks[4]).toMatchObject({
      weekStart: new Date(2025, 3, 28),
      weekEnd: new Date(2025, 4, 4),
      weekNumber: 1,
    });
  });

  it("distinguishes unpaid, pending approval, paid, and empty weeks", () => {
    expect(casualWeekStatus({ available_to_pay: 25 })).toBe("Unpaid");
    expect(casualWeekStatus({ paid_total: 10, available_to_pay: 15 })).toBe("Partially paid");
    expect(casualWeekStatus({ pending_total: 25 })).toBe("Pending approval");
    expect(casualWeekStatus({ earned_total: 25 })).toBe("Paid");
    expect(casualWeekStatus({ earned_total: 0 })).toBe("No payouts");
  });

  it("hides weeks with no recorded earnings or payouts", () => {
    expect(hasCasualWeekActivity({ earned_total: 0, paid_total: 0 })).toBe(false);
    expect(hasCasualWeekActivity({ earned_total: 50, paid_total: 0 })).toBe(true);
    expect(hasCasualWeekActivity({ earned_total: 0, paid_total: 50 })).toBe(true);
  });

  it("reports individual weekly settlement status without implying day-level payouts", () => {
    expect(casualLaborerWeekStatus({ earned_total: 50, available_to_pay: 50 })).toBe("Unpaid");
    expect(casualLaborerWeekStatus({ earned_total: 50, paid_total: 50 })).toBe("Paid");
    expect(casualLaborerWeekStatus({
      earned_total: 50,
      paid_total: 20,
      available_to_pay: 30,
    })).toBe("Partially paid");
  });

  it("returns workers with earnings for the selected weekday", () => {
    const weeks = [{
      weekStart: new Date(2025, 4, 5),
      days: [
        {
          date: "2025-05-05",
          laborers: [{ laborer_id: 1, earned_total: 30 }],
        },
        {
          date: "2025-05-06",
          laborers: [{ laborer_id: 2, earned_total: 20 }],
        },
      ],
    }];

    expect(earningsForWeekday(weeks, 1)).toMatchObject([
      { day: { date: "2025-05-05" }, laborers: [{ laborer_id: 1 }] },
    ]);
  });
});
