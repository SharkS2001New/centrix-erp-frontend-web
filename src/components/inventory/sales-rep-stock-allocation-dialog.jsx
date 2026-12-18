"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetchBlob, apiRequest } from "@/lib/api";
import { fetchUsersCached } from "@/lib/reference-data-cache";
import { notifyError, notifySuccess } from "@/lib/notify";
import { productDisplayName } from "@/lib/catalog-mode";

export function SalesRepStockAllocationDialog({
  branchId,
  organizationId,
  product,
  locations,
  initialUserId = "",
  onClose,
  onChanged,
}) {
  const [users, setUsers] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [userId, setUserId] = useState("");
  const [location, setLocation] = useState(locations[0] ?? "shop");
  const [quantity, setQuantity] = useState("");
  const [transferFromUserId, setTransferFromUserId] = useState("");
  const [transferToUserId, setTransferToUserId] = useState("");
  const [transferQuantity, setTransferQuantity] = useState("");
  const [releaseAllocation, setReleaseAllocation] = useState(null);
  const [releaseQuantity, setReleaseQuantity] = useState("");
  const [releaseReason, setReleaseReason] = useState("");
  const [releaseNote, setReleaseNote] = useState("");
  const [downloadingAllocationId, setDownloadingAllocationId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const availableUsers = useMemo(
    () =>
      users.filter(
        (user) =>
          user.is_admin !== true &&
          Number(user.is_admin ?? 0) !== 1 &&
          user.is_active !== false &&
          Number(user.is_active ?? 1) !== 0 &&
          (user.branch_id == null || String(user.branch_id) === String(branchId)),
      ),
    [branchId, users],
  );
  const isTrackedProduct = Boolean(product.track_imei || allocations.some((allocation) => allocation.track_imei));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [allocationResponse, userRows] = await Promise.all([
        apiRequest("/sales/rep-stock-allocations", {
          searchParams: {
            branch_id: branchId,
            product_code: product.product_code,
            per_page: 200,
          },
          loading: false,
        }),
        fetchUsersCached(organizationId),
      ]);
      const eligibleUsers = (userRows ?? []).filter(
        (user) =>
          user.is_admin !== true &&
          Number(user.is_admin ?? 0) !== 1 &&
          (user.branch_id == null || String(user.branch_id) === String(branchId)),
      );
      const firstRepId = String(eligibleUsers[0]?.id ?? "");
      const preferredRepId = initialUserId
        ? eligibleUsers.some((user) => String(user.id) === String(initialUserId))
          ? String(initialUserId)
          : ""
        : firstRepId;
      const secondRepId = String(eligibleUsers[1]?.id ?? firstRepId);
      setAllocations(allocationResponse?.data ?? []);
      setUsers(userRows ?? []);
      setUserId((current) => current || preferredRepId);
      setTransferFromUserId((current) =>
        eligibleUsers.some((user) => String(user.id) === current)
          ? current
          : firstRepId,
      );
      setTransferToUserId((current) =>
        eligibleUsers.some((user) => String(user.id) === current)
          ? current
          : secondRepId,
      );
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Could not load rep stock allocations");
    } finally {
      setLoading(false);
    }
  }, [branchId, initialUserId, organizationId, product.product_code]);

  useEffect(() => {
    void load();
  }, [load]);

  async function allocate(event) {
    event.preventDefault();
    const amount = Number(quantity);
    if (!userId || !Number.isFinite(amount) || amount <= 0 || (isTrackedProduct && !Number.isInteger(amount))) {
      notifyError(isTrackedProduct
        ? "Choose a sales rep and enter a whole number of devices greater than zero."
        : "Choose a sales rep and enter a quantity greater than zero.");
      return;
    }

    setSaving(true);
    try {
      const response = await apiRequest("/sales/rep-stock-allocations", {
        method: "POST",
        body: {
          branch_id: Number(branchId),
          user_id: Number(userId),
          product_code: product.product_code,
          stock_location: location,
          quantity: amount,
        },
        loading: false,
      });
      setQuantity("");
      notifySuccess(isTrackedProduct || Number(response?.allocated_count) > 0
        ? "Devices transferred to sales rep."
        : "Stock transferred to sales rep.");
      await load();
      onChanged?.();
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Could not allocate stock");
    } finally {
      setSaving(false);
    }
  }

  async function transferBetweenReps(event) {
    event.preventDefault();
    const amount = Number(transferQuantity);
    if (
      !transferFromUserId ||
      !transferToUserId ||
      transferFromUserId === transferToUserId ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      (isTrackedProduct && !Number.isInteger(amount))
    ) {
      notifyError(isTrackedProduct
        ? "Choose two different sales reps and a whole number of devices greater than zero."
        : "Choose two different sales reps and a quantity greater than zero.");
      return;
    }

    setSaving(true);
    try {
      const response = await apiRequest("/sales/rep-stock-allocations/transfer", {
        method: "POST",
        body: {
          branch_id: Number(branchId),
          from_user_id: Number(transferFromUserId),
          to_user_id: Number(transferToUserId),
          product_code: product.product_code,
          stock_location: location,
          quantity: amount,
        },
        loading: false,
      });
      setTransferQuantity("");
      notifySuccess(isTrackedProduct
        ? `${Number(response?.transferred_count ?? amount)} device(s) transferred between reps.`
        : "Stock transferred between sales reps.");
      await load();
      onChanged?.();
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Could not transfer stock between reps");
    } finally {
      setSaving(false);
    }
  }

  function release(allocation) {
    if (isTrackedProduct) return;
    setReleaseAllocation(allocation);
    setReleaseQuantity(String(allocation.remaining_quantity ?? ""));
    setReleaseReason("");
    setReleaseNote("");
  }

  async function submitRelease(event) {
    event.preventDefault();
    if (!releaseAllocation) return;
    const amount = Number(releaseQuantity);
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > Number(releaseAllocation.remaining_quantity ?? 0) ||
      !releaseReason ||
      (releaseReason === "other" && !releaseNote.trim())
    ) {
      notifyError("Enter a valid quantity and return reason.");
      return;
    }
    setSaving(true);
    try {
      await apiRequest(
        `/sales/rep-stock-allocations/${releaseAllocation.id}/release`,
        {
          method: "POST",
          body: {
            quantity: amount,
            reason: releaseReason,
            note: releaseNote.trim() || null,
          },
          loading: false,
        },
      );
      notifySuccess("Stock returned to branch stock.");
      setReleaseAllocation(null);
      await load();
      onChanged?.();
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Could not release allocation");
    } finally {
      setSaving(false);
    }
  }

  async function downloadAllocationCsv(allocation) {
    setDownloadingAllocationId(allocation.id);
    try {
      const params = new URLSearchParams({
        branch_id: String(branchId),
        user_id: String(allocation.user_id),
        product_code: String(product.product_code),
        stock_location: String(allocation.stock_location),
      });
      const blob = await apiFetchBlob(`/sales/rep-stock-allocations/serialized-export?${params}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `allocated-devices-${product.product_code}-${allocation.user_id}-${allocation.stock_location}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Could not download allocated devices");
    } finally {
      setDownloadingAllocationId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rep-stock-dialog-title"
    >
      <div className="theme-panel max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border p-5 shadow-2xl">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id="rep-stock-dialog-title" className="text-lg font-semibold text-slate-900">
              Sales rep stock transfers
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {productDisplayName(product)} · {product.product_code}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Transfer unassigned branch stock to a rep; sales reps can sell only from their own balance.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg border px-3 py-1.5 text-sm">
            Close
          </button>
        </div>

        <form onSubmit={allocate} className="mb-6 grid gap-3 rounded-xl border bg-slate-50 p-4 sm:grid-cols-4">
          <label className="text-xs font-medium text-slate-600">
            Sales rep
            <select
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-2.5 py-2 text-sm"
              disabled={loading || saving || availableUsers.length === 0}
            >
              {availableUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.full_name || user.name || user.username}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Location
            <select
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-2.5 py-2 text-sm"
              disabled={saving}
            >
              {locations.map((value) => (
                <option key={value} value={value}>
                  {value === "shop" ? "Shop" : "Store"}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            {isTrackedProduct ? "Number of devices" : "Quantity"}
            <input
              type="number"
              min={isTrackedProduct ? "1" : "0.001"}
              step={isTrackedProduct ? "1" : "0.001"}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-2.5 py-2 text-sm"
              disabled={saving}
              required
            />
          </label>
          {isTrackedProduct ? (
            <p className="self-end pb-2 text-xs text-slate-500 sm:col-span-2">
              Available devices are assigned automatically; you do not need to select IMEIs.
            </p>
          ) : null}
          <button
            type="submit"
            disabled={loading || saving || availableUsers.length === 0 || !locations.length}
            className="self-end rounded-lg bg-[#185FA5] px-3 py-2 text-sm font-medium text-white hover:bg-[#0C447C] disabled:opacity-50"
          >
            {saving ? "Saving…" : "Transfer to rep"}
          </button>
        </form>

        <form
          onSubmit={transferBetweenReps}
          className="mb-6 grid gap-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4 sm:grid-cols-4"
        >
          <label className="text-xs font-medium text-slate-600">
            From sales rep
            <select
              value={transferFromUserId}
              onChange={(event) => setTransferFromUserId(event.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-2.5 py-2 text-sm"
              disabled={loading || saving || availableUsers.length === 0}
              required
            >
              <option value="">Select source rep</option>
              {availableUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.full_name || user.name || user.username}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            To sales rep
            <select
              value={transferToUserId}
              onChange={(event) => setTransferToUserId(event.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-2.5 py-2 text-sm"
              disabled={loading || saving || availableUsers.length === 0}
              required
            >
              <option value="">Select destination rep</option>
              {availableUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.full_name || user.name || user.username}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            {isTrackedProduct ? "Number of devices" : "Quantity"}
            <input
              type="number"
              min={isTrackedProduct ? "1" : "0.001"}
              step={isTrackedProduct ? "1" : "0.001"}
              value={transferQuantity}
              onChange={(event) => setTransferQuantity(event.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-2.5 py-2 text-sm"
              disabled={saving}
              required
            />
          </label>
          {isTrackedProduct ? (
            <p className="self-end pb-2 text-xs text-slate-500 sm:col-span-2">
              Available devices are moved from the source rep; each IMEI stays linked to its device.
            </p>
          ) : null}
          <button
            type="submit"
            disabled={
              loading ||
              saving ||
              availableUsers.length < 2 ||
              transferFromUserId === transferToUserId
            }
            className="self-end rounded-lg border border-blue-300 bg-white px-3 py-2 text-sm font-medium text-blue-900 hover:bg-blue-100 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Transfer between reps"}
          </button>
        </form>

        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <th className="px-3 py-2">Sales rep</th>
                <th className="px-3 py-2">Location</th>
                <th className="px-3 py-2 text-right">Remaining</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={4} className="px-3 py-5 text-center text-slate-500">Loading allocations…</td></tr>
              ) : allocations.length === 0 ? (
                <tr><td colSpan={4} className="px-3 py-5 text-center text-slate-500">No allocations for this product.</td></tr>
              ) : (
                allocations.map((allocation) => (
                  <tr key={allocation.id} className="border-t">
                    <td className="px-3 py-2">
                      {allocation.user?.name || allocation.user?.username || `User ${allocation.user_id}`}
                    </td>
                    <td className="px-3 py-2 capitalize">{allocation.stock_location}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{allocation.remaining_quantity}</td>
                    <td className="px-3 py-2 text-right">
                      {!(product.track_imei || allocation.track_imei) ? <button
                        type="button"
                        onClick={() => void release(allocation)}
                        disabled={saving || Number(allocation.remaining_quantity) <= 0}
                        className="rounded-md border px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Return remainder
                      </button> : (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => void downloadAllocationCsv(allocation)}
                            disabled={downloadingAllocationId === allocation.id}
                            className="rounded-md border px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {downloadingAllocationId === allocation.id ? "Preparing…" : "Download IMEIs"}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {releaseAllocation ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={submitRelease}
            className="theme-panel w-full max-w-md rounded-xl border p-5 shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rep-stock-release-title"
          >
            <h3 id="rep-stock-release-title" className="text-lg font-semibold">
              Return stock to branch
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {releaseAllocation.product_name || productDisplayName(product)} · available {releaseAllocation.remaining_quantity}
            </p>
            <label className="mt-4 block text-sm font-medium">
              Quantity to return
              <input
                type="number"
                min="0.001"
                max={releaseAllocation.remaining_quantity}
                step="0.001"
                value={releaseQuantity}
                onChange={(event) => setReleaseQuantity(event.target.value)}
                className="mt-1 w-full rounded-lg border bg-white px-3 py-2"
                required
              />
            </label>
            <label className="mt-3 block text-sm font-medium">
              Reason
              <select
                value={releaseReason}
                onChange={(event) => setReleaseReason(event.target.value)}
                className="mt-1 w-full rounded-lg border bg-white px-3 py-2"
                required
              >
                <option value="">Select a reason</option>
                <option value="wrong_item">Wrong item</option>
                <option value="excess_stock">Excess stock</option>
                <option value="intermediary_request">Intermediary requested return</option>
                <option value="other">Other</option>
              </select>
            </label>
            {releaseReason === "other" ? (
              <label className="mt-3 block text-sm font-medium">
                Note
                <textarea
                  value={releaseNote}
                  onChange={(event) => setReleaseNote(event.target.value)}
                  maxLength={500}
                  className="mt-1 w-full rounded-lg border bg-white px-3 py-2"
                  required
                />
              </label>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReleaseAllocation(null)}
                disabled={saving}
                className="rounded-lg border px-3 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#185FA5] px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {saving ? "Returning…" : "Return stock"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
