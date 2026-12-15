"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { P } from "@/lib/permission-codes";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { CatalogPageShell, PrimaryLink } from "@/components/catalog/catalog-shared";
import { formatInventoryKes } from "@/components/inventory/inventory-shared";
import { formatInventoryQtyWithUom, formatReorderPointDisplay } from "@/lib/inventory-qty-display";
import {
  DashboardErrorBanner,
  DashboardKpiGrid,
  DashboardLoading,
  DashboardPanel,
  DashboardQuickLinks,
  DashboardRefreshButton,
  DashboardSection,
  DashboardSummaryTable,
} from "@/components/dashboard/dashboard-shared";
import { DonutChart, CHART_COLORS } from "@/components/reports/report-charts";
import { formatReportKes } from "@/lib/reports/format";
import {
  ITEMS_CURRENTLY_IN_STOCK_DESC,
  ITEMS_CURRENTLY_IN_STOCK_HREF,
  ITEMS_CURRENTLY_IN_STOCK_LABEL,
} from "@/lib/inventory-routes";
import { AiAnalyzeButton, AiInsightPanel } from "@/components/ai/ai-insight-panel";
import { reportProductLabel } from "@/lib/catalog-mode";
import { enrichReportProductRows } from "@/lib/reports/product-metadata";
import {
  availableStockLocations,
  isSerializedInventoryEnabled,
} from "@/lib/inventory-settings";

const INVENTORY_LINKS = [
  {
    href: ITEMS_CURRENTLY_IN_STOCK_HREF,
    title: ITEMS_CURRENTLY_IN_STOCK_LABEL,
    desc: ITEMS_CURRENTLY_IN_STOCK_DESC,
  },
  { href: "/inventory/receipts", title: "Stock receipts", desc: "Goods received into inventory" },
  { href: "/inventory/adjustments", title: "Stock adjustments", desc: "Increase or decrease shop/store stock" },
  { href: "/inventory/transactions", title: "Movements", desc: "Transfers, adjustments, issues" },
  { href: "/inventory/transfers/new", title: "Transfer stock", desc: "Move stock between locations" },
  {
    href: "/reports/sales-rep-stock-movements",
    title: "Sales rep stock transfers",
    desc: "Search IMEI-level rep allocation and transfer history",
  },
  {
    href: "/reports/intermediary-sales",
    title: "Intermediary sales & settlements",
    desc: "Review intermediary earnings, wholesaler profit, and amounts due",
  },
  { href: "/inventory/damages", title: "Damages", desc: "Write-offs and damaged stock" },
  { href: "/inventory/stock-take", title: "Stock take", desc: "Physical count and reconciliation" },
  { href: "/reports/low-stock", title: "Low stock report", desc: "Items at or below reorder" },
];

function availableTotal(row, locations) {
  return locations.reduce((total, location) => {
    const key = location === "shop" ? "shop" : "store";
    return total + Number(row[`available_${key}_quantity`] ?? row[`${key}_quantity`] ?? 0);
  }, 0);
}

export function InventoryDashboardContent() {
  const { user, capabilities, isOrgWide, hasPermission } = useAuth();
  const canViewStockValuation = hasPermission(P.reports.stock_valuation.view);
  const availableLocations = useMemo(() => availableStockLocations(capabilities), [capabilities]);
  const serializedInventoryEnabled = isSerializedInventoryEnabled(capabilities);
  const singleLocation = availableLocations.length === 1 ? availableLocations[0] : null;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [stockPulseOpen, setStockPulseOpen] = useState(false);
  const [topStockRows, setTopStockRows] = useState([]);
  const [lowStockRows, setLowStockRows] = useState([]);
  const [inventoryValue, setInventoryValue] = useState({
    shop: null,
    store: null,
    total: null,
    skus: 0,
    low: 0,
    out: 0,
    totalQty: 0,
  });

  const loadDashboard = useCallback(async ({ soft = false } = {}) => {
    if (soft) setRefreshing(true);
    else setLoading(true);
    setError(null);
    const valuationParams = {};
    if (user?.branch_id && !isOrgWide()) {
      valuationParams.branch_id = user.branch_id;
    }

    try {
      const [valuationRes, stockRes, lowRes] = await Promise.all([
        apiRequest("/reports/inventory-valuation-summary", { searchParams: valuationParams }),
        apiRequest("/reports/stock-on-hand", {
          searchParams: {
            per_page: 10,
            in_stock_only: 1,
            sort: "available_desc",
            ...valuationParams,
          },
        }),
        apiRequest("/reports/low-stock", { searchParams: { per_page: 10, ...valuationParams } }),
      ]);
      const stockRows = stockRes.data ?? [];
      const lowRows = lowRes.data ?? [];
      const enrichedStockRows = await enrichReportProductRows(
        [...stockRows, ...lowRows],
        user?.organization_id,
      );
      setTopStockRows(enrichedStockRows.slice(0, stockRows.length));
      setLowStockRows(enrichedStockRows.slice(stockRows.length));
      const shopValue = valuationRes?.shop_cost_value ?? valuationRes?.shop_value ?? null;
      const storeValue = valuationRes?.store_cost_value ?? valuationRes?.store_value ?? null;
      setInventoryValue({
        shop: shopValue,
        store: storeValue,
        total:
          singleLocation === "shop"
            ? shopValue
            : singleLocation === "store"
              ? storeValue
              : valuationRes?.cost_value ?? valuationRes?.value ?? null,
        skus: Number(valuationRes?.skus_in_stock ?? 0),
        low: Number(valuationRes?.skus_low ?? 0),
        out: Number(valuationRes?.skus_out ?? 0),
        totalQty: Number(valuationRes?.total_available_units ?? 0),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load inventory dashboard");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.branch_id, user?.organization_id, isOrgWide, singleLocation]);

  useTabAwareDataLoad(loadDashboard);

  const inStockItems = useMemo(
    () =>
      topStockRows.map((r) => ({
        ...r,
        available_total_units: availableTotal(r, availableLocations),
      })),
    [availableLocations, topStockRows],
  );

  const topByQty = useMemo(
    () =>
      [...topStockRows]
        .slice(0, 6)
        .map((r, i) => ({
          label: reportProductLabel(r).slice(0, 18),
        value: availableTotal(r, availableLocations),
          color: CHART_COLORS[i % CHART_COLORS.length],
        })),
    [availableLocations, topStockRows],
  );

  const kpiItems = [
    {
      id: "shop_value",
      label: "Shop value",
      value: inventoryValue.shop != null ? formatReportKes(inventoryValue.shop) : "—",
      hint: "Converted qty × cost in shop",
    },
    {
      id: "store_value",
      label: "Store value",
      value: inventoryValue.store != null ? formatReportKes(inventoryValue.store) : "—",
      hint: "Converted qty × cost in store",
    },
    {
      id: "total_value",
      label: "Total stock value",
      value: inventoryValue.total != null ? formatReportKes(inventoryValue.total) : "—",
      hint: singleLocation ? `${singleLocation === "shop" ? "Shop" : "Store"} at cost (on hand)` : "Shop + store at cost (on hand)",
    },
    {
      id: "skus",
      label: "SKUs in stock",
      value: inventoryValue.skus.toLocaleString(),
      hint: "With on-hand quantity",
    },
    {
      id: "low",
      label: "Low stock",
      value: inventoryValue.low.toLocaleString(),
      hint: "At or below reorder point",
    },
    {
      id: "out",
      label: "Out of stock",
      value: inventoryValue.out.toLocaleString(),
      hint: "Zero on hand",
    },
  ].filter((item) => {
    if (
      ["shop_value", "store_value", "total_value"].includes(item.id) &&
      !canViewStockValuation
    ) {
      return false;
    }
    if (item.id === "shop_value") return availableLocations.includes("shop");
    if (item.id === "store_value") return availableLocations.includes("store");
    return true;
  });
  const inventoryLinks = INVENTORY_LINKS
    .filter((link) => !(serializedInventoryEnabled && link.href === "/inventory/stock-take"))
    .filter((link) =>
      link.href !== "/reports/sales-rep-stock-movements" ||
      Boolean(capabilities?.module_settings?.sales?.sales_rep_stock_enabled),
    )
    .filter((link) =>
      link.href !== "/reports/intermediary-sales" ||
      Boolean(capabilities?.module_settings?.sales?.sales_rep_stock_enabled),
    )
    .map((link) =>
    singleLocation && link.href === "/inventory/adjustments"
      ? { ...link, desc: `Increase or decrease ${singleLocation} stock` }
      : singleLocation && link.href === "/inventory/transfers/new"
        ? { ...link, desc: `Issue ${singleLocation} stock for internal use and similar purposes` }
        : link,
    );

  return (
    <>
    <CatalogPageShell
      title="Inventory dashboard"
      subtitle={singleLocation ? `Stock health and ${singleLocation} activity` : "Stock health, valuation, and warehouse activity"}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <DashboardRefreshButton onClick={() => void loadDashboard({ soft: true })} loading={loading || refreshing} />
          <AiAnalyzeButton label="Stock Pulse" onClick={() => setStockPulseOpen(true)} />
          <PrimaryLink href="/inventory/receipts/receive" permission={P.inventory.receipts.create}>
            Receive stock
          </PrimaryLink>
        </div>
      }
    >
      <DashboardErrorBanner message={error} />

      {loading ? (
        <DashboardLoading />
      ) : (
        <div className="space-y-8">
          <DashboardKpiGrid items={kpiItems} />

          <div className="grid gap-4 xl:grid-cols-3">
            <DashboardPanel title="Top products by quantity" subtitle="Highest available units" className="xl:col-span-2">
              <DonutChart segments={topByQty} loading={false} emptyMessage="No stock data." />
            </DashboardPanel>
            <DashboardPanel title="Stock summary" subtitle="Quick totals">
              <dl className="space-y-3 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Total units available</dt>
                  <dd className="font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {inventoryValue.totalQty.toLocaleString("en-KE", { maximumFractionDigits: 0 })}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Low stock alerts</dt>
                  <dd className="font-medium text-amber-700">{inventoryValue.low}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Out of stock</dt>
                  <dd className="font-medium text-red-700">{inventoryValue.out}</dd>
                </div>
                {canViewStockValuation ? (
                  <>
                    {availableLocations.includes("shop") ? (
                      <div className="flex justify-between gap-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <dt className="text-slate-500">Shop value (converted qty × cost)</dt>
                        <dd className="font-medium tabular-nums text-slate-900 dark:text-slate-100">
                          {inventoryValue.shop != null ? formatInventoryKes(inventoryValue.shop) : "—"}
                        </dd>
                      </div>
                    ) : null}
                    {availableLocations.includes("store") ? (
                      <div className="flex justify-between gap-4">
                        <dt className="text-slate-500">Store value (converted qty × cost)</dt>
                        <dd className="font-medium tabular-nums text-slate-900 dark:text-slate-100">
                          {inventoryValue.store != null ? formatInventoryKes(inventoryValue.store) : "—"}
                        </dd>
                      </div>
                    ) : null}
                    <div className="flex justify-between gap-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <dt className="text-slate-500">Total stock value</dt>
                      <dd className="font-semibold text-slate-900 dark:text-slate-100">
                        {inventoryValue.total != null ? formatInventoryKes(inventoryValue.total) : "—"}
                      </dd>
                    </div>
                  </>
                ) : null}
              </dl>
            </DashboardPanel>
          </div>

          <DashboardSection
            title={ITEMS_CURRENTLY_IN_STOCK_LABEL}
            subtitle="Highest available quantity right now"
            action={
              <Link href={ITEMS_CURRENTLY_IN_STOCK_HREF} className="text-sm text-[#185FA5] hover:underline">
                View all
              </Link>
            }
          >
            <DashboardSummaryTable
              columns={[
                { key: "product_name", label: "Product" },
                { key: "available_total_units", label: "Available", align: "right" },
              ]}
              rows={inStockItems}
              emptyMessage="No items currently in stock."
              formatValue={(key, value, row) =>
                key === "available_total_units"
                  ? formatInventoryQtyWithUom(value, row)
                  : key === "product_name"
                    ? reportProductLabel(row)
                    : value
              }
              viewAllHref={ITEMS_CURRENTLY_IN_STOCK_HREF}
              viewAllLabel={`Open ${ITEMS_CURRENTLY_IN_STOCK_LABEL.toLowerCase()} →`}
            />
          </DashboardSection>

          <DashboardSection
            title="Low stock items"
            subtitle="Products at or below reorder point"
            action={
              <Link href="/reports/low-stock" className="text-sm text-[#185FA5] hover:underline">
                Full report
              </Link>
            }
          >
            <DashboardSummaryTable
              columns={[
                { key: "product_name", label: "Product" },
                { key: "available_total_units", label: "Available", align: "right" },
                { key: "reorder_point", label: "Reorder", align: "right" },
              ]}
              rows={lowStockRows.map((r) => ({
                ...r,
                available_total_units: availableTotal(r, availableLocations),
              }))}
              formatValue={(key, value, row) =>
                key === "available_total_units"
                  ? formatInventoryQtyWithUom(value, row)
                  : key === "reorder_point"
                    ? formatReorderPointDisplay(row)
                    : key === "product_name"
                      ? reportProductLabel(row)
                      : value
              }
              viewAllHref="/reports/low-stock"
            />
          </DashboardSection>

          <DashboardSection title="Inventory tools">
            <DashboardQuickLinks links={inventoryLinks} />
          </DashboardSection>
        </div>
      )}
    </CatalogPageShell>
    <AiInsightPanel
      open={stockPulseOpen}
      onClose={() => setStockPulseOpen(false)}
      title="Stock Pulse"
      mode="stock_pulse"
    />
    </>
  );
}
