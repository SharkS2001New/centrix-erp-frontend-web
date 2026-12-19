import { getToken, clearSession, isScreenLocked, canSeeServerErrorDetail, getAuthEpoch, hasAuthSession, isAuthSessionRotationInFlight } from "./auth-storage";
import { isLicenseExpiredApiCode } from "./organization-license";
import { apiFetchCredentials, useCookieAuth } from "./auth-config";
import { apiV1BaseUrl } from "./api-base-url";
import { endServerAuthSession } from "./end-auth-session";
import { beginAppLoading, endAppLoading, isPageNavigationLoading } from "./app-loading";
import { emitSystemIssue } from "./system-issue-dispatcher";
import { logApiErrorIssue, logSlowRequestIssue } from "./system-issue-reports";
import { parseServerDurationMs } from "./latency-split";
import { notifyError as showErrorToast } from "./notify";
import { handleCacheInvalidation } from "./cache-invalidation";
import { mayAffectInAppNotifications, notifyNotificationsChanged } from "./notification-events";
import { compressImageFileIfNeeded, compressPresetForUpload } from "./image-compress";
import { invalidateEntityPhotoCache } from "./entity-photo-cache";
import { applyGlobalBranchToUrl, selectedGlobalBranchId } from "./global-branch";
import { humanizeKraDeviceErrorMessage } from "./kra-device-errors";
import {
  ATTENDANCE_AGENT_TIMEOUT_MESSAGE,
  isAttendanceAgentApiPath,
} from "./attendance-agent";

const baseUrl = () => apiV1BaseUrl();

export { apiV1BaseUrl };

/**
 * Clear HttpOnly session cookie on the API (cookie-auth mode only).
 * Prefer {@link endServerAuthSession} when a bearer token may also need revoking.
 */
export async function revokeServerAuthSession() {
  if (!useCookieAuth) {
    return;
  }
  await endServerAuthSession();
}

function isAuthEndpoint(path) {
  const normalized = path.startsWith("http") ? new URL(path).pathname : path;
  return (
        normalized.includes("/auth/login") ||
        normalized.includes("/auth/pin-login") ||
        normalized.includes("/auth/logout") ||
    normalized.includes("/auth/switch-workspace") ||
    normalized.includes("/auth/switch-organization")
  );
}

export function isStaleWorkspaceChannelError({
  status,
  message,
  isAuthRequest,
  hasSession,
  sessionRotated,
}) {
  return (
    status === 403 &&
    !isAuthRequest &&
    hasSession &&
    sessionRotated &&
    /session was started from pos and cannot access this part of the system/i.test(
      String(message ?? ""),
    )
  );
}

export function apiBaseOrigin() {
  return baseUrl().replace(/\/api\/v1\/?$/, "");
}

/**
 * Rewrites authenticated API file URLs to the browser's configured API origin.
 * Backend serializers often use APP_URL, which may differ from NEXT_PUBLIC_API_URL.
 */
export function resolveProtectedFileUrl(url) {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("blob:") || trimmed.startsWith("data:")) return trimmed;

  const origin = apiBaseOrigin();

  if (trimmed.startsWith("/api/v1/") || trimmed.startsWith("/api/")) {
    return `${origin}${trimmed}`;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.pathname.startsWith("/api/v1/") || parsed.pathname.startsWith("/api/")) {
        return `${origin}${parsed.pathname}${parsed.search}`;
      }
    } catch {
      return trimmed;
    }
    return trimmed;
  }

  return null;
}

/** Turn API storage paths into absolute URLs the browser can load. */
export function resolveCustomerMediaUrl(url) {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const origin = apiBaseOrigin();
  if (trimmed.startsWith("/storage/")) return `${origin}${trimmed}`;
  if (trimmed.startsWith("storage/")) return `${origin}/${trimmed}`;
  return `${origin}/storage/${trimmed.replace(/^\//, "")}`;
}

export class ApiError extends Error {
  constructor(message, status, body, options = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    this.systemIssuePrompted = Boolean(options.systemIssuePrompted);
    /** True when the client already redirected to login / license — callers should soft-stop. */
    this.authRedirect = Boolean(options.authRedirect);
  }
}

/** Session ended and navigation away already started — don't surface as an app fault. */
export function isAuthRedirectError(error) {
  return error instanceof ApiError && error.authRedirect === true;
}

/**
 * After login redirect (or softFail), resolve in-flight calls as `undefined`
 * instead of rejecting — avoids Next.js Runtime ApiError overlays when callers
 * omit .catch (common for background AI / session-end races).
 */
function softCancelApiRequest(promise, options = {}) {
  return promise.catch((error) => {
    if (isAuthRedirectError(error) || options.softFail) {
      return undefined;
    }
    throw error;
  });
}

/** Centrix AI assistant / insights / voice — UI surfaces failures; don't open system-issue. */
export function isAiFeatureApiPath(path) {
  const normalized = String(path ?? "")
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/^\/api\/v1\//i, "")
    .replace(/^\/api\//i, "")
    .replace(/^\/+/, "");
  return normalized === "ai" || normalized.startsWith("ai/");
}

export { canSeeServerErrorDetail };

/** Message for the system-issue popup (generic for staff; technical for admins). */
export function formatSystemIssueMessage(data, statusText, apiPath) {
  if (canSeeServerErrorDetail() || (data && typeof data === "object" && data.expose_detail === true)) {
    const detail = formatApiErrorMessage(data, statusText);
    if (detail && !/^request failed$/i.test(detail)) {
      return detail;
    }
  }

  return `An error occurred in ${apiModuleLabel(apiPath)}. Please report this to your system administrator.`;
}

/** @param {unknown} error */
export function isSessionConflictError(error) {
  return (
    error instanceof ApiError
    && error.status === 403
    && (error.body?.code === "session_active_elsewhere"
      || String(error.message ?? "").toLowerCase().includes("another device"))
  );
}

/** Expected 403 from optional/enrichment calls — not a page-breaking client fault. */
export function isPermissionDeniedError(error) {
  if (error instanceof ApiError && error.status === 403) {
    return !isSessionConflictError(error);
  }
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /do not have permission|not authorized|forbidden/i.test(message);
}

export { isLicenseExpiredApiError, isLicenseExpiredApiCode } from "./organization-license";

/** @param {unknown} error */
export function isMissingProductWeightsError(error) {
  return error instanceof ApiError && error.body?.code === "missing_product_weights";
}

/** @param {unknown} error */
export function missingProductWeightsFromError(error) {
  if (!isMissingProductWeightsError(error)) return [];
  return Array.isArray(error.body?.products) ? error.body.products : [];
}

function dedupeRepeatedText(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return trimmed;

  const sentences = trimmed.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length >= 2 && sentences.every((sentence) => sentence === sentences[0])) {
    return sentences[0];
  }

  const mid = Math.floor(trimmed.length / 2);
  const first = trimmed.slice(0, mid).trim();
  const second = trimmed.slice(mid).trim().replace(/^\.\s*/, "");
  if (first && second === first) return first;

  return trimmed;
}

/** Prefer first Laravel validation message over generic text. */
export function formatApiErrorMessage(data, fallback = "Request failed") {
  if (typeof data === "object" && data !== null) {
    const errors = data.errors;
    if (errors && typeof errors === "object") {
      for (const messages of Object.values(errors)) {
        if (Array.isArray(messages) && messages[0]) {
          const raw = String(messages[0]);
          return humanizeKraDeviceErrorMessage(raw) ?? raw;
        }
      }
    }
    if (data.expose_detail === true) {
      if (typeof data.detail === "string" && data.detail.trim()) {
        const detail = data.detail.trim();
        return humanizeKraDeviceErrorMessage(detail) ?? detail;
      }
      if (typeof data.message === "string" && data.message.trim()) {
        const message = data.message.trim();
        return humanizeKraDeviceErrorMessage(message) ?? message;
      }
    }
    if (typeof data.message === "string" && data.message.trim()) {
      const detail = typeof data.detail === "string" && data.detail.trim() ? data.detail.trim() : "";
      const message = data.message.trim();
      if (/^server error$/i.test(message) && detail) {
        return humanizeKraDeviceErrorMessage(detail) ?? detail;
      }
      if (detail && detail !== message && !message.includes(detail) && !detail.includes(message)) {
        const combined = `${message} ${detail}`;
        return humanizeKraDeviceErrorMessage(combined) ?? combined;
      }
      const cleaned = dedupeRepeatedText(message);
      const kraHumanized = humanizeKraDeviceErrorMessage(cleaned);
      if (kraHumanized) return kraHumanized;
      // Org module gate (erp.module) — surface which module keys failed.
      if (/not enabled for your organization/i.test(cleaned)) {
        const moduleKey =
          (typeof data.module === "string" && data.module.trim()) ||
          (Array.isArray(data.modules) && data.modules.length
            ? data.modules.filter(Boolean).join(", ")
            : "");
        if (moduleKey) {
          return `${cleaned} Required module: ${moduleKey}.`;
        }
      }
      return cleaned;
    }
    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail.trim();
    }
    if (typeof data.error === "object" && data.error !== null) {
      if (typeof data.error.errorMessage === "string" && data.error.errorMessage.trim()) {
        return data.error.errorMessage;
      }
      if (typeof data.error.message === "string" && data.error.message.trim()) {
        return data.error.message;
      }
    }
  }
  return fallback || "Request failed";
}

/** Map an API path to a user-facing module label. */
export function apiModuleLabel(path) {
  const normalized = String(path ?? "")
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/^\/api\/v1\//i, "")
    .replace(/^\/api\//i, "")
    .replace(/^\/+/, "");
  const segments = normalized.split("/").filter(Boolean);
  const first = segments[0] ?? "application";
  const second = segments[1] ?? "";

  const labels = {
    organizations: "Platform",
    sales: "Sales",
    inventory: "Inventory",
    fulfillment: "Distribution",
    dispatch: "Distribution",
    trips: "Distribution",
    hr: "Human resources",
    employees: "Human resources",
    payroll: "Human resources",
    accounting: "Accounting",
    admin: "Administration",
    products: "Products",
    customers: "Customers",
    suppliers: "Suppliers",
    "lpo-mst": "Purchasing",
    lpo: "Purchasing",
    expenses: "Expenses",
    reports: "Reports",
    erp: "Settings",
    notifications: "Notifications",
    "action-requests": "Approvals",
    ai: "AI assistant",
  };

  if (first === "reports") {
    const accountingReports = new Set([
      "accounts-receivable",
      "accounts-payable",
      "general-ledger",
      "trial-balance",
      "balance-sheet",
      "profit-loss-gl",
      "cash-flow",
      "subledger-reconciliation",
      "journal-register",
    ]);
    if (accountingReports.has(second)) {
      return "Accounting";
    }
  }

  return labels[first] ?? first.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * User-facing message for form submit / save failures.
 * Super admins see backend detail; everyone else gets a module-scoped generic message.
 */
export function resolveSubmitErrorMessage(error, options = {}) {
  const { isSuperAdmin = false, moduleName, apiPath } = options;
  const moduleLabel = moduleName || (apiPath ? apiModuleLabel(apiPath) : "this module");
  const technicalViewer = isSuperAdmin || canSeeServerErrorDetail();

  if (isNetworkFetchError(error) || (typeof navigator !== "undefined" && navigator.onLine === false)) {
    return NETWORK_CONNECTIVITY_MESSAGE;
  }

  if (error instanceof ApiError) {
    if (error.systemIssuePrompted && !technicalViewer) {
      return `An error occurred in ${moduleLabel}. Please report this to your system administrator.`;
    }

    const body = error.body && typeof error.body === "object" ? error.body : null;
    if (body?.expose_detail === true || technicalViewer) {
      const detail = typeof body?.detail === "string" && body.detail.trim()
        ? body.detail.trim()
        : formatApiErrorMessage(body, "");
      if (detail) return detail;
    }
    if (body?.message && String(body.message).trim()) {
      return String(body.message).trim();
    }
    if (error.message && !/^server error$/i.test(error.message)) {
      return error.message;
    }
  }

  if (technicalViewer && error instanceof Error && error.message?.trim()) {
    return error.message.trim();
  }

  return `An error occurred in ${moduleLabel}. Please report this to your system administrator.`;
}

/** Prefer this over notifyError for API failures — skips toast when the system popup already opened. */
export function notifyActionError(error, fallback = "Request failed") {
  if (error instanceof ApiError && error.systemIssuePrompted) {
    return;
  }
  if (isNetworkFetchError(error) || (typeof navigator !== "undefined" && navigator.onLine === false)) {
    showErrorToast(NETWORK_CONNECTIVITY_MESSAGE);
    return;
  }
  const message =
    error instanceof ApiError
      ? formatApiErrorMessage(error.body, error.message || fallback)
      : error instanceof Error
        ? error.message
        : fallback;
  showErrorToast(message || fallback);
}

function shouldTrackNavigationFetch(options, method) {
  if (options.loading === false) return false;
  if (method !== "GET") return false;
  return isPageNavigationLoading();
}

/** @type {Map<string, Promise<unknown>>} */
const inflightGetRequests = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildApiUrl(path, searchParams) {
  const url = new URL(path.startsWith("http") ? path : `${baseUrl()}${path}`);
  if (searchParams) {
    for (const [k, v] of Object.entries(searchParams)) {
      if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    }
  }
  return url;
}

function getInflightDedupeKey(method, urlString) {
  if (method !== "GET") return null;
  return `GET:${urlString}`;
}

/** Organization configuration reads must bypass the browser HTTP cache after Save. */
export function isOrgSettingsApiPath(path) {
  const normalized = String(path ?? "");
  return (
    /\/erp\/settings(?:\/|$|\?)/i.test(normalized) ||
    /\/admin\/organizations\/\d+(?:\/settings(?:\/[^?#]*)?)?\/?(?:[?#]|$)/i.test(normalized)
  );
}

/** True when fetch/AbortController cancelled the request (expected control flow). */
export function isAbortError(error) {
  if (!error) return false;
  if (error.name === "AbortError") return true;
  if (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  return /signal is aborted|aborted without a reason|The user aborted a request/i.test(
    String(error.message ?? ""),
  );
}

/** Shown instead of browser noise like "Failed to fetch" when the device is offline. */
export const NETWORK_CONNECTIVITY_MESSAGE =
  "Please check your internet connection and try again.";

export {
  ATTENDANCE_AGENT_NOT_RUNNING_MESSAGE,
  ATTENDANCE_AGENT_TIMEOUT_MESSAGE,
  isAttendanceAgentApiPath,
  userFacingAttendanceAgentError,
} from "./attendance-agent";

/**
 * True for browser/network connectivity failures (offline, DNS, CORS-as-network, etc.).
 * @param {unknown} error
 */
export function isNetworkFetchError(error) {
  if (!error) return false;
  if (error instanceof ApiError && error.body?.code === "network_unavailable") {
    return true;
  }
  const message = String(
    error instanceof Error ? error.message : typeof error === "string" ? error : "",
  );
  if (
    /failed to fetch|networkerror|load failed|network request failed|fetch failed|internet connection|network is offline|err_internet_disconnected|err_network_changed|err_connection_timed_out|err_name_not_resolved/i.test(
      message,
    )
  ) {
    return true;
  }
  // Offline TypeErrors without a useful message (some WebViews).
  if (
    typeof navigator !== "undefined" &&
    navigator.onLine === false &&
    (error instanceof TypeError || (error instanceof Error && error.name === "TypeError"))
  ) {
    return true;
  }
  return false;
}

/** Replace raw fetch/network failures with a clear connectivity message. */
export function userFacingNetworkErrorMessage(error, fallback = NETWORK_CONNECTIVITY_MESSAGE, apiPath = null) {
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (isNetworkFetchError(error)) {
    if (isAttendanceAgentApiPath(apiPath)) {
      return ATTENDANCE_AGENT_TIMEOUT_MESSAGE;
    }
    if (isAiFeatureApiPath(apiPath) && !offline) {
      return "Server is down";
    }
    return NETWORK_CONNECTIVITY_MESSAGE;
  }
  if (error instanceof Error && error.message?.trim()) return error.message.trim();
  if (offline) {
    if (isAttendanceAgentApiPath(apiPath)) {
      return ATTENDANCE_AGENT_TIMEOUT_MESSAGE;
    }
    return NETWORK_CONNECTIVITY_MESSAGE;
  }
  return fallback;
}

export async function apiRequest(path, options = {}) {
  const method = options.method ?? "GET";
  const url = buildApiUrl(path, options.searchParams);
  applyGlobalBranchToUrl(url, selectedGlobalBranchId(), method, options.searchParams);
  // Never share in-flight GETs that carry an AbortSignal — aborting one waiter
  // would reject every other caller of the same URL (POS product search did this).
  const dedupeKey =
    options.signal ||
    options.dedupe === false ||
    (method === "GET" && isOrgSettingsApiPath(path))
      ? null
      : getInflightDedupeKey(method, url.toString());

  if (dedupeKey && inflightGetRequests.has(dedupeKey)) {
    return inflightGetRequests.get(dedupeKey);
  }

  const promise = softCancelApiRequest(
    performApiRequest(path, url, { ...options, method }),
    options,
  );
  if (dedupeKey) {
    inflightGetRequests.set(dedupeKey, promise);
    promise.finally(() => {
      if (inflightGetRequests.get(dedupeKey) === promise) {
        inflightGetRequests.delete(dedupeKey);
      }
    });
  }

  return promise;
}

async function performApiRequest(path, url, options = {}) {
  const method = options.method ?? "GET";
  const trackNavigation = shouldTrackNavigationFetch(options, method);
  const apiPath = path.startsWith("http") ? new URL(path).pathname : path;
  const productApiPath = `/${apiPath
    .replace(/^\/api\/v\d+/, "")
    .split("?")[0]
    .replace(/^\/+|\/+$/g, "")}`;
  const isProductAttributeApiPath =
    productApiPath === "/products" ||
    productApiPath.startsWith("/products/") ||
    productApiPath === "/product-attributes" ||
    productApiPath.startsWith("/product-attributes/");
  // AI feature errors are shown in-panel; default off so a bad OpenAI key doesn't
  // open the system-issue "report to administrator" dialog / Runtime overlay noise.
  const trackIssues = isAiFeatureApiPath(apiPath)
    ? options.reportIssues === true
    : options.reportIssues !== false;
  const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  // Capture before await — workspace switch rotates Sanctum tokens mid-flight.
  const requestAuthEpoch = getAuthEpoch();
  const requestBearerToken =
    options.token !== undefined ? options.token : getToken();

  if (trackNavigation) beginAppLoading(options.loadingLabel ?? "Loading…");

  try {
    const token = requestBearerToken;
    const headers = {
      Accept: "application/json",
      ...options.headers,
      ...(isProductAttributeApiPath ? { "X-Centrix-Client": "centrix-erp-web" } : {}),
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const cacheMode =
      options.cache ??
      (method === "GET" && isOrgSettingsApiPath(path) ? "no-store" : undefined);

    const res = await fetch(url.toString(), {
      method,
      headers,
      credentials: apiFetchCredentials(),
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
      ...(cacheMode ? { cache: cacheMode } : {}),
    });

    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    const durationMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt;

    if (!res.ok) {
      if (
        res.status === 429 &&
        method === "GET" &&
        !options._rateLimitRetried &&
        options.retryOnRateLimit !== false &&
        !options.signal?.aborted
      ) {
        const retryAfterHeader = Number(res.headers.get("Retry-After"));
        const retryMs = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
          ? Math.min(retryAfterHeader * 1000, 8000)
          : 1500;
        await sleep(retryMs);
        return performApiRequest(path, url, { ...options, _rateLimitRetried: true, reportIssues: false });
      }

      if (typeof window !== "undefined") {
        const code = data?.code;
        const licenseExpired = isLicenseExpiredApiCode(code);
        const authRotatedSinceRequest =
          requestAuthEpoch !== getAuthEpoch() ||
          (!useCookieAuth &&
            requestBearerToken &&
            getToken() &&
            requestBearerToken !== getToken());
        // Stale 401 after backoffice→POS (or any) token rotation must not wipe the new session.
        // Also suppress while switch-workspace is in flight: requests that start after the
        // epoch bump still carry the old token until setSession finishes — those 401s look
        // "fresh" and used to hard-logout mid module switch.
        const ignoreStaleUnauthorized =
          res.status === 401 &&
          hasAuthSession() &&
          !licenseExpired &&
          code !== "session_active_elsewhere" &&
          (authRotatedSinceRequest || isAuthSessionRotationInFlight());
        const errorMessage = formatApiErrorMessage(data, res.statusText);
        if (
          !licenseExpired &&
          isStaleWorkspaceChannelError({
            status: res.status,
            message: errorMessage,
            isAuthRequest: isAuthEndpoint(path),
            hasSession: hasAuthSession(),
            sessionRotated:
              authRotatedSinceRequest || isAuthSessionRotationInFlight(),
          })
        ) {
          // Ignore only outgoing-workspace requests rejected after the channel token rotated.
          return undefined;
        }

        let redirectedForAuth = false;
        if (licenseExpired && (res.status === 401 || res.status === 403)) {
          clearSession();
          localStorage.removeItem("pos_erp_active_session");
          if (!isAuthEndpoint(path)) {
            void revokeServerAuthSession().catch(() => {});
          }
          if (!window.location.pathname.startsWith("/login")) {
            window.location.assign("/login?reason=license");
            redirectedForAuth = true;
          }
        } else if (res.status === 401 && !ignoreStaleUnauthorized) {
          const locked = isScreenLocked();
          const stayOnPageWhileLocked =
            locked && code !== "session_active_elsewhere";

          if (!stayOnPageWhileLocked) {
            clearSession();
            localStorage.removeItem("pos_erp_active_session");
            if (!isAuthEndpoint(path)) {
              void revokeServerAuthSession().catch(() => {});
            }
            if (!window.location.pathname.startsWith("/login")) {
              const reason =
                code === "session_idle_timeout"
                  ? "idle"
                  : code === "session_active_elsewhere"
                    ? "session"
                    : "auth";
              window.location.assign(`/login?reason=${reason}`);
              redirectedForAuth = true;
            }
          }
        }

        if (redirectedForAuth) {
          throw new ApiError(
            formatApiErrorMessage(data, res.statusText),
            res.status,
            data,
            { authRedirect: true },
          );
        }
      }

      let errorMessage = formatApiErrorMessage(data, res.statusText);
      // Proxies sometimes return 519/520 when the origin / KRA bridge closed mid-request.
      if (res.status === 519 || res.status === 520) {
        errorMessage =
          humanizeKraDeviceErrorMessage(errorMessage) ??
          "The KRA fiscal device is not communicating with the system. Check that Comstore is running, the device is powered on and connected, then try again.";
      }
      const issueMessage = formatSystemIssueMessage(
        data,
        errorMessage || res.statusText,
        apiPath,
      );
      let systemIssuePrompted = false;
      // Auth failures are expected when the session ends — don't open system-issue UI.
      const skipIssueLog = res.status === 401 || res.status === 403;
      if (trackIssues && !skipIssueLog) {
        const report = await logApiErrorIssue({
          path: apiPath,
          method,
          status: res.status,
          message: issueMessage,
          durationMs,
          issueReportId: data?.issue_report_id ?? null,
          apiBody: data,
        });
        if (report?.id) {
          systemIssuePrompted = true;
          emitSystemIssue({
            type: "error",
            message: issueMessage,
            reportId: report.id,
            apiPath,
            httpMethod: method,
            httpStatus: res.status,
            durationMs,
          });
        }
      }
      throw new ApiError(errorMessage, res.status, data, { systemIssuePrompted });
    }

    if (trackIssues) {
      const serverMs = parseServerDurationMs(res, data);
      // Never block the caller — POS and other chatty paths return immediately.
      void logSlowRequestIssue({
        path: apiPath,
        method,
        status: res.status,
        durationMs,
        serverMs,
      }).catch(() => {});
    }

    if (mayAffectInAppNotifications(method, apiPath, data)) {
      notifyNotificationsChanged();
    }

    handleCacheInvalidation(method, apiPath);

    return data;
  } catch (error) {
    if (isAbortError(error) || options.signal?.aborted) {
      throw error;
    }
    // Don't surface browser "Failed to fetch" — tell the user to check connectivity.
    // Centrix AI paths: when the AI/API host is unreachable (and the device is online), say the server is down.
    if (!(error instanceof ApiError) && isNetworkFetchError(error)) {
      const offline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      const message = isAttendanceAgentApiPath(apiPath)
        ? ATTENDANCE_AGENT_TIMEOUT_MESSAGE
        : isAiFeatureApiPath(apiPath) && !offline
          ? "Server is down"
          : NETWORK_CONNECTIVITY_MESSAGE;
      throw new ApiError(
        message,
        0,
        { code: isAiFeatureApiPath(apiPath) && !offline ? "ai_server_down" : "network_unavailable" },
      );
    }
    if (trackIssues && !(error instanceof ApiError)) {
      const durationMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt;
      const rawMessage = error instanceof Error ? error.message : "Network request failed";
      const issueMessage = canSeeServerErrorDetail()
        ? rawMessage
        : `An error occurred in ${apiModuleLabel(apiPath)}. Please report this to your system administrator.`;
      const report = await logApiErrorIssue({
        path: apiPath,
        method,
        status: 0,
        message: issueMessage,
        durationMs,
      });
      if (report?.id) {
        emitSystemIssue({
          type: "error",
          message: issueMessage,
          reportId: report.id,
          apiPath,
          httpMethod: method,
          httpStatus: 0,
          durationMs,
        });
        if (error instanceof ApiError) {
          error.systemIssuePrompted = true;
        }
      }
    }
    throw error;
  } finally {
    if (trackNavigation) endAppLoading();
  }
}

/**
 * Stream Centrix AI chat (SSE). Calls onEvent for status, delta, done, and error events.
 */
export async function aiChatStream(body, { onEvent, signal } = {}) {
  const url = buildApiUrl("/ai/chat/stream");
  const token = getToken();
  const headers = {
    Accept: "text/event-stream",
    "Content-Type": "application/json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(url.toString(), {
      method: "POST",
      headers,
      credentials: apiFetchCredentials(),
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) {
      throw error;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new ApiError(NETWORK_CONNECTIVITY_MESSAGE, 0, { code: "network_unavailable" });
    }
    if (isNetworkFetchError(error)) {
      throw new ApiError("Server is down", 0, { code: "ai_server_down" });
    }
    throw error;
  }

  if (!res.ok) {
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new ApiError("Server is down", res.status, data);
    }
    throw new ApiError(formatApiErrorMessage(data, res.statusText), res.status, data);
  }

  if (!res.body) {
    throw new ApiError("Server is down", res.status);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let donePayload = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const line of block.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (!raw) continue;
        let event;
        try {
          event = JSON.parse(raw);
        } catch {
          continue;
        }
        onEvent?.(event);
        if (event.event === "done") {
          donePayload = event;
        }
        if (event.event === "error") {
          const code = String(event.error_code ?? event.code ?? "").toLowerCase();
          const down =
            code === "unavailable" ||
            code === "timeout" ||
            code === "ai_busy" ||
            code === "internal_error" ||
            code === "malformed_response" ||
            code === "provider_error" ||
            /server is down|temporarily unavailable|timed out|busy right now|contacting the ai/i.test(
              String(event.message ?? ""),
            );
          throw new ApiError(
            down ? "Server is down" : event.message || "Server is down",
            502,
            event,
          );
        }
      }
      boundary = buffer.indexOf("\n\n");
    }
  }

  return donePayload;
}

/**
 * Stream operational prune / optimize (SSE). Calls onEvent for status, step, done, error.
 */
export async function operationalPruneStream(body, { onEvent, signal } = {}) {
  const url = buildApiUrl("/admin/operational-prune/stream");
  const token = getToken();
  const headers = {
    Accept: "text/event-stream",
    "Content-Type": "application/json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url.toString(), {
    method: "POST",
    headers,
    credentials: apiFetchCredentials(),
    body: JSON.stringify(body ?? {}),
    signal,
  });

  if (!res.ok) {
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    throw new ApiError(formatApiErrorMessage(data, res.statusText), res.status, data);
  }

  if (!res.body) {
    throw new ApiError("Prune stream ended without a response body.", res.status);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let donePayload = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const line of block.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (!raw) continue;
        let event;
        try {
          event = JSON.parse(raw);
        } catch {
          continue;
        }
        onEvent?.(event);
        if (event.event === "done") {
          donePayload = event;
        }
        if (event.event === "error") {
          throw new ApiError(event.message || "Prune failed", 502, event);
        }
      }
      boundary = buffer.indexOf("\n\n");
    }
  }

  return donePayload;
}

/**
 * Stream ERP Speed live probe (SSE). Calls onEvent for status, step, done, error.
 */
export async function platformSpeedProbeStream({ range = "1h", onEvent, signal } = {}) {
  const url = buildApiUrl(`/admin/platform-speed/probe-stream?range=${encodeURIComponent(range)}`);
  const token = getToken();
  const headers = {
    Accept: "text/event-stream",
    "Content-Type": "application/json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url.toString(), {
    method: "POST",
    headers,
    credentials: apiFetchCredentials(),
    body: JSON.stringify({}),
    signal,
  });

  if (!res.ok) {
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    throw new ApiError(formatApiErrorMessage(data, res.statusText), res.status, data);
  }

  if (!res.body) {
    throw new ApiError("Speed probe stream ended without a response body.", res.status);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let donePayload = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const line of block.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (!raw) continue;
        let event;
        try {
          event = JSON.parse(raw);
        } catch {
          continue;
        }
        onEvent?.(event);
        if (event.event === "done") {
          donePayload = event;
        }
        if (event.event === "error") {
          throw new ApiError(event.message || "Live probe failed", 502, event);
        }
      }
      boundary = buffer.indexOf("\n\n");
    }
  }

  return donePayload;
}

/** Multipart upload (e.g. customer shop image, org logo). Always compresses images client-side first. */
export async function apiUpload(path, file, fieldName = "image", compressOptions = {}) {
  const preset =
    compressOptions.preset ?? compressPresetForUpload(path, fieldName);
  const uploadFile = await compressImageFileIfNeeded(file, {
    preset,
    ...compressOptions,
  });
  const url = new URL(path.startsWith("http") ? path : `${baseUrl()}${path}`);
  const token = getToken();
  const formData = new FormData();
  formData.append(fieldName, uploadFile);

  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url.toString(), {
    method: "POST",
    headers,
    credentials: apiFetchCredentials(),
    body: formData,
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    throw new ApiError(formatApiErrorMessage(data, res.statusText || "Upload failed"), res.status, data);
  }

  // Drop stale blob URLs so the next display fetch hits the new file (/…/image → /…/image/file).
  const cleanPath = String(path.split("?")[0] || "").replace(/\/$/, "");
  if (cleanPath.startsWith("/")) {
    invalidateEntityPhotoCache(`${apiBaseOrigin()}/api/v1${cleanPath}`);
  }

  return data;
}

export async function uploadCustomerShopImage(customerNum, file) {
  return apiUpload(`/customers/${customerNum}/shop-image`, file, "image", { preset: "photo" });
}

async function invalidateProductImageLocalCaches(productCode) {
  const code = String(productCode ?? "").trim();
  if (!code) return;
  invalidateEntityPhotoCache(
    `${apiBaseOrigin()}/api/v1/products/${encodeURIComponent(code)}/image`,
  );
  try {
    const { invalidateHotelPosProductImageCache } = await import("@/lib/hotel-pos-image-cache");
    invalidateHotelPosProductImageCache(code);
  } catch {
    /* hotel cache optional outside POS bundles */
  }
}

export async function uploadProductImage(productCode, file) {
  const data = await apiUpload(
    `/products/${encodeURIComponent(productCode)}/image`,
    file,
    "image",
    { preset: "photo" },
  );
  await invalidateProductImageLocalCaches(productCode);
  return data;
}

export async function importProductImageFromUrl(productCode, url) {
  const data = await apiRequest(`/products/${encodeURIComponent(productCode)}/image/from-url`, {
    method: "POST",
    body: { url: String(url ?? "").trim() },
  });
  await invalidateProductImageLocalCaches(productCode);
  return data;
}

export async function deleteProductImage(productCode) {
  const data = await apiRequest(`/products/${encodeURIComponent(productCode)}/image`, {
    method: "DELETE",
  });
  await invalidateProductImageLocalCaches(productCode);
  return data;
}

export async function apiFetchBlob(path) {
  const url = new URL(path.startsWith("http") ? path : `${baseUrl()}${path}`);
  const token = getToken();
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url.toString(), {
    method: "GET",
    headers,
    credentials: apiFetchCredentials(),
  });
  if (!res.ok) {
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    throw new ApiError(formatApiErrorMessage(data, res.statusText), res.status, data);
  }
  return res.blob();
}

export function employeeDocumentFilePath(employeeId, documentId) {
  return `/employees/${employeeId}/documents/${documentId}/file`;
}

export function drivingStudentDocumentFilePath(studentId, documentId) {
  return `/driving-school/students/${studentId}/documents/${documentId}/file`;
}

export function lpoAttachmentFilePath(attachmentId) {
  return `/lpo-attachments/${attachmentId}/file`;
}

export async function uploadEmployeePhoto(employeeId, file) {
  return apiUpload(`/employees/${employeeId}/photo`, file, "image", { preset: "photo" });
}

export async function uploadOrganizationLogo(organizationId, file, options = {}) {
  const path = options.uploadPath ?? `/organizations/${organizationId}/logo`;
  return apiUpload(path, file, "image", { preset: "logo", ...options.compress });
}

/** Multipart upload of multiple files; returns a Blob (e.g. ZIP download).
 *  Handles 202 queued responses by returning `{ queued: true, task_id }` instead of saving JSON as a ZIP.
 */
export async function apiUploadFilesForBlob(path, files, fieldName = "files", extraFields = {}) {
  const url = new URL(path.startsWith("http") ? path : `${baseUrl()}${path}`);
  const token = getToken();
  const formData = new FormData();
  for (const file of files) {
    const uploadFile = await compressImageFileIfNeeded(file, {
      preset: compressPresetForUpload(path, fieldName),
    });
    formData.append(`${fieldName}[]`, uploadFile);
  }
  for (const [key, value] of Object.entries(extraFields)) {
    if (value === undefined || value === null) continue;
    formData.append(key, String(value));
  }

  const headers = { Accept: "application/zip, application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url.toString(), {
    method: "POST",
    headers,
    credentials: apiFetchCredentials(),
    body: formData,
  });

  const contentType = (res.headers.get("content-type") || "").toLowerCase();

  if (res.status === 202 || contentType.includes("application/json")) {
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      throw new ApiError(formatApiErrorMessage(data, res.statusText), res.status, data);
    }
    if (data?.queued && data?.task_id) {
      return { queued: true, task_id: String(data.task_id), message: data.message };
    }
    throw new ApiError(
      formatApiErrorMessage(data, "Unexpected JSON response from converter."),
      res.status,
      data,
    );
  }

  if (!res.ok) {
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    throw new ApiError(formatApiErrorMessage(data, res.statusText), res.status, data);
  }

  const blob = await res.blob();
  const header = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  const isZip = header[0] === 0x50 && header[1] === 0x4b;
  if (!isZip) {
    throw new ApiError(
      "Converter did not return a valid ZIP file. Try again or use fewer/smaller dump files.",
      res.status,
      null,
    );
  }

  return blob;
}

export function organizationLogoFileUrl(organizationId, options = {}) {
  const relative = options.filePath ?? `/organizations/${organizationId}/logo/file`;
  return `${apiBaseOrigin()}/api/v1${relative}`;
}

export async function capturePodDelivery(saleId, payload) {
  const url = new URL(`${baseUrl()}/sales/orders/${saleId}/pod`);
  const token = getToken();
  const formData = new FormData();

  const recipient = payload.recipient_name ?? payload.pod_signer_name;
  if (recipient) formData.append("recipient_name", recipient);
  if (payload.notes ?? payload.pod_notes) formData.append("notes", payload.notes ?? payload.pod_notes);
  if (payload.trip_id) formData.append("trip_id", String(payload.trip_id));
  if (payload.status) formData.append("status", payload.status);
  if (payload.gps_lat != null) formData.append("gps_lat", String(payload.gps_lat));
  if (payload.gps_lng != null) formData.append("gps_lng", String(payload.gps_lng));
  if (payload.lines?.length) formData.append("lines", JSON.stringify(payload.lines));
  if (payload.photo instanceof File) {
    formData.append(
      "photo",
      await compressImageFileIfNeeded(payload.photo, { preset: "photo" }),
    );
  }
  if (payload.signature instanceof File) {
    formData.append(
      "signature",
      await compressImageFileIfNeeded(payload.signature, { preset: "document" }),
    );
  }

  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url.toString(), {
    method: "POST",
    headers,
    credentials: apiFetchCredentials(),
    body: formData,
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const msg =
      typeof data === "object" && data !== null && typeof data.message === "string"
        ? data.message
        : res.statusText || "POD capture failed";
    throw new ApiError(msg, res.status, data);
  }
  return data;
}

export function podRecordPhotoPath(podRecordId) {
  return `/pod-records/${podRecordId}/photo/file`;
}

export function podRecordSignaturePath(podRecordId) {
  return `/pod-records/${podRecordId}/signature/file`;
}

/** Multipart with extra fields (e.g. employee documents). */
export async function apiUploadForm(path, fields, fileField = "file") {
  const url = new URL(path.startsWith("http") ? path : `${baseUrl()}${path}`);
  const token = getToken();
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    if (value instanceof File) {
      const preset = compressPresetForUpload(path, key === fileField ? fileField : key);
      formData.append(key, await compressImageFileIfNeeded(value, { preset }));
    } else {
      formData.append(key, String(value));
    }
  }

  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url.toString(), {
    method: "POST",
    headers,
    credentials: apiFetchCredentials(),
    body: formData,
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const msg =
      typeof data === "object" && data !== null && typeof data.message === "string"
        ? data.message
        : res.statusText || "Upload failed";
    throw new ApiError(msg, res.status, data);
  }
  return data;
}

/** Multipart JSON + optional file (e.g. returns with proof). */
export async function apiRequestMultipart(path, fields, options = {}) {
  const url = new URL(path.startsWith("http") ? path : `${baseUrl()}${path}`);
  applyGlobalBranchToUrl(url, selectedGlobalBranchId(), options.method ?? "POST");
  const token = getToken();
  const formData = new FormData();

  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    if (value instanceof File) {
      const preset = compressPresetForUpload(path, key);
      formData.append(key, await compressImageFileIfNeeded(value, { preset }));
    } else if (typeof value === "object") {
      formData.append(key, JSON.stringify(value));
    } else {
      formData.append(key, String(value));
    }
  }

  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url.toString(), {
    method: options.method ?? "POST",
    headers,
    credentials: apiFetchCredentials(),
    body: formData,
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    throw new ApiError(formatApiErrorMessage(data, res.statusText || "Request failed"), res.status, data);
  }

  const method = options.method ?? "POST";
  const apiPath = path.startsWith("http") ? new URL(path).pathname : path;
  handleCacheInvalidation(method, apiPath);

  return data;
}

export function customerReturnProofFilePath(returnId) {
  return `/customer-returns/${returnId}/proof/file`;
}

export function supplierReturnProofFilePath(documentId) {
  return `/supplier-return-documents/${documentId}/proof/file`;
}
