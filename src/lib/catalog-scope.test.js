import { describe, expect, it } from "vitest";
import {
  activeProductBranches,
  canSelectProductCatalogScope,
  defaultProductBranchId,
} from "@/lib/catalog-scope";

describe("product catalog branch scope", () => {
  const branches = [
    { id: 1, is_active: true },
    { id: 2, is_active: 1 },
    { id: 3, is_active: false },
  ];

  it("uses the active branch list to enable scope selection", () => {
    expect(activeProductBranches(branches)).toEqual(branches.slice(0, 2));
    expect(canSelectProductCatalogScope(true, branches)).toBe(true);
  });

  it("keeps scope selection unavailable to branch-limited users or single-branch orgs", () => {
    expect(canSelectProductCatalogScope(false, branches)).toBe(false);
    expect(canSelectProductCatalogScope(true, [branches[0], branches[2]])).toBe(false);
  });

  it("defaults a one-branch organization to that branch and requires selection for multiple branches", () => {
    expect(defaultProductBranchId({}, { is_admin: true }, [branches[0]], null)).toBe("1");
    expect(defaultProductBranchId({}, { is_admin: true }, branches, null)).toBe("");
    expect(defaultProductBranchId({}, { is_admin: true, branch_id: 1 }, branches, null)).toBe("");
    expect(defaultProductBranchId({}, { branch_id: 2, access_scope: "branch" }, branches, null)).toBe("2");
    expect(defaultProductBranchId({}, { branch_id: 2, access_scope: "org" }, branches, null)).toBe("2");
  });
});
