"use client";

import { useState } from "react";
import { ApiError, apiRequest } from "@/lib/api";
import { downloadBlob } from "@/components/catalog/catalog-import-export-shared";
import {
  imeiCsvSample,
  parseImeiRows,
  parseReconciliationImeiRows,
  readSerializedImeiExcelFile,
} from "@/lib/serialized-imei-import";

export function SerializedStockReconciliation({ productCode, branches = [], onEnabled }) {
  const [units, setUnits] = useState([]);
  const [entry, setEntry] = useState({ branch_id: "", stock_location: "shop", imei: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function addDevice() {
    setError("");
    setMessage("");
    try {
      const parsed = parseImeiRows(entry.imei);
      if (parsed.length !== 1) {
        throw new Error("Enter one device IMEI, then add the device.");
      }
      const branchId = Number(entry.branch_id || branches[0]?.id);
      if (!Number.isInteger(branchId) || branchId < 1) {
        throw new Error("Choose a branch for this device.");
      }
      if (units.some((unit) => unit.imei === parsed[0].imei)) {
        throw new Error("This IMEI is already in the device list.");
      }

      setUnits((current) => [
        ...current,
        {
          branch_id: branchId,
          stock_location: entry.stock_location,
          imei: parsed[0].imei,
        },
      ]);
      setEntry((current) => ({ ...current, imei: "" }));
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "Check the device IMEI.");
    }
  }

  async function importFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await readSerializedImeiExcelFile(file, "reconciliation");
      const importedUnits = parseReconciliationImeiRows(text);
      if (importedUnits.length === 0) {
        throw new Error("The file contains no device rows.");
      }
      setUnits(importedUnits);
      setError("");
      setMessage(`${file.name} loaded. Review the devices, then reconcile.`);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not read the IMEI file.");
    }
  }

  function downloadSampleCsv() {
    downloadBlob(
      new Blob([imeiCsvSample("reconciliation")], { type: "text/csv;charset=utf-8" }),
      "imei-reconciliation-sample.csv",
    );
  }

  async function reconcile(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!units.length) {
      setError("Enter or import at least one device.");
      return;
    }

    setSaving(true);
    try {
      const response = await apiRequest(
        `/products/${encodeURIComponent(productCode)}/serialized-stock/reconcile`,
        { method: "POST", body: { units } },
      );
      setMessage(response?.message ?? "Existing stock reconciled and IMEI tracking enabled.");
      onEnabled?.();
    } catch (reconcileError) {
      setError(reconcileError instanceof ApiError
        ? reconcileError.message
        : reconcileError instanceof Error
          ? reconcileError.message
          : "Could not reconcile serialized stock.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={reconcile} className="mb-5 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
      <h2 className="text-sm font-semibold text-slate-900">Enable IMEI tracking for existing stock</h2>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        Register every device before tracking is enabled. Reconciliation checks the exact stock
        count for each branch and shop/store location, including devices already allocated to reps.
        Add one device at a time, or import CSV / Excel with one IMEI per device row.
      </p>
      <p className="mt-1 text-xs text-slate-500">
        Branches: {branches.map((branch) => `${branch.branch_name ?? branch.name} (${branch.id})`).join(", ") || "use branch IDs from Branch settings"}.
      </p>
      <p className="mt-1 text-xs text-slate-500">
        CSV columns: <code>branch_id,location,IMEI</code>. Use <code>shop</code> or <code>store</code>; replace the sample branch, location, and IMEI with your actual values.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-medium text-slate-700">
          Branch
          <select
            value={entry.branch_id || String(branches[0]?.id ?? "")}
            onChange={(event) => setEntry((current) => ({ ...current, branch_id: event.target.value }))}
            disabled={saving}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">Select branch</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.branch_name ?? branch.name ?? `Branch #${branch.id}`}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-700">
          Stock location
          <select
            value={entry.stock_location}
            onChange={(event) => setEntry((current) => ({ ...current, stock_location: event.target.value }))}
            disabled={saving}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="shop">Shop</option>
            <option value="store">Store / warehouse</option>
          </select>
        </label>
        <label className="text-xs font-medium text-slate-700 lg:col-span-2">
          One device IMEI
          <input
            value={entry.imei}
            onChange={(event) => setEntry((current) => ({ ...current, imei: event.target.value }))}
            onPaste={(event) => {
              event.preventDefault();
              setError("Enter or scan one device IMEI at a time. Use CSV / Excel for bulk import.");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addDevice();
              }
            }}
            maxLength={18}
            inputMode="numeric"
            disabled={saving}
            placeholder="Scan or enter one 15-digit IMEI"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
          />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={addDevice}
          disabled={saving || !entry.imei.trim()}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-50"
        >
          Add device
        </button>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={downloadSampleCsv}
            disabled={saving}
            className="text-xs font-medium text-slate-600 hover:underline disabled:opacity-50"
          >
            Download sample CSV
          </button>
          <label className="cursor-pointer text-xs font-medium text-[#185FA5] hover:underline">
            Import CSV / Excel
            <input
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={importFile}
              disabled={saving}
              className="sr-only"
            />
          </label>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {units.length} device{units.length === 1 ? "" : "s"} entered. CSV columns: branch_id, location, imei.
      </p>
      {units.length ? (
        <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
          {units.map((unit, index) => {
            const branch = branches.find((row) => Number(row.id) === unit.branch_id);
            return (
              <li key={`${unit.branch_id}:${unit.stock_location}:${unit.imei}`} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate font-mono">
                  {branch?.branch_name ?? branch?.name ?? `Branch #${unit.branch_id}`} · {unit.stock_location} · {unit.imei}
                </span>
                <button
                  type="button"
                  onClick={() => setUnits((current) => current.filter((_, rowIndex) => rowIndex !== index))}
                  disabled={saving}
                  className="shrink-0 text-slate-500 hover:text-red-700 disabled:opacity-50"
                  aria-label={`Remove device ${unit.imei}`}
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
      {message ? <p role="status" className="mt-2 text-sm text-emerald-700">{message}</p> : null}
      <button
        type="submit"
        disabled={saving || !units.length}
        className="mt-3 rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {saving ? "Reconciling…" : "Reconcile and enable tracking"}
      </button>
    </form>
  );
}
