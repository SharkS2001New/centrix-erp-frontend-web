"use client";

import { Fragment, useState } from "react";
import { useAuth } from "@/contexts/auth-context";
import { shouldRemountForOrganizationChange } from "@/lib/organization-scope";

/**
 * Remounts keep-alive screens when the signed-in organization changes so lists,
 * carts, and drafts from the previous organization cannot stay on screen.
 */
export function OrganizationScopeReset({ children }) {
  const { organization, user } = useAuth();
  const organizationId = organization?.id ?? user?.organization_id ?? null;
  const [seenId, setSeenId] = useState(organizationId);
  const [scopeKey, setScopeKey] = useState(0);

  if (organizationId != null && seenId == null) {
    setSeenId(organizationId);
  } else if (shouldRemountForOrganizationChange(seenId, organizationId)) {
    setSeenId(organizationId);
    setScopeKey((key) => key + 1);
  }

  return <Fragment key={scopeKey}>{children}</Fragment>;
}
