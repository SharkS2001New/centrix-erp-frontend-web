import { describe, expect, it } from "vitest";
import {
  activeProductBranches,
  canSelectProductCatalogScope,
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
});
