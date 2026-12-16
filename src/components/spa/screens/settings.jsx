"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/toast";
import { useAuth } from "@/contexts/auth-context";
import { SPA_BUSINESS_TYPES, businessLabel, featuresFor, normalizeSpaTypes } from "@/lib/spa/format";
import { useSpa } from "@/lib/spa/store";
import { Button, Card, Field, PageHeader, inputClass, pillClass, textAreaClass } from "@/components/spa/ui";

const TABS = ["Profile", "Branches", "Features", "Hours", "Receipt", "Tax", "Payments", "Administration"];
const FEATURES = [
  ["rooms", "Treatment rooms", "Room assignment on appointments."],
  ["packages", "Packages", "Multi-session packages."],
  ["sessions", "Session tracking", "Therapist session notes on the calendar."],
  ["chairs", "Barber chairs", "Chair assignment for kinyozi bookings."],
  ["walkIns", "Walk-ins", "A waiting queue on the appointment day."],
  ["combos", "Service combos", "Combined services on the menu and on POS/SALE."],
];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function SettingsScreen({ embedded = false }) {
  const { isOrgAdmin } = useAuth();
  const canSwitchBranches = Boolean(isOrgAdmin?.());
  const spa = useSpa();
  const [tab, setTab] = useState("Profile");
  const [profile, setProfile] = useState(spa.profile);
  const [branchName, setBranchName] = useState("");
  const [hours, setHours] = useState(spa.hours);

  useEffect(() => {
    if (!spa.ready) return;
    setProfile(spa.profile);
    setHours(spa.hours);
  }, [spa.ready, spa.profile, spa.hours]);

  return (
    <div>
      {embedded ? null : <PageHeader title="SPA, Salon & Kinyozi" detail={`${businessLabel()} · ${spa.branch}`} />}
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.filter((item) => item !== "Branches" || canSwitchBranches).map((item) => (
          <button key={item} type="button" className={pillClass(tab === item)} onClick={() => setTab(item)}>{item}</button>
        ))}
      </div>
      {tab === "Profile" ? (
        <Card className="max-w-xl space-y-3">
          <Field label="Shop type">
            <div className="grid gap-2 sm:grid-cols-2">
              {SPA_BUSINESS_TYPES.map((item) => {
                const selected = normalizeSpaTypes(spa.businessTypes?.length ? spa.businessTypes : spa.businessType);
                const on = selected.includes(item.id);
                return (
                  <label key={item.id} className="theme-border flex items-start gap-2 rounded-lg border px-3 py-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={on}
                      onChange={(event) => {
                        const current = selected.length === 4 && !spa.businessTypes?.length
                          ? [...selected]
                          : (spa.businessTypes?.length ? [...spa.businessTypes] : [...selected]);
                        const next = event.target.checked
                          ? [...new Set([...current, item.id])]
                          : current.filter((id) => id !== item.id);
                        if (!next.length) {
                          toast.error("Keep at least one shop type.");
                          return;
                        }
                        spa.saveBusinessTypes(next)
                          .then(() => toast.success("Shop type saved."))
                          .catch((error) => toast.error(error instanceof Error ? error.message : "Could not save the shop type."));
                      }}
                    />
                    <span>
                      <span className="theme-heading font-medium">{item.label}</span>
                      <span className="theme-subtext mt-0.5 block text-xs">{item.staff} · {item.resource}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </Field>
          <Field label="Business name"><input className={inputClass} value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} /></Field>
          <Field label="Phone"><input className={inputClass} value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} /></Field>
          <Field label="Email"><input className={inputClass} value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })} /></Field>
          <Field label="Address"><input className={inputClass} value={profile.address} onChange={(event) => setProfile({ ...profile, address: event.target.value })} /></Field>
          <Field label="KRA PIN"><input className={inputClass} value={profile.pin} onChange={(event) => setProfile({ ...profile, pin: event.target.value })} /></Field>
          <Button onClick={() => { const error = spa.saveProfile(profile); if (error) toast.error(error); else toast.success("Profile saved."); }}>Save profile</Button>
        </Card>
      ) : null}
      {tab === "Branches" && canSwitchBranches ? (
        <Card className="max-w-xl">
          <p className="theme-subtext mb-3 text-sm">Organisation branches, phones, and addresses are managed in the SPA workspace <Link className="font-medium text-[var(--theme-accent-text)]" href="/spa/admin/branches">Administration → Branches</Link>. The list below is which shop POS/SALE is using.</p>
          <ul className="space-y-2 text-sm">{spa.branches.map((branch) => <li key={branch} className="flex justify-between"><span>{branch}</span>{branch === spa.branch ? <span className="text-[var(--theme-accent-text)]">Current</span> : <button type="button" className="text-[var(--theme-accent-text)]" onClick={() => spa.setBranch(branch)}>Use</button>}</li>)}</ul>
          <form className="mt-4 flex gap-2" onSubmit={(event) => { event.preventDefault(); const error = spa.addBranch(branchName); if (error) toast.error(error); else { toast.success("Branch added."); setBranchName(""); } }}>
            <input className={inputClass} aria-label="New branch" value={branchName} onChange={(event) => setBranchName(event.target.value)} placeholder="Branch name" />
            <Button type="submit">Add</Button>
          </form>
        </Card>
      ) : null}
      {tab === "Features" ? (
        <Card className="max-w-xl space-y-3">
          <p className="theme-subtext text-sm">The business type sets the starting tools. Turn individual tools on or off for this shop.</p>
          {FEATURES.map(([key, label, detail]) => (
            <label key={key} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={Boolean(spa.features[key])}
                onChange={(event) => spa.saveFeatures({ ...(spa.featureOverrides || {}), [key]: event.target.checked })}
              />
              <span>
                <span className="theme-heading font-medium">{label}</span>
                <span className="theme-subtext mt-0.5 block text-xs">{detail}{featuresFor(spa.businessType)[key] ? "" : " Off until enabled in Features."}</span>
              </span>
            </label>
          ))}
        </Card>
      ) : null}
      {tab === "Hours" ? (
        <Card className="max-w-xl space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Opens"><input className={inputClass} type="time" value={hours.open} onChange={(event) => setHours({ ...hours, open: event.target.value })} /></Field>
            <Field label="Closes"><input className={inputClass} type="time" value={hours.close} onChange={(event) => setHours({ ...hours, close: event.target.value })} /></Field>
          </div>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((day) => (
              <label key={day} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={hours.days.includes(day)} onChange={(event) => setHours((current) => ({ ...current, days: event.target.checked ? [...current.days, day] : current.days.filter((item) => item !== day) }))} />{day}</label>
            ))}
          </div>
          <Button onClick={() => { spa.saveHours(hours); toast.success("Working hours saved."); }}>Save hours</Button>
        </Card>
      ) : null}
      {tab === "Receipt" ? (
        <Card className="max-w-xl space-y-3">
          <Field label="Footer"><textarea className={textAreaClass} rows={3} value={spa.receipt.footer} onChange={(event) => spa.saveReceipt({ footer: event.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={spa.receipt.showPin} onChange={(event) => spa.saveReceipt({ showPin: event.target.checked })} /> Show KRA PIN on receipts</label>
        </Card>
      ) : null}
      {tab === "Tax" ? (
        <Card className="max-w-sm space-y-3">
          <Field label="Tax rate %"><input className={inputClass} type="number" min="0" max="100" defaultValue={spa.taxRate} onBlur={(event) => { spa.saveTax(event.target.value); toast.success("Tax rate saved."); }} /></Field>
          <p className="text-xs text-slate-500">Applied on POS/SALE after discounts. Leave at 0 when prices already include tax.</p>
        </Card>
      ) : null}
      {tab === "Payments" ? (
        <Card className="max-w-sm space-y-3">
          {["cash", "mpesa", "card"].map((method) => (
            <label key={method} className="flex items-center gap-2 text-sm capitalize">
              <input type="checkbox" checked={spa.payments[method] !== false} onChange={(event) => spa.savePayments({ ...spa.payments, [method]: event.target.checked })} />
              {method === "mpesa" ? "M-Pesa" : method}
            </label>
          ))}
          <p className="text-xs text-slate-500">These choices only change what POS/SALE offers. They do not connect a payment gateway.</p>
        </Card>
      ) : null}
      {tab === "Administration" ? (
        <Card className="max-w-xl">
          <p className="theme-subtext text-sm">Manage real organization users, roles, branches, and company details here. These settings are shared with the rest of the ERP.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link className="theme-secondary-btn rounded-lg px-3 py-2 text-sm" href="/spa/admin/users">Users</Link>
            <Link className="theme-secondary-btn rounded-lg px-3 py-2 text-sm" href="/spa/admin/roles">Roles & permissions</Link>
            <Link className="theme-secondary-btn rounded-lg px-3 py-2 text-sm" href="/spa/admin/branches">Branches</Link>
            <Link className="theme-secondary-btn rounded-lg px-3 py-2 text-sm" href="/spa/admin/company">Company profile</Link>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
