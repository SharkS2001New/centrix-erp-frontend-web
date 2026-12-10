"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { apiRequest } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { P } from "@/lib/permission-codes";
import { formatReportKes } from "@/lib/reports/format";

function localDateInputValue(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function rowsFrom(payload) {
  if (Array.isArray(payload?.data)) return payload.data;
  return Array.isArray(payload) ? payload : [];
}

export function IntermediarySalesReportScreen() {
  const { user, capabilities, hasPermission, isOrgAdmin, isOrgWide } = useAuth();
  const canManage = Boolean(isOrgAdmin?.() || hasPermission?.(P.inventory.manage));
  const orgWide = Boolean(isOrgWide?.());
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState("");
  const [fromDate, setFromDate] = useState(() => localDateInputValue());
  const [toDate, setToDate] = useState(() => localDateInputValue());
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingUserId, setEditingUserId] = useState(null);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const featureEnabled = Boolean(
    capabilities?.module_settings?.sales?.sales_rep_stock_enabled,
  );

  useEffect(() => {
    if (!featureEnabled) {
      setBranches([]);
      setBranchId("");
      return;
    }
    if (!canManage || !orgWide) {
      if (user?.branch_id) setBranchId(String(user.branch_id));
      return;
    }

    let active = true;
    apiRequest("/branches", { searchParams: { per_page: 200 } })
      .then((payload) => {
        if (!active) return;
        const options = rowsFrom(payload);
        setBranches(options);
        setBranchId((current) => {
          if (current && options.some((branch) => String(branch.id) === current)) {
            return current;
          }
          return options[0]?.id != null ? String(options[0].id) : "";
        });
      })
      .catch((loadError) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Could not load branches.");
      });

    return () => {
      active = false;
    };
  }, [canManage, featureEnabled, orgWide, user?.branch_id]);

  const load = useCallback(async () => {
    if (!featureEnabled) {
      setLoading(false);
      setRows([]);
      setTotals({});
      setError("");
      return;
    }
    if (canManage && !branchId) {
      setLoading(false);
      setRows([]);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const payload = await apiRequest("/sales/rep-stock-allocations/settlement-summary", {
        searchParams: {
          from_date: fromDate,
          to_date: toDate,
          ...(branchId ? { branch_id: branchId } : {}),
        },
      });
      setRows(rowsFrom(payload));
      setTotals(payload?.totals ?? {});
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load intermediary sales.");
    } finally {
      setLoading(false);
    }
  }, [branchId, canManage, featureEnabled, fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const kpis = useMemo(
    () => [
      ["Retail sales", totals.retail_sales_total],
      ["Intermediary earnings", totals.intermediary_earnings],
      ["Wholesaler gross profit", totals.wholesaler_gross_profit],
      ["Amount due", totals.amount_due],
    ],
    [totals],
  );

  async function submitRemittance(event, row) {
    event.preventDefault();
    if (!branchId) {
      setError("Select a branch before recording a remittance.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      await apiRequest("/sales/rep-stock-allocations/remittances", {
        method: "POST",
        body: {
          branch_id: Number(branchId),
          user_id: row.user_id,
          amount: Number(amount),
          reference: reference.trim() || null,
          note: note.trim() || null,
        },
      });
      setEditingUserId(null);
      setAmount("");
      setReference("");
      setNote("");
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not record remittance.");
    } finally {
      setSaving(false);
    }
  }

  if (!featureEnabled) {
    return (
      <div className="space-y-5 p-4 md:p-6">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Intermediary sales & settlements
        </h1>
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          Intermediary stock distribution is not enabled for this organization.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Intermediary sales & settlements
        </h1>
        <p className="mt-1 text-sm text-slate-500">
        Intermediary earnings are retail sales less transfer value. Amount due is transfer value less recorded remittances.
        </p>
      </header>

      {error ? (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        {canManage && orgWide ? (
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Branch</span>
            <select
              value={branchId}
              onChange={(event) => setBranchId(event.target.value)}
              className="min-w-52 rounded-md border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-800"
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.branch_name ?? branch.name ?? `Branch ${branch.id}`}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="grid gap-1 text-sm">
          <span className="font-medium">From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-800"
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">To</span>
          <input
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-800"
          />
        </label>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || !featureEnabled}
          className="rounded-md bg-[#185FA5] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {loading ? "Loading…" : "Refresh"}
        </button>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatReportKes(value ?? 0)}
            </p>
          </div>
        ))}
      </section>

      <p className="text-xs text-slate-500">
        Sales without a checkout-time price snapshot use current product prices as estimates. New sales save the transfer price and cost at checkout.
      </p>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800">
            <tr>
              <th className="px-4 py-3">Intermediary</th>
              <th className="px-4 py-3 text-right">Retail sales</th>
              <th className="px-4 py-3 text-right">Earnings</th>
              <th className="px-4 py-3 text-right">Wholesaler gross profit</th>
              <th className="px-4 py-3 text-right">Remitted this period</th>
              <th className="px-4 py-3 text-right">Amount due</th>
              <th className="px-4 py-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.user_id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900 dark:text-slate-100">{row.full_name || row.username}</div>
                  <div className="text-xs text-slate-500">{row.username}</div>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{formatReportKes(row.retail_sales_total)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatReportKes(row.intermediary_earnings)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatReportKes(row.wholesaler_gross_profit)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatReportKes(row.period_remittances)}</td>
                <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatReportKes(row.amount_due)}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/reports/intermediary-statement?${new URLSearchParams({
                        user_id: String(row.user_id),
                        ...(branchId ? { branch_id: branchId } : {}),
                        from_date: fromDate,
                        to_date: toDate,
                      }).toString()}`}
                      className="rounded-md border border-[#185FA5] px-3 py-1.5 text-xs font-medium text-[#185FA5] hover:bg-blue-50"
                    >
                      View statement
                    </Link>
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUserId(editingUserId === row.user_id ? null : row.user_id);
                          setAmount("");
                          setReference("");
                          setNote("");
                        }}
                        className="rounded-md border border-[#185FA5] px-3 py-1.5 text-xs font-medium text-[#185FA5] hover:bg-blue-50"
                      >
                        Record remittance
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No intermediary sales found for this period.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {canManage && editingUserId ? (
        <form
          onSubmit={(event) => {
            const row = rows.find((item) => item.user_id === editingUserId);
            if (row) void submitRemittance(event, row);
          }}
          className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-900"
        >
          <h2 className="sm:col-span-2 text-base font-semibold">Record remittance</h2>
          <label className="grid gap-1 text-sm">
            <span>Amount</span>
            <input
              type="number"
              min="0.01"
              step="0.01"
              max={rows.find((item) => item.user_id === editingUserId)?.amount_due ?? 0}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
              className="rounded-md border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-800"
            />
          </label>
          <label className="grid gap-1 text-sm">
            <span>Receipt / payment reference (optional)</span>
            <input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={100}
              className="rounded-md border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-800"
            />
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            <span>Note (optional)</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={2000}
              rows={2}
              className="rounded-md border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-800"
            />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={saving} className="rounded-md bg-[#185FA5] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
              {saving ? "Saving…" : "Save payment"}
            </button>
            <button type="button" onClick={() => setEditingUserId(null)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
