import { describe, expect, it } from "vitest";
import {
  defaultRouteBranchId,
  shouldShowRouteBranchSelect,
} from "@/components/routes/route-form";

describe("shouldShowRouteBranchSelect", () => {
  it("only shows the picker to admins when multiple branches exist", () => {
    const branches = [{ id: 1 }, { id: 2 }];

    expect(shouldShowRouteBranchSelect(branches, false)).toBe(false);
    expect(shouldShowRouteBranchSelect(branches, true)).toBe(true);
    expect(shouldShowRouteBranchSelect([{ id: 1 }], true)).toBe(false);
  });

  it("uses the assigned branch for non-admins instead of requiring a branch choice", () => {
    expect(
      defaultRouteBranchId(
        { branch_id: 2, access_scope: "org" },
        [{ id: 1 }, { id: 2 }],
        true,
        null,
      ),
    ).toBe("2");
  });
});
