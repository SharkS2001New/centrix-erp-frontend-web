"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { tabEditTitle, useTabFormExit } from "@/hooks/use-tab-form-exit";
import { apiRequest, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";
import {
  fetchBranchesCached,
  fetchSuppliersCached,
  fetchUomsCached,
  fetchVatsCached,
} from "@/lib/reference-data-cache";
import { LpoFormFields, LpoFormShell } from "@/components/lpo/lpo-form";
import {
  buildLpoFullBody,
  isLpoHeaderComplete,
  lpoCanEdit,
  lpoHeaderToForm,
} from "@/components/lpo/lpo-shared";

export function LpoLpoNoEditScreen() {
  const params = useParams();
  const { user, isOrgWide, isOrgAdmin, capabilities } = useAuth();
  const vatEnabled = capabilities?.module_settings?.sales?.enable_vat !== false;
  const lpoNo = params.lpoNo;
  const { exitTo } = useTabFormExit(tabEditTitle("purchase order", `PO-${lpoNo}`));

  const [form, setForm] = useState(null);
  const [sourceBranchId, setSourceBranchId] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchAddress, setBranchAddress] = useState("");
  const [uoms, setUoms] = useState([]);
  const [vats, setVats] = useState([]);
  const [activeTab, setActiveTab] = useState("header");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [loading, setLoading] = useState(true);

  const uomById = useMemo(() => new Map(uoms.map((u) => [u.id, u])), [uoms]);
  const vatById = useMemo(() => new Map(vats.map((v) => [v.id, v])), [vats]);

  useEffect(() => {
    const orgId = user?.organization_id;
    Promise.all([
      apiRequest(`/lpo-mst/${lpoNo}/summary`, {
        searchParams:
          !isOrgWide() && user?.branch_id != null
            ? { branch_id: user.branch_id }
            : undefined,
      }),
      fetchSuppliersCached(orgId),
      fetchUomsCached(orgId),
      fetchVatsCached(orgId),
      fetchBranchesCached(orgId),
    ])
      .then(([detail, suppliersData, uomsData, vatsData, branchList]) => {
        if (!lpoCanEdit(detail.lpo)) {
          setFormError("This LPO cannot be edited after it has been sent to the supplier.");
          setForm(null);
          return;
        }
        setSourceBranchId(detail.lpo?.branch_id ?? null);
        const uomList = uomsData ?? [];
        const uomMap = new Map(uomList.map((u) => [u.id, u]));
        setForm(lpoHeaderToForm(detail.lpo, detail.lines, uomMap));
        setSuppliers(suppliersData ?? []);
        setUoms(uomList);
        setVats(vatsData ?? []);
        setBranches(Array.isArray(branchList) ? branchList : []);
      })
      .catch(() => setFormError("Failed to load purchase order."))
      .finally(() => setLoading(false));
  }, [isOrgWide, lpoNo, user?.branch_id, user?.organization_id]);

  useEffect(() => {
    const selected = branches.find((b) => String(b.id) === String(form?.branch_id));
    setBranchAddress(String(selected?.branch_address ?? "").trim());
  }, [branches, form?.branch_id]);

  async function save() {
    if (!form) return;
    if (!isLpoHeaderComplete(form)) {
      setFormError("Complete the LPO header before saving.");
      setActiveTab("header");
      return;
    }
    if (branches.length > 0 && !form.branch_id) {
      setFormError("Select the branch this purchase order is for.");
      setActiveTab("header");
      return;
    }
    const body = buildLpoFullBody(form);
    if (body.lines.length === 0) {
      setFormError("Add at least one product on the Order items tab.");
      setActiveTab("items");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await apiRequest(`/lpo-mst/${lpoNo}/full`, {
        method: "PUT",
        searchParams: sourceBranchId != null ? { branch_id: sourceBranchId } : undefined,
        body,
      });
      exitTo(`/lpo/${lpoNo}`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <LpoFormShell
      backHref={`/lpo/${lpoNo}`}
      backLabel="← Back to PO"
      title={`Edit PO-${lpoNo}`}
      subtitle="Updates lines and recalculates supplier amount owing"
    >
      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : form ? (
        <LpoFormFields
          form={form}
          onChange={setForm}
          suppliers={suppliers}
          branches={branches}
          canSelectBranch={Boolean(isOrgAdmin?.())}
          uomById={uomById}
          vatById={vatById}
          costPriceIncludesVat={form.cost_price_includes_vat !== false}
          vatEnabled={vatEnabled}
          branchAddress={branchAddress}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          cancelHref={`/lpo/${lpoNo}`}
          saving={saving}
          headerError={formError}
          onHeaderError={setFormError}
          onSaveLpo={save}
        />
      ) : (
        <p className="text-sm text-red-600">{formError}</p>
      )}
    </LpoFormShell>
  );
}
