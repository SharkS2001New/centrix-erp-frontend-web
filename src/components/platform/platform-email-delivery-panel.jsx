"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { apiRequest, ApiError } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { PrimaryButton, SECONDARY_BTN_CLASS, SearchableSelect } from "@/components/catalog/catalog-shared";
import { SettingsSubTabBar } from "@/components/admin/settings-sub-tabs";
import {
  PLATFORM_MAIL_DEFAULTS,
  mailboxAccountLabel,
  platformMailFormFromApi,
  platformMailPayloadFromForm,
  suggestImapFromSmtp,
  isZohoMailHost,
} from "@/lib/platform-mail-settings";
import { publishPlatformMailUnread } from "@/lib/platform-mailbox-unread";
import { PLATFORM_INVOICE_DESIGN_TEMPLATES } from "@/lib/platform-invoices";
import { PLATFORM_EMAIL_PLACEHOLDERS } from "@/lib/platform-ai-compose";
import { PlatformAiEmailAssist } from "@/components/platform/platform-ai-email-assist";
import { useConfirm } from "@/lib/use-confirm";
import { PasswordInput } from "@/components/auth/password-input";

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500";

const EMAIL_TABS = [
  { id: "auth", label: "Notifications" },
  { id: "smtp", label: "Mailboxes" },
  { id: "imap", label: "IMAP (optional)" },
  { id: "templates", label: "Contracts & quotes" },
  { id: "renewals", label: "Renewals" },
];

function resolveEmailTab(tabId) {
  if (tabId === "notifications") return "auth";
  return EMAIL_TABS.some((t) => t.id === tabId) ? tabId : "smtp";
}

export function PlatformEmailDeliveryPanel() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const confirm = useConfirm();
  const activeEmailTab = resolveEmailTab(searchParams.get("email_tab"));

  const [form, setForm] = useState(() => platformMailFormFromApi(PLATFORM_MAIL_DEFAULTS));
  const [mailStats, setMailStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingAuth, setTestingAuth] = useState(false);
  const [testingRenewal, setTestingRenewal] = useState(false);
  const [testingImap, setTestingImap] = useState(false);
  const [imapTestResult, setImapTestResult] = useState(null);
  const [testTo, setTestTo] = useState("");
  const [authTestTo, setAuthTestTo] = useState("");
  const [renewalTestTo, setRenewalTestTo] = useState("");
  const [invoiceSavedTemplates, setInvoiceSavedTemplates] = useState([]);

  const load = useCallback(async (accountId) => {
    setLoading(true);
    try {
      const res = await apiRequest("/admin/platform-mail/settings", {
        searchParams: accountId ? { account_id: accountId } : undefined,
      });
      setForm(platformMailFormFromApi(res));
      setMailStats(res.stats ?? null);
      setImapTestResult(null);
      try {
        const tplRes = await apiRequest("/admin/platform-invoices/saved-templates", { loading: false });
        setInvoiceSavedTemplates(Array.isArray(tplRes.data) ? tplRes.data : []);
      } catch {
        setInvoiceSavedTemplates([]);
      }
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Failed to load mail settings.");
      setForm(platformMailFormFromApi(PLATFORM_MAIL_DEFAULTS));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function onEmailTabChange(id) {
    if (id === activeEmailTab) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", "email");
    params.set("email_tab", id);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setImapTestResult(null);
    try {
      const res = await apiRequest("/admin/platform-mail/settings", {
        method: "PUT",
        body: platformMailPayloadFromForm(form),
      });
      setForm(platformMailFormFromApi(res));
      if (res.stats) setMailStats(res.stats);
      notifySuccess("Platform email settings saved.");
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Failed to save mail settings.");
    } finally {
      setSaving(false);
    }
  }

  async function switchAccount(accountId) {
    if (!accountId || accountId === form.account_id) return;
    await load(accountId);
  }

  async function handleAddMailbox() {
    setSaving(true);
    try {
      const res = await apiRequest("/admin/platform-mail/settings", {
        method: "PUT",
        body: {
          add_account: {
            label: "New mailbox",
            enabled: false,
            from_name: form.from_name,
            from_address: "",
            reply_to: "",
            smtp_host: "",
            smtp_port: 587,
            smtp_encryption: "tls",
            imap_enabled: true,
            imap_port: 993,
            imap_encryption: "ssl",
            imap_mailbox: "INBOX",
            imap_sync_filter: "primary",
          },
        },
      });
      setForm(platformMailFormFromApi(res));
      notifySuccess("Mailbox added. Configure SMTP / IMAP, then save.");
      onEmailTabChange("smtp");
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Could not add mailbox.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveMailbox() {
    if (!(form.accounts?.length)) {
      return;
    }
    const last = (form.accounts?.length || 0) === 1;
    const ok = await confirm({
      title: "Remove mailbox",
      message: last
        ? `Remove “${mailboxAccountLabel(form)}”? This is the last mailbox — sending and inbox sync stay off until you add one.`
        : `Remove “${mailboxAccountLabel(form)}” from platform mail? Existing messages stay in the mailbox history.`,
      confirmLabel: "Remove",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await apiRequest("/admin/platform-mail/settings", {
        method: "PUT",
        body: { remove_account_id: form.account_id },
      });
      const next = platformMailFormFromApi(res);
      setForm(next);
      if (!(next.accounts?.length)) {
        publishPlatformMailUnread(0);
      }
      notifySuccess(last ? "Mailbox removed. Email is disconnected." : "Mailbox removed.");
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Could not remove mailbox.");
    } finally {
      setSaving(false);
    }
  }

  function handleCopyImapFromSmtp() {
    setForm((f) => {
      const next = suggestImapFromSmtp({
        ...f,
        imap_host: "",
        imap_username: "",
        imap_port: "993",
        imap_encryption: "ssl",
        imap_mailbox: "INBOX",
      });
      return { ...next, imap_enabled: true };
    });
    setImapTestResult(null);
    notifySuccess("IMAP fields filled from SMTP. Save, then Test IMAP connection.");
  }

  async function handleTestImap() {
    setTestingImap(true);
    setImapTestResult(null);
    try {
      // Persist current form first so the test uses latest values (blank IMAP password → SMTP password).
      await apiRequest("/admin/platform-mail/settings", {
        method: "PUT",
        body: platformMailPayloadFromForm(form, { prefill_imap_from_smtp: true }),
      });
      const res = await apiRequest("/admin/platform-mail/test-imap", {
        method: "POST",
        body: { account_id: form.account_id || undefined },
      });
      setImapTestResult({
        ok: true,
        message: res.message ?? "IMAP connection OK.",
        detail: res.detail ?? null,
      });
      notifySuccess(res.message ?? "IMAP connection OK.");
      await load(form.account_id);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.body?.message || err.message
          : "IMAP connection failed.";
      const detail = err instanceof ApiError ? err.body?.detail : null;
      setImapTestResult({
        ok: false,
        message,
        detail:
          detail ||
          "IMAP credentials were refused or incomplete. If this mailbox matches SMTP, use “Copy from SMTP”, confirm the app password allows IMAP, save the correct values, then test again.",
      });
      notifyError(message);
    } finally {
      setTestingImap(false);
    }
  }

  async function handleTest() {
    if (!testTo.trim()) {
      notifyError("Enter a test recipient email.");
      return;
    }
    setTesting(true);
    try {
      const res = await apiRequest("/admin/platform-mail/test", {
        method: "POST",
        body: { to: testTo.trim() },
      });
      notifySuccess(res.message ?? "Test email sent.");
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Test email failed.");
    } finally {
      setTesting(false);
    }
  }

  async function handleTestAuthMail() {
    const to = authTestTo.trim() || testTo.trim();
    if (!to) {
      notifyError("Enter a recipient for the notification test email.");
      return;
    }
    setTestingAuth(true);
    try {
      const res = await apiRequest("/admin/platform-mail/test-auth", {
        method: "POST",
        body: { to },
      });
      notifySuccess(res.message ?? "Notification / 2FA test email sent.");
      try {
        const statsRes = await apiRequest("/admin/platform-mail/stats", { loading: false });
        if (statsRes.stats) setMailStats(statsRes.stats);
      } catch {
        /* ignore */
      }
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Notification test email failed.");
    } finally {
      setTestingAuth(false);
    }
  }

  function handleCopyNotificationFromMailbox() {
    if (!String(form.smtp_host || "").trim() && !String(form.from_address || "").trim()) {
      notifyError("Add and save a mailbox first, or fill notification SMTP below.");
      return;
    }
    setForm((f) => ({
      ...f,
      auth_mail_use_dedicated: true,
      auth_from_name: f.from_name || f.auth_from_name || "Centrix",
      auth_from_address: f.from_address || f.smtp_username || f.auth_from_address,
      auth_smtp_host: f.smtp_host || f.auth_smtp_host || "smtp.gmail.com",
      auth_smtp_port: f.smtp_port || f.auth_smtp_port || "587",
      auth_smtp_username: f.smtp_username || f.auth_smtp_username,
      auth_smtp_encryption: f.smtp_encryption || f.auth_smtp_encryption || "tls",
    }));
    notifySuccess("Copied mailbox SMTP into Notifications. Review, save, then send a test.");
  }

  async function handleTestRenewalReminder() {
    const to = renewalTestTo.trim() || testTo.trim();
    if (!to) {
      notifyError("Enter a recipient for the test renewal reminder.");
      return;
    }
    setTestingRenewal(true);
    try {
      const res = await apiRequest("/admin/platform-mail/test-renewal-reminder", {
        method: "POST",
        body: { to },
      });
      notifySuccess(res.message ?? "Test renewal reminder sent.");
      try {
        const statsRes = await apiRequest("/admin/platform-mail/stats", { loading: false });
        if (statsRes.stats) setMailStats(statsRes.stats);
      } catch {
        /* ignore */
      }
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Test renewal reminder failed.");
    } finally {
      setTestingRenewal(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-slate-500">Loading email settings…</p>;
  }

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
      <SettingsSubTabBar
        tabs={EMAIL_TABS}
        activeTab={activeEmailTab}
        onTabChange={onEmailTabChange}
        ariaLabel="Email delivery sections"
      />

      {(activeEmailTab === "smtp" || activeEmailTab === "imap") && (
        <div className="theme-panel flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 shadow-sm">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Mailbox</span>
          <SearchableSelect
            className={`${inputClass} max-w-xs`}
            value={form.account_id || ""}
            nativeEvent
            onChange={(e) => void switchAccount(e.target.value)}
            disabled={saving || loading}
            options={(form.accounts || []).map((account) => ({
              value: account.id,
              label: `${mailboxAccountLabel(account)}${account.is_default ? " (default)" : ""}`,
            }))}
          />
          <button
            type="button"
            className={SECONDARY_BTN_CLASS}
            disabled={saving}
            onClick={() => void handleAddMailbox()}
          >
            Add mailbox
          </button>
          {(form.accounts?.length || 0) > 0 ? (
            <button
              type="button"
              className={SECONDARY_BTN_CLASS}
              disabled={saving}
              onClick={() => void handleRemoveMailbox()}
            >
              Remove
            </button>
          ) : null}
          <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                form.enabled && form.smtp_host
                  ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20"
                  : "bg-slate-50 text-slate-600 ring-slate-500/20"
              }`}
            >
              SMTP {form.enabled && form.smtp_host ? "ready" : "not set"}
            </span>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                form.imap_enabled
                  ? "bg-sky-50 text-sky-800 ring-sky-600/20"
                  : "bg-slate-50 text-slate-600 ring-slate-500/20"
              }`}
            >
              {form.imap_enabled ? "IMAP sync on" : "SMTP-only (IMAP off)"}
            </span>
          </div>
          <p className="w-full text-xs text-slate-500">
            {(form.accounts?.length || 0) === 0
              ? "No mailbox yet. Add one for contracts, quotes, and inbox. 2FA and system-error emails use the Notifications tab — they do not need a mailbox."
              : "SMTP sends contracts and client mail. IMAP is optional for inbox sync — leave it off if your host blocks IMAP."}
          </p>
        </div>
      )}

      {activeEmailTab === "smtp" ? (
        <section className="theme-panel space-y-5 rounded-xl border p-5 shadow-sm">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Mailboxes</h2>
            <p className="mt-1 text-xs text-slate-500">
              Outbound mail for contracts, invoices, replies, and renewals — and optional IMAP for
              Platform → Mailbox. Separate from <strong>Notifications</strong> (2FA and system alerts).
            </p>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Mailbox display name</span>
            <input
              className={inputClass}
              value={form.label || ""}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              placeholder="e.g. Support · billing@…"
            />
          </label>

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-1"
            checked={form.enabled}
            onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
          />
          <span>
            <span className="block text-sm font-medium text-slate-900">Enable outbound email</span>
            <span className="mt-0.5 block text-xs text-slate-500">
              Required before sending contracts, quotes, or client mail from the mailbox.
            </span>
          </span>
        </label>

          <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">From name</span>
            <input
              className={inputClass}
              value={form.from_name}
              onChange={(e) => setForm((f) => ({ ...f, from_name: e.target.value }))}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">From address</span>
            <input
              type="email"
              className={inputClass}
              value={form.from_address}
              onChange={(e) => setForm((f) => ({ ...f, from_address: e.target.value }))}
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Reply-To</span>
            <input
              type="email"
              className={inputClass}
              value={form.reply_to}
              onChange={(e) => setForm((f) => ({ ...f, reply_to: e.target.value }))}
            />
              <span className="mt-1 block text-[11px] text-slate-500">
                Used for contracts, invoices, mailbox replies, and renewals — not for 2FA or system alerts.
              </span>
          </label>
        </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">SMTP</h3>
        <p className="mt-1 text-xs text-slate-500">
          Google Workspace, Microsoft 365, or any transactional SMTP provider.
        </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Host</span>
            <input
              className={inputClass}
              value={form.smtp_host}
              onChange={(e) => setForm((f) => ({ ...f, smtp_host: e.target.value }))}
              placeholder="smtp.gmail.com"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Port</span>
            <input
              className={inputClass}
              value={form.smtp_port}
              onChange={(e) => setForm((f) => ({ ...f, smtp_port: e.target.value }))}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Encryption</span>
            <SearchableSelect
              className={inputClass}
              value={form.smtp_encryption}
  nativeEvent
  onChange={((e) => setForm((f) => ({ ...f, smtp_encryption: e.target.value })))}
  options={[{ value: 'tls', label: 'TLS' }, { value: 'ssl', label: 'SSL' }, { value: 'none', label: 'None' }]}
/>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Username</span>
            <input
              className={inputClass}
              value={form.smtp_username}
              onChange={(e) => setForm((f) => ({ ...f, smtp_username: e.target.value }))}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Password</span>
            <PasswordInput
              className={inputClass}
              value={form.smtp_password}
              onChange={(e) => setForm((f) => ({ ...f, smtp_password: e.target.value }))}
              placeholder={form.smtp_password_set ? "•••••••• (saved — leave blank to keep)" : ""}
              autoComplete="new-password"
            />
          </label>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
            <h3 className="text-xs font-semibold text-slate-700">Send test email</h3>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <label className="block min-w-[16rem] flex-1 text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">Recipient</span>
                <input
                  type="email"
                  className={inputClass}
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              <button
                type="button"
                disabled={testing || !form.enabled}
                className={SECONDARY_BTN_CLASS}
                onClick={() => void handleTest()}
              >
                {testing ? "Sending…" : "Send test"}
              </button>
            </div>
        </div>
      </section>
      ) : null}

      {activeEmailTab === "auth" ? (
      <section className="theme-panel rounded-xl border p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Notifications SMTP</h2>
              <p className="mt-1 text-xs text-slate-500">
                Dedicated sender for 2FA codes, email verification, and system-error alerts.
                Independent of mailboxes — configure this even if you never add a support mailbox.
                No Reply-To is set on these messages.
              </p>
            </div>
            {(form.accounts?.length || 0) > 0 && String(form.smtp_host || "").trim() ? (
              <button
                type="button"
                className={SECONDARY_BTN_CLASS}
                disabled={saving}
                onClick={handleCopyNotificationFromMailbox}
              >
                Copy from mailbox
              </button>
            ) : null}
          </div>

          {mailStats ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">2FA codes</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">
                  {mailStats.two_factor?.all_time ?? 0}
                </p>
                <p className="text-[11px] text-slate-500">
                  {mailStats.two_factor?.last_30_days ?? 0} in last 30 days
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Email verification</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">
                  {mailStats.email_verification?.all_time ?? 0}
                </p>
                <p className="text-[11px] text-slate-500">
                  {mailStats.email_verification?.last_30_days ?? 0} in last 30 days
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Auth total</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">
                  {mailStats.auth_codes?.all_time ?? 0}
                </p>
                <p className="text-[11px] text-slate-500">
                  {mailStats.auth_codes?.last_7_days ?? 0} in last 7 days
                </p>
              </div>
            </div>
          ) : null}
          <p className="mt-2 text-[11px] text-slate-500">
            Sends are logged under Platform → Mailbox → Sent when a mailbox exists (OTP codes redacted).
            System alerts also use this SMTP (recipients are set under Alert notifications).
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">From name</span>
                <input
                  className={inputClass}
                  value={form.auth_from_name}
                  onChange={(e) => setForm((f) => ({ ...f, auth_from_name: e.target.value }))}
                  placeholder="Centrix Security"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">From address</span>
                <input
                  type="email"
                  className={inputClass}
                  value={form.auth_from_address}
                  onChange={(e) => setForm((f) => ({ ...f, auth_from_address: e.target.value }))}
                  placeholder="alpacke.tech@gmail.com"
                />
                <span className="mt-1 block text-[11px] text-slate-500">
                  For Gmail SMTP, use the same address as your SMTP username (app password).
                </span>
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-slate-600">SMTP host</span>
                <input
                  className={inputClass}
                  value={form.auth_smtp_host}
                  onChange={(e) => setForm((f) => ({ ...f, auth_smtp_host: e.target.value }))}
                  placeholder="smtp.gmail.com"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">Port</span>
                <input
                  className={inputClass}
                  value={form.auth_smtp_port}
                  onChange={(e) => setForm((f) => ({ ...f, auth_smtp_port: e.target.value }))}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">Encryption</span>
                <SearchableSelect
  className={inputClass}
  value={form.auth_smtp_encryption}
  nativeEvent
  onChange={((e) => setForm((f) => ({ ...f, auth_smtp_encryption: e.target.value })))}
  options={[{ value: 'tls', label: 'TLS' }, { value: 'ssl', label: 'SSL' }, { value: 'none', label: 'None' }]}
/>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">SMTP username</span>
                <input
                  className={inputClass}
                  value={form.auth_smtp_username}
                  onChange={(e) => setForm((f) => ({ ...f, auth_smtp_username: e.target.value }))}
                  autoComplete="off"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">SMTP password</span>
                <PasswordInput
                  className={inputClass}
                  value={form.auth_smtp_password}
                  onChange={(e) => setForm((f) => ({ ...f, auth_smtp_password: e.target.value }))}
                  placeholder={
                    form.auth_smtp_password_set ? "•••••••• (saved — leave blank to keep)" : ""
                  }
                  autoComplete="new-password"
                />
              </label>
            </div>

          <div className="mt-4 flex flex-wrap items-end gap-2">
            <label className="block min-w-[16rem] flex-1 text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-600">Test recipient</span>
              <input
                type="email"
                className={inputClass}
                value={authTestTo}
                onChange={(e) => setAuthTestTo(e.target.value)}
                placeholder={testTo || "you@example.com"}
              />
            </label>
            <button
              type="button"
              disabled={
                testingAuth ||
                !(
                  String(form.auth_smtp_host || "").trim() &&
                  (String(form.auth_from_address || "").trim() ||
                    String(form.auth_smtp_username || "").trim())
                )
              }
              className={SECONDARY_BTN_CLASS}
              onClick={() => void handleTestAuthMail()}
            >
              {testingAuth ? "Sending…" : "Send notification test"}
            </button>
          </div>
        </section>
      ) : null}

      {activeEmailTab === "imap" ? (
        <section className="theme-panel rounded-xl border p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">IMAP inbox sync (optional)</h2>
        <p className="mt-1 text-xs text-slate-500">
            Use IMAP only if you want Platform → Mailbox to pull inbound replies. Many custom domains and
            some hosts disable IMAP — in that case keep this off and use <strong>SMTP-only</strong> for
            sending. When IMAP matches SMTP login, use “Copy from SMTP” and leave the IMAP password blank
            to reuse the saved SMTP password.
          </p>
          {isZohoMailHost(form.imap_host) || isZohoMailHost(form.smtp_host) ? (
            <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-950">
              <p className="font-medium">Zoho Mail IMAP</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                <li>
                  Host: <code>imap.zoho.com</code> (US), <code>imap.zoho.eu</code>, or{" "}
                  <code>imap.zoho.in</code> — use <code>imappro.zoho.com</code> for Zoho Mail Plus /
                  custom domain (<code>smtppro</code>).
                </li>
                <li>Port <strong>993</strong>, encryption <strong>SSL</strong>, folder <strong>INBOX</strong>.</li>
                <li>Username must be the <strong>full email address</strong>.</li>
                <li>
                  Turn on <strong>IMAP Access</strong> in Zoho Mail → Settings → Mail Accounts.
                </li>
                <li>
                  If login keeps failing with 2FA, create a Zoho{" "}
                  <strong>Application-Specific Password</strong> and paste it in IMAP password (and SMTP
                  if needed).
                </li>
              </ul>
            </div>
          ) : null}
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <p className="font-medium text-slate-900">Recommended modes</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              <li>
                <strong>SMTP only</strong> — send contracts and renewals (IMAP off). Works when IMAP is
                blocked. 2FA and system alerts use the <strong>Notifications</strong> tab.
              </li>
              <li>
                <strong>SMTP + IMAP</strong> — also sync the inbox into Platform → Mailbox.
              </li>
            </ul>
          </div>
        {!form.imap_extension_available ? (
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              PHP IMAP extension is not available on the API server yet. Outbound SMTP still works; rebuild
              the API image (imap enabled) only if you need inbox sync.
          </p>
        ) : null}
          <label className="mt-4 block max-w-sm text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Mail mode</span>
            <SearchableSelect
  className={inputClass}
  value={form.imap_enabled ? "imap" : "smtp"}
  nativeEvent
  onChange={((e) => {
                const mode = e.target.value;
                setForm((f) => {
                  if (mode === "smtp") return { ...f, imap_enabled: false };
                  const next = suggestImapFromSmtp(f);
                  return { ...next, imap_enabled: true };
                });
              })}
  options={[{ value: 'imap', label: 'IMAP — send + inbox sync' }, { value: 'smtp', label: 'SMTP — send only' }]}
/>
            <span className="mt-1 block text-xs text-slate-500">
              Choose SMTP if your provider blocks IMAP. You can still fill IMAP fields and test the
              connection before switching to IMAP mode.
            </span>
        </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={SECONDARY_BTN_CLASS}
              disabled={saving || !form.smtp_host}
              onClick={handleCopyImapFromSmtp}
            >
              Copy from SMTP
            </button>
            <button
              type="button"
              className={SECONDARY_BTN_CLASS}
              disabled={saving || testingImap || !form.imap_extension_available}
              onClick={() => void handleTestImap()}
            >
              {testingImap ? "Testing…" : "Test IMAP connection"}
            </button>
          </div>
          {imapTestResult ? (
            <div
              className={`mt-3 rounded-lg border px-3 py-2 text-sm ${
                imapTestResult.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-amber-200 bg-amber-50 text-amber-950"
              }`}
            >
              <p className="font-medium">{imapTestResult.message}</p>
              {imapTestResult.detail ? (
                <p className="mt-1 text-xs opacity-90">{imapTestResult.detail}</p>
              ) : null}
              {!imapTestResult.ok ? (
                <p className="mt-2 text-xs">
                  If your provider blocks IMAP, switch Mail mode to SMTP and keep using outbound send.
                  Otherwise update the IMAP host/username/password below, save, then test again.
                </p>
              ) : null}
            </div>
          ) : null}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Host</span>
            <input
              className={inputClass}
              value={form.imap_host}
              onChange={(e) => setForm((f) => ({ ...f, imap_host: e.target.value }))}
              placeholder="imap.gmail.com"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Port</span>
            <input
              className={inputClass}
              value={form.imap_port}
              onChange={(e) => setForm((f) => ({ ...f, imap_port: e.target.value }))}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Encryption</span>
            <SearchableSelect
              className={inputClass}
              value={form.imap_encryption}
  nativeEvent
  onChange={((e) => setForm((f) => ({ ...f, imap_encryption: e.target.value })))}
  options={[{ value: 'ssl', label: 'SSL' }, { value: 'tls', label: 'TLS' }, { value: 'none', label: 'None' }]}
/>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Username</span>
            <input
              className={inputClass}
              value={form.imap_username}
              onChange={(e) => setForm((f) => ({ ...f, imap_username: e.target.value }))}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Password</span>
            <PasswordInput
              className={inputClass}
              value={form.imap_password}
              onChange={(e) => setForm((f) => ({ ...f, imap_password: e.target.value }))}
              placeholder={
                form.imap_password_set
                  ? "•••••••• (saved — leave blank to keep)"
                  : form.smtp_password_set
                    ? "Leave blank to reuse SMTP password"
                    : "App password if required"
              }
              autoComplete="new-password"
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Mailbox folder</span>
            <input
              className={inputClass}
              value={form.imap_mailbox}
              onChange={(e) => setForm((f) => ({ ...f, imap_mailbox: e.target.value }))}
              placeholder="INBOX"
            />
              <span className="mt-1 block text-xs text-slate-500">
                Use <strong>INBOX</strong>. Gmail Primary / Updates are tabs inside INBOX, not folder names.
              </span>
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-slate-600">
                Gmail inbox tab to sync
              </span>
              <SearchableSelect
  className={inputClass}
  value={form.imap_sync_filter || "primary"}
  nativeEvent
  onChange={((e) => setForm((f) => ({ ...f, imap_sync_filter: e.target.value })))}
  options={[{ value: 'primary', label: 'Primary (default)' }, { value: 'updates', label: 'Updates' }, { value: 'all', label: 'All mail in INBOX' }]}
/>
              <span className="mt-1 block text-xs text-slate-500">
                For Gmail only. Choose Primary to pull client mail from the Primary tab instead of Updates.
              </span>
          </label>
        </div>
      </section>
      ) : null}

      {activeEmailTab === "templates" ? (
      <section className="theme-panel rounded-xl border p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Contract / quote email template</h2>
        <p className="mt-1 text-xs text-slate-500">
            Placeholders: {"{kind}"}, {"{title}"}, {"{reference}"}, {"{customer_name}"},{" "}
            {"{first_payment}"}, {"{renewal_payment}"}, {"{from_name}"}
        </p>

        <div className="mt-4">
          <PlatformAiEmailAssist
            subject={form.contract_email_subject}
            body={form.contract_email_body}
            placeholders={PLATFORM_EMAIL_PLACEHOLDERS}
            onApply={({ subject, body }) =>
              setForm((f) => ({
                ...f,
                contract_email_subject: subject,
                contract_email_body: body,
              }))
            }
          />
        </div>

        <label className="mt-4 block text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-600">Subject</span>
          <input
            className={inputClass}
            value={form.contract_email_subject}
            onChange={(e) => setForm((f) => ({ ...f, contract_email_subject: e.target.value }))}
          />
        </label>
        <label className="mt-3 block text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-600">Body</span>
          <textarea
            className={inputClass}
            rows={8}
            value={form.contract_email_body}
            onChange={(e) => setForm((f) => ({ ...f, contract_email_body: e.target.value }))}
          />
        </label>
      </section>
      ) : null}

      {activeEmailTab === "renewals" ? (
      <section className="theme-panel rounded-xl border p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Subscription renewal reminders</h2>
          <p className="mt-1 text-xs text-slate-500">
            Automatically email organization admins (and org email) before a plan expires, with a draft
            renewal invoice PDF attached. Platform admin mailbox / super-admin addresses are CC&apos;d on
            every reminder. Runs daily when enabled.
          </p>

          {mailStats ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Auto reminders sent
                </p>
                <p className="mt-1 text-lg font-semibold text-slate-900">
                  {mailStats.renewal_reminders?.all_time ?? 0}
                </p>
                <p className="text-[11px] text-slate-500">
                  {mailStats.renewal_reminders?.last_30_days ?? 0} in last 30 days ·{" "}
                  {mailStats.renewal_reminders?.last_7_days ?? 0} in last 7 days
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Test reminders sent
                </p>
                <p className="mt-1 text-lg font-semibold text-slate-900">
                  {mailStats.renewal_reminder_tests?.all_time ?? 0}
                </p>
                <p className="text-[11px] text-slate-500">From the test button below</p>
              </div>
            </div>
          ) : null}
          <p className="mt-2 text-[11px] text-slate-500">
            Auto and test reminders appear in Platform → Mailbox → Sent (filter: Renewal reminder).
          </p>

          <label className="mt-4 flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1"
              checked={form.subscription_reminder_enabled}
              onChange={(e) =>
                setForm((f) => ({ ...f, subscription_reminder_enabled: e.target.checked }))
              }
            />
            <span className="text-sm font-medium text-slate-900">
              Enable pre-expiry reminder emails and extra in-app reminders
            </span>
          </label>

          <label className="mt-4 block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">
              Pre-expiry reminder day offsets
            </span>
            <input
              className={inputClass}
              value={form.subscription_reminder_days}
              onChange={(e) => setForm((f) => ({ ...f, subscription_reminder_days: e.target.value }))}
              placeholder="30,14,7,0"
            />
            <span className="mt-1 block text-[11px] text-slate-500">
              Comma-separated day offsets (e.g. 30,14,7,0). Each matching day is sent once. A due-date in-app notification is always sent.
            </span>
          </label>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-600">
                Renewal invoice design
              </span>
              <SearchableSelect
                className={inputClass}
                value={form.renewal_invoice_design_id || "modern"}
                nativeEvent
                onChange={(e) =>
                  setForm((f) => ({ ...f, renewal_invoice_design_id: e.target.value }))
                }
                options={PLATFORM_INVOICE_DESIGN_TEMPLATES.map((tpl) => ({
                  value: tpl.id,
                  label: tpl.label,
                }))}
              />
              <span className="mt-1 block text-[11px] text-slate-500">
                Design used for auto-draft renewal invoice PDFs emailed to org admins.
              </span>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-600">
                Saved invoice template (optional)
              </span>
              <SearchableSelect
                className={inputClass}
                value={form.renewal_invoice_saved_template_id || ""}
                nativeEvent
                onChange={(e) =>
                  setForm((f) => ({ ...f, renewal_invoice_saved_template_id: e.target.value }))
                }
                placeholder="— Use design above / plan template —"
                options={[
                  { value: "", label: "— Use design above / plan template —" },
                  ...invoiceSavedTemplates.map((tpl) => ({
                    value: tpl.id,
                    label: `${tpl.name}${tpl.template_id ? ` (${tpl.template_id})` : ""}`,
                  })),
                ]}
              />
              <span className="mt-1 block text-[11px] text-slate-500">
                If set, branding/options from this saved template win. Otherwise the plan’s
                auto-draft template is used, then the design above. Amount always comes from the
                subscription package renewal price.
              </span>
            </label>
          </div>

          <p className="mt-4 text-xs text-slate-500">
            Placeholders: {"{customer_name}"}, {"{company_code}"}, {"{plan_name}"}, {"{expires_on}"},{" "}
            {"{days_remaining}"}, {"{invoice_number}"}, {"{total}"}, {"{from_name}"}
          </p>

          <label className="mt-3 block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Subject</span>
            <input
              className={inputClass}
              value={form.renewal_email_subject}
              onChange={(e) => setForm((f) => ({ ...f, renewal_email_subject: e.target.value }))}
            />
          </label>
          <label className="mt-3 block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Body</span>
            <textarea
              className={inputClass}
              rows={8}
              value={form.renewal_email_body}
              onChange={(e) => setForm((f) => ({ ...f, renewal_email_body: e.target.value }))}
            />
          </label>

          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/80 p-3">
            <p className="text-xs font-medium text-slate-700">Send test renewal reminder</p>
            <p className="mt-1 text-[11px] text-slate-500">
              Sends your current subject/body with sample placeholders and a sample invoice PDF. Does
              not notify a real tenant.
            </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="block min-w-[16rem] flex-1 text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Recipient</span>
            <input
              type="email"
              className={inputClass}
                  value={renewalTestTo}
                  onChange={(e) => setRenewalTestTo(e.target.value)}
                  placeholder={testTo || "you@example.com"}
            />
          </label>
          <button
            type="button"
                disabled={testingRenewal || !form.enabled}
            className={SECONDARY_BTN_CLASS}
                onClick={() => void handleTestRenewalReminder()}
          >
                {testingRenewal ? "Sending…" : "Send test reminder"}
          </button>
            </div>
        </div>
      </section>
      ) : null}

      <div className="flex justify-end">
        <PrimaryButton type="submit" showIcon={false} disabled={saving}>
          {saving ? "Saving…" : "Save email settings"}
        </PrimaryButton>
      </div>
    </form>
  );
}
