export const SECURITY_DEFAULTS = {
  screen_lock_minutes: 5,
  session_idle_minutes: 60,
  require_strong_passwords: false,
  password_min_length: 8,
  password_expiry_enabled: true,
  password_expiry_days: 90,
  password_expiry_max_skips: 2,
  enable_pin_unlock: true,
};

export function mergeSecuritySettings(moduleSettings) {
  return { ...SECURITY_DEFAULTS, ...(moduleSettings?.security ?? {}) };
}

/** Resolve session timeouts from capabilities (top-level or module_settings.security). */
export function resolveSecurityTimeouts(capabilities) {
  const security = mergeSecuritySettings(capabilities?.module_settings);
  return {
    screen_lock_minutes: capabilities?.screen_lock_minutes ?? security.screen_lock_minutes,
    session_idle_minutes: capabilities?.session_idle_minutes ?? security.session_idle_minutes,
  };
}

export function nightSessionIdleMinutesForNow(capabilities, date = new Date()) {
  const policy = capabilities?.night_session;
  if (!policy?.enabled) return null;

  const timezone = policy.timezone || "Africa/Nairobi";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const currentMinutes = Number(values.hour) * 60 + Number(values.minute);
  const [startHour, startMinute] = String(policy.start || "23:00").split(":").map(Number);
  const [endHour, endMinute] = String(policy.end || "06:00").split(":").map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  const isNight = start === end
    ? false
    : start < end
      ? currentMinutes >= start && currentMinutes < end
      : currentMinutes >= start || currentMinutes < end;

  if (!isNight) return null;
  const minutes = Number(policy.idle_minutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 30;
}

export function securityFormFromApi(res) {
  const security = mergeSecuritySettings({ security: res?.security ?? res });
  return {
    screen_lock_minutes: String(security.screen_lock_minutes ?? 5),
    session_idle_minutes: String(security.session_idle_minutes ?? 60),
    require_strong_passwords: Boolean(security.require_strong_passwords),
    password_min_length: String(security.password_min_length ?? 8),
    password_expiry_enabled: Boolean(security.password_expiry_enabled),
    password_expiry_days: String(security.password_expiry_days ?? 90),
    password_expiry_max_skips: String(security.password_expiry_max_skips ?? 2),
    enable_pin_unlock: security.enable_pin_unlock !== false,
  };
}

export function securityPayloadFromForm(form) {
  const screenLock = Number(form.screen_lock_minutes) || 5;
  const sessionIdle = Number(form.session_idle_minutes) || 60;

  return {
    screen_lock_minutes: screenLock,
    session_idle_minutes: sessionIdle,
    require_strong_passwords: Boolean(form.require_strong_passwords),
    password_min_length: Number(form.password_min_length) || 8,
    password_expiry_enabled: Boolean(form.password_expiry_enabled),
    password_expiry_days: Number(form.password_expiry_days) || 90,
    password_expiry_max_skips: Number(form.password_expiry_max_skips) || 2,
    enable_pin_unlock: form.enable_pin_unlock !== false,
  };
}

export function validateSecurityForm(form) {
  const screenLock = Number(form.screen_lock_minutes);
  const sessionIdle = Number(form.session_idle_minutes);
  const expiryDays = Number(form.password_expiry_days);
  const maxSkips = Number(form.password_expiry_max_skips);

  if (!Number.isFinite(screenLock) || screenLock < 1 || screenLock > 120) {
    return "Screen lock must be between 1 and 120 minutes.";
  }
  if (!Number.isFinite(sessionIdle) || sessionIdle < 5 || sessionIdle > 480) {
    return "Sign-out timeout must be between 5 and 480 minutes.";
  }
  if (screenLock >= sessionIdle) {
    return "Screen lock must be less than the sign-out timeout.";
  }
  if (!Number.isFinite(expiryDays) || expiryDays < 30 || expiryDays > 730) {
    return "Password expiry must be between 30 and 730 days.";
  }
  if (!Number.isFinite(maxSkips) || maxSkips < 0 || maxSkips > 10) {
    return "Password expiry reminders can be skipped at most 10 times.";
  }

  return null;
}

/** @typedef {{ enabled?: boolean, expired?: boolean, forced?: boolean, skips_remaining?: number, skip_count?: number, max_skips?: number, expiry_days?: number, expires_at?: string|null, days_until_expiry?: number|null }} PasswordExpiryStatus */

export function isPasswordExpiryForced(user, passwordExpiry) {
  if (user?.must_change_password) return false;
  if (user?.must_change_pin) return false;
  if (passwordExpiry?.reason === "must_change_password") return false;
  return Boolean(passwordExpiry?.forced);
}

export function shouldPromptPasswordExpiry(user, passwordExpiry) {
  if (user?.must_change_password) return false;
  if (user?.must_change_pin) return false;
  if (!passwordExpiry?.enabled) return false;
  if (!passwordExpiry?.expired) return false;
  return !passwordExpiry?.forced;
}
