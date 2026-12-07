import { describe, expect, it } from "vitest";
import {
  filterSerializedUnitsToBranch,
  groupSerializedUnitsByAssignedUser,
  hasInsufficientImeiSearchDigits,
  normalizeImeiSearch,
} from "./serialized-unit-groups";

describe("groupSerializedUnitsByAssignedUser", () => {
  it("groups allocated units by rep and falls back for missing rep details", () => {
    const groups = groupSerializedUnitsByAssignedUser([
      { id: 1, assigned_user_id: 8, assigned_user: { name: "Zuri" }, imei: "111" },
      { id: 2, assigned_user_id: 4, assigned_user: { username: "Amina" }, imei: "222" },
      { id: 3, assigned_user_id: 8, assigned_user: { name: "Zuri" }, imei: "333" },
      { id: 4, assigned_user_id: null, imei: "444" },
    ]);

    expect(groups).toEqual([
      {
        userId: "4",
        name: "Amina",
        units: [{ id: 2, assigned_user_id: 4, assigned_user: { username: "Amina" }, imei: "222" }],
      },
      {
        userId: "unassigned",
        name: "Unassigned",
        units: [{ id: 4, assigned_user_id: null, imei: "444" }],
      },
      {
        userId: "8",
        name: "Zuri",
        units: [
          { id: 1, assigned_user_id: 8, assigned_user: { name: "Zuri" }, imei: "111" },
          { id: 3, assigned_user_id: 8, assigned_user: { name: "Zuri" }, imei: "333" },
        ],
      },
    ]);
  });

  it("returns no groups for an empty or invalid list", () => {
    expect(groupSerializedUnitsByAssignedUser([])).toEqual([]);
    expect(groupSerializedUnitsByAssignedUser(null)).toEqual([]);
  });

  it("keeps devices for the selected branch and drops other branches", () => {
    const units = [
      { id: 1, imei: "111", branch_id: 4 },
      { id: 2, imei: "222", branch_id: 9 },
      { id: 3, imei: "333" },
    ];

    expect(filterSerializedUnitsToBranch(units, 4).map((unit) => unit.id)).toEqual([1, 3]);
    expect(filterSerializedUnitsToBranch(units, "")).toEqual([]);
    expect(filterSerializedUnitsToBranch(units, null)).toEqual([]);
  });

  it("normalizes IMEI searches and requires four digits for a non-empty search", () => {
    expect(normalizeImeiSearch("35-1234 5678")).toBe("3512345678");
    expect(hasInsufficientImeiSearchDigits("123")).toBe(true);
    expect(hasInsufficientImeiSearchDigits("12-34")).toBe(false);
    expect(hasInsufficientImeiSearchDigits("")).toBe(false);
  });
});
