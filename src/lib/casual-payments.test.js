import { describe, expect, it } from "vitest";
import { casualWeekStatus, weeksForMonth } from "./casual-payments";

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
    expect(casualWeekStatus({ pending_total: 25 })).toBe("Pending approval");
    expect(casualWeekStatus({ earned_total: 25 })).toBe("Paid");
    expect(casualWeekStatus({ earned_total: 0 })).toBe("No payouts");
  });
});
