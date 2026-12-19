"use client";

import { AdminBreadcrumb } from "@/components/admin/admin-breadcrumb";
import { AdminGuard } from "@/components/admin/admin-guard";
import { OrganizationSettingsContent } from "@/components/admin/organization-settings-content";
import { SettingsApiProvider } from "@/contexts/settings-api-context";
import { useAuth } from "@/contexts/auth-context";
import { TENANT_ORG_SETTINGS_SUBTITLE } from "@/lib/org-settings-access";
import { TenantProductAttributesPanel } from "@/components/admin/tenant-product-attributes-panel";

export function AdminSettingsScreen() {
  const { capabilities } = useAuth();

  return (
    <AdminGuard settingsOnly>
      <SettingsApiProvider apiPrefix="/erp/settings">
        <>
          <OrganizationSettingsContent
            capabilities={capabilities}
            tenantSelfService
            breadcrumbItems={[
              { label: "Administration", href: "/admin" },
              { label: "Organization settings" },
            ]}
            title="Organization settings"
            subtitle={TENANT_ORG_SETTINGS_SUBTITLE}
          />
          <div className="mx-auto mt-6 w-full max-w-7xl px-4 pb-8">
            <TenantProductAttributesPanel />
          </div>
        </>
      </SettingsApiProvider>
    </AdminGuard>
  );
}
