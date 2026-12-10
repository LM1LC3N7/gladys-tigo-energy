// -----------------------------------------------------------------------------
// The app against the SDK's fake Gladys, a fake Tigo EI cloud behind the
// transport (answers shaped after the official PDF "Tigo REST API V3",
// cross-checked with the MIT client PyTigo; synthetic values, never a
// captured answer) and a virtual clock
// (test/helpers/clock.js). No real account: the test credentials and tokens
// are built at run time and have no real format.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { TigoApp } from '../../src/app.js';
import { registerHandlers } from '../../src/handlers.js';
import { createMemoryStore } from '../../src/store.js';
import { settle, testClock } from './clock.js';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const START = Date.UTC(2026, 5, 15, 10, 2, 0);
export const USER = ['someone', 'example.org'].join('@');
export const PASSWORD = ['test', 'only', 'pw', 'Qx7'].join('-');
export const OTHER_PASSWORD = ['test', 'only', 'pw', 'Zk4'].join('-');
export const CONFIG = { username: USER, password: PASSWORD };
export const SELECTOR = 'test-integration';
export const SYSTEM = '424242';
export const dev = (id = SYSTEM) => `ext:${SELECTOR}:system:${id}`;
export const F = (role, id = SYSTEM) => `${dev(id)}:${role}`;
/** The Basic header of the test credentials (to check it is never written out). */
export const BASIC = Buffer.from(`${USER}:${PASSWORD}`).toString('base64');

/** A logger keeping every line (secrets are checked against it). */
export function memoryLogger() {
  const lines = [];
  const log =
    (level) =>
    (...args) =>
      lines.push(
        `${level} ${args.map((a) => (a instanceof Error ? a.stack : String(a))).join(' ')}`,
      );
  return { lines, debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error') };
}

export const reply = (status, body, headers = {}) => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

/** An ISO time with a -07:00 offset, as the cloud writes it. */
export const isoOffset = (ms) => `${new Date(ms - 7 * HOUR).toISOString().slice(0, 23)}-07:00`;

/** The summary of a system: updated 3 minutes before the server's now by default. */
export const summaryOf = (now, extra = {}) => ({
  summary: {
    lifetime_energy_dc: 40918712.12,
    ytd_energy_dc: 4114728.35,
    daily_energy_dc: 25885.47,
    last_power_dc: 3120,
    updated_on: isoOffset(now - 3 * MINUTE),
    ...extra,
  },
});

/** A system as the official v3 documentation lists it (no `status` nor `recent_alerts_count`). */
export const systemOf = (id = SYSTEM, extra = {}) => ({
  system_id: Number(id),
  created: '2026-01-05T09:00:00+00:00',
  external_id: null,
  name: 'Roof',
  timezone: 'America/Chicago',
  power_rating: 12000,
  turn_on_date: '2026-01-10',
  ...extra,
});

/** The two fields community clients read beyond the documentation. */
export const UNDOCUMENTED = { status: 'Active', recent_alerts_count: 0 };

/** A token of the fake cloud: a number in a text of no real format. */
export const tokenOf = (n) => ['tok', 'test', String(n).padStart(4, '0')].join('-');

/**
 * The fake cloud: `routes.login(ctx)` / `routes.systems(ctx)` /
 * `routes.summary(ctx)` return an answer `{ status, headers, body }`, an
 * object (JSON 200), 'hang' (until aborted) or throw. `ctx`: `{ url, query,
 * headers, now, kind }`. Every request is kept in `requests`. The default
 * login gives a new token each time (`cloud.tokens`); a data path answers
 * 401 to a token it never gave or one revoked (`cloud.revoke()`).
 */
export function fakeCloud(clock, routes = {}) {
  const cloud = {
    requests: [],
    tokens: [],
    valid: new Set(),
    revoke() {
      cloud.valid.clear();
    },
    authorized(ctx) {
      const token = (ctx.headers?.Authorization ?? '').replace(/^Bearer /, '');
      return cloud.valid.has(token);
    },
    routes: {
      login: ({ now }) => {
        const token = tokenOf(cloud.tokens.length + 1);
        cloud.tokens.push(token);
        cloud.valid.add(token);
        return {
          user: {
            user_id: 7,
            auth: token,
            expires: isoOffset(now + 180 * DAY),
            user_type: 'Basic',
          },
        };
      },
      systems: () => ({ systems: [systemOf()] }),
      summary: ({ now }) => summaryOf(now),
      ...routes,
    },
    count: (kind) => cloud.requests.filter((r) => r.kind === kind).length,
    async transport(url, { headers, signal } = {}) {
      const u = new URL(url);
      const kind = u.pathname.endsWith('/users/login')
        ? 'login'
        : u.pathname.endsWith('/systems')
          ? 'systems'
          : u.pathname.endsWith('/data/summary')
            ? 'summary'
            : 'other';
      const now = clock.now();
      const ctx = { url: u, query: Object.fromEntries(u.searchParams), headers, now, kind };
      cloud.requests.push(ctx);
      let answer;
      if (kind !== 'login' && kind !== 'other' && !cloud.authorized(ctx)) {
        answer = reply(401, { name: 'Unauthorized', message: '', code: 0, status: 401 });
      } else {
        const route = cloud.routes[kind];
        answer = route ? await route(ctx) : reply(404, { name: 'Not Found' });
      }
      if (answer === 'hang') {
        return new Promise((_, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
      }
      const res =
        answer && typeof answer.status === 'number' && 'body' in answer
          ? answer
          : reply(200, answer);
      return { ...res, headers: { date: new Date(now).toUTCString(), ...res.headers } };
    },
  };
  return cloud;
}

export async function setup(
  t,
  {
    config = CONFIG,
    store = createMemoryStore(),
    devices,
    start = START,
    clock = testClock({ start }),
    cloud,
    salt,
    connect = true,
  } = {},
) {
  const gladys = createFakeGladys({ config, ...(devices ? { devices } : {}) });
  const logger = memoryLogger();
  const api = cloud ?? fakeCloud(clock);
  const app = new TigoApp({
    gladys,
    logger,
    transport: (...args) => api.transport(...args),
    now: clock.now,
    monotonic: clock.monotonic,
    timers: clock.timers,
    store,
    ...(salt ? { salt } : {}),
  });
  registerHandlers(gladys, app, logger);
  // The time moves only when no request is on its way (a wait between two
  // requests is a timer: the time may move then).
  clock.idle = () => !app.running || Boolean(app.gapWait);
  t.after(async () => {
    await Promise.race([app.stop(), new Promise((resolve) => setTimeout(resolve, 500))]);
  });
  /** Moves the clock `ms`, then lets the cycle end (1 s more at each wait between two requests). */
  const wait = async (ms = 0) => {
    await clock.advance(ms);
    for (let i = 0; i < 50 && app.running; i += 1) {
      if (app.gapWait) await clock.advance(SECOND);
      else await Promise.race([app.running, settle(5)]);
    }
    await settle(5);
  };
  /** Creates every discovered device in Gladys (the user's "Add"). */
  const createAll = async () => {
    for (const device of gladys.fake.discoveredDevices) {
      if (!gladys.fake.devices.some((d) => d.external_id === device.external_id)) {
        await gladys.fake.deviceCreated(device);
      }
    }
    await wait(0);
  };
  const ctx = { app, gladys, clock, store, cloud: api, logger, wait, createAll };
  if (connect) {
    await gladys.connect();
    await wait(0);
  }
  return ctx;
}

/** Everything the integration wrote out: logs, statuses, /data (no secret may be there). */
export const everything = ({ logger, gladys, store }) =>
  JSON.stringify([logger.lines, gladys.fake.connectionStatuses, store.data, gladys.fake.requests]);
