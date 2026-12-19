import { describe, expect, it } from "vitest";
import { workspaceHasEnabledReports } from "@/lib/workspace-reports";
import { workspacesFromCapabilities } from "@/lib/workspaces";

describe("workspace visibility from capabilities", () => {
  it("shows a Reports overview when the parent module is enabled", () => {
    expect(workspaceHasEnabledReports("backoffice", { sales: true })).toBe(true);
    expect(workspaceHasEnabledReports("accounting", { accounting: true })).toBe(true);
  });

  it("does not show a Reports overview when the workspace modules are disabled", () => {
    expect(workspaceHasEnabledReports("accounting", {})).toBe(false);
  });

  it("recovers the Accounting workspace when enabled modules omit it from the workspace list", () => {
    const workspaces = workspacesFromCapabilities({
      industry: "commerce",
      modules: { accounting: true },
      workspaces: [{ id: "backoffice", label: "Backoffice", home_path: "/inventory" }],
    });

    expect(workspaces).toContainEqual(
      expect.objectContaining({ id: "accounting", home_path: "/accounting" }),
    );
  });

  it("does not add Accounting when its module is disabled", () => {
    const workspaces = workspacesFromCapabilities({
      industry: "commerce",
      modules: {},
      workspaces: [{ id: "backoffice", label: "Backoffice", home_path: "/inventory" }],
    });

    expect(workspaces.some((workspace) => workspace.id === "accounting")).toBe(false);
  });
});
