"use client";

import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import { inputClassName } from "@/components/catalog/catalog-shared";

export function BulkMoveProductsDialog({
  open,
  count,
  branches,
  initialSourceBranchId,
  operation,
  saving,
  error,
  onClose,
  onSubmit,
}) {
  const [fromBranchId, setFromBranchId] = useState("");
  const [toBranchId, setToBranchId] = useState("");

  useEffect(() => {
    if (!open) return;
    setFromBranchId(String(initialSourceBranchId ?? ""));
    setToBranchId("");
  }, [open, initialSourceBranchId]);

  if (!open || typeof document === "undefined") return null;

  const destinationBranches = branches.filter(
    (branch) => operation === "assign_unassigned" || String(branch.id) !== fromBranchId,
  );
  const assignOnly = operation === "assign_unassigned";

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-move-products-title"
        className="w-full max-w-lg theme-panel rounded-xl border p-5 shadow-xl"
      >
        <h2 id="bulk-move-products-title" className="text-[15px] font-medium text-slate-900">
          {assignOnly ? "Assign" : "Move"} {count} selected product{count === 1 ? "" : "s"} to a branch
        </h2>
        {assignOnly ? (
          <p className="mt-2 text-sm text-slate-600">
            This assigns products that currently have no branch to the destination. Existing stock
            quantities are not changed. Use the Branch assignment filter to find unassigned products.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-600">
              Catalogue assignment will change to the destination. All stock in the selected source
              branch will transfer to the matching shop/store location there. Stock in other branches
              stays in place.
            </p>
            <p className="mt-2 text-xs text-amber-700">
              The entire move is rejected if a selected product has an active reservation or a negative
              stock balance. IMEI-tracked products must be moved through serialized stock workflows.
            </p>
          </>
        )}
        {count > 100 ? (
          <p role="alert" className="mt-2 text-sm text-red-700">
            Process at most 100 products at a time. Clear the selection and select a smaller batch.
          </p>
        ) : null}

        <div className={`mt-4 grid gap-3 ${assignOnly ? "" : "sm:grid-cols-2"}`}>
          {!assignOnly ? (
            <label className="block text-sm font-medium text-slate-700">
              Source branch
              <select
                className={`${inputClassName()} mt-1`}
                value={fromBranchId}
                onChange={(event) => {
                  setFromBranchId(event.target.value);
                  setToBranchId("");
                }}
                disabled={saving}
              >
                <option value="">Select source…</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={String(branch.id)}>
                    {branch.branch_name ?? branch.branch_code ?? branch.id}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className={`block text-sm font-medium text-slate-700 ${assignOnly ? "max-w-sm" : ""}`}>
            Destination branch
            <select
              className={`${inputClassName()} mt-1`}
              value={toBranchId}
              onChange={(event) => setToBranchId(event.target.value)}
              disabled={saving || (!assignOnly && !fromBranchId)}
            >
              <option value="">Select destination…</option>
              {destinationBranches.map((branch) => (
                <option key={branch.id} value={String(branch.id)}>
                  {branch.branch_name ?? branch.branch_code ?? branch.id}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error ? (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className={`${inputClassName()} w-auto border-slate-200 bg-white px-4 text-slate-700 hover:bg-slate-50`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || count > 100 || (!assignOnly && !fromBranchId) || !toBranchId}
            onClick={() =>
              onSubmit({
                fromBranchId: assignOnly ? null : Number(fromBranchId),
                toBranchId: Number(toBranchId),
              })
            }
            className="theme-primary-btn rounded-lg px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? (assignOnly ? "Assigning…" : "Moving…") : `${assignOnly ? "Assign" : "Move"} selected products`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
