import { describe, expect, it } from "vitest";
import {
  printoutsDistributionPayloadFromForm,
  printoutsFormFromApis,
  printoutsSalesPayloadFromForm,
  printoutsSalesFormFromApi,
  resolvePrintoutSections,
} from "@/lib/printouts-settings";

describe("resolvePrintoutSections", () => {
  it("limits small shop (sales only) to sales docs", () => {
    const sections = resolvePrintoutSections({
      modules: { sales: true },
      module_settings: { sales: { enable_mobile_orders: false } },
      mobile_orders_enabled: false,
    });
    expect(sections.hasRoutePrintouts).toBe(false);
    expect(sections.availableKinds).toEqual(["receipt", "invoice", "proforma", "credit_note"]);
  });

  it("adds route printouts when distribution is enabled", () => {
    const sections = resolvePrintoutSections({
      modules: { sales: true, distribution: true },
      module_settings: { sales: { enable_mobile_orders: false } },
    });
    expect(sections.hasRoutePrintouts).toBe(true);
    expect(sections.availableKinds).toContain("loading_sheet");
    expect(sections.availableKinds).toContain("picking_list");
    expect(sections.availableKinds).toContain("trip_chart");
  });

  it("adds route printouts when mobile orders are enabled without distribution", () => {
    const sections = resolvePrintoutSections({
      modules: { sales: true, "sales.mobile": true },
      module_settings: { sales: { enable_mobile_orders: true } },
      mobile_orders_enabled: true,
    });
    expect(sections.hasMobileSales).toBe(true);
    expect(sections.hasRoutePrintouts).toBe(true);
    expect(sections.availableKinds).toEqual([
      "receipt",
      "invoice",
      "proforma",
      "credit_note",
      "loading_sheet",
      "picking_list",
      "trip_chart",
    ]);
  });

  it("keeps the admin tonnage switch in the default printout form and payload", () => {
    const form = printoutsFormFromApis({});
    expect(form.show_load_tonnage).toBe(false);

    const payload = printoutsDistributionPayloadFromForm({ show_load_tonnage: false });
    expect(payload.show_load_tonnage).toBe(false);
  });

  it("hides the invoice receipt title by default and persists the printout toggle", () => {
    const form = printoutsSalesFormFromApi({});
    expect(form.show_invoice_receipt_title).toBe(false);
    expect(
      printoutsSalesPayloadFromForm({
        ...form,
        show_invoice_receipt_title: true,
      }).show_invoice_receipt_title,
    ).toBe(true);
  });

  it("loads and persists thermal payment rows and title size settings", () => {
    const form = printoutsSalesFormFromApi({
      receipt_show_all_payment_methods: false,
      receipt_title_font_size: 20,
      show_receipt_payment_section: false,
    });

    expect(form.receipt_show_all_payment_methods).toBe(false);
    expect(form.receipt_title_font_size).toBe("20");
    expect(form.show_receipt_payment_section).toBe(false);

    const payload = printoutsSalesPayloadFromForm(form);
    expect(payload.receipt_print_show_all_payment_methods).toBe(false);
    expect(payload.receipt_title_font_size).toBe(20);
    expect(payload.show_receipt_payment_section).toBe(false);
  });

  it("loads and persists receipt title alignment and A4 invoice VAT visibility", () => {
    expect(printoutsSalesFormFromApi({}).show_invoice_vat_details).toBe(true);

    const storedForm = printoutsSalesFormFromApi({
      receipt_title_alignment: "right",
      show_invoice_vat_details: false,
    });

    expect(storedForm.receipt_title_alignment).toBe("right");
    expect(storedForm.show_invoice_vat_details).toBe(false);

    const payload = printoutsSalesPayloadFromForm(storedForm);
    expect(payload.receipt_title_alignment).toBe("right");
    expect(payload.show_invoice_vat_details).toBe(false);
  });

  it("keeps extra invoice header details enabled by default and persists the toggle", () => {
    const form = printoutsSalesFormFromApi({});
    expect(form.show_invoice_extra_header_details).toBe(true);

    const storedForm = printoutsSalesFormFromApi({
      show_invoice_extra_header_details: false,
    });
    expect(storedForm.show_invoice_extra_header_details).toBe(false);
    expect(
      printoutsSalesPayloadFromForm(storedForm).show_invoice_extra_header_details,
    ).toBe(false);
  });
});
