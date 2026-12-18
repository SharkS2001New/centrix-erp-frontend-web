"use client";

import { notifyError } from "@/lib/notify";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import Link from "next/link";
import { apiRequest } from "@/lib/api";
import {
  CatalogPageShell,
  PrimaryLink,
} from "@/components/catalog/catalog-shared";
import {
  DashboardQuickLinks,
  DashboardRefreshButton,
  DashboardSection,
  DashboardSummaryTable,
} from "@/components/dashboard/dashboard-shared";
import { ReportsDashboardSection } from "@/components/dashboard/reports-dashboard-section";
import { OrderSummaryStats, normalizeOrdersListSummary, summarizeOrders } from "@/components/sales/sales-orders-shared";
import { SaleCreatedByCell } from "@/components/sales/sales-orders-columns";
import {
  formatReceiptNumber,
  formatSaleKes,
  saleCustomerDisplayLabel,
  salePlacedAt,
} from "@/lib/sales";
import { SaleStatusBadge } from "@/components/sales/sales-shared";
import { todayCalendarDate } from "@/lib/datetime";
import { useAuth } from "@/contexts/auth-context";

const SALES_LINKS = [
  { href: "/sales/pos", title: "Create order", desc: "Search products, build a cart, and checkout" },
  { href: "/sales/orders", title: "Orders", desc: "Search and manage sales orders" },
  { href: "/sales/intermediaries", title: "Intermediaries", desc: "Manage intermediary stock and sales" },
  { href: "/reports/intermediary-sales", title: "Intermediary settlements", desc: "Review intermediary sales, earnings, and amounts due" },
  { href: "/sales/reservations", title: "Reservations", desc: "Stock held for pending orders" },
  { href: "/sales/returns", title: "Returns", desc: "Manage customer sale returns" },
];

export function SalesScreen() {
  const { capabilities } = useAuth();
  const [sales, setSales] = useState([]);
  const [orderSummary, setOrderSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const loadData = useCallback(async ({ soft = false } = {}) => {
    const today = todayCalendarDate();
    if (soft) setRefreshing(true);
    else setLoading(true);
    try {
      // Only today's placed orders — avoid pulling 200 historical rows just to filter client-side.
      const res = await apiRequest("/sales", {
        searchParams: {
          per_page: 100,
          with_items: 0,
          exclude_status: "held",
          from_date: today,
          to_date: today,
          date_field: "placed",
        },
      });
      setSales(res.data ?? []);
      setOrderSummary(normalizeOrdersListSummary(res?.summary));
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Failed to load sales");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useTabAwareDataLoad(loadData);

  const orderSummaryDisplay = orderSummary ?? summarizeOrders(sales);

  const recentOrders = useMemo(
    () =>
      [...sales]
        .sort((a, b) => new Date(salePlacedAt(b)) - new Date(salePlacedAt(a)))
        .slice(0, 8)
        .map((sale) => ({
          id: sale.id,
          sale,
          receipt: formatReceiptNumber(sale),
          customer: saleCustomerDisplayLabel(
            sale,
            Boolean(capabilities?.module_settings?.sales?.enable_checkout_customer_phone),
          ),
          total: sale.order_total,
          status: sale.status,
        })),
    [sales, capabilities?.module_settings?.sales?.enable_checkout_customer_phone],
  );

  return (
    <CatalogPageShell
      title="Sales dashboard"
      subtitle="Today's performance and period trends"
      action={
        <div className="flex flex-wrap gap-2">
          <DashboardRefreshButton
            onClick={() => void loadData({ soft: true })}
            loading={loading || refreshing}
          />
          <PrimaryLink href="/sales/pos" showIcon={false}>
            Create order
          </PrimaryLink>
          <Link
            href="/sales/orders"
            className="theme-secondary-btn inline-flex items-center rounded-lg px-4 py-2 text-sm font-medium"
          >
            View all orders
          </Link>
        </div>
      }
    >
      <div className="space-y-8">
        <DashboardSection title="Sales tools">
          <DashboardQuickLinks
            links={SALES_LINKS.filter(
              (link) =>
                !["/sales/intermediaries", "/reports/intermediary-sales"].includes(link.href) ||
                Boolean(capabilities?.module_settings?.sales?.sales_rep_stock_enabled),
            )}
          />
        </DashboardSection>

        {loading ? (
          <p className="theme-subtext text-sm">Loading today’s orders…</p>
        ) : (
          <>
            <DashboardSection title="Today's orders" subtitle="Excluding held orders">
              <OrderSummaryStats summary={orderSummaryDisplay} hint="Today" />
            </DashboardSection>

            <DashboardSection
              title="Recent orders today"
              action={
                <Link href="/sales/orders" className="theme-link text-sm">
                  View all
                </Link>
              }
            >
              <DashboardSummaryTable
                columns={[
                  { key: "receipt", label: "Receipt", mono: true },
                  { key: "customer", label: "Customer" },
                  { key: "total", label: "Total", align: "right" },
                  {
                    key: "status",
                    label: "Status",
                    render: (row) => <SaleStatusBadge status={row.status} />,
                  },
                  {
                    key: "placedBy",
                    label: "Placed by",
                    render: (row) => <SaleCreatedByCell sale={row.sale} />,
                  },
                ]}
                rows={recentOrders}
                formatValue={(key, value) => (key === "total" ? formatSaleKes(value) : value)}
                viewAllHref="/sales/orders"
              />
            </DashboardSection>
          </>
        )}

        {/* Load analytics in parallel — do not wait on today's /sales list. */}
        <ReportsDashboardSection compact showFilters workspaceScope="sales" />
      </div>
    </CatalogPageShell>
  );
}
