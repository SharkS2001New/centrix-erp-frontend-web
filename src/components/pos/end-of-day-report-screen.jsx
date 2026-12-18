"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useBranchScope } from "@/hooks/use-branch-scope";
import { useTabPaneActive } from "@/contexts/tab-pane-activity-context";
import { filterByOrganization } from "@/lib/admin";
import { fetchBranchesCached, fetchSalesCapableUsersCached } from "@/lib/reference-data-cache";
import { isTillFloatWorkflowEnabled, areSalesDiscountsEnabled } from "@/lib/sales-settings";
import { printHtmlDocument } from "@/lib/print-dispatch";
import { formatTillKes, formatTillKesExact, formatTillKesSigned, resolveExpectedNetSales, resolveSessionVariance, sessionHasClosedCashMaths, varianceAmountTone, TILL_REPORT_PAYMENT_LINES } from "@/lib/pos-till";
import { businessTerminology } from "@/lib/business-terminology";
import { buildExpensesHref, expenseSummaryRowLabel } from "@/lib/expenses-link";
import { resolveIntermediaryEodMode } from "@/lib/intermediary-eod";
import {
  FilterSelect,
  FilterToolbar,
  PrimaryButton,
  SECONDARY_BTN_CLASS,
  StatCard,
  EMPTY_STATE_CLASS,
  inputClassName,
} from "@/components/catalog/catalog-shared";
import {
  formatAppDate,
  formatAppDateTime,
  formatInTimezone,
  todayCalendarDate,
} from "@/lib/datetime";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { usePageNavigationReady } from "@/lib/use-page-navigation-ready";

function todayIsoDate() {
  return todayCalendarDate();
}

function isIntermediaryRole(roleName) {
  const normalized = String(roleName ?? "").trim().toLowerCase();
  return (
    normalized === "salesperson" ||
    normalized === "sales person" ||
    normalized.includes("intermediary") ||
    normalized.includes("sales rep")
  );
}

function isCashierOrIntermediaryRole(roleName) {
  const normalized = String(roleName ?? "").trim().toLowerCase();
  return normalized.includes("cashier") || isIntermediaryRole(normalized);
}

async function fetchEodCashierOptions(branchId) {
  const rows = [];
  let page = 1;
  let lastPage = 1;

  while (page <= lastPage) {
    const payload = await apiRequest("/reports/filter-cashiers", {
      searchParams: {
        per_page: 50,
        page,
        ...(branchId ? { branch_id: branchId } : {}),
      },
      loading: false,
    });
    rows.push(...(Array.isArray(payload?.data) ? payload.data : []));
    lastPage = Math.max(1, Number(payload?.last_page ?? 1));
    page += 1;
  }

  return rows.map((row) => {
    const roleName = String(row.role_name ?? "").trim();
    const isIntermediary =
      row.is_intermediary === true ||
      row.is_intermediary === 1 ||
      row.is_intermediary === "1" ||
      isCashierOrIntermediaryRole(roleName);

    return {
      value: String(row.id),
      label: row.full_name?.trim() || row.username || `User #${row.id}`,
      isIntermediary,
      roleName,
    };
  });
}

function formatReportDate(value) {
  return formatAppDate(value);
}

function formatReportTime(value) {
  if (!value) return "—";
  return (
    formatInTimezone(value, {
      hour: "numeric",
      minute: "2-digit",
    }) ?? "—"
  );
}

function formatDuration(start, end) {
  if (!start || !end) return "—";
  const mins = Math.max(0, Math.round((new Date(end) - new Date(start)) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function floatPaymentLabel(type) {
  const key = String(type ?? "").toUpperCase().replace(/\s+/g, "_");
  if (key === "MPESA" || key === "M-PESA") return "M-Pesa";
  if (key === "CASH") return "Cash";
  if (key === "EQUITY") return "Equity";
  if (key === "KCB") return "KCB";
  if (key === "ECO_BANK") return "ECO Bank";
  if (key === "BANK") return "Bank";
  if (key === "CHEQUE") return "Cheque";
  return key.replace(/_/g, " ") || "Other";
}

const PAYMENT_DONUT_COLORS = {
  cash: "#185FA5",
  mpesa: "#059669",
  equity: "#7c3aed",
  kcb: "#d97706",
  card: "#64748b",
  bank: "#7c3aed",
};

function resolvePaymentDonutSegments(payments) {
  const cash = Number(payments?.cash ?? 0);
  const mpesa = Number(payments?.mpesa ?? 0);
  const equity = Number(payments?.equity ?? 0);
  const kcb = Number(payments?.kcb ?? 0);
  const card = Number(payments?.card ?? 0);
  const bank = Number(payments?.bank ?? 0);
  const hasNamedBanks = payments?.equity != null || payments?.kcb != null;

  const segments = [
    { key: "cash", label: "Cash", value: cash, color: PAYMENT_DONUT_COLORS.cash },
    { key: "mpesa", label: "M-Pesa", value: mpesa, color: PAYMENT_DONUT_COLORS.mpesa },
  ];

  if (hasNamedBanks) {
    segments.push(
      { key: "equity", label: "Equity", value: equity, color: PAYMENT_DONUT_COLORS.equity },
      { key: "kcb", label: "KCB", value: kcb, color: PAYMENT_DONUT_COLORS.kcb },
    );
  } else if (bank > 0) {
    segments.push({ key: "bank", label: "Bank", value: bank, color: PAYMENT_DONUT_COLORS.bank });
  }

  if (card > 0) {
    segments.push({ key: "card", label: "Card", value: card, color: PAYMENT_DONUT_COLORS.card });
  }

  return segments;
}

function paymentDonutTotal(payments) {
  return resolvePaymentDonutSegments(payments).reduce((sum, s) => sum + s.value, 0);
}

/** Build conic-gradient stop list without mutating locals (eslint react-hooks/immutability). */
function conicGradientStops(segments, total) {
  const ranges = segments
    .filter((s) => s.value > 0)
    .reduce((acc, s) => {
      const pct = (s.value / total) * 100;
      const start = acc.length ? acc[acc.length - 1].end : 0;
      return [...acc, { color: s.color, start, end: start + pct }];
    }, /** @type {{ color: string, start: number, end: number }[]} */ ([]));
  return ranges.map((s) => `${s.color} ${s.start}% ${s.end}%`).join(", ");
}

function PaymentDonut({ payments, paymentLines }) {
  const segments = useMemo(() => {
    if (Array.isArray(paymentLines) && paymentLines.length > 0) {
      const palette = ["#185FA5", "#059669", "#7c3aed", "#d97706", "#64748b", "#0d9488"];
      return paymentLines
        .filter((row) => Number(row.total ?? 0) > 0)
        .map((row, index) => ({
          key: row.key ?? row.label ?? index,
          label: row.label ?? "Payment",
          value: Number(row.total ?? 0),
          color: row.color ?? palette[index % palette.length],
        }));
    }
    return resolvePaymentDonutSegments(payments);
  }, [paymentLines, payments]);
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (total <= 0) {
    return (
      <div className="flex h-40 items-center justify-center text-sm theme-subtext">
        No payments recorded
      </div>
    );
  }

  const stops = conicGradientStops(segments, total);

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
      <div
        className="h-36 w-36 shrink-0 rounded-full"
        style={{ background: `conic-gradient(${stops})` }}
        aria-hidden
      />
      <table className="w-full text-sm">
        <tbody>
          {segments.map((s) => {
            const pct = total > 0 ? ((s.value / total) * 100).toFixed(1) : "0.0";
            return (
              <tr key={s.key} className="border-b border-[var(--theme-border)] last:border-b-0">
                <td className="py-2 pr-3">
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                  {s.label}
                </td>
                <td className="py-2 text-right font-medium text-[var(--theme-text)]">{formatTillKes(s.value)}</td>
                <td className="theme-subtext py-2 pl-3 text-right">{pct}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Panel({ title, children, className = "", action = null }) {
  return (
    <div className={`theme-panel rounded-xl border p-5 shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="theme-heading text-sm font-semibold">{title}</h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function reportProfitMade(report) {
  const candidates = [
    report?.summary?.profit_made,
    report?.summary?.gross_profit,
    report?.summary?.total_profit,
    report?.summary?.profit,
    report?.profit_made,
    report?.gross_profit,
    report?.total_profit,
    report?.profit,
  ];
  return candidates.find(
    (value) => value != null && Number.isFinite(Number(value)),
  ) ?? null;
}

function SummaryRow({ label, value, tone = "default", bold = false }) {
  const toneClass =
    tone === "danger"
      ? "text-red-600 dark:text-red-400"
      : tone === "success"
        ? "text-emerald-600 dark:text-emerald-400"
        : tone === "primary"
          ? "text-[var(--theme-primary)]"
          : "text-[var(--theme-text)]";
  return (
    <div className={`flex items-center justify-between gap-3 py-2 text-sm ${bold ? "font-semibold" : ""}`}>
      <span className="theme-subtext">{label}</span>
      <span className={toneClass}>{value}</span>
    </div>
  );
}

function HighlightMetric({ label, value, variant = "primary" }) {
  const shellClass =
    variant === "danger"
      ? "theme-alert-error"
      : variant === "success"
        ? "theme-alert-success"
        : variant === "warning"
          ? "border border-[var(--theme-border)] bg-[var(--theme-surface-muted)]"
          : "border border-[var(--theme-border)] bg-[var(--theme-primary-subtle)]";
  const valueClass =
    variant === "primary"
      ? "text-[var(--theme-primary)]"
      : variant === "warning"
        ? "text-amber-600 dark:text-amber-400"
        : "";

  return (
    <div className={`rounded-lg px-4 py-3 text-center ${shellClass}`}>
      <p className="theme-subtext text-xs">{label}</p>
      <p className={`text-lg font-semibold ${valueClass || "text-[var(--theme-text)]"}`}>{value}</p>
    </div>
  );
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function printSummaryRow(label, value, { tone = "default", bold = false } = {}) {
  const color =
    tone === "danger"
      ? "#dc2626"
      : tone === "success"
        ? "#059669"
        : tone === "primary"
          ? "#185FA5"
          : "#0f172a";
  return `<div class="row${bold ? " bold" : ""}"><span class="label">${escapeHtml(label)}</span><span style="color:${color}">${escapeHtml(value)}</span></div>`;
}

function printPaymentDonutHtml(payments) {
  const segments = resolvePaymentDonutSegments(payments);
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (total <= 0) {
    return `<p class="muted" style="text-align:center;padding:24px 0">No payments recorded</p>`;
  }
  const stops = conicGradientStops(segments, total);
  const legend = segments
    .map((s) => {
      const pct = ((s.value / total) * 100).toFixed(1);
      return `<tr>
        <td><span class="swatch" style="background:${s.color}"></span>${escapeHtml(s.label)}</td>
        <td class="num">${escapeHtml(formatTillKes(s.value))}</td>
        <td class="pct">${pct}%</td>
      </tr>`;
    })
    .join("");
  return `<div class="donut-wrap">
    <div class="donut" style="background:conic-gradient(${stops})"></div>
    <table class="legend"><tbody>${legend}</tbody></table>
  </div>`;
}

function printKpiCard(label, value, hint) {
  return `<div class="kpi">
    <p class="kpi-label">${escapeHtml(label)}</p>
    <p class="kpi-value">${escapeHtml(value)}</p>
    ${hint ? `<p class="kpi-hint">${escapeHtml(hint)}</p>` : ""}
  </div>`;
}

/**
 * Print / PDF layout that mirrors the on-screen End of Day report, sized for A4.
 */
async function printEodReport(report, meta) {
  const salesPersonLabel = meta.salesPersonLabel ?? "Cashier";
  const allSalesPeopleLabel = meta.allSalesPeopleLabel ?? "All cashiers";
  const salesByPeopleLabel = meta.salesByPeopleLabel ?? "Cashier sales";
  const noSalesByPersonLabel =
    meta.noSalesByPersonLabel ?? "No cashier sales for this date.";
  const s = report?.summary ?? {};
  const payments = report?.payments ?? {};
  const showFloat = Boolean(meta.showFloat);
  const showDiscounts = Boolean(meta.showDiscounts);
  const grossEx =
    meta.grossSalesExVat != null
      ? Number(meta.grossSalesExVat)
      : Number(s.gross_sales_ex_vat ?? Math.max(0, Number(s.gross_sales ?? 0) - Number(s.total_vat ?? 0)));
  const netEx =
    meta.netSalesExVat != null
      ? Number(meta.netSalesExVat)
      : Number(s.net_sales_ex_vat ?? Math.max(0, Number(s.net_sales ?? 0) - Number(s.total_vat ?? 0)));
  const totalExpenses = Number(meta.totalExpenses ?? s.session_expenses ?? 0);
  const expectedNet =
    meta.expectedNetSales != null
      ? Number(meta.expectedNetSales)
      : resolveExpectedNetSales({
          openingFloat: s.opening_float,
          totalSales: s.net_sales,
          debtorCollections: s.paid_debtors,
          expenses: totalExpenses,
          cashMovementsIn: s.cash_movements_in,
          cashMovementsOut: s.cash_movements_out,
          expectedNetSales: s.expected_net_sales ?? s.net_cash_expected,
        });
  const paymentTotal = paymentDonutTotal(payments);

  const title = meta.isMonthly ? "Monthly Sales Report" : "End of Day Sales Report";
  const periodLine = escapeHtml(
    [
      meta.branchName ?? "All branches",
      meta.periodLabel,
      meta.cashierName ?? allSalesPeopleLabel,
      meta.sessionLabel,
    ]
      .filter(Boolean)
      .join(" · "),
  );

  const kpiCards = [
    printKpiCard("Gross sales (ex VAT)", formatTillKes(grossEx), "Before VAT"),
    printKpiCard("VAT collected", formatTillKes(s.total_vat), "Tax on sales"),
    printKpiCard("Gross sales (incl VAT)", formatTillKes(s.gross_sales), "Including VAT"),
    printKpiCard("Total transactions", String(s.transactions ?? 0), "All transactions"),
    ...(showDiscounts
      ? [printKpiCard("Total discounts", formatTillKes(s.total_discounts), "Discounts given")]
      : []),
    printKpiCard("Total refunds", formatTillKes(s.total_refunds), "Info only — already in order total"),
    printKpiCard("Net sales (incl VAT)", formatTillKes(s.net_sales), "Order total (incl VAT)"),
    printKpiCard("Net sales (ex VAT)", formatTillKes(netEx), "Net after VAT"),
    ...(showFloat
      ? [
          printKpiCard(
            "Expected net sales",
            formatTillKes(expectedNet),
            "Paid sales + paid debtors + float − expenses",
          ),
        ]
      : []),
    printKpiCard("Total expenses", formatTillKes(totalExpenses), "Till session expenses"),
  ].join("");

  let salesRows = [
    printSummaryRow("Gross sales (ex VAT)", formatTillKes(grossEx)),
    printSummaryRow("VAT collected", formatTillKes(s.total_vat), { tone: "primary" }),
    printSummaryRow("Gross sales (incl VAT)", formatTillKes(s.gross_sales), { bold: true }),
  ];
  if (showDiscounts) {
    salesRows.push(
      printSummaryRow("Total discounts", `-${formatTillKes(s.total_discounts)}`, { tone: "danger" }),
    );
  }
  salesRows.push(
    printSummaryRow("Product returns (info)", formatTillKes(s.total_refunds)),
    `<div class="divider"></div>`,
    printSummaryRow("Net sales (incl VAT)", formatTillKes(s.net_sales), {
      tone: "success",
      bold: true,
    }),
    printSummaryRow("Net sales (ex VAT)", formatTillKes(netEx)),
  );
  if (showFloat) {
    salesRows.push(printSummaryRow("Opening float", formatTillKes(s.opening_float)));
  }
  if (Number(s.cash_movements_out) > 0) {
    salesRows.push(
      printSummaryRow("Safe drops", `-${formatTillKes(s.cash_movements_out)}`, { tone: "danger" }),
    );
  }
  if (Number(s.cash_movements_in) > 0) {
    salesRows.push(
      printSummaryRow("Cash in", formatTillKes(s.cash_movements_in), { tone: "success" }),
    );
  }
  if (showFloat) {
    salesRows.push(
      printSummaryRow("Invoice sales (paid debtors)", formatTillKes(s.paid_debtors ?? 0)),
    );
  }
  salesRows.push(
    printSummaryRow("Expenses", `-${formatTillKes(totalExpenses)}`, { tone: "danger" }),
  );
  if (showFloat) {
    salesRows.push(
      `<div class="expected">${printSummaryRow("Expected net sales", formatTillKesExact(expectedNet), {
        tone: "primary",
        bold: true,
      })}</div>`,
    );
    if (meta.showCashVariance && meta.actualCash != null) {
      salesRows.push(
        printSummaryRow("Actual cash", formatTillKesExact(meta.actualCash), { bold: true }),
      );
      if (meta.variance != null) {
        const tone = varianceAmountTone(meta.variance);
        salesRows.push(
          printSummaryRow("Variance", formatTillKesSigned(meta.variance), {
            bold: true,
            tone: tone === "default" ? undefined : tone,
          }),
        );
      }
    }
  }

  const metricsRows = [
    printSummaryRow("Average sale value", formatTillKesExact(s.average_sale_value)),
    printSummaryRow("Items sold", String(s.items_sold ?? 0)),
    printSummaryRow("Voided transactions", String(s.voided_transactions ?? 0)),
    printSummaryRow("Total customers", String(s.customers ?? 0)),
    printSummaryRow("Start time", formatReportTime(s.start_time)),
    printSummaryRow("End time", formatReportTime(s.end_time)),
    printSummaryRow("Session duration", formatDuration(s.start_time, s.end_time)),
  ].join("");

  const cashierRows = meta.cashierSalesRows ?? [];
  const cashierHtml =
    cashierRows.length === 0
      ? `<p class="muted">${escapeHtml(noSalesByPersonLabel)}</p>`
      : cashierRows
          .map((row) => {
            let block = `<div class="cashier-block"><p class="cashier-name">${escapeHtml(row.cashier ?? "—")}</p>
              ${printSummaryRow("Total sales", formatTillKes(row.gross_sales), { bold: true })}
              ${printSummaryRow("VAT", formatTillKes(row.total_vat))}
              ${printSummaryRow("Transactions", String(row.transactions ?? 0))}
              ${printSummaryRow("Cash", formatTillKes(row.cash_collected))}
              ${printSummaryRow("M-Pesa", formatTillKes(row.mpesa_collected))}
              ${printSummaryRow("Equity", formatTillKes(row.equity_collected ?? 0))}
              ${printSummaryRow("KCB", formatTillKes(row.kcb_collected ?? 0))}`;
            if (showFloat) {
              block += printSummaryRow("Float", formatTillKes(row.opening_float));
              block += printSummaryRow(
                "Invoice sales (paid debtors)",
                formatTillKes(row.paid_debtors ?? 0),
              );
            }
            block += `</div>`;
            return block;
          })
          .join("");

  const sessions = report?.sessions ?? report?.tills ?? [];
  const showCashVariance = Boolean(meta.showCashVariance);
  let sessionsHtml = "";
  if (showFloat) {
    if (sessions.length === 0) {
      sessionsHtml = `<section class="panel panel-span-2"><h2>Till sessions</h2><p class="muted">No till sessions for this date.</p></section>`;
    } else {
      const body = sessions
        .map((row) => {
          const sid = row.float_session_id != null ? `#${row.float_session_id}` : "—";
          const status = row.session_status ? ` ${escapeHtml(row.session_status)}` : "";
          const timeRange = `${escapeHtml(formatReportTime(row.opened_at))}${
            row.closed_at ? ` – ${escapeHtml(formatReportTime(row.closed_at))}` : " – open"
          }`;
          const variance = resolveSessionVariance(row);
          const closed = sessionHasClosedCashMaths(row);
          const varianceCell =
            showCashVariance && closed
              ? `<td class="num">${escapeHtml(formatTillKesExact(row.closing_amount))}</td>
                 <td class="num">${escapeHtml(variance != null ? formatTillKesSigned(variance) : "—")}</td>`
              : showCashVariance
                ? `<td class="num">—</td><td class="num">—</td>`
                : "";
          return `<tr>
            <td>${escapeHtml(sid)}<span class="muted status">${status}</span><div class="muted">${timeRange}</div></td>
            <td>${escapeHtml(row.till_number ?? "")}${row.till_name ? ` · ${escapeHtml(row.till_name)}` : ""}</td>
            <td>${escapeHtml(row.cashier ?? "—")}</td>
            <td class="num">${escapeHtml(formatTillKes(row.opening_float))}</td>
            <td class="num">${escapeHtml(formatTillKes(row.gross_sales))}</td>
            <td class="num">${escapeHtml(formatTillKes(row.session_expenses))}</td>
            <td class="num">${escapeHtml(formatTillKes(row.expected_net_sales))}</td>
            ${varianceCell}
          </tr>`;
        })
        .join("");
      sessionsHtml = `<section class="panel panel-span-2">
        <h2>Till sessions</h2>
        <table class="data">
          <thead><tr>
            <th>Session</th><th>Till</th><th>${escapeHtml(salesPersonLabel)}</th>
            <th class="num">Float</th><th class="num">Sales</th><th class="num">Expenses</th><th class="num">Expected</th>
            ${showCashVariance ? `<th class="num">Actual</th><th class="num">Variance</th>` : ""}
          </tr></thead>
          <tbody>${body}</tbody>
        </table>
      </section>`;
    }
  }

  const floatRows = report?.float_breakdown ?? [];
  const floatTotal = report?.float_breakdown_total ?? s.opening_float ?? 0;
  let floatHtml = "";
  if (showFloat) {
    floatHtml =
      floatRows.length === 0
        ? `<section class="panel"><h2>Float breakdown</h2><p class="muted">No float entries for this date.</p></section>`
        : `<section class="panel"><h2>Float breakdown</h2>
            <table class="data"><tbody>
              ${floatRows
                .map(
                  (row) => `<tr>
                    <td>${escapeHtml(floatPaymentLabel(row.payment_type))}</td>
                    <td class="num">${escapeHtml(formatTillKes(row.amount))}</td>
                  </tr>`,
                )
                .join("")}
            </tbody></table>
            <div class="divider"></div>
            ${printSummaryRow("Total float", formatTillKes(floatTotal), { bold: true })}
          </section>`;
  }

  const expenseRows = report?.expenses ?? [];
  const expensesHtml =
    expenseRows.length === 0
      ? `<section class="panel"><h2>Expenses summary</h2>${printSummaryRow("Total expenses", formatTillKes(0), { bold: true })}</section>`
      : `<section class="panel"><h2>Expenses summary</h2>
          <table class="data"><tbody>
            ${expenseRows
              .map(
                (row) => `<tr>
                  <td>${escapeHtml(expenseSummaryRowLabel(row))}</td>
                  <td class="num">${escapeHtml(formatTillKes(row.amount))}</td>
                </tr>`,
              )
              .join("")}
          </tbody></table>
          <div class="divider"></div>
          ${printSummaryRow("Total expenses", formatTillKes(report.total_expenses), {
            tone: "danger",
            bold: true,
          })}
        </section>`;

  const debtorsHtml = `<section class="panel"><h2>Debtor summary</h2>
    ${printSummaryRow("New sales (credit)", formatTillKes(report?.debtors?.new_credit_sales ?? 0))}
    ${printSummaryRow("Payments received", formatTillKes(report?.debtors?.payments_received ?? 0), {
      tone: "success",
    })}
    <div class="divider"></div>
    ${printSummaryRow("Credit outstanding", formatTillKes(report?.debtors?.closing ?? 0), {
      tone: "danger",
      bold: true,
    })}
  </section>`;

  const daily = report?.daily_breakdown ?? [];
  let dailyHtml = "";
  if (meta.isMonthly && daily.length > 0) {
    dailyHtml = `<section class="panel panel-full">
      <h2>Daily breakdown</h2>
      <table class="data">
        <thead><tr>
          <th>Date</th><th class="num">Transactions</th><th class="num">Gross sales</th>
          <th class="num">VAT</th><th class="num">Cash</th>
        </tr></thead>
        <tbody>
          ${daily
            .map(
              (row) => `<tr>
                <td>${escapeHtml(formatReportDate(row.sale_date))}</td>
                <td class="num">${escapeHtml(String(row.transactions ?? 0))}</td>
                <td class="num">${escapeHtml(formatTillKes(row.gross_sales))}</td>
                <td class="num">${escapeHtml(formatTillKes(row.total_vat))}</td>
                <td class="num">${escapeHtml(formatTillKes(row.cash_collected))}</td>
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </section>`;
  }

  const closingHtml = showFloat
    ? `<section class="closing">
        <p class="closing-label">Expected closing</p>
        <p class="closing-value">${escapeHtml(formatTillKes(expectedNet))}</p>
        <p class="muted">Expected closing = paid sales + paid debtors + float − expenses</p>
      </section>`
    : "";

  const orgLine = meta.organizationName
    ? `<p class="org">${escapeHtml(meta.organizationName)}</p>`
    : "";

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 10mm 11mm 12mm;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    color: #0f172a;
    font-size: 9.5px;
    line-height: 1.35;
    background: #fff;
  }
  .org { margin: 0 0 2px; font-size: 11px; font-weight: 700; color: #0f172a; }
  h1 { margin: 0 0 2px; font-size: 16px; font-weight: 700; }
  .subtitle { margin: 0 0 8px; color: #64748b; font-size: 9px; }
  .muted { color: #64748b; }
  .kpis {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 5px;
    margin-bottom: 8px;
  }
  .kpi {
    border: 1px solid #e2e8f0;
    border-radius: 6px;
    padding: 5px 7px;
    background: #fff;
  }
  .kpi-label {
    margin: 0;
    font-size: 7.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #64748b;
  }
  .kpi-value { margin: 2px 0 0; font-size: 12px; font-weight: 700; }
  .kpi-hint { margin: 1px 0 0; font-size: 7.5px; color: #94a3b8; }
  .cols-3 {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 6px;
  }
  .cols-bottom {
    display: grid;
    grid-template-columns: ${showFloat ? "repeat(3, minmax(0, 1fr))" : "repeat(2, minmax(0, 1fr))"};
    gap: 6px;
    margin-bottom: 6px;
  }
  .panel {
    border: 1px solid #e2e8f0;
    border-radius: 7px;
    padding: 7px 8px;
    background: #fff;
    break-inside: avoid;
  }
  .panel-wide { grid-column: 1 / -1; }
  .panel-span-2 { grid-column: span 2; }
  .panel-full { margin-top: 6px; break-inside: avoid; }
  .panel h2 {
    margin: 0 0 5px;
    font-size: 10px;
    font-weight: 700;
  }
  .row {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 0;
  }
  .row.bold { font-weight: 700; }
  .row .label { color: #64748b; }
  .divider { border-top: 1px solid #e2e8f0; margin: 4px 0; }
  .expected {
    margin-top: 4px;
    border: 1px solid #bfdbfe;
    background: #eff6ff;
    border-radius: 5px;
    padding: 4px 6px;
  }
  .donut-wrap { display: flex; align-items: flex-start; gap: 10px; }
  .donut {
    width: 72px;
    height: 72px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .legend { width: 100%; border-collapse: collapse; }
  .legend td { padding: 2px 0; border-bottom: 1px solid #f1f5f9; }
  .legend td.num { text-align: right; font-weight: 600; }
  .legend td.pct { text-align: right; color: #64748b; padding-left: 6px; width: 42px; }
  .swatch {
    display: inline-block;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    margin-right: 4px;
    vertical-align: middle;
  }
  .pay-total { margin-top: 4px; text-align: right; color: #64748b; font-size: 8px; }
  .cashier-block {
    border-bottom: 1px solid #e2e8f0;
    padding-bottom: 5px;
    margin-bottom: 5px;
  }
  .cashier-block:last-child { border-bottom: 0; margin-bottom: 0; padding-bottom: 0; }
  .cashier-name { margin: 0 0 2px; font-weight: 700; font-size: 9.5px; color: #185FA5; }
  table.data { width: 100%; border-collapse: collapse; }
  table.data th, table.data td {
    padding: 3px 4px;
    border-bottom: 1px solid #e2e8f0;
    text-align: left;
    vertical-align: top;
  }
  table.data th { color: #64748b; font-size: 8px; font-weight: 600; }
  table.data .num { text-align: right; white-space: nowrap; }
  table.data .status { font-weight: 400; font-size: 8px; }
  .closing {
    margin-top: 8px;
    border: 1px solid #e2e8f0;
    border-radius: 7px;
    padding: 8px;
    text-align: center;
    break-inside: avoid;
  }
  .closing-label { margin: 0; color: #64748b; font-size: 8px; }
  .closing-value { margin: 2px 0; font-size: 14px; font-weight: 700; color: #185FA5; }
  .footer { margin-top: 8px; color: #94a3b8; font-size: 8px; }
  @media print {
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style></head><body>
${orgLine}
<h1>${escapeHtml(title)}</h1>
<p class="subtitle">${periodLine}</p>
<div class="kpis">${kpiCards}</div>
<div class="cols-3">
  <section class="panel"><h2>Sales summary</h2>${salesRows.join("")}</section>
  <section class="panel"><h2>Payment summary</h2>
    ${printPaymentDonutHtml(payments)}
    ${(meta.paymentLines ?? [])
      .map((row) => printSummaryRow(row.label, formatTillKes(row.total)))
      .join("")}
    <p class="pay-total">Total collected ${escapeHtml(formatTillKes(paymentTotal))}</p>
  </section>
  <section class="panel"><h2>Key metrics</h2>${metricsRows}</section>
</div>
<div class="cols-3">
  <section class="panel${showFloat ? "" : " panel-span-2"}"><h2>${escapeHtml(salesByPeopleLabel)}</h2>${cashierHtml}</section>
  ${sessionsHtml}
</div>
<div class="cols-bottom">
  ${floatHtml}
  ${expensesHtml}
  ${debtorsHtml}
</div>
${dailyHtml}
${closingHtml}
<p class="footer">Report generated on ${escapeHtml(meta.printedAt ?? formatAppDateTime(new Date()))} by ${escapeHtml(meta.userName ?? "—")}</p>
</body></html>`;

  return printHtmlDocument(html, {
    jobType: "end_of_day",
    documentId: report?.date ?? meta?.date ?? null,
    windowFeatures: "width=860,height=1100",
  });
}

async function printDistributedSalesEodReport(report, meta) {
  const summary = report?.summary ?? {};
  const totalSales =
    summary.total_sales ?? summary.gross_sales ?? summary.net_sales ?? 0;
  const profitMade = reportProfitMade(report);
  const paymentRows = (meta.paymentLines ?? [])
    .filter((row) => Number(row.total ?? 0) > 0)
    .map(
      (row) =>
        `<div class="row"><span>${escapeHtml(row.label)}</span><strong>${escapeHtml(formatTillKes(row.total))}</strong></div>`,
    )
    .join("");
  const totalExpenses =
    report?.total_expenses ?? summary.session_expenses ?? 0;
  const subtitle = [
    meta.branchName,
    meta.periodLabel,
    meta.cashierName,
  ]
    .filter(Boolean)
    .join(" · ");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>End of Day Sales Report</title>
    <style>
      body{font:14px system-ui,sans-serif;color:#0f172a;margin:32px}
      h1{font-size:20px;margin:0 0 6px}.muted{color:#64748b;font-size:12px}
      .cards,.panels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
      .cards{margin:20px 0}.card,.panel{border:1px solid #e2e8f0;border-radius:10px;padding:16px}
      .label{color:#64748b}.value{font-size:22px;font-weight:700;margin:5px 0 0}
      h2{font-size:16px;margin:0 0 12px}.row{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid #e2e8f0}
      .row:last-child{border-bottom:0}
    </style></head><body>
    <h1>End of Day Sales Report</h1>
    <p class="muted">${escapeHtml(meta.organizationName || "")}${meta.organizationName ? " · " : ""}${escapeHtml(subtitle)}</p>
    <div class="cards">
      <section class="card"><div class="label">Total sales</div><p class="value">${escapeHtml(formatTillKes(totalSales))}</p></section>
      <section class="card"><div class="label">Profit made</div><p class="value">${escapeHtml(profitMade == null ? "—" : formatTillKes(profitMade))}</p></section>
    </div>
    <div class="panels">
      <section class="panel"><h2>Sales summary</h2>
        ${printSummaryRow("Items sold", String(summary.items_sold ?? 0))}
        ${printSummaryRow("Average sale", formatTillKesExact(summary.average_sale_value))}
        ${printSummaryRow("Discounts", formatTillKes(summary.total_discounts))}
        ${printSummaryRow("Refunds", formatTillKes(summary.total_refunds))}
        ${printSummaryRow("Expected net sales", formatTillKes(meta.expectedNetSales))}
        ${printSummaryRow("Total expenses", formatTillKes(totalExpenses))}
      </section>
      <section class="panel"><h2>Payments received</h2>
        ${paymentRows || `<p class="muted">No payments received</p>`}
      </section>
    </div>
    <p class="muted" style="margin-top:24px">Report generated ${escapeHtml(meta.printedAt)} by ${escapeHtml(meta.userName || "—")}</p>
    </body></html>`;

  return printHtmlDocument(html, {
    jobType: "end_of_day",
    documentId: report?.date ?? null,
    windowFeatures: "width=860,height=1100",
  });
}

async function printIntermediaryEodReport(settlement, meta) {
  const person = meta.person;
  const source = person ?? settlement?.totals ?? {};
  const title = person
    ? meta.isSelf
      ? "My Intermediary End of Day Report"
      : "Intermediary End of Day Report"
    : "Intermediary End of Day Report";
  const period = [meta.fromDate, meta.toDate]
    .filter(Boolean)
    .map(formatReportDate)
    .join(" – ");
  const detailRows = person
    ? [
        ["Sales", person.sales_count],
        ["At intermediary price", formatTillKes(person.intermediary_wholesale_total)],
        ["Paid to the shop", formatTillKes(person.period_remittances)],
        ["Profit made", formatTillKes(person.wholesaler_gross_profit)],
        ["Paid to the shop in total", formatTillKes(person.lifetime_remittances)],
        ["Stock lines still held", person.held_lines],
        [meta.isSelf ? "Current stock you hold" : "Current stock they hold", formatTillKes(person.held_stock_value)],
      ]
    : [
        ["Retail sales", formatTillKes(source.retail_sales_total)],
        ["Intermediary earnings", formatTillKes(source.intermediary_earnings)],
        ["At intermediary price", formatTillKes(source.intermediary_wholesale_total)],
        ["Profit from intermediaries", formatTillKes(source.wholesaler_gross_profit)],
        ["Paid to the shop", formatTillKes(source.period_remittances)],
        ["Amount due", formatTillKes(source.amount_due)],
        ["Current stock held", formatTillKes(source.held_stock_value)],
      ];
  const rowsHtml = detailRows
    .map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value ?? "0")}</td></tr>`)
    .join("");
  const peopleRows = person
    ? ""
    : (settlement?.data ?? [])
        .filter((row) =>
          Number(row.sales_count ?? 0) > 0 ||
          Number(row.period_remittances ?? 0) > 0 ||
          Math.abs(Number(row.amount_due ?? 0)) > 0.009 ||
          Number(row.held_stock_value ?? 0) > 0.009 ||
          Number(row.held_quantity ?? 0) > 0.009,
        )
        .map(
          (row) => `<tr>
            <td>${escapeHtml(row.full_name || row.username || "Intermediary")}</td>
            <td>${escapeHtml(formatTillKes(row.retail_sales_total))}</td>
            <td>${escapeHtml(formatTillKes(row.intermediary_earnings))}</td>
            <td>${escapeHtml(formatTillKes(row.amount_due))}</td>
            <td>${escapeHtml(formatTillKes(row.held_stock_value))}</td>
          </tr>`,
        )
        .join("");
  const personKpis = person
    ? [
        ["Total Sales", formatTillKes(source.retail_sales_total)],
        ["Intermediary Gain", formatTillKes(source.intermediary_earnings)],
        ["Owed to Shop", formatTillKes(source.amount_due)],
        ["Profit Made", formatTillKes(source.wholesaler_gross_profit)],
      ]
        .map(
          ([label, value]) => `<section class="kpi"><p>${escapeHtml(label)}</p><strong>${escapeHtml(value)}</strong></section>`,
        )
        .join("")
    : "";
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
    <style>
      body{font:14px system-ui,sans-serif;color:#0f172a;margin:32px}
      h1{font-size:20px;margin:0 0 6px}.muted{color:#64748b;font-size:12px}
      table{border-collapse:collapse;width:100%;margin-top:20px}
      th,td{border-bottom:1px solid #e2e8f0;padding:9px;text-align:left}
      th{font-weight:600}td{text-align:right}
      .kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:20px}
      .kpi{border:1px solid #e2e8f0;border-radius:10px;padding:14px}
      .kpi p{margin:0 0 6px;color:#64748b}.kpi strong{font-size:20px}
    </style></head><body>
    <h1>${escapeHtml(title)}</h1>
    <p class="muted">${escapeHtml(meta.organizationName || "")}${meta.organizationName ? " · " : ""}${escapeHtml(meta.branchName || "All branches")} · ${escapeHtml(period)}${meta.personName ? ` · ${escapeHtml(meta.personName)}` : ""}</p>
    ${personKpis ? `<div class="kpis">${personKpis}</div><h2 style="margin:22px 0 0">This period</h2>` : ""}
    <table><tbody>${rowsHtml}</tbody></table>
    ${person ? `<p class="muted" style="margin-top:16px">Total sales and profit are for the selected period. The amount owed is the intermediary-price value of stock they sold, less payments made to the shop. Stock held is unsold stock with them, valued at intermediary prices.</p>` : ""}
    ${peopleRows ? `<h2>Intermediaries</h2><table>
      <thead><tr><th>Intermediary</th><th>Retail sales</th><th>Earnings</th><th>Amount due</th><th>Stock held</th></tr></thead>
      <tbody>${peopleRows}</tbody></table>` : ""}
    <p class="muted">Report generated ${escapeHtml(meta.printedAt)} by ${escapeHtml(meta.userName || "—")}</p>
    </body></html>`;

  return printHtmlDocument(html, {
    jobType: "end_of_day",
    documentId: meta.fromDate,
    windowFeatures: "width=860,height=1100",
  });
}

function IntermediaryEodView({ rows, totals, person, isSelf }) {
  const source = person ?? totals ?? {};
  const people = rows.filter(
    (row) =>
      Number(row.sales_count ?? 0) > 0 ||
      Number(row.period_remittances ?? 0) > 0 ||
      Math.abs(Number(row.amount_due ?? 0)) > 0.009 ||
      Number(row.held_stock_value ?? 0) > 0.009 ||
      Number(row.held_quantity ?? 0) > 0.009,
  );
  people.sort((a, b) => {
    const sales = Number(b.retail_sales_total ?? 0) - Number(a.retail_sales_total ?? 0);
    if (sales !== 0) return sales;
    return String(a.full_name || a.username || "").localeCompare(
      String(b.full_name || b.username || ""),
    );
  });

  return (
    <div className="space-y-5">
      {person ? (
        <h2 className="theme-heading text-lg font-semibold">
          {person.full_name || person.username || "Intermediary"}
        </h2>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total sales" value={formatTillKes(source.retail_sales_total)} />
        <StatCard label="Intermediary gain" value={formatTillKes(source.intermediary_earnings)} />
        <StatCard label="Owed to shop" value={formatTillKes(source.amount_due)} />
        <StatCard label="Profit made" value={formatTillKes(source.wholesaler_gross_profit)} />
      </div>

      {person ? (
        <Panel title="This period">
          <div className="divide-y divide-[var(--theme-border)]">
            <SummaryRow label="Sales" value={person.sales_count ?? 0} />
            <SummaryRow label="At intermediary price" value={formatTillKes(person.intermediary_wholesale_total)} />
            <SummaryRow label="Paid to the shop" value={formatTillKes(person.period_remittances)} />
            <SummaryRow label="Profit made" value={formatTillKes(person.wholesaler_gross_profit)} />
            <SummaryRow label="Paid to the shop in total" value={formatTillKes(person.lifetime_remittances)} />
            <SummaryRow label="Stock lines still held" value={person.held_lines ?? 0} />
            <SummaryRow label={isSelf ? "Current stock you hold" : "Current stock they hold"} value={formatTillKes(person.held_stock_value)} />
          </div>
        </Panel>
      ) : (
        <Panel title="Intermediaries">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="theme-subtext border-b border-[var(--theme-border)] text-xs">
                  <th className="pb-2 pr-3">Intermediary</th>
                  <th className="pb-2 pr-3 text-right">Retail sales</th>
                  <th className="pb-2 pr-3 text-right">Earnings</th>
                  <th className="pb-2 pr-3 text-right">Wholesaler gross profit</th>
                  <th className="pb-2 pr-3 text-right">Paid to shop</th>
                  <th className="pb-2 pr-3 text-right">Amount due</th>
                  <th className="pb-2 text-right">Stock held</th>
                </tr>
              </thead>
              <tbody>
                {people.map((row) => (
                  <tr key={row.user_id} className="border-b border-[var(--theme-border)] last:border-0">
                    <td className="py-2 pr-3 font-medium">{row.full_name || row.username || `User #${row.user_id}`}</td>
                    <td className="py-2 pr-3 text-right">{formatTillKes(row.retail_sales_total)}</td>
                    <td className="py-2 pr-3 text-right">{formatTillKes(row.intermediary_earnings)}</td>
                    <td className="py-2 pr-3 text-right">{formatTillKes(row.wholesaler_gross_profit)}</td>
                    <td className="py-2 pr-3 text-right">{formatTillKes(row.period_remittances)}</td>
                    <td className="py-2 pr-3 text-right">{formatTillKes(row.amount_due)}</td>
                    <td className="py-2 text-right">{formatTillKes(row.held_stock_value)}</td>
                  </tr>
                ))}
                {people.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center theme-subtext">
                      No intermediary sales, payments, or held stock for this period.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {person ? (
        <p className="theme-subtext text-sm">
          Total sales and profit are for the selected period. The amount owed is the intermediary-price value of stock they sold, less payments made to the shop. Stock held is unsold stock with them, valued at intermediary prices.
        </p>
      ) : null}
    </div>
  );
}

function DistributedSalesEodView({
  report,
  summary,
  paymentLines,
  expectedNetSales,
}) {
  const profitMade = reportProfitMade(report);
  const totalSales =
    summary.total_sales ?? summary.gross_sales ?? summary.net_sales ?? 0;
  const payments = paymentLines.filter((row) => Number(row.total ?? 0) > 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Total sales" value={formatTillKes(totalSales)} />
        <StatCard
          label="Profit made"
          value={profitMade == null ? "—" : formatTillKes(profitMade)}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Sales summary">
          <div className="divide-y divide-[var(--theme-border)]">
            <SummaryRow label="Items sold" value={summary.items_sold ?? 0} />
            <SummaryRow label="Average sale" value={formatTillKesExact(summary.average_sale_value)} />
            <SummaryRow label="Discounts" value={formatTillKes(summary.total_discounts)} />
            <SummaryRow label="Refunds" value={formatTillKes(summary.total_refunds)} />
            <SummaryRow label="Expected net sales" value={formatTillKes(expectedNetSales)} />
            <SummaryRow
              label="Total expenses"
              value={formatTillKes(report?.total_expenses ?? summary.session_expenses ?? 0)}
            />
          </div>
        </Panel>

        <Panel title="Payments received">
          {payments.length > 0 ? (
            <div className="divide-y divide-[var(--theme-border)]">
              {payments.map((row) => (
                <SummaryRow
                  key={row.key ?? row.label}
                  label={row.label}
                  value={formatTillKes(row.total)}
                />
              ))}
            </div>
          ) : (
            <p className="theme-subtext text-sm">No payments received</p>
          )}
        </Panel>
      </div>
    </div>
  );
}

export function EndOfDayReportScreen({
  apiPath = "/reports/eod-report",
  breadcrumbLabel = "End of Day Sales",
  dailyTitle = "End of Day Sales Report",
  monthlyTitle = "Monthly Sales Report",
  hideTillPanels = false,
  hideExpensesPanel = false,
  hideDebtorsPanel = false,
  hideExpensesStat = false,
  transactionsLabel = "Total transactions",
  transactionsHint = "All transactions",
  showHospitalityMetrics = false,
}) {
  const { user, capabilities, organization, hasPermission, isOrgAdmin } = useAuth();
  const terminology = businessTerminology(capabilities);
  const { showBranchFilter, isOrgWide, globalBranchId } = useBranchScope();
  const { isActive } = useTabPaneActive();
  const organizationId = user?.organization_id ?? capabilities?.organization_id;
  const organizationAdmin = Boolean(isOrgAdmin?.());
  const salesRepStockEnabled = Boolean(
    apiPath === "/reports/eod-report" &&
      !showHospitalityMetrics &&
      capabilities?.module_settings?.sales?.sales_rep_stock_enabled,
  );
  const canManageAllocations =
    organizationAdmin || Boolean(hasPermission?.("inventory.manage"));
  const roleName = capabilities?.role_name ?? user?.role_name;
  const ownIntermediary =
    salesRepStockEnabled &&
    !organizationAdmin &&
    (Boolean(
      hasPermission?.(
        "intermediary_stock.my_intermediary_sales_card.view",
      ),
    ) ||
      isCashierOrIntermediaryRole(roleName));
  const requireTillFloat = isTillFloatWorkflowEnabled(capabilities?.module_settings);
  const showTillPanels = !hideTillPanels && requireTillFloat;
  const discountsEnabled = areSalesDiscountsEnabled(capabilities?.module_settings);

  const [branches, setBranches] = useState([]);
  const [cashierOptions, setCashierOptions] = useState([]);
  const [cashierOptionsError, setCashierOptionsError] = useState("");
  const [branchId, setBranchId] = useState("");
  const branchFilterManuallyChanged = useRef(false);
  const previousGlobalBranchId = useRef(globalBranchId);
  const [cashierId, setCashierId] = useState("");
  const [floatSessionId, setFloatSessionId] = useState("");
  // Debounce filter tweaks so rapid branch/cashier/session changes don't stampede EOD.
  const debouncedBranchId = useDebouncedValue(branchId, 350);
  const debouncedCashierId = useDebouncedValue(cashierId, 350);
  const debouncedFloatSessionId = useDebouncedValue(floatSessionId, 350);
  const [saleDate, setSaleDate] = useState(todayIsoDate());
  const [saleMonth, setSaleMonth] = useState(() => todayIsoDate().slice(0, 7));
  const [saleFromDate, setSaleFromDate] = useState(todayIsoDate());
  const [saleToDate, setSaleToDate] = useState(todayIsoDate());
  const [reportMode, setReportMode] = useState("daily");
  const [appliedSaleDate, setAppliedSaleDate] = useState(todayIsoDate());
  const [appliedSaleMonth, setAppliedSaleMonth] = useState(() => todayIsoDate().slice(0, 7));
  const [appliedFromDate, setAppliedFromDate] = useState(todayIsoDate());
  const [appliedToDate, setAppliedToDate] = useState(todayIsoDate());
  const [appliedReportMode, setAppliedReportMode] = useState("daily");
  const [report, setReport] = useState(null);
  const [settlement, setSettlement] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const selectedCashier = cashierOptions.find((option) => option.value === cashierId);
  const intermediaryEodMode = resolveIntermediaryEodMode({
    featureEnabled: salesRepStockEnabled,
    isOrgAdmin: organizationAdmin,
    cashierId,
    isIntermediary: selectedCashier?.isIntermediary,
  });
  const distributedSalesEodMode =
    salesRepStockEnabled && !intermediaryEodMode;
  const settlementUserId = ownIntermediary
    ? user?.id
    : cashierId || (!organizationAdmin && !canManageAllocations ? user?.id : "");

  // Paint filters/title immediately; report data can fill in under local loading UI.
  usePageNavigationReady(true);

  useEffect(() => {
    if (!organizationId) return;
    fetchBranchesCached(organizationId)
      .then((branchesData) => {
        const list = filterByOrganization(branchesData ?? [], organizationId);
        setBranches(list);
        if (!isOrgWide && user?.branch_id) {
          setBranchId(String(user.branch_id));
        } else if (list.length === 1) {
          setBranchId(String(list[0].id));
        }
      })
      .catch(() => setBranches([]));
  }, [isOrgWide, organizationId, user?.branch_id]);

  useEffect(() => {
    if (!isActive || !isOrgWide) return;
    const globalBranchChanged = previousGlobalBranchId.current !== globalBranchId;
    previousGlobalBranchId.current = globalBranchId;
    if (globalBranchChanged) branchFilterManuallyChanged.current = false;
    if (branchFilterManuallyChanged.current) return;
    const hasMultipleBranches = showBranchFilter || branches.length > 1;
    if (!globalBranchId && !globalBranchChanged && !hasMultipleBranches) return;
    if (branchId !== globalBranchId) {
      setBranchId(globalBranchId);
      setCashierId("");
      setFloatSessionId("");
    }
  }, [
    branchId,
    branches.length,
    globalBranchId,
    isActive,
    isOrgWide,
    showBranchFilter,
  ]);

  // Same sales-capable user set as Sales Data → User filter: create-order,
  // POS, hotel POS, and mobile sales (server checks each user's permissions).
  useEffect(() => {
    if (!organizationId) return;
    let cancelled = false;
    if (salesRepStockEnabled) {
      fetchEodCashierOptions(branchId)
        .then((rows) => {
          if (cancelled) return;
          setCashierOptions(rows);
          setCashierOptionsError("");
        })
        .catch((loadError) => {
          if (cancelled) return;
          setCashierOptions([]);
          setCashierOptionsError(
            loadError instanceof ApiError
              ? loadError.message
              : "Could not load cashier and intermediary roles.",
          );
        });
      return () => {
        cancelled = true;
      };
    }

    fetchSalesCapableUsersCached(organizationId)
      .then((list) => {
        if (cancelled) return;
        setCashierOptionsError("");
        const rows = filterByOrganization(list ?? [], organizationId).filter(
          (u) => u.is_active !== false,
        );
        setCashierOptions(
          rows
      .map((u) => ({
        value: String(u.id),
        label: u.full_name?.trim() || u.username || `User #${u.id}`,
      }))
            .sort((a, b) => a.label.localeCompare(b.label)),
        );
      })
      .catch((loadError) => {
        if (!cancelled) {
          setCashierOptions([]);
          setCashierOptionsError(
            loadError instanceof ApiError
              ? loadError.message
              : "Could not load sales users.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [branchId, organizationId, salesRepStockEnabled]);

  // Anyone who sold in the loaded report must appear in the filter — even if their
  // role later lost create permissions (common for Hotel POS cashiers).
  useEffect(() => {
    const sold = Array.isArray(report?.cashiers) ? report.cashiers : [];
    if (!sold.length) return;
    setCashierOptions((prev) => {
      const byId = new Map(prev.map((row) => [row.value, row]));
      let changed = false;
      for (const row of sold) {
        const id = row?.cashier_id != null ? String(row.cashier_id) : "";
        if (!id || id === "0") continue;
        if (byId.has(id)) continue;
        byId.set(id, {
          value: id,
          label: String(row.cashier ?? "").trim() || `User #${id}`,
          isIntermediary: false,
          roleName: "",
        });
        changed = true;
      }
      if (!changed) return prev;
      return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label));
    });
  }, [report?.cashiers]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (intermediaryEodMode) {
        const fromDate =
          appliedReportMode === "monthly"
            ? `${appliedSaleMonth}-01`
            : appliedReportMode === "range"
              ? appliedFromDate
              : appliedSaleDate;
        let toDate = fromDate;
        if (appliedReportMode === "monthly") {
          const [year, month] = appliedSaleMonth.split("-").map(Number);
          toDate = `${appliedSaleMonth}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;
        } else if (appliedReportMode === "range") {
          toDate = appliedToDate;
        }
        const params = {
          from_date: fromDate,
          to_date: toDate,
        };
        if (debouncedBranchId) params.branch_id = debouncedBranchId;
        if (settlementUserId) params.user_id = settlementUserId;
        const data = await apiRequest(
          "/sales/rep-stock-allocations/settlement-summary",
          { searchParams: params, loading: false },
        );
        setSettlement(data);
        setReport(null);
        return;
      }

      const params = {};
      if (appliedReportMode === "monthly") {
        params.sale_month = appliedSaleMonth;
      } else if (appliedReportMode === "range") {
        params.from_date = appliedFromDate;
        params.to_date = appliedToDate;
      } else {
        params.sale_date = appliedSaleDate;
      }
      if (debouncedBranchId) params.branch_id = debouncedBranchId;
      if (debouncedCashierId) params.cashier_id = debouncedCashierId;
      if (debouncedFloatSessionId) params.float_session_id = debouncedFloatSessionId;
      const data = await apiRequest(apiPath, { searchParams: params, loading: false });
      setReport(data);
      setSettlement(null);
    } catch (e) {
      setReport(null);
      setSettlement(null);
      setError(e instanceof ApiError ? e.message : "Failed to load end-of-day report");
    } finally {
      setLoading(false);
    }
  }, [
    apiPath,
    intermediaryEodMode,
    appliedReportMode,
    appliedSaleDate,
    appliedSaleMonth,
    appliedFromDate,
    appliedToDate,
    debouncedBranchId,
    debouncedCashierId,
    debouncedFloatSessionId,
    settlementUserId,
  ]);

  useEffect(() => {
    const hasAppliedPeriod =
      appliedReportMode === "monthly"
        ? Boolean(appliedSaleMonth)
        : appliedReportMode === "range"
          ? Boolean(appliedFromDate && appliedToDate && appliedFromDate <= appliedToDate)
          : Boolean(appliedSaleDate);
    if (hasAppliedPeriod) load();
  }, [
    load,
    appliedSaleDate,
    appliedSaleMonth,
    appliedFromDate,
    appliedToDate,
    appliedReportMode,
  ]);

  function applyDateFilters() {
    setAppliedReportMode(reportMode);
    setAppliedSaleDate(saleDate);
    setAppliedSaleMonth(saleMonth);
    setAppliedFromDate(saleFromDate);
    setAppliedToDate(saleToDate);
  }

  const summary = report?.summary ?? {};
  const payments = useMemo(() => report?.payments ?? {}, [report?.payments]);
  const expectedNetSales = useMemo(
    () =>
      resolveExpectedNetSales({
        openingFloat: summary.opening_float,
        totalSales: summary.net_sales,
        debtorCollections: summary.paid_debtors,
        expenses: report?.total_expenses ?? summary.session_expenses,
        cashMovementsIn: summary.cash_movements_in,
        cashMovementsOut: summary.cash_movements_out,
        expectedNetSales: summary.expected_net_sales ?? summary.net_cash_expected,
      }),
    [
      summary.net_sales,
      summary.opening_float,
      summary.paid_debtors,
      summary.expected_net_sales,
      summary.net_cash_expected,
      summary.session_expenses,
      summary.cash_movements_in,
      summary.cash_movements_out,
      report?.total_expenses,
    ],
  );
  const branchName =
    report?.branch_name ?? branches.find((b) => String(b.id) === branchId)?.branch_name ?? "All branches";
  const cashierName = report?.cashier_name ?? selectedCashier?.label ?? null;
  const focusedSettlementPerson = settlementUserId
    ? (settlement?.data ?? []).find(
        (row) => String(row.user_id) === String(settlementUserId),
      ) ?? null
    : null;

  const sessionOptions = useMemo(() => {
    const rows = report?.sessions ?? report?.tills ?? [];
    return rows
      .filter((row) => row?.float_session_id != null)
      .map((row) => {
        const tillNo = row.till_number || row.till_name || "Till";
        const cashier = row.cashier || "—";
        const opened = formatReportTime(row.opened_at);
        const statusRaw = String(row.session_status || "").trim();
        const status = statusRaw
          ? statusRaw.charAt(0).toUpperCase() + statusRaw.slice(1).toLowerCase()
          : "—";
        return {
          value: String(row.float_session_id),
          label: `${tillNo} · ${cashier} · ${opened} · ${status}`,
          row,
        };
      });
  }, [report?.sessions, report?.tills]);

  const selectedSessionLabel = useMemo(() => {
    if (!floatSessionId) return null;
    return sessionOptions.find((opt) => opt.value === floatSessionId)?.label ?? `Session #${floatSessionId}`;
  }, [floatSessionId, sessionOptions]);

  const netSalesExVat = useMemo(() => {
    if (summary.net_sales_ex_vat != null) return Number(summary.net_sales_ex_vat);
    return Math.max(0, Number(summary.net_sales ?? 0) - Number(summary.total_vat ?? 0));
  }, [summary.net_sales, summary.net_sales_ex_vat, summary.total_vat]);

  const grossSalesExVat = useMemo(() => {
    if (summary.gross_sales_ex_vat != null) return Number(summary.gross_sales_ex_vat);
    return Math.max(0, Number(summary.gross_sales ?? 0) - Number(summary.total_vat ?? 0));
  }, [summary.gross_sales, summary.gross_sales_ex_vat, summary.total_vat]);

  const paymentTotal = useMemo(() => paymentDonutTotal(payments), [payments]);

  const showCashVariance = useMemo(() => {
    if (!showTillPanels) return false;
    if (reportMode === "monthly") return false;
    const sessions = report?.sessions ?? report?.tills ?? [];
    // Show Actual / Variance for any closed till — including today.
    return sessions.some((row) => sessionHasClosedCashMaths(row));
  }, [showTillPanels, reportMode, report?.sessions, report?.tills]);

  const cashReconciliation = useMemo(() => {
    if (!showCashVariance) return null;
    const sessions = report?.sessions ?? report?.tills ?? [];
    const selected = floatSessionId
      ? sessions.find((row) => String(row.float_session_id) === String(floatSessionId))
      : null;
    if (selected) {
      if (!sessionHasClosedCashMaths(selected)) return null;
      return {
        actualCash: Number(selected.closing_amount),
        variance: resolveSessionVariance(selected),
      };
    }
    const closed = sessions.filter((row) => sessionHasClosedCashMaths(row));
    if (closed.length === 0) return null;
    const actualCash = closed.reduce((sum, row) => sum + Number(row.closing_amount ?? 0), 0);
    const variance = closed.reduce((sum, row) => {
      const v = resolveSessionVariance(row);
      return sum + (v != null ? v : 0);
    }, 0);
    return { actualCash, variance };
  }, [showCashVariance, report?.sessions, report?.tills, floatSessionId]);

  const paymentLines = useMemo(() => {
    if (Array.isArray(report?.payment_lines) && report.payment_lines.length > 0) {
      return report.payment_lines.map((row) => ({
        label: row.label ?? row.method_name ?? "Payment",
        total: Number(row.total ?? row.total_amount ?? 0),
        color: row.color,
        key: row.key,
      }));
    }
    const sessions = report?.sessions ?? report?.tills ?? [];
    const selected = floatSessionId
      ? sessions.find((row) => String(row.float_session_id) === String(floatSessionId))
      : null;
    if (Array.isArray(selected?.payments) && selected.payments.length > 0) {
      return selected.payments.map((row) => ({
        label: row.method_name ?? row.method_code ?? "Payment",
        total: Number(row.total ?? row.total_amount ?? 0),
      }));
    }
    if (!floatSessionId && sessions.some((row) => Array.isArray(row.payments) && row.payments.length > 0)) {
      const totals = new Map(TILL_REPORT_PAYMENT_LINES.map((spec) => [spec.method_code, 0]));
      const labels = new Map(TILL_REPORT_PAYMENT_LINES.map((spec) => [spec.method_code, spec.label]));
      for (const session of sessions) {
        for (const row of session.payments ?? []) {
          const code = String(row.method_code ?? "").toUpperCase();
          if (!totals.has(code)) continue;
          totals.set(code, totals.get(code) + Number(row.total ?? row.total_amount ?? 0));
          if (row.method_name) labels.set(code, row.method_name);
        }
      }
      return TILL_REPORT_PAYMENT_LINES.map((spec) => ({
        label: labels.get(spec.method_code) ?? spec.label,
        total: totals.get(spec.method_code) ?? 0,
      }));
    }
    return [
      { label: "Cash payment", total: Number(payments.cash ?? 0) },
      { label: "M-Pesa payments", total: Number(payments.mpesa ?? 0) },
      { label: "Equity payment", total: Number(payments.equity ?? 0) },
      { label: "K.C.B payment", total: Number(payments.kcb ?? 0) },
    ];
  }, [report?.payment_lines, report?.sessions, report?.tills, floatSessionId, payments]);

  const cashierSalesRows = useMemo(() => {
    const rows = report?.cashiers ?? [];
    if (rows.length > 0) return rows;
    if (!cashierId || !report?.summary) return [];

    const s = report.summary;
    if (Number(s.transactions ?? 0) <= 0 && Number(s.gross_sales ?? 0) <= 0) return [];

    const p = report.payments ?? {};
    return [
      {
        cashier_id: Number(cashierId),
        cashier: cashierName ?? "—",
        gross_sales: s.gross_sales,
        total_vat: s.total_vat,
        transactions: s.transactions,
        cash_collected: p.cash,
        mpesa_collected: p.mpesa,
        equity_collected: p.equity,
        kcb_collected: p.kcb,
        bank_collected: p.bank,
        opening_float: s.opening_float,
        paid_debtors: s.paid_debtors,
      },
    ];
  }, [report, cashierId, cashierName]);

  const floatBreakdownRows = report?.float_breakdown ?? [];
  const floatBreakdownTotal =
    report?.float_breakdown_total ?? summary.opening_float ?? 0;

  const isMonthly = appliedReportMode === "monthly" || report?.report_mode === "monthly";
  const isRange = appliedReportMode === "range";
  const monthEnd = (() => {
    const [year, month] = appliedSaleMonth.split("-").map(Number);
    return `${appliedSaleMonth}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;
  })();
  const periodStart =
    report?.period_start ??
    settlement?.period?.from_date ??
    (isMonthly
      ? `${appliedSaleMonth}-01`
      : isRange
        ? appliedFromDate
        : appliedSaleDate);
  const periodEnd =
    report?.period_end ??
    settlement?.period?.to_date ??
    (isMonthly ? monthEnd : isRange ? appliedToDate : appliedSaleDate);
  const expensesHref = buildExpensesHref({ fromDate: periodStart, toDate: periodEnd });

  const handleEodPrint = useCallback(() => {
    if (distributedSalesEodMode) {
      if (!report) return;
      const periodLabel =
        isMonthly || isRange
          ? `${formatReportDate(periodStart)} – ${formatReportDate(periodEnd)}`
          : formatReportDate(appliedSaleDate);
      void printDistributedSalesEodReport(report, {
        organizationName: organization?.org_name ?? organization?.name ?? "",
        branchName,
        periodLabel,
        cashierName: cashierName ?? terminology.allSalesPeople,
        expectedNetSales,
        paymentLines,
        userName: user?.full_name ?? user?.username,
        printedAt: formatAppDateTime(new Date()),
      });
      return;
    }
    if (intermediaryEodMode) {
      if (!settlement) return;
      void printIntermediaryEodReport(settlement, {
        person: focusedSettlementPerson,
        isSelf: ownIntermediary,
        personName:
          focusedSettlementPerson?.full_name ||
          focusedSettlementPerson?.username ||
          cashierName ||
          (ownIntermediary ? user?.full_name ?? user?.username : ""),
        organizationName: organization?.org_name ?? organization?.name ?? "",
        branchName,
        fromDate: periodStart,
        toDate: periodEnd,
        userName: user?.full_name ?? user?.username,
        printedAt: formatAppDateTime(new Date()),
      });
      return;
    }
    if (!report) return;
    const periodLabel = isMonthly || isRange
      ? `${formatReportDate(periodStart)} – ${formatReportDate(periodEnd)}`
      : formatReportDate(appliedSaleDate);
    void printEodReport(report, {
      organizationName: organization?.org_name ?? organization?.name ?? "",
      branchName,
      cashierName: cashierName ?? terminology.allSalesPeople,
      salesPersonLabel: terminology.salesPerson,
      allSalesPeopleLabel: terminology.allSalesPeople,
      salesByPeopleLabel: terminology.salesByPeople,
      noSalesByPersonLabel: terminology.noSalesByPerson,
      sessionLabel: selectedSessionLabel,
      periodLabel,
      isMonthly,
      isRange,
      showFloat: showTillPanels,
      showDiscounts: discountsEnabled,
      showCashVariance,
      actualCash: cashReconciliation?.actualCash,
      variance: cashReconciliation?.variance,
      paymentLines,
      totalExpenses: report.total_expenses,
      expectedNetSales,
      grossSalesExVat,
      netSalesExVat,
      cashierSalesRows,
      userName: user?.full_name ?? user?.username,
      printedAt: formatAppDateTime(new Date()),
    });
  }, [
    branchName,
    cashReconciliation,
    cashierName,
    cashierSalesRows,
    distributedSalesEodMode,
    terminology.allSalesPeople,
    terminology.noSalesByPerson,
    terminology.salesByPeople,
    terminology.salesPerson,
    discountsEnabled,
    expectedNetSales,
    grossSalesExVat,
    isMonthly,
    isRange,
    intermediaryEodMode,
    settlement,
    focusedSettlementPerson,
    ownIntermediary,
    organization?.org_name,
    netSalesExVat,
    organization?.name,
    paymentLines,
    report,
    showTillPanels,
    appliedSaleDate,
    selectedSessionLabel,
    showCashVariance,
    periodStart,
    periodEnd,
    user?.full_name,
    user?.username,
  ]);

  return (
    <div className="theme-workspace min-h-full">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="theme-subtext text-xs">
            <Link href="/reports" className="theme-link hover:underline">Reports</Link>
            {" / "}
            <span className="text-[var(--theme-text-muted)]">{breadcrumbLabel}</span>
          </p>
          <h1 className="theme-heading mt-1 text-2xl font-semibold">
            {intermediaryEodMode
              ? ownIntermediary
                ? "My Intermediary End of Day"
                : "Intermediary End of Day"
              : isMonthly
                ? monthlyTitle
                : dailyTitle}
          </h1>
          <p className="theme-subtext mt-1 text-sm">
            {branchName} ·{" "}
            {isMonthly || isRange
              ? `${formatReportDate(periodStart)} – ${formatReportDate(periodEnd)}`
              : formatReportDate(appliedSaleDate)}
            {intermediaryEodMode
              ? ` · ${
                  focusedSettlementPerson?.full_name ||
                  focusedSettlementPerson?.username ||
                  (organizationAdmin ? "All intermediaries" : cashierName || "Intermediary settlement")
                }`
              : cashierName
                ? ` · ${cashierName}`
                : ` · ${terminology.allSalesPeople}`}
            {!intermediaryEodMode && selectedSessionLabel ? ` · ${selectedSessionLabel}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleEodPrint}
            disabled={loading || (intermediaryEodMode ? !settlement : !report)}
            className={SECONDARY_BTN_CLASS}
          >
            Print / PDF
          </button>
          <PrimaryButton type="button" showIcon={false} onClick={load} disabled={loading}>
            Refresh
          </PrimaryButton>
        </div>
      </div>

      <FilterToolbar className="mb-6 flex-wrap overflow-visible">
          {reportMode === "monthly" ? (
            <div>
              <label className="theme-subtext mb-1 block text-xs font-medium">Month</label>
              <input
                type="month"
                className={`${inputClassName()} w-40`}
                value={saleMonth}
                onChange={(e) => setSaleMonth(e.target.value)}
              />
            </div>
          ) : reportMode === "range" ? (
            <>
              <div>
                <label className="theme-subtext mb-1 block text-xs font-medium">From date</label>
                <input
                  type="date"
                  className={`${inputClassName()} w-40`}
                  value={saleFromDate}
                  onChange={(e) => setSaleFromDate(e.target.value)}
                />
              </div>
              <div>
                <label className="theme-subtext mb-1 block text-xs font-medium">To date</label>
                <input
                  type="date"
                  className={`${inputClassName()} w-40`}
                  value={saleToDate}
                  onChange={(e) => setSaleToDate(e.target.value)}
                />
              </div>
            </>
          ) : (
            <div>
              <label className="theme-subtext mb-1 block text-xs font-medium">Sale date</label>
              <input
                type="date"
                className={`${inputClassName()} w-40`}
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
              />
            </div>
          )}
          <div>
            <label className="theme-subtext mb-1 block text-xs font-medium">Period</label>
            <FilterSelect
              value={reportMode}
              onChange={(e) => setReportMode(e.target.value)}
              options={[
                { value: "daily", label: "Daily" },
                { value: "monthly", label: "Monthly" },
                { value: "range", label: "Custom range" },
              ]}
            />
          </div>
          {showBranchFilter ? (
          <div>
            <label className="theme-subtext mb-1 block text-xs font-medium">Branch</label>
            <FilterSelect
              value={branchId}
              onChange={(e) => {
                branchFilterManuallyChanged.current = true;
                setBranchId(e.target.value);
                setCashierId("");
                setFloatSessionId("");
              }}
              options={[
                { value: "", label: "All branches" },
                ...branches.map((b) => ({ value: String(b.id), label: b.branch_name })),
              ]}
            />
          </div>
          ) : null}
          {!salesRepStockEnabled || (canManageAllocations && !ownIntermediary) ? (
          <div>
          <label className="theme-subtext mb-1 block text-xs font-medium">
            {terminology.salesPersonFilter}
          </label>
            <FilterSelect
              value={cashierId}
              onChange={(e) => {
                setCashierId(e.target.value);
                setFloatSessionId("");
              }}
              options={[
                {
                  value: "",
                  label: intermediaryEodMode
                    ? "All intermediaries"
                    : terminology.allSalesPeople,
                },
                ...cashierOptions.map((option) => ({
                  value: option.value,
                  label: option.roleName
                    ? `${option.label} · ${option.roleName}`
                    : option.isIntermediary
                      ? `${option.label} · Intermediary`
                      : option.label,
                })),
              ]}
            />
          </div>
          ) : null}
        {showTillPanels && !intermediaryEodMode && !distributedSalesEodMode ? (
            <div>
              <label className="theme-subtext mb-1 block text-xs font-medium">Till session</label>
              <FilterSelect
                value={floatSessionId}
                onChange={(e) => setFloatSessionId(e.target.value)}
                options={[
                  { value: "", label: "All sessions" },
                  ...sessionOptions.map((opt) => ({ value: opt.value, label: opt.label })),
                ]}
              />
            </div>
          ) : null}
          <button
            type="button"
            onClick={applyDateFilters}
            disabled={reportMode === "range" && saleFromDate > saleToDate}
            className={SECONDARY_BTN_CLASS}
          >
            Filter
          </button>
      </FilterToolbar>

      {cashierOptionsError ? (
        <p role="alert" className="theme-alert-error mb-4 rounded-lg px-4 py-3 text-sm">
          {cashierOptionsError}
        </p>
      ) : null}

      {error ? (
        <p className="theme-alert-error mb-4 rounded-lg px-4 py-3 text-sm">{error}</p>
      ) : null}

      {loading ? (
        <p className="theme-subtext text-sm">Loading end-of-day report…</p>
      ) : intermediaryEodMode ? (
        settlement ? (
          <IntermediaryEodView
            rows={settlement.data ?? []}
            totals={settlement.totals ?? {}}
            person={focusedSettlementPerson}
            isSelf={ownIntermediary}
          />
        ) : (
          <p className={`${EMPTY_STATE_CLASS} border-dashed`}>
            No intermediary settlement data for the selected period.
          </p>
        )
      ) : !report ? (
        <p className={`${EMPTY_STATE_CLASS} border-dashed`}>
          No report data for the selected date.
        </p>
      ) : distributedSalesEodMode ? (
        <DistributedSalesEodView
          report={report}
          summary={summary}
          paymentLines={paymentLines}
          expectedNetSales={expectedNetSales}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Gross sales (ex VAT)" value={formatTillKes(grossSalesExVat)} hint="Before VAT" />
            <StatCard label="VAT collected" value={formatTillKes(summary.total_vat)} hint="Tax on sales" />
            <StatCard label="Gross sales (incl VAT)" value={formatTillKes(summary.gross_sales)} hint="Order total including VAT" />
            <StatCard label={transactionsLabel} value={summary.transactions ?? 0} hint={transactionsHint} />
            {discountsEnabled ? (
              <StatCard label="Total discounts" value={formatTillKes(summary.total_discounts)} hint="Discounts given" />
            ) : null}
            <StatCard label="Total refunds" value={formatTillKes(summary.total_refunds)} hint="Info only — already in order total" />
            <StatCard
              label="Net sales (incl VAT)"
              value={formatTillKes(summary.net_sales)}
              hint="Order total (incl VAT)"
            />
            <StatCard label="Net sales (ex VAT)" value={formatTillKes(netSalesExVat)} hint="Net after VAT" />
            {showTillPanels ? (
              <StatCard
                label="Expected net sales"
                value={formatTillKes(expectedNetSales)}
                hint="Paid sales + paid debtors + float − expenses"
              />
            ) : null}
            {!hideExpensesStat ? (
            <StatCard label="Total expenses" value={formatTillKes(report?.total_expenses ?? 0)} hint="Till session expenses" />
            ) : null}
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <Panel title="Sales summary">
              <SummaryRow label="Gross sales (ex VAT)" value={formatTillKes(grossSalesExVat)} />
              <SummaryRow label="VAT collected" value={formatTillKes(summary.total_vat)} tone="primary" />
              <SummaryRow label="Gross sales (incl VAT)" value={formatTillKes(summary.gross_sales)} bold />
              {discountsEnabled ? (
                <SummaryRow label="Total discounts" value={`-${formatTillKes(summary.total_discounts)}`} tone="danger" />
              ) : null}
              <SummaryRow label="Product returns (info)" value={formatTillKes(summary.total_refunds)} />
              <div className="my-2 border-t border-[var(--theme-border)]" />
              <SummaryRow label="Net sales (incl VAT)" value={formatTillKes(summary.net_sales)} tone="success" bold />
              <SummaryRow label="Net sales (ex VAT)" value={formatTillKes(netSalesExVat)} />
              {showTillPanels ? (
                <SummaryRow label="Opening float" value={formatTillKes(summary.opening_float)} />
              ) : null}
              {Number(summary.cash_movements_out) > 0 ? (
                <SummaryRow label="Safe drops" value={`-${formatTillKes(summary.cash_movements_out)}`} tone="danger" />
              ) : null}
              {Number(summary.cash_movements_in) > 0 ? (
                <SummaryRow label="Cash in" value={formatTillKes(summary.cash_movements_in)} tone="success" />
              ) : null}
              {showTillPanels ? (
                <SummaryRow
                  label="Invoice sales (paid debtors)"
                  value={formatTillKes(summary.paid_debtors ?? 0)}
                />
              ) : null}
              {!hideExpensesPanel ? (
              <SummaryRow
                label="Expenses"
                value={`-${formatTillKes(report?.total_expenses ?? summary.session_expenses ?? 0)}`}
                tone="danger"
              />
              ) : null}
              {showTillPanels ? (
                <div className="mt-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-primary-subtle)] px-3 py-2">
                  <SummaryRow
                    label="Expected net sales"
                    value={formatTillKesExact(expectedNetSales)}
                    tone="primary"
                    bold
                  />
                  {showCashVariance && cashReconciliation ? (
                    <>
                      <SummaryRow
                        label="Actual cash"
                        value={formatTillKesExact(cashReconciliation.actualCash)}
                        bold
                      />
                      {cashReconciliation.variance != null ? (
                        <SummaryRow
                          label="Variance"
                          value={formatTillKesSigned(cashReconciliation.variance)}
                          tone={varianceAmountTone(cashReconciliation.variance)}
                          bold
                        />
                      ) : null}
                    </>
                  ) : null}
                </div>
              ) : null}
            </Panel>

            <Panel title="Payment summary">
              <PaymentDonut payments={payments} paymentLines={report?.payment_lines} />
              <div className="mt-3 border-t border-[var(--theme-border)] pt-1">
                {paymentLines.map((row) => (
                  <SummaryRow key={row.label} label={row.label} value={formatTillKes(row.total)} />
                ))}
              </div>
              <p className="theme-subtext mt-3 text-right text-xs">
                Total collected {formatTillKes(paymentTotal)}
              </p>
            </Panel>

            <Panel title="Key metrics">
              {showHospitalityMetrics ? (
                <>
                  <SummaryRow label="Room sales" value={formatTillKes(summary.room_sales ?? 0)} />
                  <SummaryRow label="Food & drink sales" value={formatTillKes(summary.fnb_sales ?? 0)} />
                  <SummaryRow label="Room nights sold" value={summary.room_nights ?? 0} />
                  <div className="my-2 border-t border-[var(--theme-border)]" />
                </>
              ) : null}
              <SummaryRow label="Average sale value" value={formatTillKesExact(summary.average_sale_value)} />
              <SummaryRow label="Items sold" value={summary.items_sold ?? 0} />
              <SummaryRow label="Voided transactions" value={summary.voided_transactions ?? 0} />
              <SummaryRow label="Total customers" value={summary.customers ?? 0} />
              <SummaryRow label="Start time" value={formatReportTime(summary.start_time)} />
              <SummaryRow label="End time" value={formatReportTime(summary.end_time)} />
              <SummaryRow label="Session duration" value={formatDuration(summary.start_time, summary.end_time)} />
            </Panel>

            <Panel title={terminology.salesByPeople}>
              {cashierSalesRows.length === 0 ? (
                <p className="theme-subtext text-sm">{terminology.noSalesByPerson}</p>
              ) : (
                <div className="space-y-4">
                  {cashierSalesRows.map((row) => {
                      const isSelected = cashierId && String(row.cashier_id) === cashierId;
                      return (
                      <div
                          key={row.cashier_id}
                        className="border-b border-[var(--theme-border)] pb-4 last:border-b-0 last:pb-0"
                        >
                            <button
                              type="button"
                              onClick={() => setCashierId(String(row.cashier_id))}
                          className={`theme-link mb-1 text-sm font-semibold hover:underline ${isSelected ? "underline" : ""}`}
                            >
                              {row.cashier ?? "—"}
                            </button>
                        <SummaryRow label="Total sales" value={formatTillKes(row.gross_sales)} bold />
                        <SummaryRow label="VAT" value={formatTillKes(row.total_vat)} />
                        <SummaryRow label="Transactions" value={row.transactions ?? 0} />
                        <SummaryRow label="Cash" value={formatTillKes(row.cash_collected)} />
                        <SummaryRow label="M-Pesa" value={formatTillKes(row.mpesa_collected)} />
                        {row.room_charge != null && Number(row.room_charge) > 0 ? (
                          <SummaryRow label="Charge to room" value={formatTillKes(row.room_charge)} />
                          ) : null}
                        <SummaryRow
                          label="Equity"
                          value={formatTillKes(row.equity_collected ?? 0)}
                        />
                        <SummaryRow
                          label="KCB"
                          value={formatTillKes(row.kcb_collected ?? 0)}
                        />
                          {showTillPanels ? (
                          <SummaryRow label="Float" value={formatTillKes(row.opening_float)} />
                          ) : null}
                          {showTillPanels ? (
                          <SummaryRow
                            label="Invoice sales (paid debtors)"
                            value={formatTillKes(row.paid_debtors ?? 0)}
                          />
                          ) : null}
                      </div>
                      );
                    })}
                </div>
              )}
              {cashierId ? (
                <button
                  type="button"
                  onClick={() => setCashierId("")}
                  className="theme-link mt-3 text-xs font-medium hover:underline"
                >
                  {terminology.clearSalesPersonFilter} — show all {terminology.salesPersonLower}s
                </button>
              ) : null}
            </Panel>

            {showTillPanels ? (
            <Panel title="Till sessions" className="lg:col-span-2">
              <p className="theme-subtext mb-3 text-xs">
                Actual cash and variance appear once the cashier closes till maths — including for today.
              </p>
              {(report.sessions ?? report.tills ?? []).length === 0 ? (
                <p className="theme-subtext text-sm">No till sessions for this date.</p>
              ) : (
                <>
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="theme-subtext border-b border-[var(--theme-border)] text-left text-xs font-medium">
                        <th className="pb-2 pr-3">Session</th>
                      <th className="pb-2 pr-3">Till</th>
                      <th className="pb-2 pr-3">{terminology.salesPerson}</th>
                        <th className="pb-2 pr-3 text-right">Float</th>
                        <th className="pb-2 pr-3 text-right">Sales</th>
                        <th className="pb-2 pr-3 text-right">Expenses</th>
                        <th className={`pb-2 text-right ${showCashVariance ? "pr-3" : ""}`}>Expected</th>
                        {showCashVariance ? (
                          <>
                            <th className="pb-2 pr-3 text-right">Actual</th>
                            <th className="pb-2 text-right">Variance</th>
                          </>
                        ) : null}
                    </tr>
                  </thead>
                  <tbody>
                      {(report.sessions ?? report.tills ?? []).map((row, i) => {
                        const sid = row.float_session_id != null ? String(row.float_session_id) : "";
                        const isSelected = floatSessionId && sid === floatSessionId;
                        const variance = resolveSessionVariance(row);
                        return (
                          <tr
                            key={`${sid || row.till_number}-${i}`}
                            className={`border-b border-[var(--theme-border)] last:border-b-0 ${isSelected ? "bg-[var(--theme-primary-subtle)]" : ""}`}
                          >
                            <td className="py-2.5 pr-3">
                              {sid ? (
                                <button
                                  type="button"
                                  onClick={() => setFloatSessionId(sid)}
                                  className={`theme-link font-medium hover:underline ${isSelected ? "underline" : ""}`}
                                >
                                  #{sid}
                                  {row.session_status ? (
                                    <span className="theme-subtext ml-1 text-xs font-normal">
                                      {row.session_status}
                                    </span>
                                  ) : null}
                                </button>
                              ) : (
                                "—"
                              )}
                              <div className="theme-subtext text-xs">
                                {formatReportTime(row.opened_at)}
                                {row.closed_at ? ` – ${formatReportTime(row.closed_at)}` : " – open"}
                              </div>
                            </td>
                        <td className="py-2.5 pr-3 font-medium text-[var(--theme-text)]">
                          {row.till_number}
                          {row.till_name ? ` · ${row.till_name}` : ""}
                        </td>
                        <td className="theme-text-muted py-2.5 pr-3">{row.cashier ?? "—"}</td>
                            <td className="theme-text-muted py-2.5 pr-3 text-right">{formatTillKes(row.opening_float)}</td>
                        <td className="py-2.5 pr-3 text-right text-[var(--theme-text)]">{formatTillKes(row.gross_sales)}</td>
                            <td className="theme-text-muted py-2.5 pr-3 text-right">{formatTillKes(row.session_expenses)}</td>
                            <td className={`py-2.5 text-right font-medium text-[var(--theme-text)] ${showCashVariance ? "pr-3" : ""}`}>
                              {formatTillKes(row.expected_net_sales)}
                            </td>
                            {showCashVariance ? (
                              <>
                                <td className="theme-text-muted py-2.5 pr-3 text-right">
                                  {sessionHasClosedCashMaths(row) && row.closing_amount != null
                                    ? formatTillKesExact(row.closing_amount)
                                    : "—"}
                                </td>
                                <td
                                  className={`py-2.5 text-right font-medium ${
                                    variance == null
                                      ? "theme-text-muted"
                                      : varianceAmountTone(variance) === "success"
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : varianceAmountTone(variance) === "danger"
                                          ? "text-red-600 dark:text-red-400"
                                          : "text-[var(--theme-text)]"
                                  }`}
                                >
                                  {variance != null ? formatTillKesSigned(variance) : "—"}
                                </td>
                              </>
                            ) : null}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {floatSessionId ? (
                    <button
                      type="button"
                      onClick={() => setFloatSessionId("")}
                      className="theme-link mt-3 text-xs font-medium hover:underline"
                    >
                      Clear session filter — show all sessions
                    </button>
                  ) : (
                    <p className="theme-subtext mt-3 text-xs">
                      Click a session to filter the summary maths to that till session only.
                    </p>
                  )}
                </>
              )}
            </Panel>
            ) : null}
          </div>

          {(showTillPanels || !hideExpensesPanel || !hideDebtorsPanel) ? (
          <div className={`mt-6 grid gap-4 ${showTillPanels ? "lg:grid-cols-3" : "lg:grid-cols-2"}`}>
            {showTillPanels ? (
              <Panel title="Float breakdown">
                {floatBreakdownRows.length === 0 ? (
                  <p className="theme-subtext text-sm">No float entries for this date.</p>
                ) : (
                  <>
                    <table className="w-full border-collapse text-sm">
                      <tbody>
                        {floatBreakdownRows.map((row) => (
                          <tr
                            key={row.payment_type}
                            className="border-b border-[var(--theme-border)] last:border-b-0"
                          >
                            <td className="theme-text-muted py-2">{floatPaymentLabel(row.payment_type)}</td>
                            <td className="py-2 text-right font-medium text-[var(--theme-text)]">
                              {formatTillKes(row.amount)}
                            </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                    <div className="mt-3 border-t border-[var(--theme-border)] pt-2">
                      <SummaryRow label="Total float" value={formatTillKes(floatBreakdownTotal)} bold />
                    </div>
                  </>
              )}
            </Panel>
            ) : null}

            {!hideExpensesPanel ? (
            <Panel
              title="Expenses summary"
              action={
                <Link href={expensesHref} className="theme-link text-xs font-medium hover:underline">
                  View expenses
                </Link>
              }
            >
              {(report.expenses ?? []).length === 0 ? (
                <SummaryRow label="Total expenses" value={formatTillKes(0)} bold />
              ) : (
                <>
                  <table className="w-full border-collapse text-sm">
                    <tbody>
                      {(report.expenses ?? []).map((row) => (
                        <tr key={row.id ?? row.group_name} className="border-b border-[var(--theme-border)] last:border-b-0">
                          <td className="theme-text-muted py-2">{expenseSummaryRowLabel(row)}</td>
                          <td className="py-2 text-right font-medium text-[var(--theme-text)]">{formatTillKes(row.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="mt-3 border-t border-[var(--theme-border)] pt-2">
                    <SummaryRow label="Total expenses" value={formatTillKes(report.total_expenses)} tone="danger" bold />
                  </div>
                </>
              )}
            </Panel>
            ) : null}

            {!hideDebtorsPanel ? (
            <Panel title="Debtor summary">
              <SummaryRow label="New sales (credit)" value={formatTillKes(report.debtors?.new_credit_sales ?? 0)} />
              <SummaryRow label="Payments received" value={formatTillKes(report.debtors?.payments_received ?? 0)} tone="success" />
              <div className="mt-2 border-t border-[var(--theme-border)] pt-2">
                <SummaryRow label="Credit outstanding" value={formatTillKes(report.debtors?.closing ?? 0)} tone="danger" bold />
              </div>
            </Panel>
            ) : null}
          </div>
          ) : null}

          {isMonthly && (report?.daily_breakdown ?? []).length > 0 ? (
            <Panel title="Daily breakdown" className="mt-6">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="theme-subtext border-b border-[var(--theme-border)] text-left text-xs font-medium">
                    <th className="pb-2 pr-3">Date</th>
                    <th className="pb-2 pr-3 text-right">Transactions</th>
                    <th className="pb-2 pr-3 text-right">Gross sales</th>
                    <th className="pb-2 pr-3 text-right">VAT</th>
                    <th className="pb-2 text-right">Cash</th>
                  </tr>
                </thead>
                <tbody>
                  {(report.daily_breakdown ?? []).map((row) => (
                    <tr key={row.sale_date} className="border-b border-[var(--theme-border)] last:border-b-0">
                      <td className="py-2.5 pr-3 text-[var(--theme-text)]">{formatReportDate(row.sale_date)}</td>
                      <td className="theme-text-muted py-2.5 pr-3 text-right">{row.transactions ?? 0}</td>
                      <td className="py-2.5 pr-3 text-right font-medium text-[var(--theme-text)]">{formatTillKes(row.gross_sales)}</td>
                      <td className="theme-text-muted py-2.5 pr-3 text-right">{formatTillKes(row.total_vat)}</td>
                      <td className="theme-text-muted py-2.5 text-right">{formatTillKes(row.cash_collected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ) : null}

          {showTillPanels ? (
          <div className="mt-6 theme-panel rounded-xl border p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-center gap-3 text-center text-sm">
              <HighlightMetric
                label="Expected closing"
                value={formatTillKes(expectedNetSales)}
                variant="primary"
              />
            </div>
            <p className="theme-subtext mt-3 text-center text-xs">
              Expected closing = paid sales + paid debtors + float − expenses
            </p>
          </div>
          ) : null}

          <p className="theme-subtext mt-6 text-xs">
            Report generated on {formatAppDateTime(new Date())} by {user?.full_name ?? user?.username ?? "—"}
          </p>
        </>
      )}
    </div>
  );
}
