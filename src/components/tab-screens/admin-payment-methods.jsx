"use client";

import { useCallback, useMemo, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { useAdminApi } from "@/contexts/admin-api-context";
import { P } from "@/lib/permission-codes";
import {
  ActiveBadge,
  CatalogPageShell,
  Field,
  FormDrawer,
  IconButton,
  PencilIcon,
  PrimaryButton,
  TrashIcon,
  inputClassName,
} from "@/components/catalog/catalog-shared";
import { CatalogListExport } from "@/components/catalog/catalog-list-export";
import { PAYMENT_METHOD_EXPORT_COLUMNS } from "@/lib/catalog-list-exports";
import { AdminBreadcrumb } from "@/components/admin/admin-breadcrumb";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useConfirm } from "@/lib/use-confirm";
import { invalidateReferenceResource } from "@/lib/reference-data-cache";

const EMPTY = {
  method_name: "",
  method_code: "",
  requires_reference: false,
  is_active: true,
  branch_id: "",
};

const SYSTEM_PAYMENT_METHOD_CODES = new Set([
  "CASH",
  "MPESA",
  "M-PESA",
  "M_PESA",
  "EQUITY",
  "KCB",
  "BANK",
  "BANK_TRANSFER",
  "TRANSFER",
  "OTHER",
  "CHEQUE",
  "CARD",
  "CREDIT",
  "VOUCHER",
  "POINTS",
]);

function isSystemPaymentMethod(code) {
  return SYSTEM_PAYMENT_METHOD_CODES.has(String(code ?? "").trim().toUpperCase());
}

function ActiveToggle({ checked, disabled, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "bg-emerald-600" : "bg-slate-300"
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition ${
          checked ? "translate-x-4" : ""
        }`}
      />
    </button>
  );
}

export function AdminPaymentMethodsScreen() {
  const confirm = useConfirm();
  const { hasPermission, user } = useAuth();
  const { adminPath } = useAdminApi();
  const canCreate = hasPermission(P.admin.payment_methods.create);
  const canEdit = hasPermission(P.admin.payment_methods.edit);
  const canDelete = hasPermission(P.admin.payment_methods.delete);
  const branchLimited = user?.access_scope === "branch" && !user?.is_admin;
  const canManageRow = (row) => canEdit && !(branchLimited && row.branch_id == null);

  const [rows, setRows] = useState([]);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [methodsRes, branchesRes] = await Promise.all([
        apiRequest(adminPath("/payment-methods"), { searchParams: { per_page: 100 } }),
        apiRequest(adminPath("/branches"), { searchParams: { per_page: 200 } }),
      ]);
      setRows(methodsRes.data ?? []);
      setBranches(branchesRes.data ?? []);
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Failed to load payment methods");
    } finally {
      setLoading(false);
    }
  }, [adminPath]);

  useTabAwareDataLoad(load);

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY,
      branch_id: branchLimited && user?.branch_id != null ? String(user.branch_id) : "",
    });
    setFormError(null);
    setDrawerOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      method_name: row.method_name ?? "",
      method_code: row.method_code ?? "",
      requires_reference: Boolean(row.requires_reference),
      is_active: Boolean(row.is_active),
      branch_id: row.branch_id == null ? "" : String(row.branch_id),
    });
    setFormError(null);
    setDrawerOpen(true);
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const body = {
        method_name: form.method_name.trim(),
        method_code: form.method_code.trim().toUpperCase(),
        requires_reference: form.requires_reference,
        is_active: form.is_active,
        branch_id: isSystemPaymentMethod(form.method_code)
          ? null
          : form.branch_id
            ? Number(form.branch_id)
            : null,
      };
      if (editing) {
        await apiRequest(adminPath(`/payment-methods/${editing.id}`), { method: "PATCH", body });
      } else {
        await apiRequest(adminPath("/payment-methods"), { method: "POST", body });
      }
      invalidateReferenceResource("payment-methods");
      setDrawerOpen(false);
      await load();
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(row, nextActive) {
    if (!canManageRow(row) || togglingId === row.id) return;
    const previous = Boolean(row.is_active);
    setTogglingId(row.id);
    setRows((list) =>
      list.map((r) => (r.id === row.id ? { ...r, is_active: nextActive } : r)),
    );
    try {
      await apiRequest(adminPath(`/payment-methods/${row.id}`), {
        method: "PATCH",
        body: { is_active: nextActive },
        loading: false,
      });
      invalidateReferenceResource("payment-methods");
      notifySuccess(
        nextActive
          ? `"${row.method_name}" enabled for this organization`
          : `"${row.method_name}" disabled for this organization`,
      );
    } catch (e) {
      setRows((list) =>
        list.map((r) => (r.id === row.id ? { ...r, is_active: previous } : r)),
      );
      notifyError(e instanceof ApiError ? e.message : "Could not update payment method");
    } finally {
      setTogglingId(null);
    }
  }

  async function remove(row) {
    if (isSystemPaymentMethod(row.method_code)) {
      notifyError("System payment methods cannot be deleted. Disable the method instead.");
      return;
    }
    const ok = await confirm({
      title: "Delete payment method",
      message: `Delete payment method "${row.method_name}"?`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiRequest(adminPath(`/payment-methods/${row.id}`), { method: "DELETE" });
      invalidateReferenceResource("payment-methods");
      await load();
      notifySuccess(`"${row.method_name}" deleted`);
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Delete failed");
    }
  }

  const sorted = useMemo(
    () => [...rows].sort((a, b) => String(a.method_name).localeCompare(String(b.method_name))),
    [rows],
  );
  const branchNames = useMemo(
    () => new Map(branches.map((branch) => [String(branch.id), branch.branch_name ?? branch.name])),
    [branches],
  );

  return (
    <CatalogPageShell
      title="Payment methods"
      subtitle="Catalog of tender types for this organization. Enable which ones staff can use under Settings → Sales → Recording payments."
    >
      <AdminBreadcrumb items={[{ label: "Administration", href: "/admin" }, { label: "Payment methods" }]} />

      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        <CatalogListExport
          title="Payment methods"
          apiPath={adminPath("/payment-methods")}
          columns={PAYMENT_METHOD_EXPORT_COLUMNS}
          totalCount={rows.length}
          getSearchParams={() => ({ per_page: 200 })}
          disabled={loading}
        />
        {canCreate ? (
          <PrimaryButton type="button" onClick={openCreate} showIcon={false}>
            Add method
          </PrimaryButton>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Available in</th>
              <th className="px-4 py-3">Reference required</th>
              <th className="px-4 py-3">Enabled</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            ) : sorted.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No payment methods.
                </td>
              </tr>
            ) : (
              sorted.map((row) => (
                <tr key={row.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-medium">{row.method_name}</td>
                  <td className="px-4 py-3 font-mono text-xs">{row.method_code}</td>
                  <td className="px-4 py-3">
                    {row.branch_id == null
                      ? "Whole organization"
                      : branchNames.get(String(row.branch_id)) ?? `Branch ${row.branch_id}`}
                  </td>
                  <td className="px-4 py-3">{row.requires_reference ? "Yes" : "No"}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {canManageRow(row) ? (
                        <ActiveToggle
                          checked={Boolean(row.is_active)}
                          disabled={togglingId === row.id}
                          label={`${row.is_active ? "Disable" : "Enable"} ${row.method_name}`}
                          onChange={(next) => toggleActive(row, next)}
                        />
                      ) : null}
                      <ActiveBadge active={row.is_active} />
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canManageRow(row) ? (
                      <IconButton label="Edit" onClick={() => openEdit(row)}>
                        <PencilIcon />
                      </IconButton>
                    ) : null}
                    {canDelete && canManageRow(row) && !isSystemPaymentMethod(row.method_code) ? (
                      <IconButton label="Delete" onClick={() => remove(row)}>
                        <TrashIcon />
                      </IconButton>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <FormDrawer open={drawerOpen} title={editing ? "Edit payment method" : "New payment method"} onClose={() => setDrawerOpen(false)}>
        <form onSubmit={save} className="space-y-4">
          <Field label="Name">
            <input className={inputClassName()} value={form.method_name} onChange={(e) => setForm((f) => ({ ...f, method_name: e.target.value }))} required />
          </Field>
          <Field label="Code">
            <input
              className={inputClassName()}
              value={form.method_code}
              onChange={(e) => setForm((f) => ({ ...f, method_code: e.target.value.toUpperCase() }))}
              required
              disabled={Boolean(editing && isSystemPaymentMethod(editing.method_code))}
            />
          </Field>
          {isSystemPaymentMethod(form.method_code) ? (
            <p className="text-sm text-slate-500">
              Built-in methods are available to the whole organization.
            </p>
          ) : (
            <Field label="Available in">
              <select
                className={inputClassName()}
                value={form.branch_id}
                onChange={(e) => setForm((f) => ({ ...f, branch_id: e.target.value }))}
              >
                {!branchLimited ? <option value="">Whole organization</option> : null}
                {(branchLimited
                  ? branches.filter((branch) => String(branch.id) === String(user?.branch_id))
                  : branches
                ).map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.branch_name ?? branch.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.requires_reference} onChange={(e) => setForm((f) => ({ ...f, requires_reference: e.target.checked }))} />
            Requires payment reference
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} />
            Enabled for this organization
          </label>
          {formError ? <p className="text-sm text-red-600">{formError}</p> : null}
          <PrimaryButton type="submit" disabled={saving} showIcon={false}>
            {saving ? "Saving…" : "Save"}
          </PrimaryButton>
        </form>
      </FormDrawer>
    </CatalogPageShell>
  );
}
