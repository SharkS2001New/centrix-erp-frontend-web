"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { GLOBAL_BRANCH_CHANGED_EVENT } from "@/lib/global-branch";
import { activeOrganizationId, ORGANIZATION_CHANGED_EVENT } from "@/lib/organization-scope";

const defaultValue = {
  isActive: true,
  paneHref: null,
  abortSignal: null,
};

const TabPaneActivityContext = createContext(defaultValue);

function paneKeyFromHref(paneHref) {
  if (!paneHref) return "__no_pane__";
  const path = String(paneHref).split("?")[0] || "";
  return path || "__no_pane__";
}

function scopedPaneKey(paneHref) {
  return `${activeOrganizationId() ?? "0"}:${paneKeyFromHref(paneHref)}`;
}

/**
 * Marks a tab pane as active or suspended.
 *
 * Keep-alive panes must NOT share an AbortController that aborts on suspend or
 * unmount — React Strict Mode remounts and tab switches were surfacing
 * AbortError on create/edit forms. Request cancellation belongs inside the
 * screen (local effects), not the tab host.
 */
export function TabPaneActivityProvider({ paneHref, isActive, children }) {
  const value = useMemo(
    () => ({
      isActive,
      paneHref,
      abortSignal: null,
    }),
    [isActive, paneHref],
  );

  return <TabPaneActivityContext.Provider value={value}>{children}</TabPaneActivityContext.Provider>;
}

export function useTabPaneActive() {
  return useContext(TabPaneActivityContext);
}

/**
 * Run an effect only while this tab pane is active (e.g. polling).
 * Re-runs when the pane becomes active again — use useTabAwareDataLoad for fetches.
 */
export function useTabAwareEffect(effect, deps) {
  const { isActive } = useTabPaneActive();

  useEffect(() => {
    if (!isActive) return undefined;
    return effect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller supplies deps
  }, [isActive, ...deps]);
}

/**
 * Load data once the first time a pane becomes active. Skips reload when returning
 * to a suspended form tab so unsaved inputs are not reset. Retries if the first
 * load failed while the pane was active.
 */
export function useTabAwareInitialLoad(loadFn) {
  const { isActive } = useTabPaneActive();
  const completedRef = useRef(false);

  useEffect(() => {
    if (!isActive || completedRef.current) return undefined;

    let cancelled = false;
    void (async () => {
      try {
        await loadFn();
        if (!cancelled) completedRef.current = true;
      } catch {
        /* allow retry when the pane is active again after a failed load */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isActive, loadFn]);
}

/** @type {Map<string, string>} */
const loadedDepsByPane = new Map();

/** @type {Map<string, number>} */
const loadedAtByPane = new Map();

/**
 * Fetch/reload while the pane is active when the load identity / depsKey changes.
 * Returning to a keep-alive tab does NOT refetch for the same deps — unless
 * `refetchOnActivate` is set (order queues, debtors lists after mutations on other tabs).
 *
 * Usage:
 * - useTabAwareDataLoad(loadFn) — load while active when filters change; skip
 *   refetch on tab return even if loadFn identity churned while suspended
 * - useTabAwareDataLoad(loadFn, { refetchOnActivate: true }) — always reload when
 *   the pane becomes active again (list screens that must reflect other-tab edits)
 * - useTabAwareDataLoad(loadFn, { refetchOnActivate: true, softEvictMs: 20000 }) —
 *   skip activate refetch if the last load for this pane was within softEvictMs
 * - useTabAwareDataLoad(loadFn, { depsKey, hasData }) — skip when depsKey was already
 *   loaded for this pane and the screen still has (or restored) data
 *
 * Call loadFn() directly from Refresh. Use invalidateTabAwareDataLoad(paneHref) if
 * the next activation must fetch again.
 */
export function useTabAwareDataLoad(loadFn, options) {
  const { isActive, paneHref } = useTabPaneActive();
  const loadFnRef = useRef(loadFn);
  const lastLoadedFnRef = useRef(null);
  const wasActiveRef = useRef(false);
  const loadedOnceRef = useRef(false);
  const globalBranchRevisionRef = useRef(0);
  const organizationRevisionRef = useRef(0);
  const [globalBranchRevision, setGlobalBranchRevision] = useState(0);
  const [organizationRevision, setOrganizationRevision] = useState(0);

  const depsKey = options?.depsKey;
  const hasData = Boolean(options?.hasData);
  const refetchOnActivate = Boolean(options?.refetchOnActivate);
  const softEvictMs = Number(options?.softEvictMs) > 0 ? Number(options.softEvictMs) : 0;
  const paneKey = scopedPaneKey(paneHref);

  useEffect(() => {
    const onGlobalBranchChanged = () => setGlobalBranchRevision((revision) => revision + 1);
    const onOrganizationChanged = () => setOrganizationRevision((revision) => revision + 1);
    window.addEventListener(GLOBAL_BRANCH_CHANGED_EVENT, onGlobalBranchChanged);
    window.addEventListener(ORGANIZATION_CHANGED_EVENT, onOrganizationChanged);
    return () => {
      window.removeEventListener(GLOBAL_BRANCH_CHANGED_EVENT, onGlobalBranchChanged);
      window.removeEventListener(ORGANIZATION_CHANGED_EVENT, onOrganizationChanged);
    };
  }, []);

  useEffect(() => {
    loadFnRef.current = loadFn;
  }, [loadFn]);

  useEffect(() => {
    if (!isActive) {
      wasActiveRef.current = false;
      return undefined;
    }

    const branchChanged = globalBranchRevisionRef.current !== globalBranchRevision;
    globalBranchRevisionRef.current = globalBranchRevision;
    const organizationChanged = organizationRevisionRef.current !== organizationRevision;
    organizationRevisionRef.current = organizationRevision;
    const scopeChanged = branchChanged || organizationChanged;
    const becameActive = !wasActiveRef.current;
    wasActiveRef.current = true;

    const withinSoftEvict =
      softEvictMs > 0 &&
      loadedOnceRef.current &&
      Date.now() - (loadedAtByPane.get(paneKey) ?? 0) < softEvictMs;

    if (depsKey != null) {
      if (!refetchOnActivate && loadedDepsByPane.get(paneKey) === depsKey && hasData) {
        return undefined;
      }
      if (becameActive && refetchOnActivate && withinSoftEvict && hasData && loadedDepsByPane.get(paneKey) === depsKey) {
        return undefined;
      }
      let cancelled = false;
      void (async () => {
        try {
          await loadFnRef.current();
          if (!cancelled) {
            loadedDepsByPane.set(paneKey, depsKey);
            loadedAtByPane.set(paneKey, Date.now());
            loadedOnceRef.current = true;
          }
        } catch {
          // Loaders should handle errors; never leave an unhandledrejection.
        }
      })();
      return () => {
        cancelled = true;
      };
    }

    // Bare mode: filter/pagination changes while active must reload. Returning to
    // a suspended tab must not reload just because loadFn got a new identity —
    // unless this screen opted into refetchOnActivate (sales/debtors queues).
    if (becameActive && loadedOnceRef.current && !refetchOnActivate && !scopeChanged) {
      lastLoadedFnRef.current = loadFn;
      return undefined;
    }

    if (becameActive && refetchOnActivate && withinSoftEvict && !scopeChanged) {
      lastLoadedFnRef.current = loadFn;
      return undefined;
    }

    if (!becameActive && lastLoadedFnRef.current === loadFn && !scopeChanged) return undefined;
    lastLoadedFnRef.current = loadFn;
    void (async () => {
      try {
        await loadFn();
        loadedAtByPane.set(paneKey, Date.now());
        loadedOnceRef.current = true;
      } catch {
        // Loaders should handle errors; never leave an unhandledrejection.
      }
    })();
    return undefined;
  }, [globalBranchRevision, organizationRevision, isActive, loadFn, paneKey, depsKey, hasData, refetchOnActivate, softEvictMs]);
}

/** Force the next depsKey-based activation to reload. */
export function invalidateTabAwareDataLoad(paneHref) {
  const key = scopedPaneKey(paneHref);
  loadedDepsByPane.delete(key);
  loadedAtByPane.delete(key);
}

/** After org settings save, other keep-alive tabs should refetch when reactivated. */
export function invalidateAllTabAwareDataLoads() {
  loadedDepsByPane.clear();
  loadedAtByPane.clear();
}

/** Mark deps as already loaded (e.g. after hydrating from tab pane cache). */
export function markTabAwareDataLoaded(paneHref, depsKey) {
  if (depsKey == null) return;
  const key = scopedPaneKey(paneHref);
  loadedDepsByPane.set(key, depsKey);
  loadedAtByPane.set(key, Date.now());
}
