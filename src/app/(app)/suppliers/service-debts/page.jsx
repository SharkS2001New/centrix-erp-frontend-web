"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api";

export default function ServiceSupplierDebtsPage() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest("/sales/service-supplier-debts")
      .then((payload) => {
        if (active) setReport(payload);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load unpaid supplier debt.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const suppliers = Array.isArray(report?.suppliers) ? report.suppliers : [];

  return (
    <div className="space-y-4 p-4">
      <h1 className="text-xl font-semibold">Unpaid supplier debt</h1>
      {loading ? <p>Loading…</p> : null}
      {error ? <p className="text-red-600">{error}</p> : null}
      {!loading && !error && suppliers.length === 0 ? <p>No unpaid supplier items.</p> : null}
      {suppliers.map((supplier) => (
        <section key={supplier.supplier_id} className="space-y-2">
          <h2 className="font-medium">{supplier.supplier_name}</h2>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left">
                  <th className="px-2 py-1">Date</th>
                  <th className="px-2 py-1">Service</th>
                  <th className="px-2 py-1">Customer</th>
                  <th className="px-2 py-1">Item</th>
                  <th className="px-2 py-1">Qty</th>
                  <th className="px-2 py-1">Taken by</th>
                  <th className="px-2 py-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(supplier.items || []).map((item) => (
                  <tr key={item.id} className="border-t">
                    <td className="px-2 py-1">{item.taken_on}</td>
                    <td className="px-2 py-1">{item.service_name}</td>
                    <td className="px-2 py-1">{item.customer_name}</td>
                    <td className="px-2 py-1">{item.item_name}</td>
                    <td className="px-2 py-1">{item.quantity}</td>
                    <td className="px-2 py-1">{item.taken_by}</td>
                    <td className="px-2 py-1 text-right">{Number(item.amount || 0).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-right text-sm">Supplier total: {Number(supplier.total || 0).toFixed(2)}</p>
        </section>
      ))}
      {suppliers.length > 0 ? (
        <p className="text-right font-semibold">
          Overall total: {Number(report?.overall_total || 0).toFixed(2)}
        </p>
      ) : null}
    </div>
  );
}
