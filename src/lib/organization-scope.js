import { getStoredOrganization, getStoredUser } from "@/lib/auth-storage";

export const ORGANIZATION_CHANGED_EVENT = "centrix:organization-changed";

/** Stored organization id, if the session has one. */
export function activeOrganizationId() {
  const id = getStoredOrganization()?.id ?? getStoredUser()?.organization_id ?? null;
  if (id == null || id === "") return null;
  return String(id);
}

/**
 * Keep-alive screens should remount only when one known organization replaces
 * another. The first resolve from unknown → id is session hydrate, not a switch.
 */
export function shouldRemountForOrganizationChange(previousId, nextId) {
  if (previousId == null || previousId === "") return false;
  if (nextId == null || nextId === "") return false;
  return String(previousId) !== String(nextId);
}

export function notifyOrganizationChanged(organizationId) {
  if (typeof window === "undefined") return;
  const id =
    organizationId == null || organizationId === "" ? null : String(organizationId);
  window.dispatchEvent(
    new CustomEvent(ORGANIZATION_CHANGED_EVENT, {
      detail: { organizationId: id },
    }),
  );
}
