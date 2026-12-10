// -----------------------------------------------------------------------------
// End to end: the real SDK wiring (src/handlers.js) against the SDK's fake
// Gladys, a fake Tigo EI cloud and a virtual clock.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEVICE_TRANSPORTS } from '@gladysassistant/integration-sdk';
import { credentialsOf, prints } from '../src/app.js';
import { ACTIONS, LIMITS } from '../src/constants.js';
import { createMemoryStore } from '../src/store.js';
import {
  BASIC,
  CONFIG,
  DAY,
  F,
  HOUR,
  MINUTE,
  OTHER_PASSWORD,
  PASSWORD,
  SECOND,
  START,
  SYSTEM,
  USER,
  dev,
  everything,
  fakeCloud,
  isoOffset,
  reply,
  UNDOCUMENTED,
  setup,
  summaryOf,
  systemOf,
} from './helpers/app.js';
import { testClock } from './helpers/clock.js';

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
const status = (gladys) => gladys.fake.connectionStatus;
const action = async (gladys, key) => (await gladys.fake.action(key, {})).data?.message;
const POLL = 5 * MINUTE;

/** No secret written out: password, Basic header, nor any token given. */
function assertNoSecret(ctx) {
  const all = everything(ctx);
  assert.ok(!all.includes(PASSWORD), 'no password');
  assert.ok(!all.includes(BASIC), 'no Basic header');
  for (const token of ctx.cloud.tokens) assert.ok(!all.includes(token), 'no token');
}

test('first cycle: login in Basic, systems and summary with the token, the device and its states', async (t) => {
  const ctx = await setup(t);
  const { gladys, cloud, createAll } = ctx;
  assert.deepEqual(
    cloud.requests.map((r) => r.kind),
    ['login', 'systems', 'summary'],
  );
  const [login, systems, summary] = cloud.requests;
  assert.equal(login.url.origin, 'https://api2.tigoenergy.com');
  assert.equal(login.url.pathname, '/api/v3/users/login');
  assert.equal(login.headers.Authorization, `Basic ${BASIC}`);
  assert.equal(
    login.headers['User-Agent'],
    `gladys-tigo-energy/${VERSION} (+https://github.com/LM1LC3N7/gladys-tigo-energy)`,
  );
  assert.equal(systems.headers.Authorization, `Bearer ${cloud.tokens[0]}`);
  assert.equal(summary.url.pathname, '/api/v3/data/summary');
  assert.equal(summary.query.system_id, SYSTEM);
  for (const r of cloud.requests) {
    assert.ok(!r.url.toString().includes(PASSWORD) && !r.url.toString().includes(USER));
  }
  const [d] = gladys.fake.discoveredDevices;
  assert.equal(d.external_id, dev());
  assert.equal(d.name, 'Tigo – Roof');
  await createAll();
  assert.equal(gladys.fake.lastState(F('power')), 3120);
  assert.equal(gladys.fake.lastState(F('production_index')), 40918.712);
  assert.equal(gladys.fake.lastState(F('daily_production')), 25.885);
  assert.equal(status(gladys).connected, true);
  assert.match(status(gladys).message.fr, /Connecté : 1 système lu\. Données : Tigo Energy\./);
  const badges = Object.fromEntries(
    gladys.fake.transports.flat().map((b) => [b.device_external_id, b.transport]),
  );
  assert.equal(badges[dev()], DEVICE_TRANSPORTS.CLOUD);
  assertNoSecret(ctx);
});

test('alerts and status (undocumented) come with the list of systems; the text is a text, never a number', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, {
    systems: () => ({ systems: [systemOf(SYSTEM, UNDOCUMENTED)] }),
  });
  const ctx = await setup(t, { clock, cloud });
  const { gladys, createAll, wait } = ctx;
  await createAll();
  await wait(15 * MINUTE);
  assert.equal(gladys.fake.lastState(F('alerts')), 0);
  const published = JSON.stringify(gladys.fake.requests);
  assert.ok(published.includes('"text":"Active"'), 'status published as a text');
});

test('the requests of a cycle are spaced by 2 s (two systems)', async (t) => {
  const clock = testClock({ start: START });
  const at = [];
  const cloud = fakeCloud(clock, {
    systems: () => ({ systems: [systemOf(SYSTEM), systemOf('77', { name: 'Shed' })] }),
  });
  const transport = cloud.transport;
  cloud.transport = (url, options) => {
    at.push(clock.monotonic());
    return transport(url, options);
  };
  await setup(t, { clock, cloud });
  assert.equal(cloud.count('summary'), 2);
  const gaps = at.slice(1).map((v, i) => v - at[i]);
  for (const gap of gaps) assert.ok(gap >= 1999, `gap ${gap}`);
});

test('a value that is not a number is never published (null, text, out of range)', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, {
    summary: ({ now }) =>
      summaryOf(now, { last_power_dc: 'n/a', daily_energy_dc: null, lifetime_energy_dc: '' }),
    systems: () => ({
      systems: [systemOf(SYSTEM, { status: 'Active', recent_alerts_count: 'none' })],
    }),
  });
  const { gladys, createAll, wait } = await setup(t, { clock, cloud });
  await createAll();
  await wait(15 * MINUTE);
  for (const role of ['power', 'production_index', 'daily_production', 'alerts']) {
    assert.equal(gladys.fake.lastState(F(role)), undefined, role);
  }
});

test('the same source time is not published again; older than 2 h or without offset is never published', async (t) => {
  const clock = testClock({ start: START });
  let updated = START - 3 * MINUTE;
  let power = 3120;
  const cloud = fakeCloud(clock, {
    summary: () => summaryOf(0, { updated_on: isoOffset(updated), last_power_dc: power }),
  });
  const { gladys, createAll, wait, store } = await setup(t, { clock, cloud });
  await createAll();
  assert.equal(gladys.fake.lastState(F('power')), 3120);
  power = 999;
  await wait(POLL);
  assert.equal(gladys.fake.lastState(F('power')), 3120, 'same source time: not new');
  updated = clock.now() - 3 * HOUR;
  await wait(POLL);
  assert.equal(gladys.fake.lastState(F('power')), 3120, 'older: never');
  updated = clock.now() - 2.5 * HOUR;
  await wait(POLL);
  assert.equal(gladys.fake.lastState(F('power')), 3120);
  assert.match(status(gladys).message.fr, /Dernières données d’il y a 3 h/);
  assert.equal(status(gladys).connected, true);
  cloud.routes.summary = () => summaryOf(0, { updated_on: '2026-06-15 10:20:00' });
  await wait(POLL);
  assert.equal(gladys.fake.lastState(F('power')), 3120);
  assert.match(status(gladys).message.en, /without a readable date/);
  updated = clock.now() - MINUTE;
  cloud.routes.summary = () => summaryOf(0, { updated_on: isoOffset(updated), last_power_dc: 42 });
  await wait(POLL);
  assert.equal(gladys.fake.lastState(F('power')), 42);
  assert.ok(Math.abs(store.data.summaries[SYSTEM].t - updated) < 1000, 'source time in /data');
});

test('nothing is published before /data holds the source time (save failing)', async (t) => {
  const store = createMemoryStore();
  const ctx = await setup(t, { store });
  const { gladys, createAll, wait, cloud } = ctx;
  await createAll();
  const before = gladys.fake.lastState(F('power'));
  store.failSave = true;
  cloud.routes.summary = ({ now }) => summaryOf(now, { last_power_dc: 4444 });
  await wait(POLL);
  assert.equal(cloud.count('summary'), 2);
  assert.equal(gladys.fake.lastState(F('power')), before, 'not published without the save');
});

test('a 401 of the login: refused, kept in /data, nothing more sent; Test tries once per click', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, { login: () => reply(401, { name: 'Unauthorized' }) });
  const ctx = await setup(t, { clock, cloud });
  const { gladys, wait, store } = ctx;
  assert.equal(cloud.count('login'), 1);
  assert.equal(status(gladys).connected, false);
  assert.match(status(gladys).message.en, /refused this user name or password/);
  assert.ok(store.data.refused);
  await wait(DAY);
  assert.equal(cloud.requests.length, 1, 'nothing more sent');
  await action(gladys, ACTIONS.TEST_CONNECTION);
  assert.equal(cloud.count('login'), 2, 'one try per click');
  const again = await action(gladys, ACTIONS.TEST_CONNECTION);
  assert.equal(cloud.count('login'), 2, '30 s between two tries');
  assert.match(again.en, /less than 30 s/);
  assertNoSecret(ctx);
});

test('refused credentials after a restart: same ones never sent; new ones always tried, even with the same prints', async (t) => {
  const salt = 'ab'.repeat(16);
  // A password whose two 8-bit prints coincide with the refused one: bounded search.
  let twin;
  const target = prints(salt, credentialsOf({ user: USER, password: PASSWORD }));
  for (let i = 0; i < 2_000_000 && !twin; i += 1) {
    const candidate = `twin-${i}`;
    const fp = prints(salt, credentialsOf({ user: USER, password: candidate }));
    if (fp[0] === target[0] && fp[1] === target[1]) twin = candidate;
  }
  assert.ok(twin, 'a password with the same prints exists within the bound');
  const store = createMemoryStore({ refused: { salt, fp: target } });
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock);
  const { gladys, wait } = await setup(t, { store, clock, cloud });
  await wait(HOUR);
  assert.equal(cloud.requests.length, 0, 'the refused credentials are not sent after a restart');
  await gladys.fake.configUpdated({ ...CONFIG, password: twin });
  await wait(0);
  assert.equal(cloud.count('login'), 1, 'new credentials tried although the prints coincide');
  assert.equal(store.data.refused, null, 'a success lifts the refusal');
  // /data unreadable at start, the twin saved meanwhile: still tried once /data is read.
  const store2 = createMemoryStore({ refused: { salt, fp: target } });
  store2.unreadable = true;
  const clock2 = testClock({ start: START });
  const cloud2 = fakeCloud(clock2);
  const later = await setup(t, { store: store2, clock: clock2, cloud: cloud2 });
  await later.gladys.fake.configUpdated({ ...CONFIG, password: twin });
  store2.unreadable = false;
  await later.wait(20 * SECOND);
  assert.equal(cloud2.count('login'), 1, 'the twin tried once /data is read');
});

test('new credentials in a running process: compared in full, tried at once', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, { login: () => reply(401, {}) });
  const { gladys, wait } = await setup(t, { clock, cloud, salt: () => 'cd'.repeat(16) });
  assert.equal(cloud.count('login'), 1);
  cloud.routes.login = fakeCloud(clock).routes.login;
  cloud.routes.login = (ctx) => {
    const token = `tok-new-${cloud.tokens.length + 1}`;
    cloud.tokens.push(token);
    cloud.valid.add(token);
    return { user: { auth: token, expires: isoOffset(ctx.now + DAY * 100) } };
  };
  await gladys.fake.configUpdated({ ...CONFIG, password: OTHER_PASSWORD });
  await wait(0);
  assert.equal(cloud.count('login'), 2);
  assert.equal(cloud.count('summary'), 1);
  assert.equal(status(gladys).connected, true);
});

test('a 401 of a data path: one new login and one retry; a 401 right after a login is never refused credentials', async (t) => {
  const ctx = await setup(t);
  const { gladys, cloud, wait, store } = ctx;
  assert.equal(cloud.count('login'), 1);
  cloud.revoke();
  await wait(POLL);
  assert.equal(cloud.count('login'), 2, 'one new login');
  assert.equal(cloud.count('summary'), 3, 'the summary tried again once');
  assert.equal(status(gladys).connected, true);
  // Now every token is refused at once.
  const login = cloud.routes.login;
  cloud.routes.login = (c) => {
    const answer = login(c);
    cloud.revoke();
    return answer;
  };
  cloud.revoke();
  await wait(POLL);
  assert.equal(store.data.refused, null, 'never refused credentials');
  assert.equal(status(gladys).connected, false);
  assert.match(status(gladys).message.en, /refuses the new session/);
  const logins = cloud.count('login');
  await wait(POLL);
  assert.equal(cloud.count('login'), logins, 'spaced: not at the next interval');
  await wait(HOUR);
  assert.ok(cloud.count('login') > logins, 'tried again later');
  // Never two logins in one cycle after a fresh token is refused (1 minute apart at least).
  const times = cloud.requests.filter((r) => r.kind === 'login').map((r) => r.now);
  for (let i = 2; i < times.length; i += 1) {
    assert.ok(times[i] - times[i - 1] >= MINUTE, `logins ${times[i] - times[i - 1]} ms apart`);
  }
  assertNoSecret(ctx);
});

test('a 403 of the login (no Premium): denied, never refused, tried again within an hour', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, {
    login: () => ({
      status: 403,
      headers: { 'content-type': 'text/html' },
      body: '<html>no</html>',
    }),
  });
  const { gladys, wait, store } = await setup(t, { clock, cloud });
  assert.equal(store.data.refused, null);
  assert.match(status(gladys).message.en, /EI Premium/);
  await wait(HOUR + POLL);
  assert.ok(cloud.count('login') >= 2);
});

test('a 429 pauses every path for Retry-After, kept across a restart', async (t) => {
  const store = createMemoryStore();
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, {
    summary: () => reply(429, { message: 'slow down' }, { 'retry-after': '1800' }),
  });
  const { gladys, wait, app } = await setup(t, { clock, cloud, store });
  assert.match(status(gladys).message.en, /HTTP 429\): paused for 30 min/);
  assert.equal(store.data.pause.kind, 'rate');
  const count = cloud.requests.length;
  await wait(25 * MINUTE);
  assert.equal(cloud.requests.length, count, 'nothing during the pause');
  await app.stop();
  // A restart keeps the pause.
  const clock2 = testClock({ start: clock.now() });
  const cloud2 = fakeCloud(clock2);
  const second = await setup(t, { clock: clock2, cloud: cloud2, store });
  assert.equal(cloud2.requests.length, 0);
  await second.wait(6 * MINUTE);
  assert.ok(cloud2.count('summary') >= 1, 'read once the pause ended');
});

test('a 5xx (HTML body) pauses; a 429 without Retry-After pauses 15 minutes', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, {
    systems: () => ({
      status: 502,
      headers: { 'content-type': 'text/html' },
      body: '<html>bad gateway</html>',
    }),
  });
  const { gladys, wait, store } = await setup(t, { clock, cloud });
  assert.equal(store.data.pause.kind, 'unavailable');
  assert.match(status(gladys).message.en, /HTTP 5xx/);
  cloud.routes.systems = () => reply(429, {});
  await wait(6 * MINUTE);
  assert.equal(store.data.pause.kind, 'rate');
  assert.match(status(gladys).message.en, /paused for 15 min/);
});

test('one system failing (403, 404, unreadable) never stops the others; it is spaced on its own', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, {
    systems: () => ({ systems: [systemOf(SYSTEM), systemOf('77', { name: 'Shed' })] }),
    summary: ({ now, query }) =>
      query.system_id === '77' ? reply(403, { message: 'no' }) : summaryOf(now),
  });
  const { gladys, createAll, wait } = await setup(t, { clock, cloud });
  await createAll();
  assert.equal(gladys.fake.lastState(F('power')), 3120);
  assert.equal(status(gladys).connected, true);
  assert.match(status(gladys).message.en, /1 system not readable now/);
  const shed = () => cloud.requests.filter((r) => r.query.system_id === '77').length;
  const first = shed();
  await wait(POLL);
  assert.equal(shed(), first, 'the failing system waits longer than the interval');
  cloud.routes.summary = ({ now, query }) =>
    query.system_id === '77'
      ? '{"summary":'
      : summaryOf(now, { last_power_dc: 10, updated_on: isoOffset(now - MINUTE) });
  await wait(POLL);
  assert.equal(gladys.fake.lastState(F('power')), 10, 'the other system goes on');
});

test('the production index: a drop is held (the last value sent again), shown, taken by the button', async (t) => {
  const ctx = await setup(t);
  const { gladys, createAll, wait, cloud } = ctx;
  await createAll();
  assert.equal(gladys.fake.lastState(F('production_index')), 40918.712);
  cloud.routes.summary = ({ now }) =>
    summaryOf(now, { lifetime_energy_dc: 100_000, updated_on: isoOffset(now - MINUTE) });
  await wait(POLL);
  assert.equal(gladys.fake.lastState(F('production_index')), 40918.712, 'never the drop');
  assert.match(status(gladys).message.en, /Index held back \(jump or drop\): Roof/);
  const message = await action(gladys, ACTIONS.ACCEPT_INDEX);
  assert.match(message.en, /Accepted: Roof 100 kWh/);
  cloud.routes.summary = ({ now }) =>
    summaryOf(now, { lifetime_energy_dc: 100_100, updated_on: isoOffset(now - 10 * SECOND) });
  await wait(POLL);
  assert.equal(gladys.fake.lastState(F('production_index')), 100.1);
  assert.equal(
    await action(gladys, ACTIONS.ACCEPT_INDEX).then((m) => m.en),
    'No index is held back.',
  );
});

test('a token near its expiry (by the server clock) is renewed before use, never per request', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock);
  const login = cloud.routes.login;
  cloud.routes.login = (ctx) => {
    const answer = login(ctx);
    answer.user.expires = isoOffset(ctx.now + 20 * HOUR);
    return answer;
  };
  const { wait } = await setup(t, { clock, cloud });
  assert.equal(cloud.count('login'), 1);
  await wait(POLL);
  assert.equal(cloud.count('login'), 1, 'a token of 20 h is kept for half its life');
  await wait(10 * HOUR);
  assert.equal(cloud.count('login'), 2, 'past half its life: logged in again');
  const last = cloud.requests.filter((r) => r.kind === 'summary').at(-1);
  assert.equal(last.headers.Authorization, `Bearer ${cloud.tokens[1]}`, 'the new token in use');
});

test('without a readable expiry, the token is kept until a 401', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock);
  const login = cloud.routes.login;
  cloud.routes.login = (ctx) => {
    const answer = login(ctx);
    answer.user.expires = 'sometime';
    return answer;
  };
  const { wait } = await setup(t, { clock, cloud });
  await wait(10 * POLL);
  assert.equal(cloud.count('login'), 1);
});

test('an empty list of systems: no device, no value, said in the status', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, { systems: () => ({ systems: [] }) });
  const { gladys } = await setup(t, { clock, cloud });
  assert.equal(cloud.count('summary'), 0);
  assert.equal(gladys.fake.discoveredDevices.length, 0);
  assert.equal(status(gladys).connected, false);
  assert.match(status(gladys).message.en, /no system readable/);
});

test('a restart never reads sooner than the interval (the attempt is in /data first)', async (t) => {
  const store = createMemoryStore();
  const first = await setup(t, { store });
  assert.equal(first.cloud.count('summary'), 1);
  await first.app.stop();
  const clock = testClock({ start: START + MINUTE });
  const cloud = fakeCloud(clock);
  const second = await setup(t, { store, clock, cloud });
  assert.equal(cloud.requests.length, 0);
  await second.wait(3 * MINUTE);
  assert.equal(cloud.requests.length, 0, 'not sooner than 5 minutes after the last attempt');
  await second.wait(MINUTE + 10 * SECOND);
  assert.equal(cloud.count('summary'), 1);
});

test('the daily budget pauses every path until the next UTC day', async (t) => {
  const store = createMemoryStore({
    requests: { day: Math.floor(START / DAY), count: LIMITS.dailyRequests - 2 },
  });
  const { gladys, cloud, wait } = await setup(t, { store });
  assert.equal(cloud.requests.length, 2);
  assert.equal(store.data.pause.kind, 'budget');
  assert.match(status(gladys).message.en, /Daily number of requests reached/);
  await wait(10 * HOUR);
  assert.equal(cloud.requests.length, 2);
  await wait(5 * HOUR);
  assert.ok(cloud.requests.length > 2, 'read again the next UTC day');
});

test('getConfig() failing in connected: tried again until it works, status said', async (t) => {
  const { gladys, cloud, wait, app } = await setup(t, { connect: false });
  const real = gladys.getConfig.bind(gladys);
  let calls = 0;
  let fail = 0;
  gladys.getConfig = async () => {
    calls += 1;
    // The first call is the fake's own connect(); the app's comes next.
    if (calls === 1) {
      fail = 1;
      return real();
    }
    if (fail > 0) {
      fail -= 1;
      throw new Error('Gladys unreachable');
    }
    return real();
  };
  await gladys.connect();
  await wait(0);
  assert.match(status(gladys).message.en, /could not be read/);
  assert.equal(cloud.requests.length, 0);
  await wait(6 * SECOND);
  assert.equal(cloud.count('summary'), 1);
  assert.equal(app.started, true);
  // Again on a reconnection.
  fail = 1;
  await app.connected();
  assert.match(status(gladys).message.en, /could not be read/);
  await wait(6 * SECOND);
  assert.equal(status(gladys).connected, true);
});

test('stop(): the wait between two requests is cut, nothing leaves after it', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock);
  const { app } = await setup(t, { clock, cloud, connect: false });
  await app.gladys.connect();
  // The first cycle runs until it waits between the login and the list.
  await clock.advance(0);
  assert.ok(app.gapWait, 'waiting between two requests');
  const count = cloud.requests.length;
  await app.stop();
  assert.equal(clock.pending, 0, 'no timer left, the wait cut');
  await clock.advance(HOUR);
  assert.equal(cloud.requests.length, count, 'nothing after stop');
});

test('/data unreadable: nothing sent, read again every 10 s', async (t) => {
  const store = createMemoryStore();
  store.unreadable = true;
  const { gladys, cloud, wait } = await setup(t, { store });
  await wait(15 * SECOND);
  assert.equal(cloud.requests.length, 0);
  assert.match(status(gladys).message.en, /\/data volume/);
  store.unreadable = false;
  await wait(10 * SECOND);
  assert.equal(cloud.count('summary'), 1);
});

test('a reconnection republishes status, Discovery and badges, never a stale value', async (t) => {
  const ctx = await setup(t);
  const { gladys, createAll, wait, app, cloud } = ctx;
  await createAll();
  const published = gladys.fake.requests.length;
  await wait(3 * HOUR);
  cloud.routes.summary = () => reply(500, '');
  await app.connected();
  await wait(0);
  assert.ok(gladys.fake.requests.length > published);
  assert.equal(gladys.fake.discoveredDevices.length, 1);
});

test('a source time ahead of the server clock (over 5 min) is never published', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, {
    summary: ({ now }) => summaryOf(now, { updated_on: isoOffset(now + 20 * MINUTE) }),
  });
  const { gladys, createAll, store } = await setup(t, { clock, cloud });
  await createAll();
  assert.equal(gladys.fake.lastState(F('power')), undefined);
  assert.equal(store.data.summaries[SYSTEM], undefined, 'never saved as seen');
  assert.match(status(gladys).message.en, /without a readable date/);
});

test('the list of systems is read every 15 minutes, not at every read', async (t) => {
  const { cloud, wait } = await setup(t);
  assert.equal(cloud.count('systems'), 1);
  await wait(2 * POLL);
  assert.equal(cloud.count('systems'), 1);
  assert.equal(cloud.count('summary'), 3);
  await wait(POLL + 10 * SECOND);
  assert.equal(cloud.count('systems'), 2);
});

test('a 403 of the login met during a summary is the account (denied), never one system', async (t) => {
  const ctx = await setup(t);
  const { gladys, cloud, wait, app, store } = ctx;
  cloud.revoke();
  cloud.routes.login = () => reply(403, { message: 'Premium required' });
  await wait(POLL);
  assert.equal(app.problem, 'denied');
  assert.equal(app.systemFailures.size, 0, 'not taken for a failing system');
  assert.equal(store.data.refused, null);
  assert.equal(status(gladys).connected, false);
  assert.match(status(gladys).message.en, /EI Premium/);
});

test('an expiry already past by the server clock: the token is kept until a 401, never a login per request', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock);
  const login = cloud.routes.login;
  cloud.routes.login = (ctx) => {
    const answer = login(ctx);
    answer.user.expires = isoOffset(ctx.now - HOUR);
    return answer;
  };
  const { wait } = await setup(t, { clock, cloud });
  assert.equal(cloud.count('login'), 1);
  await wait(3 * POLL);
  assert.equal(cloud.count('login'), 1);
});

test('new credentials saved during the save that follows a login 401: never taken for refused ones, tried at once', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock);
  const accept = cloud.routes.login;
  cloud.routes.login = () => reply(401, { name: 'Unauthorized' });
  const store = createMemoryStore();
  const save = store.save;
  let gladys;
  let swapped = false;
  store.save = async (next) => {
    // The save right after the refused login: the user saves another password meanwhile.
    if (!swapped && cloud.count('login') === 1) {
      swapped = true;
      cloud.routes.login = accept;
      await gladys.fake.configUpdated({ ...CONFIG, password: OTHER_PASSWORD });
    }
    return save(next);
  };
  const ctx = await setup(t, { clock, cloud, store, connect: false });
  gladys = ctx.gladys;
  await gladys.connect();
  await ctx.wait(0);
  await ctx.wait(5 * SECOND);
  assert.ok(swapped, 'the password changed during that save');
  const basic = Buffer.from(`${USER}:${OTHER_PASSWORD}`).toString('base64');
  const tried = cloud.requests.filter(
    (r) => r.kind === 'login' && r.headers.Authorization === `Basic ${basic}`,
  );
  assert.equal(tried.length, 1, 'the new password tried at once');
  assert.ok(!store.data.refused, 'nothing refused in /data');
  assert.ok(
    !ctx.logger.lines.some((l) => /refused the user name or password/.test(l)),
    'the refusal of the old password is not applied to anything',
  );
  assert.equal(status(gladys).connected, true);
  assert.equal(cloud.count('summary'), 1);
});

test('a 401 on the summary of one system: that system alone is spaced, the others read at every interval, one login per cycle at most', async (t) => {
  const clock = testClock({ start: START });
  const cloud = fakeCloud(clock, {
    systems: () => ({
      systems: [systemOf('101', { name: 'East' }), systemOf('202', { name: 'West' })],
    }),
  });
  const summary = cloud.routes.summary;
  cloud.routes.summary = (c) =>
    c.query.system_id === '101' ? reply(401, { name: 'Unauthorized', status: 401 }) : summary(c);
  const { app, gladys, wait, store } = await setup(t, { clock, cloud });
  const reads = (id) => cloud.requests.filter((r) => r.query.system_id === id);
  await wait(3 * HOUR);
  const west = reads('202').map((r) => r.now);
  assert.ok(west.length >= 36, `the healthy system read at every interval (${west.length})`);
  for (let i = 1; i < west.length; i += 1) {
    assert.ok(west[i] - west[i - 1] <= POLL + 30 * SECOND, `${west[i] - west[i - 1]} ms`);
  }
  assert.ok(reads('101').length < 12, 'the failing system spaced on its own');
  assert.equal(app.problem, undefined, 'never the account');
  assert.equal(store.data.refused, null);
  assert.equal(status(gladys).connected, true);
  assert.match(status(gladys).message.en, /1 system not readable now/);
  // One login per cycle at most: two logins are never within one cycle.
  const logins = cloud.requests.filter((r) => r.kind === 'login').map((r) => r.now);
  for (let i = 1; i < logins.length; i += 1) {
    assert.ok(
      logins[i] - logins[i - 1] >= POLL - SECOND,
      `logins ${logins[i] - logins[i - 1]} ms apart`,
    );
  }
});

test('the interval is never under 30 s per system: 3 systems at 60 s are read all day within the daily budget', async (t) => {
  const clock = testClock({ start: START });
  const ids = ['1', '2', '3'];
  const cloud = fakeCloud(clock, {
    systems: () => ({ systems: ids.map((id) => systemOf(id, { name: `S${id}` })) }),
  });
  const { wait, store, gladys } = await setup(t, {
    clock,
    cloud,
    config: { ...CONFIG, poll_seconds: 60 },
  });
  for (let h = 0; h < 24; h += 1) {
    await wait(HOUR);
    assert.ok(!store.data.pause, `no pause at hour ${h}`);
  }
  assert.ok(cloud.requests.length < LIMITS.dailyRequests, `${cloud.requests.length} requests`);
  for (const id of ids) {
    const n = cloud.requests.filter((r) => r.query.system_id === id).length;
    assert.ok(n >= 900, `system ${id} read ${n} times in a day (every 90 s)`);
  }
  assert.equal(status(gladys).connected, true);
});
