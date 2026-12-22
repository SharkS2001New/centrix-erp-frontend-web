import { describe, expect, it } from "vitest";
import {
  filterPaymentMethodsForOrg,
  listActiveOrgPaymentMethods,
  listExpensePaymentMethods,
  pickPreferredPaymentMethodId,
  resolveOrgPaymentMethodFlags,
} from "@/lib/org-payment-methods";

const CATALOG = [
  { id: 1, method_code: "CASH", method_name: "Cash", is_active: true },
  { id: 2, method_code: "MPESA", method_name: "M-Pesa", is_active: true },
  { id: 3, method_code: "EQUITY", method_name: "Equity Bank", is_active: true },
  { id: 4, method_code: "KCB", method_name: "KCB", is_active: true },
  { id: 5, method_code: "BANK", method_name: "Bank Transfer", is_active: true },
  { id: 6, method_code: "CHEQUE", method_name: "Cheque", is_active: true },
  { id: 7, method_code: "CARD", method_name: "Card", is_active: true },
  { id: 8, method_code: "CREDIT", method_name: "Credit", is_active: true },
  { id: 9, method_code: "VOUCHER", method_name: "Voucher", is_active: true },
];

const ALL_ON = {
  sales: {
    enable_mpesa_amount: true,
    enable_equity_bank: true,
    enable_kcb_bank: true,
    enable_other_bank: true,
    enable_cheque: true,
  },
};

describe("listActiveOrgPaymentMethods", () => {
  it("returns all active Admin catalog rows including Card and Equity", () => {
    const listed = listActiveOrgPaymentMethods(CATALOG);
    expect(listed.map((m) => m.method_code)).toEqual([
      "CASH",
      "MPESA",
      "EQUITY",
      "KCB",
      "BANK",
      "CHEQUE",
      "CREDIT",
      "CARD",
      "VOUCHER",
    ]);
  });

  it("drops inactive rows", () => {
    const listed = listActiveOrgPaymentMethods([
      ...CATALOG,
      { id: 10, method_code: "COOP", method_name: "Co-op", is_active: false },
    ]);
    expect(listed.some((m) => m.method_code === "COOP")).toBe(false);
  });
});

describe("listExpensePaymentMethods", () => {
  it("follows Recording payments and excludes Credit and Cheque", () => {
    const listed = listExpensePaymentMethods(CATALOG, ALL_ON).map((m) => m.method_code);
    expect(listed).not.toContain("CHEQUE");
    expect(listed).not.toContain("CREDIT");
    expect(listed[0]).toBe("CASH");
    expect(listed).toEqual(["CASH", "MPESA", "EQUITY", "KCB", "BANK"]);
  });

  it("hides M-Pesa when Recording payments disables the field", () => {
    const listed = listExpensePaymentMethods(CATALOG, {
      sales: {
        enable_mpesa_amount: false,
        enable_equity_bank: true,
        enable_kcb_bank: true,
        enable_other_bank: false,
        enable_cheque: false,
      },
    }).map((m) => m.method_code);
    expect(listed).toEqual(["CASH", "EQUITY", "KCB"]);
  });
});

describe("pickPreferredPaymentMethodId", () => {
  it("defaults Cash then M-Pesa then Equity then KCB", () => {
    expect(pickPreferredPaymentMethodId(CATALOG, ALL_ON)).toBe("1");
    expect(
      pickPreferredPaymentMethodId(
        CATALOG.filter((m) => m.method_code !== "CASH"),
        ALL_ON,
      ),
    ).toBe("2");
    expect(
      pickPreferredPaymentMethodId(
        CATALOG.filter((m) => !["CASH", "MPESA"].includes(m.method_code)),
        ALL_ON,
      ),
    ).toBe("3");
    expect(
      pickPreferredPaymentMethodId(
        CATALOG.filter((m) => !["CASH", "MPESA", "EQUITY"].includes(m.method_code)),
        ALL_ON,
      ),
    ).toBe("4");
  });
});

describe("filterPaymentMethodsForOrg", () => {
  it("keeps Cash plus enabled Recording payments fields only", () => {
    const filtered = filterPaymentMethodsForOrg(CATALOG, {
      sales: {
        enable_mpesa_amount: true,
        enable_equity_bank: true,
        enable_kcb_bank: false,
        enable_other_bank: false,
        enable_cheque: true,
      },
    });
    expect(filtered.map((m) => m.method_code)).toEqual([
      "CASH",
      "MPESA",
      "EQUITY",
      "CHEQUE",
    ]);
  });

  it("drops Cash when the Cash field is disabled", () => {
    const filtered = filterPaymentMethodsForOrg(CATALOG, {
      sales: {
        enable_cash_amount: false,
        enable_mpesa_amount: true,
        enable_equity_bank: false,
        enable_kcb_bank: false,
        enable_other_bank: false,
        enable_cheque: false,
      },
    });
    expect(filtered.map((m) => m.method_code)).toEqual(["MPESA"]);
  });

  it("drops M-Pesa when the field is disabled", () => {
    const filtered = filterPaymentMethodsForOrg(CATALOG, {
      sales: {
        enable_mpesa_amount: false,
        enable_equity_bank: false,
        enable_kcb_bank: false,
        enable_other_bank: false,
        enable_cheque: false,
      },
    });
    expect(filtered.map((m) => m.method_code)).toEqual(["CASH"]);
  });

  it("includes other-bank catalog rows when Other bank is enabled", () => {
    const filtered = filterPaymentMethodsForOrg(CATALOG, {
      sales: {
        enable_mpesa_amount: false,
        enable_equity_bank: false,
        enable_kcb_bank: false,
        enable_other_bank: true,
        enable_cheque: false,
      },
    });
    expect(filtered.map((m) => m.method_code)).toEqual(["CASH", "BANK"]);
  });

  it("shows enabled custom methods only for their branch plus organization-wide methods", () => {
    const methods = [
      ...CATALOG,
      { id: 10, method_code: "NCBA", method_name: "NCBA", is_active: true, branch_id: 2 },
      { id: 11, method_code: "COOP", method_name: "Co-op", is_active: true, branch_id: 1 },
      { id: 12, method_code: "ORG_BANK", method_name: "Org Bank", is_active: true, branch_id: null },
    ];
    const filtered = filterPaymentMethodsForOrg(
      methods,
      {
        sales: {
          enable_mpesa_amount: false,
          enable_equity_bank: false,
          enable_kcb_bank: false,
          enable_other_bank: false,
          enable_cheque: false,
        },
      },
      { branchId: 2 },
    );

    expect(filtered.map((method) => method.method_code)).toEqual(["CASH", "NCBA", "ORG_BANK"]);
  });

  it("includes Credit only when explicitly requested", () => {
    const without = filterPaymentMethodsForOrg(
      CATALOG,
      {
        sales: {
          enable_mpesa_amount: false,
          enable_equity_bank: false,
          enable_kcb_bank: false,
          enable_other_bank: false,
          enable_cheque: false,
          enable_credit_payment: true,
        },
      },
      {
        checkoutContext: "pos",
        capabilities: { modules: { "sales.pos": true, customers_suppliers: true } },
      },
    );
    expect(without.some((m) => m.method_code === "CREDIT")).toBe(false);

    const withCredit = filterPaymentMethodsForOrg(
      CATALOG,
      {
        sales: {
          enable_mpesa_amount: false,
          enable_equity_bank: false,
          enable_kcb_bank: false,
          enable_other_bank: false,
          enable_cheque: false,
          enable_credit_payment: true,
        },
      },
      {
        includeCredit: true,
        checkoutContext: "pos",
        capabilities: { modules: { "sales.pos": true, customers_suppliers: true } },
      },
    );
    expect(withCredit.map((m) => m.method_code)).toEqual(["CASH", "CREDIT"]);
  });

  it("hides M-Pesa when platform M-Pesa is disabled", () => {
    const flags = resolveOrgPaymentMethodFlags(
      { sales: { enable_mpesa_amount: true } },
      { capabilities: { platform_mpesa_stk_enabled: false } },
    );
    expect(flags.mpesa).toBe(false);
  });
});
