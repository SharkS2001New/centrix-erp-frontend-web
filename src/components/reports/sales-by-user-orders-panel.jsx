"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api";
import { formatReportCell, formatReportKes } from "@/lib/reports/format";

const ORDER_PAGE_SIZE = 100;

export function filterSalesByUserChannel(rows, channel) {
  const expected = String(channel ?? "").trim().toLowerCase();
  if (!expected) return rows;
  return rows.filter((order) => {
    const actual = String(order.channel ?? "").trim().toLowerCase();
    return !actual || actual === expected;
  });
}

export function SalesByUserOrdersPanel({ cashierId, channel, fromDate, toDate }) {
  const [orders, setOrders] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [expandedOrderId, setExpandedOrderId] = useState(null);
  const [detailsById, setDetailsById] = useState({});
  const [detailErrorsById, setDetailErrorsById] = useState({});
  const [detailsLoadingId, setDetailsLoadingId] = useState(null);
  const pageRef = useRef(1);

  const loadOrders = useCallback(async (reset = false, isCurrent = () => true) => {
    const firstPage = reset ? 1 : pageRef.current + 1;
    if (reset) {
      setLoading(true);
      setOrders([]);
      setPage(1);
      pageRef.current = 1;
    } else {
      setLoadingMore(true);
    }
    setError("");

    try {
      let nextPage = firstPage;
      let lastLoadedPage = firstPage;
      let more = false;
      const loaded = [];
      do {
        const response = await apiRequest("/reports/sales-by-user-orders", {
          searchParams: {
            from_date: fromDate,
            to_date: toDate,
            cashier_id: cashierId,
            page: nextPage,
            per_page: ORDER_PAGE_SIZE,
          },
          loading: false,
        });
        const pageRows = Array.isArray(response?.data) ? response.data : [];
        loaded.push(...filterSalesByUserChannel(pageRows, channel));
        lastLoadedPage = Number(response?.meta?.current_page ?? nextPage);
        more = lastLoadedPage < Number(response?.meta?.last_page ?? lastLoadedPage);
        nextPage = lastLoadedPage + 1;
      } while (loaded.length === 0 && more);

      if (!isCurrent()) return;
      setOrders((current) => (reset ? loaded : [...current, ...loaded]));
      setPage(lastLoadedPage);
      pageRef.current = lastLoadedPage;
      setHasMore(more);
    } catch (cause) {
      if (!isCurrent()) return;
      setError(cause instanceof Error ? cause.message : "Could not load user sales.");
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [cashierId, channel, fromDate, toDate]);

  useEffect(() => {
    let current = true;
    void loadOrders(true, () => current);
    return () => {
      current = false;
    };
  }, [loadOrders]);

  async function toggleOrderDetails(order) {
    const orderId = String(order.id ?? "");
    if (!orderId) return;
    if (expandedOrderId === orderId) {
      setExpandedOrderId(null);
      return;
    }

    setExpandedOrderId(orderId);
    if (detailsById[orderId] || detailErrorsById[orderId]) return;

    setDetailsLoadingId(orderId);
    try {
      const response = await apiRequest(`/reports/sales-by-user-orders/${orderId}`, {
        loading: false,
      });
      const detail =
        response?.data && typeof response.data === "object"
          ? response.data
          : response;
      setDetailsById((current) => ({ ...current, [orderId]: detail }));
    } catch (cause) {
      setDetailErrorsById((current) => ({
        ...current,
        [orderId]: cause instanceof Error ? cause.message : "Could not load order details.",
      }));
    } finally {
      setDetailsLoadingId(null);
    }
  }

  return (
    <div className="whitespace-normal rounded-lg border border-slate-200 bg-white p-3">
      <h4 className="font-medium text-slate-800">Sales orders</h4>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>
      ) : null}
      {loading ? (
        <p className="mt-2 text-sm text-slate-500">Loading orders…</p>
      ) : orders.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">No orders found for this user and channel.</p>
      ) : (
        <>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="px-2 py-2 font-medium">Order</th>
                  <th className="px-2 py-2 font-medium">Date</th>
                  <th className="px-2 py-2 font-medium">Customer</th>
                  <th className="px-2 py-2 text-right font-medium">Total</th>
                  <th className="px-2 py-2 text-right font-medium">Paid</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order, index) => {
                  const orderId = String(order.id ?? "");
                  const expanded = expandedOrderId === orderId;
                  const detail = detailsById[orderId];
                  const items = Array.isArray(detail?.items) ? detail.items : [];
                  return (
                    <Fragment key={`${orderId || "order"}-${index}`}>
                      <tr key={orderId} className="border-b border-slate-100">
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => void toggleOrderDetails(order)}
                            className="font-medium text-[#185FA5] hover:underline"
                          >
                            #{order.order_no ?? orderId}
                          </button>
                        </td>
                        <td className="px-2 py-2 text-slate-600">
                          {formatReportCell("date", order.created_at, order)}
                        </td>
                        <td className="px-2 py-2 text-slate-700">
                          {order.customer_name || "Walk-in"}
                        </td>
                        <td className="px-2 py-2 text-right">{formatReportKes(order.orderTotals)}</td>
                        <td className="px-2 py-2 text-right">{formatReportKes(order.amount_paid)}</td>
                        <td className="px-2 py-2">{order.status_name || order.status || "—"}</td>
                      </tr>
                      {expanded ? (
                        <tr key={`${orderId}-details`} className="border-b border-slate-100 bg-slate-50">
                          <td colSpan={6} className="px-3 py-2">
                            {detailsLoadingId === orderId ? (
                              <p className="text-slate-500">Loading order details…</p>
                            ) : detailErrorsById[orderId] ? (
                              <p role="alert" className="text-red-700">{detailErrorsById[orderId]}</p>
                            ) : items.length > 0 ? (
                              <ul className="space-y-1">
                                {items.map((item, index) => (
                                  <li key={`${item.product_code ?? "item"}-${index}`} className="flex justify-between gap-3">
                                    <span>
                                      {item.quantity ?? "—"}
                                      {item.uom ? ` ${item.uom}` : ""} ×{" "}
                                      {item.product_name || item.product_code || "Item"}
                                    </span>
                                    <span>{formatReportKes(item.amount ?? item.line_total)}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-slate-500">No line items.</p>
                            )}
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 text-xs text-slate-500">
            <span>Page {page}</span>
            {hasMore ? (
              <button
                type="button"
                onClick={() => void loadOrders(false)}
                disabled={loadingMore}
                className="font-medium text-[#185FA5] hover:underline disabled:opacity-50"
              >
                {loadingMore ? "Loading…" : "Load more"}
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
