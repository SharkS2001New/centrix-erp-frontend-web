import { describe, expect, it } from "vitest";
import { isRoleAssignedDeletionError } from "./role-errors";

describe("isRoleAssignedDeletionError", () => {
  it("recognizes the MySQL foreign-key error for users assigned to a role", () => {
    expect(
      isRoleAssignedDeletionError({
        message: "Server Error",
        exception_message:
          "SQLSTATE[23000]: Integrity constraint violation: 1451 Cannot delete or update a parent row",
      }),
    ).toBe(true);
  });

  it("recognizes the users-role constraint when exposed in the error body", () => {
    expect(
      isRoleAssignedDeletionError({
        message: "Server Error",
        body: { detail: "Foreign key constraint users_ibfk_3 failed." },
      }),
    ).toBe(true);
  });

  it("does not classify unrelated delete failures as assigned roles", () => {
    expect(isRoleAssignedDeletionError(new Error("Server Error"))).toBe(false);
  });
});
