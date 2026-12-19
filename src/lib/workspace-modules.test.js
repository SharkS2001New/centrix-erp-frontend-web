import { describe, expect, it } from "vitest";
import {
  appIdsForIndustry,
  applicationsFromEnabledModules,
  modulesFromApplications,
  PROVISIONABLE_WORKSPACES,
} from "@/lib/workspace-modules";

describe("service selling application configuration", () => {
  it("does not expose Services & Labour as a separate application toggle", () => {
    expect(PROVISIONABLE_WORKSPACES.map(({ id }) => id)).not.toContain("services_labour");
    expect(appIdsForIndustry("commerce")).not.toContain("services_labour");
    expect(appIdsForIndustry("spa")).not.toContain("services_labour");
  });

  it("does not enable service selling from a legacy application selection", () => {
    expect(applicationsFromEnabledModules({ service_sales: true })).not.toHaveProperty(
      "services_labour",
    );
    expect(modulesFromApplications({ services_labour: true })).not.toHaveProperty(
      "service_sales",
    );
  });
});
