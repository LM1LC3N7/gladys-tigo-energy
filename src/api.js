// -----------------------------------------------------------------------------
// The v3 REST API of Tigo Energy Intelligence (GET, JSON). The login sends the
// user name and password in HTTP Basic and gets a Bearer token; every other
// path sends that token. Neither ever goes into an address, a log or an
// error. One request at a time (the app runs one cycle at a time).
// -----------------------------------------------------------------------------

import { API_BASE, API_PATHS, USER_AGENT } from './constants.js';
import { TigoError, parseJson, statusError } from './http.js';

const base = () => ({ Accept: 'application/json', 'User-Agent': USER_AGENT });

/** The headers of the login: HTTP Basic, never logged. */
export const loginHeaders = (user, password) => ({
  ...base(),
  Authorization: `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`,
});

/** The headers of a data path: the Bearer token, never logged. */
export const tokenHeaders = (token) => ({ ...base(), Authorization: `Bearer ${token}` });

/** Whether an answer carries a readable Date header. */
export const datedOf = (headers) =>
  Number.isFinite(Date.parse(typeof headers?.date === 'string' ? headers.date : ''));

/** The server's time of an answer (its Date header), else the local `now`. */
export function serverTimeOf(headers, now) {
  const at = Date.parse(typeof headers?.date === 'string' ? headers.date : '');
  return Number.isFinite(at) ? at : now;
}

/**
 * GET one path -> `{ json, serverNow, dated }` (`dated`: `serverNow` is the
 * server's Date header, not the local clock); a TigoError otherwise.
 */
export async function apiGet(transport, path, { headers, login = false, now, timeout, query }) {
  const url = new URL(path, API_BASE);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const res = await transport(url.toString(), { headers, timeout });
  if (!res || !Number.isInteger(res.status)) {
    throw new TigoError('bad_response', 'no answer');
  }
  const error = statusError(res, { login, now });
  if (error) throw error;
  return {
    json: parseJson(res.body),
    serverNow: serverTimeOf(res.headers, now),
    dated: datedOf(res.headers),
  };
}

export const readLogin = (transport, { user, password, ...options }) =>
  apiGet(transport, API_PATHS.login, {
    ...options,
    login: true,
    headers: loginHeaders(user, password),
  });

export const readSystems = (transport, { token, ...options }) =>
  apiGet(transport, API_PATHS.systems, {
    ...options,
    headers: tokenHeaders(token),
    query: { page: '1', limit: '50' },
  });

export const readSummary = (transport, systemId, { token, ...options }) =>
  apiGet(transport, API_PATHS.summary, {
    ...options,
    headers: tokenHeaders(token),
    query: { system_id: systemId },
  });
