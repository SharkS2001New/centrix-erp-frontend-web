"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import { useTabAwareDataLoad } from "@/contexts/tab-pane-activity-context";
import { useAdminApi } from "@/contexts/admin-api-context";
import { orgListParams, rowsForActiveOrganization } from "@/lib/admin";
import { sessionOrganizationMismatch } from "@/lib/auth-storage";
import { isStyleSizeCatalogue } from "@/lib/catalog-mode";
import { P } from "@/lib/permission-codes";
import {
  ActiveBadge,
  CatalogPageShell,
  Field,
  FormDrawer,
  IconButton,
  inputClassName,
  PencilIcon,
  PrimaryButton,
  SECONDARY_BTN_CLASS,
  TABLE_BODY_ROW_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_SHELL_CLASS,
  TrashIcon,
} from "@/components/catalog/catalog-shared";
import { toast } from "@/lib/toast";
import { useConfirm } from "@/lib/use-confirm";
import { useListRefreshUi } from "@/lib/list-refresh-ui";

const EMPTY_FORM = {
  size_label: "",
  sort_order: "0",
  is_active: true,
};

export function ProductSizesScreen() {
  const {
    adminPath,
    isPlatformManaged,
    organizationId: platformOrgId,
    tenantCapabilities,
    organizationProfile,
  } = useAdminApi();
  const { hasPermission, capabilities, organization, user } = useAuth();
  const confirm = useConfirm();
  const capabilityOrgMismatch =
    !isPlatformManaged && sessionOrganizationMismatch(capabilities, organization, user);
  const styleSizeCatalogue = isPlatformManaged
    ? isStyleSizeCatalogue(tenantCapabilities, organizationProfile)
    : isStyleSizeCatalogue(capabilityOrgMismatch ? null : capabilities, organization);
  const scopeOrganizationId = isPlatformManaged
    ? platformOrgId ?? null
    : organization?.id ?? user?.organization_id ?? null;
  const canCreate =
    isPlatformManaged ||
    hasPermission?.(P.catalogue.products.create) ||
    hasPermission?.(P.catalogue.products.edit);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState("create");
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const loadGen = useRef(0);
  const scopeOrgRef = useRef(scopeOrganizationId);

  useEffect(() => {
    scopeOrgRef.current = scopeOrganizationId;
    setRows([]);
    setDrawerOpen(false);
    setEditingId(null);
    setFormError(null);
    setLoading(true);
  }, [scopeOrganizationId]);

  const loadData = useCallback(async () => {
    const gen = ++loadGen.current;
    const orgId = scopeOrganizationId;
    if (!styleSizeCatalogue || !orgId) {
      if (gen === loadGen.current) {
        setRows([]);
        setLoading(false);
      }
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest(adminPath("/product-sizes"), {
        searchParams: { per_page: 200, ...orgListParams(orgId) },
      });
      if (gen !== loadGen.current) return;
      const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      setRows(rowsForActiveOrganization(list, orgId));
    } catch (error) {
      if (gen !== loadGen.current) return;
      toast.error(error instanceof ApiError ? error.message : "Failed to load product sizes");
    } finally {
      if (gen === loadGen.current) setLoading(false);
    }
  }, [adminPath, scopeOrganizationId, styleSizeCatalogue]);

  useTabAwareDataLoad(loadData);

  const listRefresh = useListRefreshUi({
    loading: false,
    listLoading: loading,
    hasRows: rows.length > 0,
  });
  const tableLoading = listRefresh.showInitialLoading;
  const drawerTitle = drawerMode === "create" ? "Add product size" : "Edit product size";

  const sortedRows = useMemo(
    () =>
      [...rows].sort(
        (a, b) =>
          (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) ||
          String(a.size_label || "").localeCompare(String(b.size_label || "")),
      ),
    [rows],
  );

  function openCreateDrawer() {
    setDrawerMode("create");
    setEditingId(null);
    setForm({ ...EMPTY_FORM, sort_order: String((rows.length + 1) * 10) });
    setFormError(null);
    setDrawerOpen(true);
  }

  function openEditDrawer(row) {
    setDrawerMode("edit");
    setEditingId(row.id);
    setForm({
      size_label: row.size_label ?? "",
      sort_order: String(row.sort_order ?? 0),
      is_active: row.is_active !== false,
    });
    setFormError(null);
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setFormError(null);
  }

  function updateField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function saveForm(event) {
    event.preventDefault();
    setFormError(null);
    const orgAtSave = scopeOrganizationId;
    if (!orgAtSave) {
      setFormError("Organisation context is missing.");
      return;
    }
    if (
      drawerMode !== "create" &&
      !rows.some((row) => String(row.id) === String(editingId))
    ) {
      setFormError("This size is not in the current organisation.");
      return;
    }
    if (scopeOrgRef.current !== orgAtSave) {
      setFormError("Organisation changed. Reload sizes and try again.");
      return;
    }
    setSaving(true);
    const body = {
      size_label: form.size_label.trim(),
      sort_order: Number(form.sort_order) || 0,
      is_active: Boolean(form.is_active),
    };
    try {
      if (drawerMode === "create") {
        await apiRequest(adminPath("/product-sizes"), { method: "POST", body });
      } else {
        await apiRequest(adminPath(`/product-sizes/${editingId}`), { method: "PUT", body });
      }
      await loadData();
      closeDrawer();
      toast.success(drawerMode === "create" ? "Size added" : "Size updated");
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function deleteRow(row) {
    const orgAtDelete = scopeOrganizationId;
    const ok = await confirm({
      title: "Delete product size",
      message: `Delete size "${row.size_label}"? Styles that already use this label keep their stored size until edited.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok || scopeOrgRef.current !== orgAtDelete) return;
    if (!rowsForActiveOrganization([row], orgAtDelete).length) return;
    try {
      await apiRequest(adminPath(`/product-sizes/${row.id}`), { method: "DELETE" });
      if (editingId === row.id) closeDrawer();
      await loadData();
      toast.success(`"${row.size_label}" deleted`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Delete failed");
    }
  }

  if (!styleSizeCatalogue) {
    return (
      <CatalogPageShell
        title="Product sizes"
        subtitle="Available only when the organisation uses Size setup"
      >
        <div className={`${TABLE_SHELL_CLASS} p-8 text-sm text-slate-500`}>
          Product sizes are for Size setup catalogues. Switch the organisation to Size setup in
          platform configuration to manage this list.
        </div>
      </CatalogPageShell>
    );
  }

  return (
    <CatalogPageShell
      title="Product sizes"
      subtitle="Sizes available when registering styles (e.g. 18–36)"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className={SECONDARY_BTN_CLASS}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          {canCreate ? <PrimaryButton onClick={openCreateDrawer}>Add size</PrimaryButton> : null}
        </div>
      }
    >
      <div className={`${TABLE_SHELL_CLASS} ${listRefresh.contentClassName}`}>
        {tableLoading ? (
          <p className="p-8 text-sm text-slate-500">Loading product sizes…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW_CLASS}>
                  <th className="px-4 py-2.5">Size</th>
                  <th className="px-4 py-2.5">Sort order</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="w-[90px] px-4 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-12 text-center text-slate-500">
                      No sizes yet. Defaults appear when Size setup is enabled.
                    </td>
                  </tr>
                ) : (
                  sortedRows.map((row) => (
                    <tr key={row.id} className={TABLE_BODY_ROW_CLASS}>
                      <td className="px-4 py-3.5 font-medium text-slate-900">{row.size_label}</td>
                      <td className="px-4 py-3.5 text-slate-700">{row.sort_order ?? 0}</td>
                      <td className="px-4 py-3.5">
                        <ActiveBadge active={row.is_active !== false} />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex gap-1">
                          <IconButton label="Edit" onClick={() => openEditDrawer(row)}>
                            <PencilIcon />
                          </IconButton>
                          <IconButton label="Delete" danger onClick={() => void deleteRow(row)}>
                            <TrashIcon />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FormDrawer
        title={drawerTitle}
        open={drawerOpen}
        onClose={closeDrawer}
        onSubmit={saveForm}
        saving={saving}
        error={formError}
        submitLabel={drawerMode === "create" ? "Add size" : "Save changes"}
      >
        <Field label="Size label">
          <input
            type="text"
            value={form.size_label}
            onChange={(e) => updateField("size_label", e.target.value)}
            required
            maxLength={40}
            className={inputClassName()}
            placeholder="24"
          />
        </Field>
        <Field label="Sort order">
          <input
            type="number"
            value={form.sort_order}
            onChange={(e) => updateField("sort_order", e.target.value)}
            className={inputClassName()}
          />
        </Field>
        <div className="flex items-center justify-between border-t border-slate-200 pt-3">
          <span className="text-sm text-slate-900">Active</span>
          <button
            type="button"
            role="switch"
            aria-checked={form.is_active}
            onClick={() => updateField("is_active", !form.is_active)}
            className={`relative h-5 w-9 rounded-full transition ${
              form.is_active ? "bg-[#185FA5]" : "bg-slate-300"
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition ${
                form.is_active ? "translate-x-4" : ""
              }`}
            />
          </button>
        </div>
      </FormDrawer>
    </CatalogPageShell>
  );
}
