// -----------------------------------------------------------------------------
// Manifest keys, API constants, limits and timings.
//
// The API is the official Tigo Energy Intelligence REST API v3
// (https://api2.tigoenergy.com/api/v3), open to the accounts with an EI
// Premium subscription. Login: GET /users/login with HTTP Basic (user name and
// password) -> a Bearer token. The API Terms (effective 2024-06-17) cap the
// calls at 100 requests a minute per account (section 4.4 (vi)).
// The v4 API seen in community clients (mapi.tigoenergy.com, login `type=8`)
// is the one of the mobile app: never used here (it would imitate the app).
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** The version of this integration, read from package.json (never written by hand here). */
export const VERSION = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;

export const USER_AGENT = `gladys-tigo-energy/${VERSION} (+https://github.com/LM1LC3N7/gladys-tigo-energy)`;

export const API_BASE = 'https://api2.tigoenergy.com';

/** The v3 paths used (GET, JSON). */
export const API_PATHS = {
  login: '/api/v3/users/login',
  systems: '/api/v3/systems',
  summary: '/api/v3/data/summary',
};

export const ACTIONS = {
  TEST_CONNECTION: 'test_connection',
  ACCEPT_INDEX: 'accept_index',
};

/**
 * Read interval, in seconds. The cloud refreshes its summary every few
 * minutes (1-minute data of EI Premium, sent late by the gateway): 5 minutes
 * by default, never under 1 minute.
 */
export const POLL_SECONDS = { min: 60, max: 3600, default: 300 };

/** The maximum power of one system, in kW: the margin of the index guard. */
export const MAX_POWER_KW = { min: 1, max: 1000, default: 36 };

/** kWh always accepted on top of the margin of the guard (rounding, a late read). */
export const INDEX_SLACK_KWH = 0.5;

export const TIMINGS = {
  requestTimeout: 20 * SECOND,
  /** Two requests of one cycle at least this far apart (cut by stop()). */
  requestGap: 2 * SECOND,
  /**
   * The interval in use is never under this per system of the account:
   * about 2,900 summaries a day whatever the number of systems, plus 96
   * lists and the logins, within the daily budget (4,000).
   */
  perSystem: 30 * SECOND,
  /** The list of systems (names, and the status and alerts when given): every 15 minutes. */
  systemsEvery: 15 * MINUTE,
  /** A token is renewed this long before its `expires`, by the server's clock. */
  tokenMargin: DAY,
  /** A 401/403 on a data path, a 403 on the login: the interval doubled up to 1 hour. */
  deniedMax: HOUR,
  /** 429: Retry-After when given, within 1 minute and 6 hours; 15 minutes without it. */
  rateLimitMin: MINUTE,
  rateLimitMax: 6 * HOUR,
  rateLimitDefault: 15 * MINUTE,
  /** 5xx: 5, 15, 30, then 60 minutes (never sooner than the interval). */
  unavailable: [5 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR],
  /** Other failures (network, timeout, bad answer): the interval doubled up to 30 minutes. */
  backoffMax: 30 * MINUTE,
  /** A value whose source time (`updated_on`) is older than this is not published. */
  staleAfter: 2 * HOUR,
  /** A source time more than this ahead of the server's Date is unreadable. */
  futureSkew: 5 * MINUTE,
  /** /data unreadable: read again every 10 seconds, one read at a time. */
  storeRetry: 10 * SECOND,
  /** getConfig() failing: tried again after 5, 10, 30, then 60 seconds, without end. */
  configRetry: [5 * SECOND, 10 * SECOND, 30 * SECOND, MINUTE],
  /** stop() waits for the last save at most this long. */
  stopSave: 2 * SECOND,
  testCooldown: 30 * SECOND,
  /** An unchanged state is sent again every 30 minutes. */
  stateHeartbeat: 30 * MINUTE,
  flushInterval: SECOND,
};

export const LIMITS = {
  /** Gladys: 300 states per minute; a margin is kept. */
  statesPerMinute: 250,
  statesPerRequest: 100,
  /** A login, a list of systems or a summary: a few kB. */
  responseBytes: 256 * 1024,
  /** Systems of an account read at most (the first ones by id). */
  systems: 10,
  /**
   * Requests per UTC day: at the default pace (5 min) and 1 system, about
   * 400; never above about 3,100 with any setting (`perSystem`). Reached (a
   * loop, a bug), every path waits for the next UTC day.
   */
  dailyRequests: 4000,
  userLength: 254,
  passwordLength: 256,
  /** The highest power read as a measure, in W (10 MW). */
  powerMax: 10_000_000,
  /** The highest energy kept as an index, in kWh. */
  energyMax: 100_000_000,
  /** A system name kept in a device name (characters). */
  nameLength: 20,
  /** A status text of the API kept at most (characters). */
  statusLength: 40,
  alertsMax: 100_000,
};
