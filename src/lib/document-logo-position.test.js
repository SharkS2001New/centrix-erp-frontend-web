import { describe, expect, it } from "vitest";
import { buildProfessionalHeaderHtml } from "@/lib/professional-a4-print";
import { buildReportOrgHeaderHtml } from "@/lib/reports/report-branding";
import {
  DOCUMENT_LOGO_POSITIONS,
  normalizeDocumentLogoPosition,
} from "@/lib/document-logo-settings";

describe("document logo positions", () => {
  it("allows all requested positions for thermal receipts", () => {
    const positions = DOCUMENT_LOGO_POSITIONS.map(({ id }) => id);

    expect(positions).toEqual(["top", "bottom", "center", "left", "right"]);
    for (const position of positions) {
      expect(normalizeDocumentLogoPosition(position, "receipt")).toBe(position);
    }
  });

  it("places A4 logos above, within, or below the company header", () => {
    const options = {
      companyName: "Example Company",
      logoUrl: "/logo.png",
      logoPosition: "top",
    };
    const top = buildProfessionalHeaderHtml(options);
    const center = buildProfessionalHeaderHtml({ ...options, logoPosition: "center" });
    const bottom = buildProfessionalHeaderHtml({ ...options, logoPosition: "bottom" });

    expect(top.indexOf("logo-wrap")).toBeLessThan(top.indexOf("company-name"));
    expect(center.indexOf("company-name")).toBeLessThan(center.indexOf("logo-wrap"));
    expect(center.indexOf("logo-wrap")).toBeLessThan(center.indexOf("company-lines"));
    expect(bottom.indexOf("company-lines")).toBeLessThan(bottom.indexOf("logo-wrap"));
  });

  it("places report logos above or below the organization name", () => {
    const branding = {
      showHeader: true,
      display: "logo_and_name",
      organizationName: "Example Company",
      logoUrl: "/logo.png",
    };
    const top = buildReportOrgHeaderHtml(branding, {
      logoLayout: { position: "top" },
    });
    const bottom = buildReportOrgHeaderHtml(branding, {
      logoLayout: { position: "bottom" },
    });

    expect(top.indexOf("org-logo")).toBeLessThan(top.indexOf("org-name"));
    expect(bottom.indexOf("org-name")).toBeLessThan(bottom.indexOf("org-logo"));
  });
});
