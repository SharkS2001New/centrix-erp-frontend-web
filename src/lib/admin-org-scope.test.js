import { describe, expect, it } from "vitest";
import { rowIdInOrganization, rowsForActiveOrganization } from "@/lib/admin";

describe("rowsForActiveOrganization", () => {
  const rows = [
    { id: 1, size_label: "24", organization_id: 4 },
    { id: 2, size_label: "SECRET", organization_id: "9" },
    { id: 3, size_label: "28" },
  ];

  it("drops rows from other organisations and keeps session-scoped rows", () => {
    expect(rowsForActiveOrganization(rows, 4)).toEqual([
      { id: 1, size_label: "24", organization_id: 4 },
      { id: 3, size_label: "28" },
    ]);
    expect(rowsForActiveOrganization(rows, "4")).toEqual([
      { id: 1, size_label: "24", organization_id: 4 },
      { id: 3, size_label: "28" },
    ]);
  });

  it("returns nothing when the active organisation is unknown", () => {
    expect(rowsForActiveOrganization(rows, null)).toEqual([]);
    expect(rowsForActiveOrganization(rows, "")).toEqual([]);
    expect(rowsForActiveOrganization(rows, 0)).toEqual([]);
  });

  it("matches a row id only inside the active organisation", () => {
    expect(rowIdInOrganization(rows, 1, 4)).toBe(true);
    expect(rowIdInOrganization(rows, 2, 4)).toBe(false);
    expect(rowIdInOrganization(rows, 3, 4)).toBe(true);
    expect(rowIdInOrganization(rows, 1, null)).toBe(false);
  });
});
