import { beforeEach, describe, expect, it, vi } from "vitest";

const scope = vi.hoisted(() => ({ orgId: "1" }));
const memory = vi.hoisted(() => new Map());

vi.mock("@/lib/organization-scope", () => ({
  activeOrganizationId: () => scope.orgId,
}));

const sessionStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, value),
  removeItem: (key) => memory.delete(key),
};
vi.stubGlobal("window", { sessionStorage });
vi.stubGlobal("sessionStorage", sessionStorage);

import { readProductsListState, writeProductsListState } from "./products-list-state";

describe("products list state organization scope", () => {
  beforeEach(() => {
    scope.orgId = "1";
    memory.clear();
  });

  it("keeps each organization's branch filter separate", () => {
    writeProductsListState({ stockBranchId: "15", q: "flour" });

    scope.orgId = "2";
    expect(readProductsListState()).toBeNull();

    writeProductsListState({ stockBranchId: "22", q: "rice" });
    expect(readProductsListState()).toEqual({ stockBranchId: "22", q: "rice" });

    scope.orgId = "1";
    expect(readProductsListState()).toEqual({ stockBranchId: "15", q: "flour" });
  });
});
