import { beforeEach, describe, expect, it, vi } from "vitest";

const scope = vi.hoisted(() => ({ orgId: "1" }));

vi.mock("@/lib/organization-scope", () => ({
  activeOrganizationId: () => scope.orgId,
}));

import {
  clearAllTabPaneCaches,
  clearTabPaneCache,
  readTabPaneCache,
  writeTabPaneCache,
} from "./tab-pane-session-cache";

describe("tab pane session cache organization scope", () => {
  beforeEach(() => {
    scope.orgId = "1";
    clearAllTabPaneCaches();
  });

  it("does not return another organization's cached rows for the same screen", () => {
    writeTabPaneCache("/reports/sales", "report", { rows: [{ id: 11, customer: "Org 1" }] });

    scope.orgId = "2";
    expect(readTabPaneCache("/reports/sales", "report")).toBeNull();

    writeTabPaneCache("/reports/sales", "report", { rows: [{ id: 22, customer: "Org 2" }] });
    expect(readTabPaneCache("/reports/sales", "report")).toEqual({
      rows: [{ id: 22, customer: "Org 2" }],
    });

    scope.orgId = "1";
    expect(readTabPaneCache("/reports/sales", "report")).toEqual({
      rows: [{ id: 11, customer: "Org 1" }],
    });
  });

  it("clears only the current organization's pane", () => {
    writeTabPaneCache("/products", "list", { rows: [1] });
    scope.orgId = "2";
    writeTabPaneCache("/products", "list", { rows: [2] });

    clearTabPaneCache("/products");
    expect(readTabPaneCache("/products", "list")).toBeNull();

    scope.orgId = "1";
    expect(readTabPaneCache("/products", "list")).toEqual({ rows: [1] });
  });
});
