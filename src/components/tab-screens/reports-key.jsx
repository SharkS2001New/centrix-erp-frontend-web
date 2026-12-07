"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";

import { REPORT_DEFINITIONS } from "@/lib/reports/definitions";
import { REPORT_UI_ROUTES } from "@/lib/reports/catalog-ui";
import { HR_REPORT_DEFS, hrReportSubtitle } from "@/lib/reports/hr-reports";
import {
  DISTRIBUTION_REPORT_DEFS,
  distributionReportSubtitle,
} from "@/lib/reports/distribution-reports";
import {
  HOSPITALITY_REPORT_DEFS,
  hospitalityReportSubtitle,
} from "@/lib/reports/hospitality-reports";
import { lookupReportLabel } from "@/lib/reports/report-nav";
import { StructuredReportScreen } from "@/components/reports/structured-report-screen";
import { GenericReportScreen } from "@/components/reports/generic-report-screen";
import { SalesRepStockTransfersReportScreen } from "@/components/reports/sales-rep-stock-transfers-report";
import { IntermediarySalesReportScreen } from "@/components/reports/intermediary-sales-report";
import { IntermediaryStatementScreen } from "@/components/reports/intermediary-statement-screen";
import { apiRequest } from "@/lib/api";
import { AppRouteLoading } from "@/components/shared/app-route-loading";
import { useTabTitle } from "@/contexts/tab-workspace-context";
import { useAuth } from "@/contexts/auth-context";
import { businessTerminology } from "@/lib/business-terminology";

/** Known generic reports that must not depend on GET /reports (reports.view-only catalog). */
const KNOWN_GENERIC_REPORT_META = Object.fromEntries(
  [...HR_REPORT_DEFS, ...DISTRIBUTION_REPORT_DEFS, ...HOSPITALITY_REPORT_DEFS].map((r) => [
    r.key,
    { key: r.key, path: `/reports/${r.key}`, label: r.label },
  ]),
);
KNOWN_GENERIC_REPORT_META["stock-transfers"] = {
  key: "stock-transfers",
  path: "/reports/stock-transfers",
  label: "Stock Transfers Report",
};
KNOWN_GENERIC_REPORT_META["sales-rep-stock-movements"] = {
  key: "sales-rep-stock-movements",
  path: "/sales/rep-stock-allocations/movements",
  label: "Sales Rep Stock Movements",
};
KNOWN_GENERIC_REPORT_META["intermediary-sales"] = {
  key: "intermediary-sales",
  path: "/sales/rep-stock-allocations/settlement-summary",
  label: "Intermediary Sales & Settlements",
};
KNOWN_GENERIC_REPORT_META["intermediary-statement"] = {
  key: "intermediary-statement",
  path: "/sales/rep-stock-allocations/statement",
  label: "Intermediary Statement",
};

export function ReportsKeyScreen() {
  return (
    <Suspense fallback={<AppRouteLoading pathname="/reports" />}>
      <ReportViewerPageContent />
    </Suspense>
  );
}

function ReportViewerPageContent() {
  const { capabilities } = useAuth();
  const terminology = businessTerminology(capabilities);
  const isShopBusiness = capabilities?.business_category === "shop";
  const params = useParams();
  const router = useRouter();
  const reportKeyRaw = params?.key;
  const reportKeyFromParams =
    reportKeyRaw != null && String(reportKeyRaw) !== "" && String(reportKeyRaw) !== "undefined"
      ? String(reportKeyRaw)
      : null;
  // Keep last valid key so brief param flicker during tab switches does not unmount the report.
  const [stableReportKey, setStableReportKey] = useState(reportKeyFromParams);
  useEffect(() => {
    if (reportKeyFromParams) setStableReportKey(reportKeyFromParams);
  }, [reportKeyFromParams]);
  const reportKey = reportKeyFromParams ?? stableReportKey;
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState(null);

  useTabTitle(reportKey ? lookupReportLabel(reportKey) : null);

  const externalRoute = reportKey ? REPORT_UI_ROUTES[reportKey] : undefined;
  const redirectsOutsideReports =
    externalRoute && !String(externalRoute).startsWith("/reports");
  const knownMeta = reportKey ? KNOWN_GENERIC_REPORT_META[reportKey] : null;

  useEffect(() => {
    if (redirectsOutsideReports) {
      router.replace(externalRoute);
    }
  }, [redirectsOutsideReports, externalRoute, router]);

  const structuredBase = reportKey ? REPORT_DEFINITIONS[reportKey] : null;
  // Keep a stable definition identity so keep-alive report tabs do not refetch on every parent render.
  const structuredDefinition = useMemo(
    () => {
      if (!structuredBase || !reportKey) return null;
      const definition = { ...structuredBase, key: reportKey };
      if (reportKey !== "sales-by-user" || isShopBusiness) {
        return definition;
      }

      return {
        ...definition,
        subtitle: definition.subtitle?.replace(/cashier/gi, terminology.salesPersonLower),
        charts: definition.charts?.map((chart) => ({
          ...chart,
          title: chart.title?.replace(/cashier/gi, terminology.salesPersonLower),
        })),
      };
    },
    [structuredBase, reportKey, isShopBusiness, terminology.salesPersonLower],
  );

  useEffect(() => {
    if (!reportKey || structuredDefinition || redirectsOutsideReports || knownMeta) return;
    apiRequest("/reports/")
      .then((catalog) => {
        for (const section of Object.values(catalog ?? {})) {
          if (!Array.isArray(section)) continue;
          const hit = section.find((r) => r.key === reportKey);
          if (hit) {
            setMeta(hit);
            return;
          }
        }
        setError("Report not found in catalog.");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load catalog"));
  }, [reportKey, structuredDefinition, redirectsOutsideReports, knownMeta]);

  if (!reportKey) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center p-6">
        <p className="text-sm text-slate-500">Loading report…</p>
      </div>
    );
  }

  if (reportKey === "sales-rep-stock-movements") {
    return <SalesRepStockTransfersReportScreen />;
  }
  if (reportKey === "intermediary-sales") {
    return <IntermediarySalesReportScreen />;
  }
  if (reportKey === "intermediary-statement") {
    return <IntermediaryStatementScreen />;
  }

  if (redirectsOutsideReports) {
    return <AppRouteLoading pathname={externalRoute} />;
  }

  if (structuredDefinition) {
    return <StructuredReportScreen definition={structuredDefinition} />;
  }

  const resolvedMeta = knownMeta ?? meta;

  if (error && !resolvedMeta) {
    return <div className="p-6 text-sm text-red-600">{error}</div>;
  }

  if (!resolvedMeta) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center p-6">
        <p className="text-sm text-slate-500">Loading report…</p>
      </div>
    );
  }

  return (
    <GenericReportScreen
      reportKey={reportKey}
      label={resolvedMeta.label}
      apiPath={resolvedMeta.path}
      subtitle={
        hrReportSubtitle(reportKey) ??
        distributionReportSubtitle(reportKey) ??
        hospitalityReportSubtitle(reportKey) ??
        undefined
      }
    />
  );
}
