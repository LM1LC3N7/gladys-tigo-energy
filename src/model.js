// -----------------------------------------------------------------------------
// The answers of the API -> plain values (pure). Strict numbers only: a
// number, or a plain decimal string ("12.5"); null, '', a boolean or a text
// is unknown, never 0; a value out of its bounds is unknown too.
//
// Shapes: the official PDF "Tigo REST API V3" (Tigo help center, article
// attachment 360041622173), cross-checked with the MIT client PyTigo 0.4.6:
// - login: `{ user: { user_id, auth, expires (ISO 8601), user_type } }`,
//   `auth` the token;
// - systems (`page`, `limit`): `{ systems: [{ system_id, name, timezone,
//   power_rating, ... }] }`; `status` and `recent_alerts_count` are NOT in
//   the documentation (community clients read them): kept only when given;
// - summary: `{ summary: { lifetime_energy_dc, ytd_energy_dc,
//   daily_energy_dc (Wh), last_power_dc (W), updated_on (ISO 8601 with its
//   offset) } }`.
// -----------------------------------------------------------------------------

import { LIMITS } from './constants.js';
import { TigoError } from './http.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** A strict finite number within [min, max] (a number or a plain decimal string), else undefined. */
export function num(value, min = -Infinity, max = Infinity) {
  let n;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string' && /^-?\d{1,15}(\.\d{1,12})?$/.test(value)) n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

/**
 * An ISO 8601 date WITH its offset (`Z` or `±hh:mm`) -> ms, else undefined.
 * A date without an offset would be read in the local zone: unreadable.
 */
export function timeOf(value) {
  if (typeof value !== 'string' || value.length > 40) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    return undefined;
  }
  const at = Date.parse(value);
  return Number.isFinite(at) ? at : undefined;
}

/** A system id: digits only (a number or a string), 1 to 12, else undefined. */
export function systemIdOf(value) {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof text === 'string' && /^[0-9]{1,12}$/.test(text) && Number(text) > 0
    ? text
    : undefined;
}

/** A short printable text (control characters dropped, spaces folded), else undefined. */
export function textOf(value, max) {
  if (typeof value !== 'string') return undefined;
  const text = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max).join('').trimEnd() : text;
}

/**
 * The login answer -> `{ token, expires (ms | undefined) }`; `bad_response`
 * when there is no usable token (printable ASCII, no space, 8 to 4096).
 */
export function parseLogin(json) {
  const user = isObject(json) ? json.user : undefined;
  const token = isObject(user) ? user.auth : undefined;
  if (typeof token !== 'string' || !/^[\x21-\x7e]{8,4096}$/.test(token)) {
    throw new TigoError('bad_response', 'login answer without a token');
  }
  return { token, expires: timeOf(user.expires) };
}

/**
 * The systems answer -> `[{ id, name, status, alerts }]`, sorted by id, the
 * first LIMITS.systems only; an entry without a readable id is dropped.
 * `bad_response` when `systems` is not a list.
 */
export function parseSystems(json) {
  if (!isObject(json) || !Array.isArray(json.systems)) {
    throw new TigoError('bad_response', 'unexpected systems answer');
  }
  const seen = new Set();
  const systems = [];
  for (const entry of json.systems.slice(0, 1000)) {
    if (!isObject(entry)) continue;
    const id = systemIdOf(entry.system_id);
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    const alerts = num(entry.recent_alerts_count, 0, LIMITS.alertsMax);
    systems.push({
      id,
      name: textOf(entry.name, LIMITS.nameLength),
      status: textOf(entry.status, LIMITS.statusLength),
      alerts: alerts !== undefined && Number.isInteger(alerts) ? alerts : undefined,
    });
  }
  systems.sort((a, b) => Number(a.id) - Number(b.id));
  return systems.slice(0, LIMITS.systems);
}

/**
 * The summary answer -> `{ t, values: { power (W), lifetime (kWh), daily (kWh) } }`;
 * `bad_response` when `summary` is not an object.
 */
export function parseSummary(json) {
  const summary = isObject(json) ? json.summary : undefined;
  if (!isObject(summary)) throw new TigoError('bad_response', 'unexpected summary answer');
  const kwh = (key) => {
    const wh = num(summary[key], 0, LIMITS.energyMax * 1000);
    return wh === undefined ? undefined : Math.round(wh) / 1000;
  };
  return {
    t: timeOf(summary.updated_on),
    values: {
      power: num(summary.last_power_dc, 0, LIMITS.powerMax),
      lifetime: kwh('lifetime_energy_dc'),
      daily: kwh('daily_energy_dc'),
    },
  };
}
