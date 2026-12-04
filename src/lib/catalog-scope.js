/** Catalog scope helpers for org vs branch product ownership. */

import { selectedGlobalBranchId } from "@/lib/global-branch";

export function catalogMetaFromCapabilities(capabilities) {
  return capabilities?.catalog ?? {
    multi_branch: false,
    branch_count: 1,
    head_office_branch_id: null,
    default_branch_id: null,
  };
}

export function isMultiBranchCatalog(capabilities) {
  return Boolean(catalogMetaFromCapabilities(capabilities).multi_branch);
}

export function activeProductBranches(branches) {
  return (Array.isArray(branches) ? branches : []).filter(
    (branch) => branch?.is_active !== false && branch?.is_active !== 0,
  );
}

export function canSelectProductCatalogScope(canSwitchBranches, branches) {
  return Boolean(canSwitchBranches && activeProductBranches(branches).length > 1);
}

export function productScopeLabel(product) {
  if (product?.catalog_scope === "branch" || product?.branch_id) {
    const branch = product?.branch;
    if (branch?.branch_name) {
      return branch.branch_name;
    }
    return "Branch only";
  }
  return "All branches";
}

export function defaultProductCatalogScope(_capabilities) {
  return "branch";
}

export function defaultProductBranchId(
  capabilities,
  user,
  branches = [],
  globalBranchId = selectedGlobalBranchId(),
) {
  const list = activeProductBranches(branches);
  const isAdmin = Boolean(user?.is_admin || user?.is_super_admin);
  const orgWide =
    isAdmin ||
    (capabilities?.access_scope ?? user?.access_scope ?? "org") === "org";
  if (isAdmin && globalBranchId && list.some((branch) => String(branch.id) === String(globalBranchId))) {
    return String(globalBranchId);
  }
  if (!isAdmin && user?.branch_id != null) {
    return String(user.branch_id);
  }
  if (list.length === 1) return String(list[0].id);
  if (isAdmin && orgWide && list.length > 1) {
    return "";
  }
  const meta = catalogMetaFromCapabilities(capabilities);
  const defaultBranchId = meta.default_branch_id ?? meta.head_office_branch_id;
  return list.some((branch) => String(branch.id) === String(defaultBranchId))
    ? String(defaultBranchId)
    : "";
}
