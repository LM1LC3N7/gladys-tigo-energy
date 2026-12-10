// -----------------------------------------------------------------------------
// The configuration of the manifest `config_schema`, normalized. The user
// name and the password are only kept in memory (Gladys keeps them in its
// database): never in /data, a log, a status or an error.
// -----------------------------------------------------------------------------

import { LIMITS, MAX_POWER_KW, POLL_SECONDS } from './constants.js';

/** Defaults, mirrored by the manifest (checked by test/manifest.test.js). */
export const DEFAULTS = {
  poll_seconds: POLL_SECONDS.default,
  max_power_kw: MAX_POWER_KW.default,
  language: 'fr',
};

export const LANGUAGES = ['fr', 'en'];

const bounded = (raw, { min, max, default: fallback }) => {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') {
    return fallback;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? Math.round(Math.max(min, Math.min(max, value))) : fallback;
};

/**
 * The user name (the e-mail address of the Tigo account): printable, no
 * control character, no `:` (it goes into HTTP Basic), 1 to 254 characters,
 * or ''.
 */
export function userOf(raw) {
  if (typeof raw !== 'string') return '';
  const text = raw.trim();
  return text.length >= 1 &&
    text.length <= LIMITS.userLength &&
    // eslint-disable-next-line no-control-regex
    !/[\x00-\x1f\x7f:]/.test(text)
    ? text
    : '';
}

/** The password: 1 to 256 characters, no control character (CR, LF...), or ''. Never trimmed. */
export function passwordOf(raw) {
  if (typeof raw !== 'string') return '';
  return raw.length >= 1 &&
    raw.length <= LIMITS.passwordLength &&
    // eslint-disable-next-line no-control-regex
    !/[\x00-\x1f\x7f]/.test(raw)
    ? raw
    : '';
}

export function normalizeConfig(raw = {}) {
  const language = String(raw?.language ?? DEFAULTS.language)
    .trim()
    .toLowerCase();
  const user = userOf(raw?.username);
  const password = passwordOf(raw?.password);
  const userGiven = String(raw?.username ?? '').trim() !== '';
  const passwordGiven = typeof raw?.password === 'string' && raw.password !== '';
  return {
    user,
    password,
    /** Why the configuration cannot be used. A password without a user name is refused. */
    problem: !userGiven
      ? 'missing_user'
      : !user
        ? 'bad_user'
        : !passwordGiven
          ? 'missing_password'
          : !password
            ? 'bad_password'
            : undefined,
    pollMs: bounded(raw?.poll_seconds, POLL_SECONDS) * 1000,
    maxKw: bounded(raw?.max_power_kw, MAX_POWER_KW),
    language: LANGUAGES.includes(language) ? language : DEFAULTS.language,
  };
}
