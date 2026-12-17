import { describe, expect, it } from "vitest";
import { resolveIntermediaryEodMode } from "@/lib/intermediary-eod";

describe("intermediary end-of-day mode", () => {
  it("uses settlement mode by default for admins when stock distribution is enabled", () => {
    expect(
      resolveIntermediaryEodMode({
        featureEnabled: true,
        isOrgAdmin: true,
        cashierId: "",
        isIntermediary: false,
      }),
    ).toBe(true);
  });

  it("uses settlement mode for selected intermediaries but not ordinary cashiers", () => {
    const base = { featureEnabled: true, isOrgAdmin: true, cashierId: "42" };

    expect(resolveIntermediaryEodMode({ ...base, isIntermediary: true })).toBe(true);
    expect(resolveIntermediaryEodMode({ ...base, isIntermediary: false })).toBe(false);
  });

  it("uses settlement mode for non-admin users regardless of the selected role", () => {
    expect(
      resolveIntermediaryEodMode({
        featureEnabled: true,
        isOrgAdmin: false,
        cashierId: "42",
        isIntermediary: false,
      }),
    ).toBe(true);
  });

  it("keeps the existing report mode when distribution is disabled", () => {
    expect(
      resolveIntermediaryEodMode({
        featureEnabled: false,
        isOrgAdmin: false,
        cashierId: "",
        isIntermediary: false,
      }),
    ).toBe(false);
  });
});
