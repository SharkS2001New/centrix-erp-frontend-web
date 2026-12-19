"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";

const MAX_PRODUCT_ATTRIBUTES = 12;

function attributeKeyForLabel(label, existing) {
  const base = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (!base) return "";
  const keys = new Set(existing.map((attribute) => attribute.attribute_key));
  let key = base;
  let suffix = 2;
  while (keys.has(key)) {
    key = `${base.slice(0, 40 - String(suffix).length)}_${suffix}`;
    suffix += 1;
  }
  return key;
}

export function TenantProductAttributesPanel() {
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState("");
  const [attributes, setAttributes] = useState([]);
  const [newLabel, setNewLabel] = useState("");
  const [newType, setNewType] = useState("text");
  const [newRequired, setNewRequired] = useState(false);
  const [loadingBranches, setLoadingBranches] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const loadRequestId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void apiRequest("/branches", { searchParams: { per_page: 200 }, loading: false })
      .then((response) => {
        if (cancelled) return;
        const rows = response?.data ?? response ?? [];
        const activeBranches = Array.isArray(rows)
          ? rows.filter((branch) => branch.is_active !== false && branch.is_active !== 0)
          : [];
        setBranches(activeBranches);
        setBranchId((current) => current || String(activeBranches[0]?.id ?? ""));
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Could not load branches.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingBranches(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    const requestId = ++loadRequestId.current;
    if (!branchId) {
      setAttributes([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await apiRequest("/product-attributes/settings", {
        searchParams: { branch_id: branchId },
        loading: false,
      });
      if (requestId !== loadRequestId.current) return;
      setAttributes(response?.data ?? []);
    } catch (loadError) {
      if (requestId !== loadRequestId.current) return;
      const message = loadError instanceof Error ? loadError.message : "Could not load product fields.";
      setError(message);
      notifyError(message);
    } finally {
      if (requestId === loadRequestId.current) setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    void load();
    return () => {
      loadRequestId.current += 1;
    };
  }, [load]);

  function addAttribute(event) {
    event.preventDefault();
    const label = newLabel.trim();
    const attributeKey = attributeKeyForLabel(label, attributes);
    if (!attributeKey) {
      setError("Enter a field name using at least one letter or number.");
      return;
    }
    if (attributes.length >= MAX_PRODUCT_ATTRIBUTES) {
      setError(`A branch can have up to ${MAX_PRODUCT_ATTRIBUTES} product fields.`);
      return;
    }
    setAttributes((current) => [
      ...current,
      {
        attribute_key: attributeKey,
        label,
        value_type: newType,
        enabled: true,
        required: newRequired,
        sort_order: current.length,
      },
    ]);
    setNewLabel("");
    setNewRequired(false);
    setError(null);
  }

  function updateAttribute(attributeKey, patch) {
    setAttributes((current) =>
      current.map((attribute) =>
        attribute.attribute_key === attributeKey ? { ...attribute, ...patch } : attribute,
      ),
    );
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const response = await apiRequest("/product-attributes/settings", {
        method: "PUT",
        body: { branch_id: Number(branchId), attributes },
      });
      setAttributes(response?.data ?? attributes);
      notifySuccess("Branch product fields saved.");
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : "Could not save product fields.";
      setError(message);
      notifyError(message);
    } finally {
      setSaving(false);
    }
  }

  const selectedBranch = branches.find((branch) => String(branch.id) === branchId);

  return (
    <section className="rounded-xl border border-slate-200 bg-white px-4 py-4 shadow-sm">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">Branch product fields</h2>
        <p className="mt-1 max-w-3xl text-xs text-slate-600">
          Configure up to {MAX_PRODUCT_ATTRIBUTES} text or numeric columns for one branch. Fields only appear on that
          branch&apos;s products in the product forms, catalogue, and Centrix AS Mobile. Mark a field required to
          enforce it when creating or editing products.
        </p>
      </div>

      <label className="mt-4 block max-w-md text-xs font-medium text-slate-600">
        Branch
        <select
          value={branchId}
          onChange={(event) => setBranchId(event.target.value)}
          disabled={loadingBranches || branches.length === 0 || saving}
          className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
        >
          <option value="">Select a branch</option>
          {branches.map((branch) => (
            <option key={branch.id} value={String(branch.id)}>
              {branch.branch_name ?? branch.name ?? `Branch ${branch.id}`}
            </option>
          ))}
        </select>
      </label>

      {loadingBranches ? <p className="mt-4 text-sm text-slate-500">Loading branches…</p> : null}
      {!loadingBranches && branches.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">Create an active branch before configuring product fields.</p>
      ) : null}
      {selectedBranch ? (
        <>
          {loading ? <p className="mt-4 text-sm text-slate-500">Loading {selectedBranch.branch_name} fields…</p> : null}
          {!loading && attributes.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No custom product fields configured for this branch.</p>
          ) : null}
          {attributes.length > 0 ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="px-2 py-2 font-medium">Column name</th>
                    <th className="px-2 py-2 font-medium">Type</th>
                    <th className="px-2 py-2 font-medium">Enabled</th>
                    <th className="px-2 py-2 font-medium">Required</th>
                    <th className="px-2 py-2 font-medium">Field key</th>
                  </tr>
                </thead>
                <tbody>
                  {attributes.map((attribute) => (
                    <tr key={attribute.attribute_key} className="border-b border-slate-100 last:border-0">
                      <td className="px-2 py-2">
                        <input
                          value={attribute.label}
                          maxLength={64}
                          onChange={(event) => updateAttribute(attribute.attribute_key, { label: event.target.value })}
                          aria-label={`${attribute.attribute_key} column name`}
                          className="w-full rounded-md border border-slate-300 px-2 py-1.5"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={attribute.value_type}
                          onChange={(event) => updateAttribute(attribute.attribute_key, { value_type: event.target.value })}
                          aria-label={`${attribute.label} value type`}
                          className="rounded-md border border-slate-300 px-2 py-1.5"
                        >
                          <option value="text">Text</option>
                          <option value="number">Number</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="checkbox"
                          checked={Boolean(attribute.enabled)}
                          onChange={(event) => updateAttribute(attribute.attribute_key, { enabled: event.target.checked })}
                          aria-label={`Enable ${attribute.label}`}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="checkbox"
                          checked={Boolean(attribute.required)}
                          onChange={(event) => updateAttribute(attribute.attribute_key, { required: event.target.checked })}
                          aria-label={`Require ${attribute.label} when creating a product`}
                        />
                      </td>
                      <td className="px-2 py-2 font-mono text-xs text-slate-500">{attribute.attribute_key}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <form onSubmit={addAttribute} className="mt-4 flex flex-wrap items-end gap-2">
            <label className="min-w-[220px] flex-1 text-xs font-medium text-slate-600">
              New column name
              <input
                value={newLabel}
                onChange={(event) => setNewLabel(event.target.value)}
                maxLength={64}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                placeholder="e.g. PV"
                disabled={attributes.length >= MAX_PRODUCT_ATTRIBUTES || loading || saving}
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Value type
              <select
                value={newType}
                onChange={(event) => setNewType(event.target.value)}
                className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                disabled={attributes.length >= MAX_PRODUCT_ATTRIBUTES || loading || saving}
              >
                <option value="text">Text</option>
                <option value="number">Number</option>
              </select>
            </label>
            <label className="flex items-center gap-2 pb-2 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={newRequired}
                onChange={(event) => setNewRequired(event.target.checked)}
                disabled={attributes.length >= MAX_PRODUCT_ATTRIBUTES || loading || saving}
              />
              Required for products
            </label>
            <button type="submit" disabled={!newLabel.trim() || attributes.length >= MAX_PRODUCT_ATTRIBUTES || loading || saving} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              Add field
            </button>
            <button type="button" onClick={() => void save()} disabled={saving || loading || !branchId} className="rounded-lg bg-[#185FA5] px-4 py-2 text-sm font-medium text-white hover:bg-[#134d88] disabled:opacity-50">
              {saving ? "Saving…" : "Save branch fields"}
            </button>
          </form>
        </>
      ) : null}
      {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
    </section>
  );
}
