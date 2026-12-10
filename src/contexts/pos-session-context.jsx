"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import { apiRequest, ApiError, isNetworkFetchError } from "@/lib/api";
import {
  clearStoredActiveSession,
  getStoredActiveSession,
  setStoredActiveSession,
  resolveTillReportBundle,
} from "@/lib/pos-till";
import { isTillFloatWorkflowEnabled } from "@/lib/sales-settings";
import { notifyWarning } from "@/lib/notify";
import { useAuth } from "@/contexts/auth-context";

const PosSessionContext = createContext(null);

const POS_SESSION_PATH_PREFIXES = [
  "/pos",
  "/sales/pos",
  "/sales/till-management",
  "/sales/orders",
  // Collecting shop debtors must attach to the cashier's open till (X / Z / EOD).
  "/sales/shop-debtors",
  "/customers/shop-debtors",
  "/fulfillment/orders",
];

function pathNeedsPosSession(pathname) {
  if (!pathname) return false;
  return POS_SESSION_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function PosSessionProvider({ children }) {
  const pathname = usePathname();
  const { user, capabilities } = useAuth();
  const [activeSession, setActiveSession] = useState(null);
  const [suspendedSession, setSuspendedSession] = useState(null);
  const [sessionReport, setSessionReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const hasPosTill = useMemo(() => {
    const perms = capabilities?.permissions ?? {};
    return Boolean(
      perms["pos.till"] ||
        perms["pos.till_management.create"] ||
        capabilities?.modules?.["sales.pos"],
    );
  }, [capabilities]);

  const tillFloatEnabled = useMemo(
    () => isTillFloatWorkflowEnabled(capabilities?.module_settings),
    [capabilities?.module_settings],
  );

  const verifySession = useCallback(async (session) => {
    if (!tillFloatEnabled || !session?.id) return null;
    try {
      const res = await apiRequest(`/till-float-sessions/${session.id}`);
      if (String(res.status).toLowerCase() !== "open") {
        clearStoredActiveSession();
        return null;
      }
      setStoredActiveSession(res);
      return res;
    } catch (err) {
      // Keep the local float on transient network blips — only clear when the
      // server says the session is gone / unauthorized.
      if (isNetworkFetchError(err)) {
        return session;
      }
      if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
        clearStoredActiveSession();
        return null;
      }
      // Other API failures: keep stored session so Cash Sales # / outbox stay tied
      // to the open float until a definitive closed/missing response arrives.
      return session;
    }
  }, [tillFloatEnabled]);

  const findOpenSessionForUser = useCallback(async (userId) => {
    if (!tillFloatEnabled || !userId) return null;
    try {
      const res = await apiRequest("/till-float-sessions", {
        searchParams: {
          per_page: 10,
          "filter[status]": "open",
          "filter[cashier_id]": userId,
        },
      });
      return (res.data ?? []).find((row) => String(row.status).toLowerCase() === "open") ?? null;
    } catch {
      return null;
    }
  }, [tillFloatEnabled]);

  const findSuspendedSessionForUser = useCallback(async (userId) => {
    if (!tillFloatEnabled || !userId) return null;
    try {
      const res = await apiRequest("/till-float-sessions", {
        searchParams: {
          per_page: 10,
          "filter[status]": "suspended",
          "filter[cashier_id]": userId,
        },
      });
      return (res.data ?? []).find((row) => String(row.status).toLowerCase() === "suspended") ?? null;
    } catch {
      return null;
    }
  }, [tillFloatEnabled]);

  const refreshReport = useCallback(async (sessionId) => {
    if (!tillFloatEnabled) {
      setSessionReport(null);
      return null;
    }
    const id = sessionId ?? activeSession?.id;
    if (!id) {
      setSessionReport(null);
      return null;
    }
    try {
      const report = await apiRequest(`/pos/sessions/${id}/x-report`);
      setSessionReport(report);
      return report;
    } catch {
      setSessionReport(null);
      return null;
    }
  }, [activeSession?.id, tillFloatEnabled]);

  useEffect(() => {
    let cancelled = false;

    if (!tillFloatEnabled) {
      clearStoredActiveSession();
      setActiveSession(null);
      setSuspendedSession(null);
      setSessionReport(null);
      setLoading(false);
      return undefined;
    }

    const stored = getStoredActiveSession();
    if (!pathNeedsPosSession(pathname) && !stored) {
      setActiveSession(null);
      setSuspendedSession(null);
      setSessionReport(null);
      setLoading(false);
      return undefined;
    }

    async function init() {
      setLoading(true);
      let verified = stored ? await verifySession(stored) : null;
      if (!verified && user?.id) {
        const recovered = await findOpenSessionForUser(user.id);
        if (recovered) {
          verified = await verifySession(recovered);
        }
      }
      const suspended = !verified && user?.id ? await findSuspendedSessionForUser(user.id) : null;
      if (!cancelled) {
        setActiveSession(verified);
        setSuspendedSession(suspended);
        if (verified?.id) {
          await refreshReport(verified.id);
        }
        setLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [
    tillFloatEnabled,
    verifySession,
    refreshReport,
    findOpenSessionForUser,
    findSuspendedSessionForUser,
    user?.id,
    pathname,
  ]);

  const openSession = useCallback(
    async ({ till_id, branch_id, working_amount, payment_type, device_identifier }) => {
      if (!tillFloatEnabled) {
        throw new Error("Till sessions are not enabled for this organization.");
      }
      setBusy(true);
      setError(null);
      try {
        const session = await apiRequest("/pos/sessions/open", {
          method: "POST",
          body: {
            till_id,
            branch_id,
            working_amount: Number(working_amount) || 0,
            payment_type: payment_type || "CASH",
            ...(device_identifier ? { device_identifier } : {}),
          },
        });
        setStoredActiveSession(session);
        setActiveSession(session);
        await refreshReport(session.id);
        // New float session → Cash Sales # starts at 1; refresh local peek immediately.
        try {
          const { ensurePosOfflineOrderNumbers } = await import("@/lib/pos-offline");
          await ensurePosOfflineOrderNumbers({
            force: true,
            floatSessionId: session?.id ?? null,
          });
        } catch {
          /* peek is best-effort — cart load also peeks next_pos_order_num */
        }
        return session;
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "Could not open session";
        setError(message);
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [refreshReport, tillFloatEnabled],
  );

  const addFloat = useCallback(
    async ({ new_float, payment_type }) => {
      if (!tillFloatEnabled || !activeSession?.id) return null;
      setBusy(true);
      setError(null);
      try {
        const session = await apiRequest(`/pos/sessions/${activeSession.id}/add-float`, {
          method: "POST",
          body: {
            new_float: Number(new_float),
            payment_type: payment_type || "CASH",
          },
        });
        setStoredActiveSession(session);
        setActiveSession(session);
        await refreshReport(session.id);
        return session;
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "Could not add float";
        setError(message);
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [activeSession, refreshReport, tillFloatEnabled],
  );

  const recordCashMovement = useCallback(
    async ({ type, amount, reason }) => {
      if (!tillFloatEnabled || !activeSession?.id) return null;
      setBusy(true);
      setError(null);
      try {
        const session = await apiRequest(`/pos/sessions/${activeSession.id}/cash-movement`, {
          method: "POST",
          body: {
            type,
            amount: Number(amount),
            reason: reason?.trim() || null,
          },
        });
        setStoredActiveSession(session);
        setActiveSession(session);
        await refreshReport(session.id);
        return session;
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "Could not record cash movement";
        setError(message);
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [activeSession, refreshReport, tillFloatEnabled],
  );

  const recordSessionExpense = useCallback(
    async ({ expense_group_id, expense_amount, description, payment_method_id }) => {
      if (!tillFloatEnabled || !activeSession?.id) {
        const message = !tillFloatEnabled
          ? "Till float sessions are not enabled."
          : "No open till session. Open a session before recording expenses.";
        setError(message);
        throw new Error(message);
      }
      const trimmedDescription = String(description ?? "").trim();
      if (!trimmedDescription) {
        setError("Enter a description for this expense.");
        throw new Error("Description is required.");
      }
      setBusy(true);
      setError(null);
      try {
        const body = {
          expense_group_id: Number(expense_group_id),
          expense_amount: Number(expense_amount),
          description: trimmedDescription,
        };
        const methodId = Number(payment_method_id);
        if (Number.isFinite(methodId) && methodId > 0) {
          body.payment_method_id = methodId;
        }
        const result = await apiRequest(`/pos/sessions/${activeSession.id}/expenses`, {
          method: "POST",
          headers: { "X-Centrix-Client": "centrix-erp-web" },
          body,
        });
        if (result?.pending_approval) {
          notifyWarning("Expense submitted for admin approval.");
        }
        await refreshReport(activeSession.id);
        const verified = await verifySession(activeSession);
        if (verified) {
          setStoredActiveSession(verified);
          setActiveSession(verified);
        }
        return true;
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "Could not record expense";
        setError(message);
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [activeSession, refreshReport, verifySession, tillFloatEnabled],
  );

  const refreshActiveSession = useCallback(async () => {
    if (!tillFloatEnabled) return null;
    if (activeSession?.id) {
      const verified = await verifySession(activeSession);
      setActiveSession(verified);
      if (verified?.id) await refreshReport(verified.id);
      return verified;
    }
    // Shop Debtors / Collect payment: recover the cashier's open till even when
    // this browser tab never opened External POS (no stored session).
    if (!user?.id) return null;
    const recovered = await findOpenSessionForUser(user.id);
    if (!recovered) return null;
    const verified = await verifySession(recovered);
    setActiveSession(verified);
    if (verified?.id) await refreshReport(verified.id);
    return verified;
  }, [activeSession, verifySession, refreshReport, tillFloatEnabled, user?.id, findOpenSessionForUser]);

  const suspendSession = useCallback(async () => {
    if (!tillFloatEnabled || !activeSession?.id) return null;
    setBusy(true);
    setError(null);
    try {
      const session = await apiRequest(`/pos/sessions/${activeSession.id}/suspend`, {
        method: "POST",
      });
      clearStoredActiveSession();
      setActiveSession(null);
      setSessionReport(null);
      setSuspendedSession(session);
      return session;
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Could not suspend session";
      setError(message);
      throw e;
    } finally {
      setBusy(false);
    }
  }, [activeSession, tillFloatEnabled]);

  const resumeSession = useCallback(
    async (sessionId) => {
      if (!tillFloatEnabled) return null;
      const id = sessionId ?? suspendedSession?.id ?? activeSession?.id;
      if (!id) return null;
      setBusy(true);
      setError(null);
      try {
        const session = await apiRequest(`/pos/sessions/${id}/resume`, {
          method: "POST",
        });
        setStoredActiveSession(session);
        setActiveSession(session);
        setSuspendedSession(null);
        await refreshReport(session.id);
        return session;
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "Could not resume session";
        setError(message);
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [activeSession, refreshReport, suspendedSession, tillFloatEnabled],
  );

  const closeSession = useCallback(
    async ({ closing_amount, expected_amount, notes, closing_denominations }) => {
      if (!tillFloatEnabled || !activeSession?.id) return null;
      setBusy(true);
      setError(null);
      try {
        const res = await apiRequest(`/pos/sessions/${activeSession.id}/close`, {
          method: "POST",
          body: {
            closing_amount: Number(closing_amount),
            expected_amount:
              expected_amount != null
                ? Number(expected_amount)
                : resolveTillReportBundle(sessionReport).report?.expected_cash,
            notes: notes?.trim() || null,
            closing_denominations: closing_denominations ?? null,
          },
        });
        clearStoredActiveSession();
        setActiveSession(null);
        setSuspendedSession(null);
        setSessionReport(null);
        return res;
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "Could not close session";
        setError(message);
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [activeSession, sessionReport, tillFloatEnabled],
  );

  const clearSession = useCallback(() => {
    clearStoredActiveSession();
    setActiveSession(null);
    setSuspendedSession(null);
    setSessionReport(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      capabilities,
      hasPosTill,
      tillFloatEnabled,
      activeSession,
      suspendedSession,
      sessionReport,
      loading,
      busy,
      error,
      setError,
      openSession,
      addFloat,
      recordCashMovement,
      recordSessionExpense,
      suspendSession,
      resumeSession,
      closeSession,
      clearSession,
      refreshReport,
      refreshActiveSession,
      verifySession,
      tillId: activeSession?.till_id ?? null,
      floatSessionId: activeSession?.id ?? null,
    }),
    [
      user,
      capabilities,
      hasPosTill,
      tillFloatEnabled,
      activeSession,
      suspendedSession,
      sessionReport,
      loading,
      busy,
      error,
      openSession,
      addFloat,
      recordCashMovement,
      recordSessionExpense,
      suspendSession,
      resumeSession,
      closeSession,
      clearSession,
      refreshReport,
      refreshActiveSession,
      verifySession,
    ],
  );

  return <PosSessionContext.Provider value={value}>{children}</PosSessionContext.Provider>;
}

export function usePosSession() {
  const ctx = useContext(PosSessionContext);
  if (!ctx) throw new Error("usePosSession must be used within PosSessionProvider");
  return ctx;
}
