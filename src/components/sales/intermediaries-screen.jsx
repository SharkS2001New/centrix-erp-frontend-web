"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { apiRequest } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { ProductSearchSelect } from "@/components/catalog/product-search-select";
import { SalesRepStockAllocationDialog } from "@/components/inventory/sales-rep-stock-allocation-dialog";
import { FilterToolbar, inputClassName } from "@/components/catalog/catalog-shared";
import { fetchBranchesCached } from "@/lib/reference-data-cache";
import { formatReportKes } from "@/lib/reports/format";
import { availableSalesStockLocations } from "@/lib/inventory-settings";

function localDateInputValue(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function rowsFrom(payload) {
  if (Array.isArray(payload?.data)) return payload.data;
  return Array.isArray(payload) ? payload : [];
}

async function fetchAllPages(path, searchParams) {
  const rows = [];
  let page = 1;
  let lastPage = 1;
  while (page <= lastPage) {
    const payload = await apiRequest(path, {
      searchParams: { ...searchParams, page, per_page: 200 },
      loading: false,
    });
    rows.push(...rowsFrom(payload));
    lastPage = Math.max(1, Number(payload?.last_page ?? 1));
    page += 1;
  }
  return rows;
}

function displayName(row) {
  return row?.full_name?.trim() || row?.username || `Intermediary #${row?.id ?? row?.user_id ?? ""}`;
}

const MOVEMENT_LABELS = {
  allocation: "Stock issued",
  release: "Stock returned",
  sale_debit: "Sale",
  sale_reversal: "Sale reversal",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
};

export function IntermediariesScreen() {
  const { user, capabilities, hasPermission, isOrgAdmin, isOrgWide } = useAuth();
  const organizationId = user?.organization_id ?? capabilities?.organization_id;
  const orgWide = Boolean(isOrgWide?.());
  const isAdmin = Boolean(isOrgAdmin?.());
  const intermediaryManager = Boolean(
    hasPermission?.("intermediary_stock.intermediaries_card.view") &&
      hasPermission?.("intermediary_stock.intermediaries_card.create") &&
      hasPermission?.("intermediary_stock.intermediaries_card.edit"),
  );
  const canManage = Boolean(isAdmin || hasPermission?.("inventory.manage") || intermediaryManager);
  const canView = canManage;
  const canManageStocks = canManage;
  const canRecordRemittance = Boolean(
    isAdmin ||
      hasPermission?.("inventory.manage") ||
      hasPermission?.("intermediary_stock.intermediaries_card.edit"),
  );
  const featureEnabled = Boolean(
    capabilities?.module_settings?.sales?.sales_rep_stock_enabled,
  );
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState("");
  const [fromDate, setFromDate] = useState(() => localDateInputValue());
  const [toDate, setToDate] = useState(() => localDateInputValue());
  const [search, setSearch] = useState("");
  const [people, setPeople] = useState([]);
  const [totals, setTotals] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [balances, setBalances] = useState([]);
  const [statement, setStatement] = useState(null);
  const [movements, setMovements] = useState([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [allocationProduct, setAllocationProduct] = useState(null);
  const [remittanceTarget, setRemittanceTarget] = useState(null);
  const [remittanceAmount, setRemittanceAmount] = useState("");
  const [remittanceReference, setRemittanceReference] = useState("");
  const [remittanceNote, setRemittanceNote] = useState("");
  const [remittanceError, setRemittanceError] = useState("");
  const [savingRemittance, setSavingRemittance] = useState(false);

  useEffect(() => {
    if (!featureEnabled || !canView || !orgWide) return;
    let active = true;
    fetchBranchesCached(organizationId)
      .then((rows) => {
        if (!active) return;
        const available = rows ?? [];
        setBranches(available);
        setBranchId((current) => {
          if (current && available.some((branch) => String(branch.id) === current)) {
            return current;
          }
          return available[0]?.id != null ? String(available[0].id) : "";
        });
      })
      .catch((loadError) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Could not load branches.");
      });
    return () => {
      active = false;
    };
  }, [canView, featureEnabled, orgWide, organizationId]);

  useEffect(() => {
    if (!orgWide && user?.branch_id) setBranchId(String(user.branch_id));
  }, [orgWide, user?.branch_id]);

  const load = useCallback(async () => {
    if (!featureEnabled || !canView) {
      setLoading(false);
      setPeople([]);
      setTotals({});
      return;
    }
    if (orgWide && !branchId) {
      setLoading(false);
      setPeople([]);
      setTotals({});
      return;
    }
    if (!fromDate || !toDate || fromDate > toDate) {
      setError("Choose a valid date range.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const filters = {
        from_date: fromDate,
        to_date: toDate,
        ...(branchId ? { branch_id: branchId } : {}),
      };
      const [intermediaryRows, settlementPayload] = await Promise.all([
        fetchAllPages("/sales/rep-stock-allocations/intermediaries", {
          ...(branchId ? { branch_id: branchId } : {}),
        }),
        apiRequest("/sales/rep-stock-allocations/settlement-summary", {
          searchParams: filters,
          loading: false,
        }),
      ]);
      const settlements = new Map(
        rowsFrom(settlementPayload).map((row) => [String(row.user_id), row]),
      );
      const merged = intermediaryRows.map((person) => ({
        ...person,
        ...(settlements.get(String(person.id)) ?? {}),
        id: person.id,
        full_name: person.full_name ?? settlements.get(String(person.id))?.full_name,
        username: person.username ?? settlements.get(String(person.id))?.username,
      }));
      setPeople(merged);
      setTotals(settlementPayload?.totals ?? {});
      if (selectedId && !merged.some((row) => String(row.id) === selectedId)) {
        setSelectedId("");
        setBalances([]);
        setStatement(null);
        setMovements([]);
      }
    } catch (loadError) {
      setPeople([]);
      setTotals({});
      setError(loadError instanceof Error ? loadError.message : "Could not load intermediaries.");
    } finally {
      setLoading(false);
    }
  }, [branchId, canView, featureEnabled, fromDate, orgWide, selectedId, toDate]);

  useTabAwareDataLoad(load);

  const selectedPerson = people.find((row) => String(row.id) === selectedId) ?? null;

  const loadDetails = useCallback(async (personId) => {
    if (!personId) return;
    setDetailsLoading(true);
    setDetailsError("");
    try {
      const params = {
        user_id: personId,
        from_date: fromDate,
        to_date: toDate,
        ...(branchId ? { branch_id: branchId } : {}),
      };
      const [balanceRows, statementPayload, movementRows] = await Promise.all([
        fetchAllPages("/sales/rep-stock-allocations/balances", {
          user_id: personId,
          ...(branchId ? { branch_id: branchId } : {}),
        }),
        apiRequest("/sales/rep-stock-allocations/statement", {
          searchParams: { ...params, include_items: 1 },
          loading: false,
        }),
        fetchAllPages("/sales/rep-stock-allocations/movements", {
          user_id: personId,
          from_date: fromDate,
          to_date: toDate,
          ...(branchId ? { branch_id: branchId } : {}),
        }),
      ]);
      setBalances(balanceRows);
      setStatement(statementPayload);
      setMovements(movementRows);
    } catch (loadError) {
      setBalances([]);
      setStatement(null);
      setMovements([]);
      setDetailsError(loadError instanceof Error ? loadError.message : "Could not load intermediary details.");
    } finally {
      setDetailsLoading(false);
    }
  }, [branchId, fromDate, toDate]);

  useEffect(() => {
    if (selectedId) void loadDetails(selectedId);
  }, [loadDetails, selectedId]);

  const visiblePeople = useMemo(() => {
    const query = search.trim().toLowerCase();
    return people.filter((person) =>
      !query ||
      `${displayName(person)} ${person.username ?? ""}`.toLowerCase().includes(query),
    );
  }, [people, search]);

  const productSales = useMemo(() => {
    const sales = (statement?.lines ?? []).filter((line) => line.activity_type === "sale");
    return sales.flatMap((sale) =>
      (sale.items ?? []).map((item, index) => ({
        ...item,
        key: `${sale.id}-${item.product_code ?? index}`,
        date: sale.date,
        reference: sale.reference,
      })),
    );
  }, [statement?.lines]);

  async function submitRemittance(event) {
    event.preventDefault();
    const person = remittanceTarget;
    const amount = Number(remittanceAmount);
    if (!person || !branchId) {
      setRemittanceError("Select a branch before recording a remittance.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setRemittanceError("Enter a valid remittance amount greater than zero.");
      return;
    }
    setSavingRemittance(true);
    setRemittanceError("");
    try {
      await apiRequest("/sales/rep-stock-allocations/remittances", {
        method: "POST",
        body: {
          branch_id: Number(branchId),
          user_id: Number(person.user_id ?? person.id),
          amount,
          reference: remittanceReference.trim() || null,
          note: remittanceNote.trim() || null,
        },
      });
      setRemittanceTarget(null);
      setRemittanceAmount("");
      setRemittanceReference("");
      setRemittanceNote("");
      await Promise.all([load(), loadDetails(String(person.id))]);
    } catch (saveError) {
      setRemittanceError(
        saveError instanceof Error ? saveError.message : "Could not record remittance.",
      );
    } finally {
      setSavingRemittance(false);
    }
  }

  if (!featureEnabled) {
    return (
      <div className="space-y-5 p-4 md:p-6">
        <h1 className="theme-heading text-2xl font-semibold">Intermediaries</h1>
        <div className="theme-alert-warning rounded-lg px-4 py-3 text-sm">
          Intermediary stock distribution is not enabled for this organization.
        </div>
      </div>
    );
  }

  if (!canView) {
    return (
      <div className="space-y-5 p-4 md:p-6">
        <h1 className="theme-heading text-2xl font-semibold">Intermediaries</h1>
        <div role="alert" className="theme-alert-error rounded-lg px-4 py-3 text-sm">
          You do not have permission to view intermediaries.
        </div>
      </div>
    );
  }

  return (
    <div className="theme-workspace min-h-full space-y-5 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="theme-heading text-2xl font-semibold">Intermediaries</h1>
          <p className="theme-subtext mt-1 text-sm">
            Review sales, balances, stock held, and intermediary activity for the selected period.
          </p>
        </div>
        <Link href="/reports/intermediary-sales" className="theme-secondary-btn rounded-lg px-4 py-2 text-sm font-medium">
          Sales &amp; settlements report
        </Link>
      </header>

      {error ? (
        <div role="alert" className="theme-alert-error rounded-lg px-4 py-3 text-sm">{error}</div>
      ) : null}

      <FilterToolbar className="flex-wrap">
        {canManage && orgWide ? (
          <label className="grid gap-1 text-sm">
            <span className="theme-subtext text-xs font-medium">Branch</span>
            <select className={inputClassName()} value={branchId} onChange={(event) => setBranchId(event.target.value)}>
              <option value="">Select branch</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.branch_name ?? branch.name ?? `Branch ${branch.id}`}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="grid gap-1 text-sm">
          <span className="theme-subtext text-xs font-medium">From</span>
          <input type="date" className={inputClassName()} value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="theme-subtext text-xs font-medium">To</span>
          <input type="date" className={inputClassName()} value={toDate} onChange={(event) => setToDate(event.target.value)} />
        </label>
        <label className="grid min-w-48 flex-1 gap-1 text-sm">
          <span className="theme-subtext text-xs font-medium">Search</span>
          <input className={inputClassName()} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Intermediary name" />
        </label>
        <button type="button" onClick={() => void load()} disabled={loading || fromDate > toDate} className="theme-secondary-btn rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50">
          {loading ? "Loading…" : "Refresh"}
        </button>
      </FilterToolbar>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ["Total sales", totals.retail_sales_total],
          ["Intermediary gain", totals.intermediary_earnings],
          ["Profit made", totals.wholesaler_gross_profit],
          ["They owe you", totals.amount_due],
          ["Stock held value", totals.held_stock_value],
        ].map(([label, amount]) => (
          <div key={label} className="theme-panel rounded-xl border p-4">
            <p className="theme-subtext text-sm">{label}</p>
            <p className="theme-heading mt-1 text-lg font-semibold tabular-nums">{formatReportKes(amount ?? 0)}</p>
          </div>
        ))}
      </section>

      {loading ? (
        <p className="theme-subtext py-8 text-center text-sm">Loading intermediaries…</p>
      ) : visiblePeople.length === 0 ? (
        <div className="theme-panel rounded-xl border p-8 text-center text-sm theme-subtext">
          {search ? "No intermediaries match your search." : "No active intermediaries in this branch for the selected period."}
        </div>
      ) : (
        <div className="space-y-3">
          {visiblePeople.map((person) => {
            const id = String(person.id);
            const expanded = selectedId === id;
            return (
              <section key={id} className="theme-panel overflow-hidden rounded-xl border">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <button type="button" onClick={() => setSelectedId(expanded ? "" : id)} className="min-w-52 flex-1 text-left">
                    <span className="theme-heading block font-semibold">{displayName(person)}</span>
                    <span className="theme-subtext block text-xs">{person.username ?? ""}</span>
                  </button>
                  <div className="grid flex-1 gap-2 text-right text-xs sm:grid-cols-5">
                    <SummaryMetric label="Total sales" value={person.retail_sales_total} />
                    <SummaryMetric label="Intermediary gain" value={person.intermediary_earnings} />
                    <SummaryMetric label="Paid this period" value={person.period_remittances} />
                    <SummaryMetric label="They owe you" value={person.amount_due} />
                    <SummaryMetric label="Stock held" value={person.held_stock_value} />
                  </div>
                  <button type="button" onClick={() => setSelectedId(expanded ? "" : id)} className="theme-link text-sm font-medium">
                    {expanded ? "Hide details" : "View details"}
                  </button>
                </div>
                {expanded ? (
                  <div className="border-t border-[var(--theme-border)] p-4">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <h2 className="theme-heading font-semibold">{displayName(person)} · details</h2>
                      <div className="flex flex-wrap gap-2">
                        <Link
                          href={`/reports/intermediary-statement?${new URLSearchParams({
                            user_id: id,
                            ...(branchId ? { branch_id: branchId } : {}),
                            from_date: fromDate,
                            to_date: toDate,
                          })}`}
                          className="theme-secondary-btn rounded-lg px-3 py-1.5 text-xs font-medium"
                        >
                          Full statement
                        </Link>
                        {canManageStocks ? (
                          <button type="button" onClick={() => setProductPickerOpen(true)} className="theme-primary-btn rounded-lg px-3 py-1.5 text-xs font-medium">
                            Allocate stock
                          </button>
                        ) : null}
                        {canRecordRemittance ? (
                          <button
                            type="button"
                            onClick={() => {
                              setRemittanceTarget(person);
                              setRemittanceAmount("");
                              setRemittanceReference("");
                              setRemittanceNote("");
                              setRemittanceError("");
                            }}
                            className="theme-secondary-btn rounded-lg px-3 py-1.5 text-xs font-medium"
                          >
                            Record remittance
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {detailsError ? <p role="alert" className="theme-alert-error mb-3 rounded-lg px-3 py-2 text-sm">{detailsError}</p> : null}
                    {detailsLoading ? (
                      <p className="theme-subtext py-5 text-center text-sm">Loading intermediary details…</p>
                    ) : (
                      <div className="space-y-5">
                        <DataTable
                          title="Current allocated stock"
                          empty="No stock currently held."
                          columns={["Product", "Location", "Quantity", ""]}
                          rows={balances.map((row) => [
                            <span key="product">{row.product_name || row.product_code}<small className="theme-subtext ml-2">{row.product_code}</small></span>,
                            row.stock_location === "store" ? "Store" : "Shop",
                            Number(row.remaining_quantity ?? 0).toLocaleString(),
                            canManageStocks ? (
                              <button key="action" type="button" onClick={() => setAllocationProduct({
                                product_code: row.product_code,
                                product_name: row.product_name || row.product_code,
                                track_imei: Boolean(row.track_imei),
                              })} className="theme-link text-xs font-medium">
                                Manage stock
                              </button>
                            ) : "—",
                          ])}
                        />
                        <DataTable
                          title="Sales history by product"
                          empty="No product sales in this period."
                          columns={["Date", "Reference", "Product", "Quantity", "Customer price"]}
                          rows={productSales.map((row) => [
                            row.date ?? "—",
                            row.reference ?? "—",
                            `${row.product_name || row.product_code || "Product"}${row.size_label ? ` · ${row.size_label}` : ""}`,
                            Number(row.quantity ?? 0).toLocaleString(),
                            formatReportKes(row.customer_unit_price ?? row.display_unit_price ?? row.selling_price ?? 0),
                          ])}
                        />
                        <DataTable
                          title="Stock allocation history"
                          empty="No stock movements in this period."
                          columns={["Date", "Activity", "Product", "Location", "Quantity"]}
                          rows={movements.map((row) => [
                            row.created_at ? new Date(row.created_at).toLocaleString() : "—",
                            MOVEMENT_LABELS[row.movement_type] ?? row.movement_type,
                            row.product_name || row.product_code,
                            row.stock_location === "store" ? "Store" : "Shop",
                            Number(row.quantity_change ?? 0).toLocaleString(),
                          ])}
                        />
                      </div>
                    )}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}

      {productPickerOpen && selectedPerson ? (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="intermediary-stock-picker-title">
          <div className="theme-panel w-full max-w-xl rounded-xl border p-5 shadow-xl">
            <h2 id="intermediary-stock-picker-title" className="theme-heading text-lg font-semibold">Allocate stock to {displayName(selectedPerson)}</h2>
            <p className="theme-subtext mt-1 text-sm">Choose a product to allocate or manage transfers and returns.</p>
            <div className="mt-4">
              <ProductSearchSelect
                value=""
                onChange={() => {}}
                onProductSelect={(product) => {
                  setAllocationProduct(product);
                  setProductPickerOpen(false);
                }}
                placeholder="Search products by name or code…"
              />
            </div>
            <div className="mt-5 flex justify-end">
              <button type="button" onClick={() => setProductPickerOpen(false)} className="theme-secondary-btn rounded-lg px-4 py-2 text-sm">
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {remittanceTarget ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="intermediary-remittance-title"
            onSubmit={(event) => void submitRemittance(event)}
            className="theme-panel w-full max-w-lg space-y-4 rounded-xl border p-5 shadow-xl"
          >
            <div>
              <h2 id="intermediary-remittance-title" className="theme-heading text-lg font-semibold">
                Record remittance
              </h2>
              <p className="theme-subtext mt-1 text-sm">{displayName(remittanceTarget)}</p>
            </div>
            <p className="theme-subtext text-sm">
              Lifetime amount due:{" "}
              <strong className="theme-heading">
                {formatReportKes(
                  Math.max(
                    0,
                    Number(remittanceTarget.lifetime_wholesale_total ?? 0) -
                      Number(remittanceTarget.lifetime_remittances ?? 0),
                  ),
                )}
              </strong>
            </p>
            <label className="grid gap-1 text-sm">
              <span className="theme-subtext">Amount</span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                max={Math.max(
                  0,
                  Number(remittanceTarget.lifetime_wholesale_total ?? 0) -
                    Number(remittanceTarget.lifetime_remittances ?? 0),
                )}
                required
                value={remittanceAmount}
                onChange={(event) => setRemittanceAmount(event.target.value)}
                className={inputClassName()}
              />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="theme-subtext">Receipt / payment reference (optional)</span>
              <input
                maxLength={100}
                value={remittanceReference}
                onChange={(event) => setRemittanceReference(event.target.value)}
                className={inputClassName()}
              />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="theme-subtext">Note (optional)</span>
              <textarea
                maxLength={2000}
                rows={3}
                value={remittanceNote}
                onChange={(event) => setRemittanceNote(event.target.value)}
                className={inputClassName()}
              />
            </label>
            {remittanceError ? (
              <p role="alert" className="theme-alert-error rounded-lg px-3 py-2 text-sm">
                {remittanceError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRemittanceTarget(null)}
                disabled={savingRemittance}
                className="theme-secondary-btn rounded-lg px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  savingRemittance ||
                  !branchId ||
                  Number(remittanceTarget.lifetime_wholesale_total ?? 0) <=
                    Number(remittanceTarget.lifetime_remittances ?? 0)
                }
                className="theme-primary-btn rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                {savingRemittance ? "Saving…" : "Save payment"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
      {allocationProduct && branchId ? (
        <SalesRepStockAllocationDialog
          key={selectedId}
          branchId={branchId}
          organizationId={organizationId}
          product={allocationProduct}
          locations={availableSalesStockLocations(capabilities)}
          initialUserId={selectedId}
          onClose={() => setAllocationProduct(null)}
          onChanged={() => {
            void load();
            if (selectedId) void loadDetails(selectedId);
          }}
        />
      ) : null}
    </div>
  );
}

function SummaryMetric({ label, value }) {
  return (
    <div>
      <span className="theme-subtext block">{label}</span>
      <span className="theme-heading font-semibold tabular-nums">{formatReportKes(value ?? 0)}</span>
    </div>
  );
}

function DataTable({ title, columns, rows, empty }) {
  return (
    <section>
      <h3 className="theme-heading mb-2 text-sm font-semibold">{title}</h3>
      <div className="overflow-x-auto rounded-lg border border-[var(--theme-border)]">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="theme-surface-muted theme-subtext text-xs">
            <tr>{columns.map((column) => <th key={column} className="px-3 py-2">{column}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-t border-[var(--theme-border)]">
                {row.map((cell, cellIndex) => <td key={cellIndex} className="px-3 py-2">{cell}</td>)}
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr><td colSpan={columns.length} className="theme-subtext px-3 py-5 text-center">{empty}</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
