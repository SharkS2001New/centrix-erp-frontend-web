"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiRequest, ApiError } from "@/lib/api";
import {
  PrimaryButton,
  SECONDARY_BTN_CLASS,
} from "@/components/catalog/catalog-shared";
import { notifyError, notifySuccess } from "@/lib/notify";

const alertInputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";

function emailRecipientsToText(recipients) {
  if (Array.isArray(recipients)) return recipients.join(", ");
  return String(recipients ?? "");
}

function emailRecipientsFromText(text) {
  return [...new Set(
    String(text ?? "")
      .split(/[\s,;]+/)
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  )];
}

export function PlatformAlertNotificationsPanel() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(null);
  const [delivery, setDelivery] = useState(null);
  const [form, setForm] = useState({
    email_digest_enabled: true,
    digest_emails_text: "",
    instant_email_enabled: false,
    whatsapp_instant_enabled: false,
    whatsapp_number: "",
  });

  const applyPayload = useCallback((res) => {
    const settings = res.settings ?? res.data?.settings ?? {};
    setForm({
      email_digest_enabled: settings.email_digest_enabled !== false,
      digest_emails_text: emailRecipientsToText(settings.digest_emails ?? settings.digest_email),
      instant_email_enabled: Boolean(settings.instant_email_enabled),
      whatsapp_instant_enabled: Boolean(settings.whatsapp_instant_enabled),
      whatsapp_number: settings.whatsapp_number ?? "",
    });
    setDelivery(res.delivery ?? null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest("/admin/system-issue-alert-settings");
      applyPayload(res);
    } catch (e) {
      notifyError(e instanceof ApiError ? e.message : "Failed to load alert settings.");
    } finally {
      setLoading(false);
    }
  }, [applyPayload]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest("/admin/system-issue-alert-settings", {
        method: "PUT",
        body: {
          email_digest_enabled: Boolean(form.email_digest_enabled),
          digest_emails: emailRecipientsFromText(form.digest_emails_text),
          instant_email_enabled: Boolean(form.instant_email_enabled),
          whatsapp_instant_enabled: Boolean(form.whatsapp_instant_enabled),
          whatsapp_number: form.whatsapp_number.trim() || null,
        },
      });
      applyPayload(res);
      notifySuccess("Alert notification settings saved.");
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleTest(channels) {
    setTesting(channels.join("+"));
    try {
      const res = await apiRequest("/admin/system-issue-alert-settings/test", {
        method: "POST",
        body: { channels },
      });
      const detail = Object.values(res.channels ?? {})
        .map((row) => row.message)
        .filter(Boolean)
        .join(" ");
      notifySuccess(detail || res.message || "Test notification sent.");
    } catch (err) {
      const body = err instanceof ApiError ? err.body : null;
      const detail = body?.channels
        ? Object.values(body.channels)
            .map((row) => row.message)
            .filter(Boolean)
            .join(" ")
        : null;
      notifyError(
        detail ||
          (err instanceof ApiError ? err.message : "Test notification failed."),
      );
    } finally {
      setTesting(null);
    }
  }

  const fromAddress = delivery?.from_address || "";
  const smtpReady = Boolean(delivery?.ready);
  const configuredRecipients = delivery?.to_emails?.join(", ")
    || delivery?.to_email
    || emailRecipientsFromText(form.digest_emails_text).join(", ");

  return (
    <section className="theme-panel rounded-xl border p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Alert notifications
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            How platform admins receive <strong>System errors &amp; reports</strong>. Instant
            WhatsApp/email for high-priority repeats, new fingerprints, and user reports; daily
            email for the full open list.
          </p>
        </div>
        <button type="button" className={SECONDARY_BTN_CLASS} disabled={loading} onClick={() => void load()}>
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      <div
        className={`mt-4 rounded-lg border px-3 py-2 text-sm ${
          smtpReady
            ? "border-emerald-200 bg-emerald-50 text-emerald-950"
            : "border-amber-200 bg-amber-50 text-amber-950"
        }`}
      >
        {smtpReady ? (
          <p>
            Sending as <span className="font-mono font-medium">{fromAddress}</span>
            {delivery?.from_name ? ` (${delivery.from_name})` : ""}
            {delivery?.smtp_host ? (
              <>
                {" "}
                via <span className="font-mono">{delivery.smtp_host}</span>
              </>
            ) : null}
            . Recipients:{" "}
            <span className="font-mono">{configuredRecipients || "not set"}</span>.
          </p>
        ) : (
          <p>
            Notification SMTP is not ready — alerts cannot send yet. Configure{" "}
            <Link
              href="/platform/settings?tab=email&email_tab=auth"
              className="font-medium underline"
            >
              Email delivery → Notifications
            </Link>{" "}
            (this is separate from mailboxes).
          </p>
        )}
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Daily email digest</p>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={form.email_digest_enabled}
              onChange={(e) => setForm((f) => ({ ...f, email_digest_enabled: e.target.checked }))}
              disabled={loading || saving}
            />
            <span>Send daily digest of all open / acknowledged issues</span>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">Digest email addresses</span>
            <textarea
              className={alertInputClass}
              rows={3}
              value={form.digest_emails_text}
              onChange={(e) => setForm((f) => ({ ...f, digest_emails_text: e.target.value }))}
              placeholder={"ops@yourcompany.com\nadmin@yourcompany.com"}
              disabled={loading || saving}
            />
            <span className="mt-1 block text-xs text-slate-500">
              Separate addresses with commas, semicolons, spaces, or new lines (up to 50).
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={form.instant_email_enabled}
              onChange={(e) => setForm((f) => ({ ...f, instant_email_enabled: e.target.checked }))}
              disabled={loading || saving}
            />
            <span>Also email instantly for high-priority / new / user reports (same addresses)</span>
          </label>
        </div>

        <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Instant WhatsApp</p>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={form.whatsapp_instant_enabled}
              onChange={(e) => setForm((f) => ({ ...f, whatsapp_instant_enabled: e.target.checked }))}
              disabled={loading || saving}
            />
            <span>Send instant WhatsApp for high-priority / new fingerprints / user reports</span>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-600">WhatsApp number</span>
            <input
              type="tel"
              className={alertInputClass}
              value={form.whatsapp_number}
              onChange={(e) => setForm((f) => ({ ...f, whatsapp_number: e.target.value }))}
              placeholder="0712 345 678 or 254712345678"
              disabled={loading || saving}
            />
          </label>
          <p className="text-[11px] text-slate-500">
            Uses your platform WhatsApp Cloud API credentials (or <code>WHATSAPP_*</code> env). Outside the
            24-hour window Meta may require an approved utility template.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:col-span-2">
          <PrimaryButton type="submit" showIcon={false} disabled={loading || saving}>
            {saving ? "Saving…" : "Save notification settings"}
          </PrimaryButton>
          <button
            type="button"
            className={SECONDARY_BTN_CLASS}
            disabled={loading || saving || Boolean(testing)}
            onClick={() => void handleTest(["email"])}
          >
            {testing === "email" ? "Sending…" : "Send test email"}
          </button>
          <button
            type="button"
            className={SECONDARY_BTN_CLASS}
            disabled={loading || saving || Boolean(testing) || !form.whatsapp_number.trim()}
            onClick={() => void handleTest(["whatsapp"])}
          >
            {testing === "whatsapp" ? "Sending…" : "Send test WhatsApp"}
          </button>
        </div>
      </form>
    </section>
  );
}
