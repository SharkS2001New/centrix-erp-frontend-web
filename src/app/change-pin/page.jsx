"use client";

import { Suspense, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/auth-context";
import { apiRequest, ApiError } from "@/lib/api";
import { buildAccessContext, resolveTillFloatNavFlag } from "@/lib/access-control";
import { navigateAfterAuthSessionReady } from "@/lib/post-auth-navigation";
import {
  AuthError,
  AuthField,
  AuthShell,
  AuthSubmitButton,
  authInputClass,
} from "@/components/auth/auth-shell";

function ChangePinForm() {
  const router = useRouter();
  const { user, organization, completePinChange, switchWorkspace } = useAuth();
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    if (!/^\d{4,6}$/.test(pin)) {
      setError("Enter a PIN with 4 to 6 digits.");
      return;
    }
    if (pin !== confirmation) {
      setError("PIN confirmation does not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest("/auth/set-required-pin", {
        method: "POST",
        body: {
          pin,
          pin_confirmation: confirmation,
        },
      });
      const caps = (await completePinChange(res)) ?? null;
      const nextUser = {
        ...user,
        ...(res?.user ?? {}),
        must_change_pin: false,
        has_login_pin: true,
      };
      const ctx = buildAccessContext({
        user: nextUser,
        organization,
        capabilities: caps,
        requireTillFloat: resolveTillFloatNavFlag(caps),
      });
      await navigateAfterAuthSessionReady(ctx, caps, router, {
        switchWorkspace,
        afterPasswordLock: true,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save PIN.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Set your sign-in PIN"
      subtitle={`Hi ${user?.full_name ?? user?.username ?? "there"} — choose a 4 to 6 digit PIN before continuing.`}
    >
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <AuthField label="New PIN">
          <input
            className={authInputClass()}
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
            minLength={4}
            maxLength={6}
            placeholder="4–6 digits"
          />
        </AuthField>
        <AuthField label="Confirm PIN">
          <input
            className={authInputClass()}
            inputMode="numeric"
            autoComplete="off"
            value={confirmation}
            onChange={(e) =>
              setConfirmation(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            required
            minLength={4}
            maxLength={6}
          />
        </AuthField>
        <AuthError>{error}</AuthError>
        <AuthSubmitButton disabled={submitting}>
          {submitting ? "Saving…" : "Save PIN and continue"}
        </AuthSubmitButton>
      </form>
    </AuthShell>
  );
}

export default function ChangePinPage() {
  return (
    <Suspense fallback={<AuthShell title="Set PIN" subtitle="Loading…" />}>
      <ChangePinForm />
    </Suspense>
  );
}
