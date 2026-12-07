import { describe, expect, it } from "vitest";
import {
  authUserPatchForOrganization,
  capabilitiesForOrganization,
  sessionOrganizationMismatch,
} from "@/lib/auth-storage";

describe("PIN change organisation scope", () => {
  const currentUser = { id: 8, organization_id: 4, full_name: "Amina", branch_id: 21 };

  it("merges a same-organisation user and clears the PIN flag", () => {
    expect(
      authUserPatchForOrganization(
        currentUser,
        { organization_id: 4, full_name: "Amina", must_change_pin: true, has_login_pin: false },
        { pinChange: true },
      ),
    ).toMatchObject({
      organization_id: 4,
      full_name: "Amina",
      must_change_pin: false,
      has_login_pin: true,
    });
  });

  it("ignores a user payload from another organisation", () => {
    expect(
      authUserPatchForOrganization(
        currentUser,
        {
          organization_id: 9,
          full_name: "Other Org Admin",
          branch_id: 99,
          is_admin: true,
          must_change_pin: false,
        },
        { pinChange: true },
      ),
    ).toEqual({
      must_change_pin: false,
      has_login_pin: true,
    });
  });

  it("rejects capabilities that name another organisation", () => {
    expect(capabilitiesForOrganization({ organization_id: 9, modules: { sales: true } }, 4)).toBeNull();
  });

  it("stamps unscoped capabilities with the session organisation", () => {
    expect(capabilitiesForOrganization({ modules: { sales: true } }, 4)).toEqual({
      modules: { sales: true },
      organization_id: 4,
    });
  });

  it("detects a capabilities payload stored for a different organisation", () => {
    expect(sessionOrganizationMismatch({ organization_id: 9 }, { id: 4 }, currentUser)).toBe(true);
    expect(sessionOrganizationMismatch({ organization_id: 4 }, { id: 4 }, currentUser)).toBe(false);
    expect(sessionOrganizationMismatch({ modules: {} }, { id: 4 }, currentUser)).toBe(false);
  });
});
