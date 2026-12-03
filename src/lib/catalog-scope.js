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

export function canSelectProductCatalogScope(isOrgWide, branches) {
  return Boolean(isOrgWide && activeProductBranches(branches).length > 1);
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
  const orgWide =
    Boolean(user?.is_admin || user?.is_super_admin) ||
    (capabilities?.access_scope ?? user?.access_scope ?? "org") === "org";
  if (globalBranchId && list.some((branch) => String(branch.id) === String(globalBranchId))) {
    return String(globalBranchId);
  }
  if (!orgWide && user?.branch_id) {
    return String(user.branch_id);
  }
  if (list.length === 1) return String(list[0].id);
  if (orgWide && list.length > 1) {
    return "";
  }
  const meta = catalogMetaFromCapabilities(capabilities);
  const defaultBranchId = meta.default_branch_id ?? meta.head_office_branch_id;
  return list.some((branch) => String(branch.id) === String(defaultBranchId))
    ? String(defaultBranchId)
    : "";
}
