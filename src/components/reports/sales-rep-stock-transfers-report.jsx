"use client";

import { useState } from "react";
import { useAuth } from "@/contexts/auth-context";
import { GenericReportScreen } from "@/components/reports/generic-report-screen";

export function SalesRepStockTransfersReportScreen() {
  const { capabilities } = useAuth();
  const featureEnabled = Boolean(
    capabilities?.module_settings?.sales?.sales_rep_stock_enabled,
  );
  const [historyType, setHistoryType] = useState("imei");
  const isImeiHistory = historyType === "imei";
  const isQuantityHistory = historyType === "quantity";

  if (!featureEnabled) {
    return (
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        Intermediary stock distribution is not enabled for this organization.
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex gap-2 border-b" role="tablist" aria-label="Sales rep stock history">
        <button
          type="button"
          role="tab"
          aria-selected={isImeiHistory}
          onClick={() => setHistoryType("imei")}
          className={`border-b-2 px-3 py-2 text-sm font-medium ${
            isImeiHistory ? "border-[#185FA5] text-[#185FA5]" : "border-transparent text-slate-500"
          }`}
        >
          IMEI transfer history
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isQuantityHistory}
          onClick={() => setHistoryType("quantity")}
          className={`border-b-2 px-3 py-2 text-sm font-medium ${
            isQuantityHistory ? "border-[#185FA5] text-[#185FA5]" : "border-transparent text-slate-500"
          }`}
        >
          Quantity stock movements
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={historyType === "balances"}
          onClick={() => setHistoryType("balances")}
          className={`border-b-2 px-3 py-2 text-sm font-medium ${
            historyType === "balances"
              ? "border-[#185FA5] text-[#185FA5]"
              : "border-transparent text-slate-500"
          }`}
        >
          Current balances
        </button>
      </div>
      {isImeiHistory ? (
        <GenericReportScreen
          reportKey="sales-rep-stock-movements"
          label="Sales rep stock transfers"
          apiPath="/sales/rep-stock-allocations/serialized-movements"
          subtitle="IMEI-level allocations, rep-to-rep transfers, and releases. Search by IMEI, product, or sales rep."
        />
      ) : isQuantityHistory ? (
        <GenericReportScreen
          reportKey="sales-rep-stock-movements"
          label="Sales rep stock movements"
          apiPath="/sales/rep-stock-allocations/movements"
          subtitle="Quantity-based sales rep allocation and stock movement history."
        />
      ) : (
        <GenericReportScreen
          reportKey="sales-rep-stock-balances"
          label="Current sales rep stock balances"
          apiPath="/sales/rep-stock-allocations/balances"
          subtitle="Remaining stock currently held by each sales rep. Search by rep, product, or an allocated IMEI."
        />
      )}
    </div>
  );
}
