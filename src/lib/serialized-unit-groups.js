/**
 * Drop devices that belong to a different branch.
 * Units with no branch id are kept — the request was already branch-scoped.
 * An empty branch never returns devices.
 */
export function filterSerializedUnitsToBranch(units, branchId) {
  if (branchId == null || String(branchId).trim() === "") return [];
  const expected = String(branchId);
  return (Array.isArray(units) ? units : []).filter((unit) => {
    const unitBranch = unit?.branch_id ?? unit?.branch?.id ?? null;
    if (unitBranch == null || String(unitBranch).trim() === "") return true;
    return String(unitBranch) === expected;
  });
}

export function groupSerializedUnitsByAssignedUser(units) {
  const groups = new Map();

  for (const unit of Array.isArray(units) ? units : []) {
    const userId = unit.assigned_user_id == null ? "unassigned" : String(unit.assigned_user_id);
    const assignedUser = unit.assigned_user ?? {};
    const name =
      assignedUser.name ||
      assignedUser.username ||
      (userId === "unassigned" ? "Unassigned" : `User ${userId}`);
    const group = groups.get(userId) ?? { userId, name, units: [] };
    group.units.push(unit);
    groups.set(userId, group);
  }

  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function normalizeImeiSearch(value) {
  return String(value ?? "").replace(/\D/g, "");
}

export function hasInsufficientImeiSearchDigits(value) {
  return String(value ?? "").trim().length > 0 && normalizeImeiSearch(value).length < 4;
}
