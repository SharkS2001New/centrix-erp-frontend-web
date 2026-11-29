"use client";

import { useState } from "react";
import { ApiError, apiRequest } from "@/lib/api";
import { parseReconciliationImeiRows } from "@/components/products/product-form";
import { readSerializedImeiExcelFile } from "@/lib/serialized-imei-import";

export function SerializedStockReconciliation({ productCode, branches = [], onEnabled }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function importFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const isExcel = file.name.toLowerCase().endsWith(".xlsx");
      setText(isExcel
        ? await readSerializedImeiExcelFile(file, "reconciliation")
        : await file.text());
      setError("");
      setMessage(`${file.name} loaded. Review the rows, then reconcile.`);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not read the IMEI file.");
    } finally {
      event.target.value = "";
    }
  }

  async function reconcile(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    let units;
    try {
      units = parseReconciliationImeiRows(text);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "Check the IMEI rows.");
      return;
    }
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
        Use one row per device: <code>branch_id,shop|store,IMEI[,IMEI2]</code>.
      </p>
      <p className="mt-1 text-xs text-slate-500">
        Branch IDs: {branches.map((branch) => `${branch.branch_name ?? branch.name} (${branch.id})`).join(", ") || "use branch IDs from Branch settings"}.
      </p>
      <label className="mt-3 block text-xs font-medium text-slate-700">
        Import CSV or Excel (.xlsx)
        <input
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={importFile}
          disabled={saving}
          className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium"
        />
      </label>
      <label className="mt-3 block text-xs font-medium text-slate-700">
        CSV rows or scan/paste IMEIs
        <textarea
          rows={7}
          value={text}
          onChange={(event) => setText(event.target.value)}
          disabled={saving}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
          placeholder={"branch_id,location,imei,imei_2\n1,shop,356789012345678\n1,store,356789012345679,867530900000001"}
        />
      </label>
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
      {message ? <p role="status" className="mt-2 text-sm text-emerald-700">{message}</p> : null}
      <button
        type="submit"
        disabled={saving || !text.trim()}
        className="mt-3 rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {saving ? "Reconciling…" : "Reconcile and enable tracking"}
      </button>
    </form>
  );
}
