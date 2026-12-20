import { describe, expect, it } from "vitest";
import { canEditUserPermissionOverrides } from "@/components/admin/user-permission-matrix";

describe("canEditUserPermissionOverrides", () => {
  it("allows edits for non-admin users only when the editor has permission", () => {
    expect(canEditUserPermissionOverrides({ is_admin: false }, true)).toBe(true);
    expect(canEditUserPermissionOverrides({ is_admin: false }, false)).toBe(false);
  });

  it("keeps organization administrator overrides read-only", () => {
    expect(canEditUserPermissionOverrides({ is_admin: true }, true)).toBe(false);
  });
});
