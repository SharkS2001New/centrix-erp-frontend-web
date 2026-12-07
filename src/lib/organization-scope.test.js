import { describe, expect, it } from "vitest";
import { shouldRemountForOrganizationChange } from "./organization-scope";

describe("shouldRemountForOrganizationChange", () => {
  it("does not remount while the session is hydrating or logging out", () => {
    expect(shouldRemountForOrganizationChange(null, null)).toBe(false);
    expect(shouldRemountForOrganizationChange(null, 4)).toBe(false);
    expect(shouldRemountForOrganizationChange("", "4")).toBe(false);
    expect(shouldRemountForOrganizationChange(4, null)).toBe(false);
    expect(shouldRemountForOrganizationChange(4, "")).toBe(false);
  });

  it("remounts only when a different organization replaces the current one", () => {
    expect(shouldRemountForOrganizationChange(4, 4)).toBe(false);
    expect(shouldRemountForOrganizationChange("4", 4)).toBe(false);
    expect(shouldRemountForOrganizationChange(4, 9)).toBe(true);
    expect(shouldRemountForOrganizationChange("4", "9")).toBe(true);
  });
});
