"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/auth-context";
import { hasAuthSession, getStoredUser, readCachedAuthSnapshot } from "@/lib/auth-storage";
import { buildAccessContext, resolveHomePath } from "@/lib/access-control";
import { purchasePlanReturnPath } from "@/lib/workspace-navigation";
import { ApiError, apiRequest, isSessionConflictError, userFacingNetworkErrorMessage } from "@/lib/api";
import {
  isLicenseExpiredApiError,
  licenseExpiredMessage,
} from "@/lib/organization-license";
import { LicensePaybillInstructions } from "@/components/shared/license-paybill-instructions";
import {
  clearStoredCompanyCode,
  getDefaultCompanyCode,
  getStoredCompanyCode,
  setStoredCompanyCode,
} from "@/lib/tenant-config";
import {
  AuthError,
  AuthField,
  AuthNotice,
  AuthShell,
  AuthSubmitButton,
  authInputClass,
} from "@/components/auth/auth-shell";
import { PasswordInput } from "@/components/auth/password-input";
import { ForgotPasswordHelpDialog } from "@/components/auth/forgot-password-help-dialog";
import { SignInProgressOverlay } from "@/components/auth/sign-in-progress-overlay";
import { getPasskeyAssertion, webAuthnSupported } from "@/lib/webauthn";
import { PinDots, PinKeypad } from "@/components/auth/pin-keypad";
import {
  clearHotelPinDeviceBinding,
  getHotelPinDeviceBinding,
  shouldFallbackHotelPinToPassword,
} from "@/lib/hotel-pin-device";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
          Loading…
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const { login, loginWithPin, loginWithPasskey, completeTwoFactorLogin, completeTwoFactorWithPasskey } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const reason = searchParams.get("reason");
  const signupCompanyCode = String(searchParams.get("company_code") || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const signupUsername = String(searchParams.get("username") || searchParams.get("user") || "").trim();
  const fromFreeSignup = searchParams.get("from") === "free-signup";
  const purchasePath = purchasePlanReturnPath(searchParams.get("plan_id"), searchParams.get("billing"));

  const [showOrgField, setShowOrgField] = useState(true);
  const [companyCode, setCompanyCode] = useState(() => getDefaultCompanyCode());
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [pinBinding, setPinBinding] = useState(() => getHotelPinDeviceBinding());
  const [usePasswordOverride, setUsePasswordOverride] = useState(false);
  const [error, setError] = useState(null);
  const [paybill, setPaybill] = useState(null);
  const [sessionConflict, setSessionConflict] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signInProgress, setSignInProgress] = useState(0);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState(null);
  const [mfaCode, setMfaCode] = useState("");
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);
  const [authFlow, setAuthFlow] = useState(null);
  const [signupHint, setSignupHint] = useState(false);
  const progressTimerRef = useRef(null);
  const passkeysOk = webAuthnSupported();

  useEffect(() => {
    // Marketing instant trial deep-link: /login?company_code=…&username=…&from=free-signup
    if (signupCompanyCode || signupUsername) {
      if (signupCompanyCode) {
        setCompanyCode(signupCompanyCode);
        setShowOrgField(false);
      }
      if (signupUsername) setUsername(signupUsername);
      setSignupHint(fromFreeSignup || Boolean(signupCompanyCode && signupUsername));
      setUsePasswordOverride(true);
      return;
    }

    const stored = getStoredCompanyCode();
    const bound = getHotelPinDeviceBinding();
    if (bound) {
      setPinBinding(bound);
      setCompanyCode(bound.company_code);
      setUsername(bound.username);
      setShowOrgField(false);
      return;
    }
    if (stored) {
      setCompanyCode(stored);
      setShowOrgField(false);
    }
  }, [signupCompanyCode, signupUsername, fromFreeSignup]);

  useEffect(() => {
    if (!passkeysOk) {
      setPasskeyAvailable(false);
      return undefined;
    }

    const org = companyCode.trim().toUpperCase();
    const user = username.trim();
    if (!org || !user) {
      setPasskeyAvailable(false);
      return undefined;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void apiRequest("/auth/passkeys/login/availability", {
        method: "POST",
        body: { company_code: org, username: user },
        token: null,
      })
        .then((res) => {
          if (!cancelled) setPasskeyAvailable(Boolean(res?.available));
        })
        .catch(() => {
          if (!cancelled) setPasskeyAvailable(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [companyCode, username, passkeysOk]);

  useEffect(() => {
    if (hasAuthSession()) {
      const storedUser = getStoredUser();
      if (storedUser?.must_change_password) {
        router.replace("/change-password");
        return;
      }
      if (storedUser?.must_change_pin) {
        router.replace("/change-pin");
        return;
      }
      const cached = readCachedAuthSnapshot();
      const homePath = resolveHomePath(
        buildAccessContext({
          user: storedUser ?? cached?.user ?? null,
          organization: cached?.organization ?? null,
          capabilities: cached?.capabilities ?? null,
          isSuperAdmin: () =>
            Boolean(storedUser?.is_super_admin || cached?.capabilities?.is_super_admin),
        }),
      );
      router.replace(purchasePath || homePath);
    }
  }, [purchasePath, router]);

  useEffect(() => {
    return () => {
      if (progressTimerRef.current) {
        window.clearInterval(progressTimerRef.current);
        progressTimerRef.current = null;
      }
    };
  }, []);

  function clearProgressTimer() {
    if (progressTimerRef.current) {
      window.clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
  }

  function startSignInProgress(flow = "login") {
    clearProgressTimer();
    setAuthFlow(flow);
    setSubmitting(true);
    setSignInProgress(5);
    progressTimerRef.current = window.setInterval(() => {
      setSignInProgress((prev) => {
        if (prev >= 88) return prev;
        const step = Math.max(1, Math.round((90 - prev) * 0.12));
        return Math.min(88, prev + step);
      });
    }, 220);
  }

  function completeSignInProgress() {
    clearProgressTimer();
    setSignInProgress(100);
    // Keep overlay up until the ERP route replaces this page.
  }

  function abortSignInProgress() {
    clearProgressTimer();
    setSubmitting(false);
    setSignInProgress(0);
    setAuthFlow(null);
  }

  function useDifferentOrganization() {
    clearStoredCompanyCode();
    clearHotelPinDeviceBinding();
    setPinBinding(null);
    setUsePasswordOverride(false);
    setPin("");
    setUsername("");
    setPassword("");
    setShowOrgField(true);
    setCompanyCode("");
    setPasskeyAvailable(false);
  }

  function useDifferentAccount() {
    clearHotelPinDeviceBinding();
    setPinBinding(null);
    setUsePasswordOverride(false);
    setPin("");
    setUsername("");
    setPassword("");
  }

  async function attemptLogin(forceLogout = false) {
    setError(null);
    if (!forceLogout) {
      setSessionConflict(false);
    }
    startSignInProgress("login");
    try {
      setStoredCompanyCode(companyCode);
      const result = await login(companyCode, username, password, {
        forceLogout,
        postLoginPath: purchasePath,
      });
      if (result?.mfa_required) {
        abortSignInProgress();
        setMfaChallenge(result);
        setMfaCode("");
        return;
      }
      completeSignInProgress();
    } catch (err) {
      abortSignInProgress();
      if (isSessionConflictError(err)) {
        setSessionConflict(true);
        setError(
          err instanceof ApiError
            ? err.message
            : "This account is already signed in on another device.",
        );
      } else {
        setSessionConflict(false);
        if (isLicenseExpiredApiError(err)) {
          setPaybill(err instanceof ApiError ? err.body?.license?.paybill ?? null : null);
          setError(
            err instanceof ApiError
              ? err.message
              : licenseExpiredMessage(null),
          );
        } else {
          setPaybill(null);
          setError(
            userFacingNetworkErrorMessage(
              err,
              "Login failed. Check that the API is reachable and try again.",
            ),
          );
        }
      }
    }
  }

  async function attemptPinLogin(forceLogout = false, pinValue = pin) {
    const bound = pinBinding;
    if (!bound?.company_code || !bound?.username) return;
    const digits = String(pinValue ?? "").replace(/\D/g, "");
    if (digits.length < 4) {
      setError("Enter your 4 to 6 digit PIN.");
      return;
    }
    setError(null);
    if (!forceLogout) {
      setSessionConflict(false);
    }
    startSignInProgress("login");
    try {
      setStoredCompanyCode(bound.company_code);
      await loginWithPin(bound.company_code, bound.username, digits, {
        forceLogout,
        postLoginPath: purchasePath,
      });
      completeSignInProgress();
    } catch (err) {
      abortSignInProgress();
      setPin("");
      if (shouldFallbackHotelPinToPassword(err)) {
        clearHotelPinDeviceBinding();
        setPinBinding(null);
        setUsePasswordOverride(true);
        setUsername(bound.username);
        setCompanyCode(bound.company_code);
        setShowOrgField(false);
        setError(
          userFacingNetworkErrorMessage(
            err,
            "PIN sign-in is not available. Sign in with your password.",
          ),
        );
        return;
      }
      if (isSessionConflictError(err)) {
        setSessionConflict(true);
        setError(
          err instanceof ApiError
            ? err.message
            : "This account is already signed in on another device.",
        );
      } else {
        setSessionConflict(false);
        if (isLicenseExpiredApiError(err)) {
          setPaybill(err instanceof ApiError ? err.body?.license?.paybill ?? null : null);
          setError(
            err instanceof ApiError
              ? err.message
              : licenseExpiredMessage(null),
          );
        } else {
          setPaybill(null);
          setError(
            userFacingNetworkErrorMessage(
              err,
              "Incorrect PIN. Try again.",
            ),
          );
        }
      }
    }
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    if (!companyCode.trim() && !username.includes("@")) {
      setError("Organization code is required unless signing in with a platform admin email.");
      return;
    }
    await attemptLogin(false);
  }

  async function onPinSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    await attemptPinLogin(false);
  }

  async function onForceLogout() {
    if (submitting) return;
    if (showPinSignIn) {
      await attemptPinLogin(true);
      return;
    }
    await attemptLogin(true);
  }

  async function onVerifyMfa(e) {
    e.preventDefault();
    if (!mfaChallenge?.challenge_token || submitting) return;
    setError(null);
    startSignInProgress("mfa");
    try {
      await completeTwoFactorLogin(mfaChallenge.challenge_token, mfaCode, purchasePath);
      completeSignInProgress();
    } catch (err) {
      abortSignInProgress();
      setError(userFacingNetworkErrorMessage(err, "Invalid verification code."));
    }
  }

  async function onResendMfa() {
    if (!mfaChallenge?.challenge_token || submitting) return;
    startSignInProgress("mfa-resend");
    setError(null);
    try {
      const res = await apiRequest("/auth/2fa/resend", {
        method: "POST",
        body: { challenge_token: mfaChallenge.challenge_token },
        token: null,
      });
      setMfaChallenge((prev) => ({ ...prev, email_hint: res.email_hint ?? prev?.email_hint }));
      abortSignInProgress();
    } catch (err) {
      abortSignInProgress();
      setError(userFacingNetworkErrorMessage(err, "Could not resend code."));
    }
  }

  async function onPasskeyLogin() {
    if (submitting) return;
    setError(null);
    setSessionConflict(false);
    setAuthFlow("passkey-login");
    setSubmitting(true);
    try {
      const org = companyCode.trim().toUpperCase();
      const user = username.trim();
      if (!org || !user) {
        setError("Enter organization code and username to sign in with a passkey.");
        abortSignInProgress();
        return;
      }
      setStoredCompanyCode(org);
      const begin = await apiRequest("/auth/passkeys/login/options", {
        method: "POST",
        body: {
          company_code: org,
          username: user,
        },
        token: null,
      });
      if (!begin?.has_credentials || !begin?.options || !begin?.challenge_token) {
        setPasskeyAvailable(false);
        setError("No passkey is registered for this organization account.");
        abortSignInProgress();
        return;
      }
      const credential = await getPasskeyAssertion(begin.options);
      startSignInProgress("login");
      await loginWithPasskey(begin.challenge_token, credential, { postLoginPath: purchasePath });
      completeSignInProgress();
    } catch (err) {
      abortSignInProgress();
      if (err?.name === "NotAllowedError") {
        setError("Passkey sign-in was cancelled.");
      } else if (isSessionConflictError(err)) {
        setSessionConflict(true);
        setError(err instanceof ApiError ? err.message : "Already signed in elsewhere.");
      } else {
        setError(
          userFacingNetworkErrorMessage(
            err,
            err instanceof ApiError ? err.message : err?.message || "Passkey sign-in failed.",
          ),
        );
      }
    }
  }

  async function onPasskeyMfa() {
    if (!mfaChallenge?.challenge_token || submitting) return;
    setError(null);
    setAuthFlow("passkey-mfa");
    setSubmitting(true);
    try {
      const begin = await apiRequest("/auth/2fa/passkey/options", {
        method: "POST",
        body: { challenge_token: mfaChallenge.challenge_token },
        token: null,
      });
      const credential = await getPasskeyAssertion(begin.options);
      startSignInProgress("mfa");
      await completeTwoFactorWithPasskey(mfaChallenge.challenge_token, credential, purchasePath);
      completeSignInProgress();
    } catch (err) {
      abortSignInProgress();
      if (err?.name === "NotAllowedError") {
        setError("Passkey verification was cancelled.");
      } else {
        setError(
          userFacingNetworkErrorMessage(
            err,
            err instanceof ApiError ? err.message : err?.message || "Passkey verification failed.",
          ),
        );
      }
    }
  }

  const sessionMessage =
    reason === "idle"
      ? "Your session expired due to inactivity. Please sign in again."
      : reason === "session"
        ? "Your session ended because this account signed in on another device."
        : reason === "license"
          ? "Your organization’s Centrix licence has expired. All users have been signed out. Contact your Centrix administrator to renew or extend the licence."
          : null;
  const passkeyBusy = authFlow === "passkey-login" || authFlow === "passkey-mfa";
  const showSigningOverlay = submitting && !passkeyBusy;
  const signingLabel =
    authFlow === "mfa" || authFlow === "mfa-resend" ? "Verifying" : "Signing in";
  const showPinSignIn = Boolean(
    pinBinding?.company_code && pinBinding?.username && !usePasswordOverride,
  );
  const pinDisplayName = pinBinding?.full_name || pinBinding?.username || "User";

  if (mfaChallenge?.mfa_required) {
    const isEmail = mfaChallenge.method === "email";
    return (
      <>
        <SignInProgressOverlay
          open={showSigningOverlay}
          label={signingLabel}
          progress={signInProgress}
        />
        <AuthShell
          title="Two-factor authentication"
          subtitle={
            isEmail
              ? `Enter the code sent to ${mfaChallenge.email_hint || "your email"}.`
              : "Enter the 6-digit code from Google Authenticator."
          }
        >
          <form onSubmit={onVerifyMfa} className="mt-6 space-y-4">
            {error ? <AuthError>{error}</AuthError> : null}
          <LicensePaybillInstructions paybill={paybill} />
            <AuthField label="Verification code">
              <input
                className={authInputClass()}
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="6-digit code"
                autoComplete="one-time-code"
                inputMode="numeric"
                autoFocus
              />
            </AuthField>
            <AuthSubmitButton disabled={submitting || !mfaCode.trim()}>
              {submitting ? "Verifying…" : "Verify and continue"}
            </AuthSubmitButton>
            {mfaChallenge.passkey_available && passkeysOk ? (
              <button
                type="button"
                className="w-full rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-900"
                disabled={submitting}
                onClick={() => void onPasskeyMfa()}
              >
                Use a passkey instead
              </button>
            ) : null}
            {isEmail ? (
              <button
                type="button"
                className="w-full text-sm font-medium text-emerald-700 hover:underline"
                disabled={submitting}
                onClick={() => void onResendMfa()}
              >
                Resend email code
              </button>
            ) : null}
            <button
              type="button"
              className="w-full text-sm text-slate-500 hover:underline"
              disabled={submitting}
              onClick={() => {
                setMfaChallenge(null);
                setMfaCode("");
                setError(null);
              }}
            >
              Back to sign in
            </button>
          </form>
        </AuthShell>
      </>
    );
  }

  return (
    <>
      <SignInProgressOverlay
        open={showSigningOverlay}
        label={signingLabel}
        progress={signInProgress}
      />
      <AuthShell
        title="Sign in"
        subtitle={
          showPinSignIn
            ? "This computer is locked to your hotel account. Enter your PIN."
            : signupHint
              ? "Your Instant trial is ready. Company code is locked from signup — enter the password you chose."
                : purchasePath
                  ? "Sign in to continue to your selected plan's payment."
                  : "Sign in with your email or username and password."
        }
      >
        <div className="relative">
          {passkeyBusy ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-white/85 dark:bg-slate-950/85">
              <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-center shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-emerald-600 dark:border-slate-700 dark:border-t-emerald-400" />
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Waiting for passkey</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Complete passkey sign-in on your device.
                  </p>
                </div>
              </div>
            </div>
          ) : null}
          {showPinSignIn ? (
            <form
              onSubmit={onPinSubmit}
              className={`mt-6 space-y-4 ${submitting ? "pointer-events-none select-none" : ""}`}
            >
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950/60">
                <p className="text-slate-600 dark:text-slate-400">
                  Organization{" "}
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {pinBinding.company_code}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={useDifferentOrganization}
                  className="mt-1 text-xs font-medium text-emerald-700 hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-300"
                  disabled={submitting}
                >
                  Use a different organization
                </button>
              </div>
              <div className="rounded-lg border border-slate-200 px-3 py-3 text-center dark:border-slate-700">
                <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {pinDisplayName}
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                  {pinBinding.username}
                </p>
              </div>
              <div className="space-y-3">
                <PinDots length={Math.max(4, pin.length || 4)} filled={pin.length} />
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="sr-only"
                  aria-label="PIN"
                  disabled={submitting}
                />
                <PinKeypad
                  value={pin}
                  onChange={setPin}
                  disabled={submitting}
                  onSubmit={(next) => void attemptPinLogin(false, next)}
                />
              </div>
              {sessionMessage ? <AuthNotice>{sessionMessage}</AuthNotice> : null}
              {error ? <AuthError>{error}</AuthError> : null}
          <LicensePaybillInstructions paybill={paybill} />
              {sessionConflict ? (
                <button
                  type="button"
                  onClick={() => void onForceLogout()}
                  className="w-full rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900"
                  disabled={submitting}
                >
                  Sign out other device and continue
                </button>
              ) : null}
              <AuthSubmitButton disabled={submitting || pin.length < 4}>
                {submitting ? "Signing in…" : "Sign in"}
              </AuthSubmitButton>
              <button
                type="button"
                className="w-full text-sm text-slate-500 hover:underline"
                disabled={submitting}
                onClick={() => {
                  setUsePasswordOverride(true);
                  setPin("");
                  setError(null);
                  setUsername(pinBinding.username);
                  setCompanyCode(pinBinding.company_code);
                  setShowOrgField(false);
                }}
              >
                Use password instead
              </button>
              <button
                type="button"
                className="w-full text-sm text-slate-500 hover:underline"
                disabled={submitting}
                onClick={useDifferentAccount}
              >
                Not you? Use a different account
              </button>
            </form>
          ) : (
          <form
            onSubmit={onSubmit}
            className={`mt-6 space-y-4 ${submitting ? "pointer-events-none select-none" : ""}`}
          >
        {showOrgField ? (
          <AuthField label="Organization code">
            <input
              className={authInputClass("uppercase")}
              value={companyCode}
              onChange={(e) => setCompanyCode(e.target.value.replace(/[^a-zA-Z0-9]/g, ""))}
              placeholder="e.g. DEMO (optional for platform admin)"
              autoComplete="organization"
                disabled={submitting}
            />
          </AuthField>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950/60">
            <p className="text-slate-600 dark:text-slate-400">
              Organization{" "}
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {companyCode}
              </span>
            </p>
            {signupCompanyCode ? (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Locked from your Instant trial signup.
              </p>
            ) : (
              <button
                type="button"
                onClick={useDifferentOrganization}
                className="mt-1 text-xs font-medium text-emerald-700 hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-300"
                disabled={submitting}
              >
                Use a different organization
              </button>
            )}
          </div>
        )}
          <AuthField label="Username or email">
          <input
            className={authInputClass()}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            required
              disabled={submitting}
          />
        </AuthField>
        <AuthField label="Password">
          <PasswordInput
            className={authInputClass()}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
              disabled={submitting}
          />
          </AuthField>
          {sessionMessage ? <AuthNotice>{sessionMessage}</AuthNotice> : null}
          {error ? <AuthError>{error}</AuthError> : null}
          <LicensePaybillInstructions paybill={paybill} />
          {sessionConflict ? (
            <button
              type="button"
              onClick={() => void onForceLogout()}
              className="w-full rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900"
              disabled={submitting}
            >
              Sign out other device and continue
            </button>
          ) : null}
          <AuthSubmitButton disabled={submitting}>
            {submitting ? "Signing in…" : "Sign in"}
          </AuthSubmitButton>
          {passkeysOk && passkeyAvailable ? (
            <>
              <div className="relative py-1 text-center text-xs text-slate-400">
                <span className="relative z-10 bg-white px-2 dark:bg-slate-950">or</span>
                <span className="absolute inset-x-0 top-1/2 border-t border-slate-200 dark:border-slate-800" />
          </div>
              <button
                type="button"
                className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                disabled={submitting}
                onClick={() => void onPasskeyLogin()}
              >
                Sign in with a passkey
              </button>
            </>
          ) : null}
          {pinBinding && usePasswordOverride ? (
            <button
              type="button"
              className="w-full text-sm font-medium text-emerald-700 hover:underline"
              disabled={submitting}
              onClick={() => {
                setUsePasswordOverride(false);
                setPassword("");
                setError(null);
              }}
            >
              Use PIN instead
            </button>
        ) : null}
          <button
            type="button"
            className="w-full text-sm text-slate-500 hover:underline"
            disabled={submitting}
            onClick={() => setForgotPasswordOpen(true)}
          >
            Forgot password?
          </button>
      </form>
          )}
        </div>
        <ForgotPasswordHelpDialog open={forgotPasswordOpen} onClose={() => setForgotPasswordOpen(false)} />
    </AuthShell>
    </>
  );
}
