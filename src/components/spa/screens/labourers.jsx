"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api";
import { toast } from "@/lib/toast";
import {
  Badge,
  Button,
  Empty,
  Field,
  Modal,
  PageHeader,
  SpaSearch,
  Table,
  inputClass,
  primaryLinkClass,
} from "@/components/spa/ui";

function mapLaborer(row) {
  return {
    id: Number(row.id),
    fullName: String(row.full_name || ""),
    phone: String(row.phone || ""),
    active: row.is_active !== false && row.is_active !== 0,
  };
}

export function ServiceLaborersScreen() {
  const [laborers, setLaborers] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ fullName: "", phone: "" });

  const loadLaborers = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await apiRequest("/sales/service-laborers", {
        searchParams: { include_inactive: 1 },
      });
      if (!Array.isArray(response?.data)) {
        throw new Error("Unexpected service labourers response.");
      }
      setLaborers(response.data.map(mapLaborer));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load labourers.";
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLaborers();
  }, [loadLaborers]);

  const visibleLaborers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return laborers.filter((laborer) =>
      !term ||
      laborer.fullName.toLowerCase().includes(term) ||
      laborer.phone.toLowerCase().includes(term),
    );
  }, [laborers, search]);

  function startCreate() {
    setEditing(null);
    setForm({ fullName: "", phone: "" });
    setModalOpen(true);
  }

  function startEdit(laborer) {
    setEditing(laborer);
    setForm({ fullName: laborer.fullName, phone: laborer.phone });
    setModalOpen(true);
  }

  async function save(event) {
    event.preventDefault();
    const fullName = form.fullName.trim();
    if (!fullName) {
      toast.error("Enter the labourer name.");
      return;
    }
    setSaving(true);
    try {
      const endpoint = editing
        ? `/sales/service-laborers/${editing.id}`
        : "/sales/service-laborers";
      await apiRequest(endpoint, {
        method: editing ? "PATCH" : "POST",
        body: { full_name: fullName, phone: form.phone.trim() || null },
      });
      toast.success(editing ? "Labourer updated." : "Labourer added.");
      setModalOpen(false);
      setEditing(null);
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save labourer.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(laborer) {
    try {
      await apiRequest(`/sales/service-laborers/${laborer.id}`, { method: "DELETE" });
      toast.success("Labourer deactivated.");
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not deactivate labourer.");
    }
  }

  async function activate(laborer) {
    try {
      await apiRequest(`/sales/service-laborers/${laborer.id}`, {
        method: "PATCH",
        body: { is_active: true },
      });
      toast.success("Labourer activated.");
      await loadLaborers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not activate labourer.");
    }
  }

  return (
    <div>
      <PageHeader title="Service labourers" detail="Manage the people selectable when a service is sold. These records are separate from HR employees.">
        <button type="button" className={primaryLinkClass} onClick={startCreate}>Add labourer</button>
      </PageHeader>
      <div className="mb-4">
        <SpaSearch aria-label="Search labourers" placeholder="Search name or phone" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {loading ? (
        <p className="theme-subtext py-8 text-center text-sm">Loading labourers…</p>
      ) : loadError ? (
        <Empty
          title="Could not load labourers"
          detail={loadError}
          action={<Button variant="ghost" onClick={() => void loadLaborers()}>Try again</Button>}
        />
      ) : visibleLaborers.length === 0 ? (
        <Empty
          title={laborers.length ? "No matching labourers" : "No labourers registered"}
          detail={laborers.length ? "Try another name or phone number." : "Add a service labourer to make them selectable in POS service sales."}
          action={!laborers.length ? <button type="button" className={primaryLinkClass} onClick={startCreate}>Add labourer</button> : null}
        />
      ) : (
        <Table
          columns={["Name", "Phone", "Status", ""]}
          rows={visibleLaborers}
          rowKey={(laborer) => laborer.id}
          card={(laborer) => (
            <>
              <p className="theme-heading font-semibold">{laborer.fullName}</p>
              <p className="theme-subtext mt-1 text-sm">{laborer.phone || "No phone number"}</p>
              <div className="mt-3 flex items-center justify-between">
                <Badge tone={laborer.active ? "green" : "slate"}>{laborer.active ? "Active" : "Inactive"}</Badge>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => startEdit(laborer)}>Edit</Button>
                  {laborer.active ? <Button variant="danger" onClick={() => void deactivate(laborer)}>Deactivate</Button> : null}
                  {!laborer.active ? <Button variant="teal" onClick={() => void activate(laborer)}>Activate</Button> : null}
                </div>
              </div>
            </>
          )}
          render={(laborer) => (
            <tr key={laborer.id} className="border-b border-slate-50">
              <td className="px-4 py-3 font-medium">{laborer.fullName}</td>
              <td className="px-4 py-3">{laborer.phone || "—"}</td>
              <td className="px-4 py-3"><Badge tone={laborer.active ? "green" : "slate"}>{laborer.active ? "Active" : "Inactive"}</Badge></td>
              <td className="px-4 py-3 text-right">
                <Button variant="ghost" onClick={() => startEdit(laborer)}>Edit</Button>
                {laborer.active ? <Button className="ml-2" variant="danger" onClick={() => void deactivate(laborer)}>Deactivate</Button> : null}
                {!laborer.active ? <Button className="ml-2" variant="teal" onClick={() => void activate(laborer)}>Activate</Button> : null}
              </td>
            </tr>
          )}
        />
      )}
      {modalOpen ? (
        <Modal title={editing ? "Edit labourer" : "Add labourer"} onClose={() => setModalOpen(false)}>
          <form onSubmit={save} className="space-y-4">
            <Field label="Full name">
              <input className={inputClass} value={form.fullName} onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))} autoFocus required maxLength={150} />
            </Field>
            <Field label="Phone (optional)">
              <input className={inputClass} type="tel" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} maxLength={50} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save labourer"}</Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
