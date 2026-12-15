"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest, ApiError } from "@/lib/api";
import { useAdminApi } from "@/contexts/admin-api-context";
import { useAuth } from "@/contexts/auth-context";
import {
  invalidateTabAwareDataLoad,
  markTabAwareDataLoaded,
  useTabAwareDataLoad,
  useTabPaneActive,
} from "@/contexts/tab-pane-activity-context";
import { AdminBreadcrumb } from "@/components/admin/admin-breadcrumb";
import { PermissionMatrix } from "@/components/admin/permission-matrix";
import {
  CatalogPageShell,
  Field,
  FormDrawer,
  IconButton,
  PrimaryButton,
  TrashIcon,
  inputClassName,
  workspaceCardClassName,
} from "@/components/catalog/catalog-shared";
import { CatalogListExport } from "@/components/catalog/catalog-list-export";
import { ROLE_EXPORT_COLUMNS } from "@/lib/catalog-list-exports";
import { notifyError, notifySuccess } from "@/lib/notify";
import { normalizeRoleId, permissionIdSet } from "@/lib/permission-ids";
import { filterPermissionMatrixForCapabilities } from "@/lib/permission-matrix-filters";
import { isRoleAssignedDeletionError } from "@/lib/role-errors";
import { useConfirm } from "@/lib/use-confirm";
import { clearTabPaneCache, readTabPaneCache, writeTabPaneCache } from "@/lib/tab-pane-session-cache";
import { P } from "@/lib/permission-codes";

const CACHE_SLOT = "admin-roles";

export function AdminRolesScreen({ basePath = "/admin" }) {
  const confirm = useConfirm();
  const { adminPath } = useAdminApi();
  const { refreshCapabilities, capabilities, hasPermission } = useAuth();
  const { paneHref } = useTabPaneActive();
  const cachedBundle = paneHref ? readTabPaneCache(paneHref, CACHE_SLOT) : null;

  // Driving School manages its own role permissions; gate the editor with driving.roles.*.
  const permissionPrefix = basePath === "/driving-school" ? "driving" : null;
  const allowed = useCallback(
    (action) =>
      permissionPrefix
        ? hasPermission?.(`${permissionPrefix}.roles.${action}`)
        : hasPermission?.(P.admin.roles.edit),
    [permissionPrefix, hasPermission],
  );
  const canCreate = allowed("create");
  const canEdit = allowed("edit");
  const canDelete = allowed("delete");
  const breadcrumbLabel = permissionPrefix === "driving"
    ? "Driving School"
    : basePath === "/spa/admin" ? "SPA & Kinyozi" : "Administration";

  const [roles, setRoles] = useState(() => (cachedBundle ? cachedBundle.roles ?? [] : []));
  const [permissionGroups, setPermissionGroups] = useState(() =>
    cachedBundle ? cachedBundle.permissionGroups ?? [] : [],
  );
  const [permissionApplications, setPermissionApplications] = useState(() =>
    cachedBundle ? cachedBundle.permissionApplications ?? [] : [],
  );
  const [industryLabel, setIndustryLabel] = useState(() =>
    cachedBundle ? cachedBundle.industryLabel ?? null : null,
  );
  const [selectedRoleId, setSelectedRoleId] = useState(() =>
    cachedBundle ? cachedBundle.selectedRoleId ?? null : null,
  );
  const [assignedIds, setAssignedIds] = useState(() => new Set());
  const [loading, setLoading] = useState(
    () => !(cachedBundle && (cachedBundle.roles?.length || cachedBundle.permissionGroups?.length)),
  );
  const [saving, setSaving] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [roleName, setRoleName] = useState("");
  const [formError, setFormError] = useState(null);
  const initialRolePicked = useRef(Boolean(cachedBundle?.selectedRoleId));

  const selectedRole = useMemo(
    () => roles.find((r) => normalizeRoleId(r.id) === selectedRoleId) ?? null,
    [roles, selectedRoleId],
  );

  const loadRoles = useCallback(async () => {
    const res = await apiRequest(adminPath("/roles"), {
      searchParams: { per_page: 200 },
      loading: false,
    });
    return res.data ?? [];
  }, [adminPath]);

  const capabilitiesRef = useRef(capabilities);
  useEffect(() => {
    capabilitiesRef.current = capabilities;
  }, [capabilities]);

  const loadPermissionsCatalog = useCallback(async () => {
    const res = await apiRequest(adminPath("/roles/permissions/matrix"), { loading: false });
    const caps = capabilitiesRef.current;
    const capsIndustry =
      caps?.industry ??
      (caps?.deployment_profile === "hotel_bar" ? "hospitality" : null);
    if (capsIndustry && res.industry && capsIndustry !== res.industry) {
      notifyError(
        `Permission matrix industry (${res.industry}) does not match this organization (${capsIndustry}). Refresh and try again.`,
      );
      setPermissionApplications([]);
      setPermissionGroups([]);
      return { applications: [], groups: [], industryLabel: null };
    }
    const filtered = filterPermissionMatrixForCapabilities(
      {
        applications: res.applications ?? [],
        groups: res.groups ?? [],
      },
      caps,
    );
    setPermissionApplications(filtered.applications);
    setPermissionGroups(filtered.groups);
    let nextIndustryLabel = permissionPrefix === "driving" ? "Driving School" : null;
    if (!nextIndustryLabel && res.industry) {
      nextIndustryLabel =
        res.industry === "hospitality"
          ? "Hotel & Hospitality"
          : res.industry === "commerce"
            ? "Retail & Distribution"
            : res.industry === "spa"
              ? "SPA & Kinyozi"
              : res.industry === "driving"
                ? "Driving School"
                : res.industry;
    }
    if (nextIndustryLabel) setIndustryLabel(nextIndustryLabel);
    return {
      applications: filtered.applications,
      groups: filtered.groups,
      industryLabel: nextIndustryLabel,
    };
  }, [adminPath, permissionPrefix]);

  const loadRolePermissions = useCallback(async (roleId) => {
    const id = normalizeRoleId(roleId);
    if (id == null) {
      setAssignedIds(new Set());
      return;
    }
    const res = await apiRequest(adminPath(`/roles/${id}/permissions`), { loading: false });
    setAssignedIds(permissionIdSet(res.permission_ids));
  }, [adminPath]);

  const depsKey = `${adminPath("/roles")}|bootstrap`;

  const selectedRoleIdRef = useRef(selectedRoleId);
  useEffect(() => {
    selectedRoleIdRef.current = selectedRoleId;
  }, [selectedRoleId]);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    try {
      // Roles list + matrix in parallel. Select the first role as soon as the list
      // returns so the role-permissions effect overlaps the matrix request.
      const rolesPromise = loadRoles();
      const matrixPromise = loadPermissionsCatalog();
      const list = await rolesPromise;
      setRoles(list);

      let nextSelected = selectedRoleIdRef.current;
      if (!initialRolePicked.current && list.length > 0) {
        initialRolePicked.current = true;
        nextSelected = normalizeRoleId(list[0].id);
        setSelectedRoleId(nextSelected);
        selectedRoleIdRef.current = nextSelected;
      }

      const matrix = await matrixPromise;
      writeTabPaneCache(paneHref, CACHE_SLOT, {
        roles: list,
        permissionGroups: matrix?.groups ?? [],
        permissionApplications: matrix?.applications ?? [],
        industryLabel: matrix?.industryLabel ?? null,
        selectedRoleId: nextSelected,
      });
      markTabAwareDataLoaded(paneHref, depsKey);
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Failed to load roles");
    } finally {
      setLoading(false);
    }
  }, [loadRoles, loadPermissionsCatalog, paneHref, depsKey]);

  const hasData = roles.length > 0 || permissionGroups.length > 0;
  useTabAwareDataLoad(bootstrap, {
    depsKey,
    hasData,
    softEvictMs: 30_000,
  });

  useEffect(() => {
    if (selectedRoleId == null) return;
    loadRolePermissions(selectedRoleId).catch((e) => {
      notifyError(e instanceof ApiError ? e.message : "Failed to load role permissions");
    });
  }, [selectedRoleId, loadRolePermissions]);

  function togglePermission(permissionId) {
    const id = Number(permissionId);
    if (!Number.isFinite(id)) return;
    setAssignedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleManyPermissionIds(permissionIds, checked) {
    setAssignedIds((prev) => {
      const next = new Set(prev);
      for (const raw of permissionIds) {
        const id = Number(raw);
        if (!Number.isFinite(id)) continue;
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function savePermissions() {
    const roleId = normalizeRoleId(selectedRoleId);
    if (roleId == null) return;
    setSaving(true);
    try {
      const res = await apiRequest(adminPath(`/roles/${roleId}/permissions`), {
        method: "PUT",
        body: { permission_ids: [...assignedIds] },
      });
      setAssignedIds(permissionIdSet(res.permission_ids));
      notifySuccess("Permissions saved.");
      // Force so admins/staff picking up role changes don't sit on a 90s cached map.
      await refreshCapabilities({ force: true });
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Failed to save permissions");
    } finally {
      setSaving(false);
    }
  }

  async function deleteRole(role) {
    const target = role ?? selectedRole;
    if (!target) return;
    const roleId = normalizeRoleId(target.id);
    if (roleId == null) return;

    const count = target.users_count ?? 0;
    if (count > 0) {
      notifyError(`Cannot delete "${target.role_name}" — ${count} user(s) are still assigned. Reassign them first.`);
      return;
    }
    const ok = await confirm({
      title: "Delete role",
      message: `Delete role "${target.role_name}"? This cannot be undone.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;

    setSaving(true);
    try {
      await apiRequest(adminPath(`/roles/${roleId}`), { method: "DELETE" });
      const list = await loadRoles();
      setRoles(list);
      const nextId = list[0] ? normalizeRoleId(list[0].id) : null;
      setSelectedRoleId(nextId);
      if (nextId == null) setAssignedIds(new Set());
      clearTabPaneCache(paneHref, CACHE_SLOT);
      invalidateTabAwareDataLoad(paneHref);
      notifySuccess(`Role "${target.role_name}" deleted.`);
    } catch (e) {
      if (isRoleAssignedDeletionError(e)) {
        notifyError(
          `Cannot delete "${target.role_name}" — one or more users are still assigned. Reassign them first.`,
        );
        try {
          setRoles(await loadRoles());
        } catch (refreshError) {
          notifyError(
            refreshError instanceof ApiError ? refreshError.message : "Failed to refresh roles",
          );
        }
        clearTabPaneCache(paneHref, CACHE_SLOT);
        invalidateTabAwareDataLoad(paneHref);
      } else {
        notifyError(e instanceof ApiError ? e.message : "Failed to delete role");
      }
    } finally {
      setSaving(false);
    }
  }

  async function createRole(e) {
    e.preventDefault();
    if (!roleName.trim()) {
      setFormError("Role name is required.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const role = await apiRequest(adminPath("/roles"), {
        method: "POST",
        body: { role_name: roleName.trim(), scope: "branch", is_active: true },
      });
      setDrawerOpen(false);
      setRoleName("");
      const list = await loadRoles();
      setRoles(list);
      setSelectedRoleId(normalizeRoleId(role.id));
      setAssignedIds(new Set());
      clearTabPaneCache(paneHref, CACHE_SLOT);
      invalidateTabAwareDataLoad(paneHref);
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "Failed to create role");
    } finally {
      setSaving(false);
    }
  }

  return (
    <CatalogPageShell
      title="Roles & permissions"
      subtitle={
        industryLabel || capabilities?.industry_label
          ? `Assign feature-level access for ${industryLabel || capabilities.industry_label}.`
          : "Assign feature-level access per link and action."
      }
      action={
        <div className="flex flex-wrap items-center gap-2">
          <CatalogListExport
            title="Roles"
            apiPath="/roles"
            columns={ROLE_EXPORT_COLUMNS}
            totalCount={roles.length}
            getSearchParams={() => ({ per_page: 200 })}
            disabled={loading}
          />
          <PrimaryButton type="button" onClick={() => setDrawerOpen(true)} disabled={!canCreate}>
            Create role
          </PrimaryButton>
        </div>
      }
    >
      <AdminBreadcrumb
        items={[{ label: breadcrumbLabel, href: basePath }, { label: "Roles & permissions" }]}
      />

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <div className={workspaceCardClassName}>
          <p className="theme-subtext border-b border-[var(--theme-border)] px-4 py-3 text-xs font-semibold uppercase tracking-wide">
            Roles
          </p>
          <ul className="divide-y divide-[var(--theme-border)]">
            {loading ? (
              <li className="theme-subtext px-4 py-6 text-sm">Loading…</li>
            ) : (
              roles.map((role) => {
                const roleId = normalizeRoleId(role.id);
                return (
                  <li key={roleId ?? role.id} className="flex items-center">
                    <button
                      type="button"
                      onClick={() => setSelectedRoleId(roleId)}
                      className={`min-w-0 flex-1 px-4 py-3 text-left text-sm transition ${
                        selectedRoleId === roleId ? "theme-list-item-active" : "theme-list-item"
                      }`}
                    >
                      {role.role_name}
                    </button>
                    <IconButton
                      label="Delete role"
                      danger
                      onClick={() => deleteRole(role)}
                      disabled={!canDelete || (role.users_count ?? 0) > 0 || saving}
                    >
                      <TrashIcon />
                    </IconButton>
                  </li>
                );
              })
            )}
          </ul>
        </div>

        <div className={workspaceCardClassName}>
          {selectedRole ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--theme-border)] px-5 py-4">
                <div>
                  <h2 className="theme-heading text-[15px] font-medium">Role: {selectedRole.role_name}</h2>
                  <p className="theme-subtext mt-0.5 text-sm">
                    Users assigned: {selectedRole.users_count ?? 0}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canDelete ? (
                    <button
                      type="button"
                      onClick={() => deleteRole()}
                      disabled={saving || (selectedRole.users_count ?? 0) > 0}
                      title={
                        (selectedRole.users_count ?? 0) > 0
                          ? "Reassign users before deleting this role"
                          : "Delete role"
                      }
                      className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Delete role
                    </button>
                  ) : null}
                  {canEdit ? (
                    <PrimaryButton type="button" onClick={savePermissions} disabled={saving} showIcon={false}>
                      {saving ? "Saving…" : "Save permissions"}
                    </PrimaryButton>
                  ) : null}
                </div>
              </div>

              <div className="overflow-x-auto p-5">
                <p className="theme-subtext mb-3 text-xs font-semibold uppercase tracking-wide">
                  Permissions by application & module
                </p>
                <PermissionMatrix
                  applications={permissionApplications}
                  groups={permissionGroups}
                  assignedIds={assignedIds}
                  onToggle={canEdit ? togglePermission : () => {}}
                  onToggleMany={canEdit ? toggleManyPermissionIds : () => {}}
                />
              </div>
            </>
          ) : (
            <p className="theme-subtext px-5 py-8 text-sm">Select a role to manage permissions.</p>
          )}
        </div>
      </div>

      <FormDrawer
        title="Create role"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSubmit={createRole}
        saving={saving}
        error={formError}
        submitLabel="Create role"
      >
        <Field label="Role name">
          <input
            className={inputClassName()}
            value={roleName}
            onChange={(e) => setRoleName(e.target.value)}
            required
          />
        </Field>
      </FormDrawer>
    </CatalogPageShell>
  );
}
