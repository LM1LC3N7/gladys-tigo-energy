// -----------------------------------------------------------------------------
// Pure parts: configuration, answers of the API, HTTP classes and transport,
// /data repair, index guard.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loginHeaders, tokenHeaders } from '../src/api.js';
import { normalizeConfig, passwordOf, userOf } from '../src/config.js';
import { buildDevice, deviceName, summaryStates, systemStates } from '../src/devices.js';
import { IndexGuard } from '../src/guard.js';
import { createTransport, parseJson, parseRetryAfter, statusError } from '../src/http.js';
import { num, parseLogin, parseSummary, parseSystems, textOf, timeOf } from '../src/model.js';
import { dayOf, normalizeMemory } from '../src/store.js';
import { HOUR, MINUTE, PASSWORD, START, USER, isoOffset, tokenOf } from './helpers/app.js';

test('config: user and password checked (never trimmed), a password without a user refused, numbers bounded', () => {
  assert.equal(userOf('  a@b.c '), 'a@b.c');
  assert.equal(userOf('a:b'), '', 'no colon in HTTP Basic');
  assert.equal(userOf('a\nb'), '');
  assert.equal(userOf(12), '');
  assert.equal(passwordOf(' x '), ' x ', 'a password is never trimmed');
  assert.equal(passwordOf('a\rb'), '');
  assert.equal(passwordOf('x'.repeat(257)), '');
  assert.equal(normalizeConfig({}).problem, 'missing_user');
  assert.equal(normalizeConfig({ password: PASSWORD }).problem, 'missing_user');
  assert.equal(normalizeConfig({ username: USER }).problem, 'missing_password');
  assert.equal(normalizeConfig({ username: 'a:b', password: 'x' }).problem, 'bad_user');
  assert.equal(normalizeConfig({ username: USER, password: 'a\nb' }).problem, 'bad_password');
  const config = normalizeConfig({
    username: USER,
    password: PASSWORD,
    poll_seconds: 5,
    max_power_kw: '2000',
    language: 'EN',
  });
  assert.equal(config.problem, undefined);
  assert.equal(config.pollMs, 60_000);
  assert.equal(config.maxKw, 1000);
  assert.equal(config.language, 'en');
  assert.equal(normalizeConfig({ poll_seconds: true }).pollMs, 300_000);
});

test('api: Basic for the login, Bearer elsewhere, a User-Agent of the module', () => {
  const login = loginHeaders(USER, PASSWORD);
  assert.equal(
    login.Authorization,
    `Basic ${Buffer.from(`${USER}:${PASSWORD}`).toString('base64')}`,
  );
  assert.match(
    login['User-Agent'],
    /^gladys-tigo-energy\/\d+\.\d+\.\d+ \(\+https:\/\/github\.com\//,
  );
  assert.equal(tokenHeaders(tokenOf(3)).Authorization, `Bearer ${tokenOf(3)}`);
});

test('model: strict numbers, never 0 from null, "" or text; dates need their offset', () => {
  assert.equal(num(5), 5);
  assert.equal(num('12.5'), 12.5);
  for (const bad of [null, '', ' ', 'abc', '1e3', true, NaN, Infinity, '0x10', [], {}]) {
    assert.equal(num(bad), undefined, String(bad));
  }
  assert.equal(num(-1, 0), undefined);
  assert.equal(timeOf('2026-03-31T19:28:00.000-07:00'), Date.UTC(2026, 3, 1, 2, 28));
  assert.equal(timeOf('2026-03-31T19:28:00Z'), Date.UTC(2026, 2, 31, 19, 28));
  assert.equal(timeOf('2026-03-31 19:28:00'), undefined, 'no offset: unreadable');
  assert.equal(timeOf('2026-03-31T19:28:00'), undefined, 'no offset: unreadable');
  assert.equal(timeOf(12), undefined);
  assert.equal(textOf(' Act\u0000ive\n ', 40), 'Act ive');
  assert.equal(textOf('x'.repeat(50), 40).length, 40);
  assert.equal(textOf('   ', 40), undefined);
});

test('model: the login gives a printable token, else a bad answer', () => {
  const ok = parseLogin({ user: { auth: tokenOf(1), expires: isoOffset(START) } });
  assert.equal(ok.token, tokenOf(1));
  assert.equal(ok.expires, START);
  assert.equal(parseLogin({ user: { auth: tokenOf(1), expires: 'soon' } }).expires, undefined);
  for (const bad of [
    null,
    {},
    { user: {} },
    { user: { auth: 'a b c d e f g' } },
    { user: { auth: 'x\r\nInjected: 1' } },
    { user: { auth: 'short' } },
  ]) {
    assert.throws(
      () => parseLogin(bad),
      (err) => err.kind === 'bad_response',
    );
  }
});

test('model: systems sorted, bounded, unreadable ids dropped; alerts strict', () => {
  const systems = parseSystems({
    systems: [
      { system_id: 30, name: 'B', status: 'Active', recent_alerts_count: 2 },
      { system_id: '7', name: null, recent_alerts_count: '' },
      { system_id: 'x/../1' },
      { system_id: 0 },
      { system_id: 30, name: 'dup' },
      { system_id: 8, recent_alerts_count: 1.5 },
      'junk',
      ...Array.from({ length: 20 }, (_, i) => ({ system_id: 100 + i })),
    ],
  });
  assert.equal(systems.length, 10);
  assert.deepEqual(systems[0], { id: '7', name: undefined, status: undefined, alerts: undefined });
  assert.deepEqual(systems[1], { id: '8', name: undefined, status: undefined, alerts: undefined });
  assert.deepEqual(systems[2], { id: '30', name: 'B', status: 'Active', alerts: 2 });
  assert.throws(
    () => parseSystems({ systems: {} }),
    (err) => err.kind === 'bad_response',
  );
  assert.throws(
    () => parseSystems('<html>'),
    (err) => err.kind === 'bad_response',
  );
  assert.deepEqual(parseSystems({ systems: [] }), []);
});

test('model: summary in Wh -> kWh, unknown stays unknown', () => {
  const { t, values } = parseSummary({
    summary: {
      lifetime_energy_dc: 40918712.12,
      daily_energy_dc: '1500',
      last_power_dc: 0,
      updated_on: '2026-03-31T19:28:00.000-07:00',
    },
  });
  assert.equal(t, Date.UTC(2026, 3, 1, 2, 28));
  assert.deepEqual(values, { power: 0, lifetime: 40918.712, daily: 1.5 });
  const empty = parseSummary({
    summary: { lifetime_energy_dc: null, last_power_dc: 'n/a', daily_energy_dc: -3 },
  });
  assert.deepEqual(empty.values, { power: undefined, lifetime: undefined, daily: undefined });
  assert.equal(empty.t, undefined);
  assert.throws(
    () => parseSummary({ summary: [] }),
    (err) => err.kind === 'bad_response',
  );
  assert.throws(
    () => parseSummary(null),
    (err) => err.kind === 'bad_response',
  );
});

test('devices: names bounded, states only for known values (never 0 from unknown)', async () => {
  assert.equal(deviceName({ id: '1', name: 'Garage' }, 'fr'), 'Tigo – Garage');
  assert.equal(deviceName({ id: '99' }, 'en'), 'Tigo – 99');
  assert.ok(deviceName({ id: '1', name: 'x'.repeat(20) }, 'fr').length <= 30);
  const gladys = {
    externalIds: (type, id) => ({
      device: `d:${type}:${id}`,
      feature: (r) => `d:${type}:${id}:${r}`,
    }),
  };
  assert.deepEqual(summaryStates(gladys, '1', { power: undefined, lifetime: 5, daily: 2 }), [
    ['d:system:1:daily_production', { state: 2 }],
  ]);
  assert.deepEqual(systemStates(gladys, { id: '1', alerts: undefined, status: undefined }), []);
  assert.deepEqual(systemStates(gladys, { id: '1', alerts: 0, status: 'Active' }), [
    ['d:system:1:alerts', { state: 0 }],
    ['d:system:1:status', { text: 'Active' }],
  ]);
  // Alerts and status are not in the official v3 documentation: declared only once seen.
  const roles = (system) =>
    buildDevice(gladys, system, 'en').features.map((f) => f.external_id.split(':').at(-1));
  assert.deepEqual(roles({ id: '1', alerts: undefined, status: undefined }), [
    'power',
    'production_index',
    'production_30min',
    'daily_production',
  ]);
  assert.deepEqual(roles({ id: '1', alerts: 3, status: undefined }).at(-1), 'alerts');
  assert.deepEqual(roles({ id: '1', alerts: 0, status: 'Active' }).slice(-2), ['alerts', 'status']);
});

test('/data repaired: future dates brought back, a pause past its end dropped, junk ignored', () => {
  const now = START;
  const memory = normalizeMemory(
    {
      pause: { kind: 'rate', until: now + 1000 },
      lastAttemptAt: now + 99 * MINUTE,
      lastSystemsAt: 'x',
      refused: { salt: 'x', fp: [1, 2] },
      requests: { day: dayOf(now) - 1, count: 5 },
      summaries: { '../x': { t: 1 }, 42: { t: now + HOUR, changedAt: now + HOUR }, 43: { t: 'x' } },
      indexes: { 'ext:a': { last: { value: 1, at: 2 }, held: { direction: 'sideways' } }, bad: {} },
      token: 'never kept',
      __proto__: { polluted: true },
    },
    now,
  );
  assert.deepEqual(memory.pause, { kind: 'rate', until: now + 1000 });
  assert.equal(memory.lastAttemptAt, now);
  assert.equal(memory.lastSystemsAt, null);
  assert.equal(memory.refused, null);
  assert.deepEqual(memory.requests, { day: dayOf(now), count: 0 });
  // The source time is the cloud's: never brought back to the local clock.
  assert.deepEqual(memory.summaries, { 42: { t: now + HOUR, changedAt: now } });
  assert.deepEqual(memory.indexes, { 'ext:a': { last: { value: 1, at: 2 }, held: null } });
  assert.equal(memory.token, undefined);
  assert.equal(normalizeMemory({ pause: { kind: 'rate', until: now - 1 } }, now).pause, null);
  const refused = { salt: 'ab'.repeat(16), fp: [3, 250] };
  assert.deepEqual(normalizeMemory({ refused }, now).refused, refused);
});

test('guard: a drop or a jump is held until accepted, never 0; an equal value keeps its date', () => {
  const guard = new IndexGuard(undefined, undefined, undefined, { maxKw: 10, slackKwh: 0.5 });
  assert.equal(guard.accept(0, START), false);
  assert.equal(guard.accept(1000, START), true);
  assert.equal(guard.accept(1000, START + HOUR), true);
  assert.equal(guard.last.at, START, 'an equal value never moves the date');
  assert.equal(guard.accept(1005, START + HOUR), true, 'within 10 kW for 1 h');
  assert.equal(guard.accept(990, START + 2 * HOUR), false, 'a drop is held');
  assert.equal(guard.held.direction, 'down');
  assert.equal(guard.accept(990, START + 30 * HOUR), false, 'never confirmed by time');
  assert.deepEqual(guard.acceptHeld(), { direction: 'down', from: 1005, to: 990 });
  assert.equal(guard.accept(990.3, START + 30 * HOUR + MINUTE), true);
  assert.equal(guard.accept(5000, START + 31 * HOUR), false, 'a jump is held');
  assert.equal(guard.held.direction, 'up');
});

test('http: status classes; a 401 is refused credentials on the login only; 403 never', () => {
  const now = START;
  assert.equal(statusError({ status: 200 }, { login: true, now }), undefined);
  assert.equal(statusError({ status: 401 }, { login: true, now }).kind, 'refused');
  assert.equal(statusError({ status: 401 }, { login: false, now }).kind, 'expired');
  assert.equal(statusError({ status: 403 }, { login: true, now }).kind, 'denied');
  assert.equal(statusError({ status: 403 }, { login: false, now }).kind, 'denied');
  assert.equal(statusError({ status: 503 }, { login: true, now }).kind, 'unavailable');
  assert.equal(statusError({ status: 404 }, { login: false, now }).kind, 'http');
  const limited = statusError(
    { status: 429, headers: { 'retry-after': '120' } },
    { login: false, now },
  );
  assert.equal(limited.kind, 'rate_limited');
  assert.equal(limited.retryAfter, 120_000);
  assert.equal(parseRetryAfter(new Date(now + 60_000).toUTCString(), now), 60_000);
  assert.equal(parseRetryAfter('soon', now), undefined);
  assert.equal(parseRetryAfter('-5', now), undefined);
  assert.throws(() => parseJson(''), /empty/);
  assert.throws(() => parseJson('<html>'), /not JSON/);
  assert.equal(Object.getPrototypeOf(parseJson('{"__proto__":{"x":1}}')).x, undefined);
});

/** A local HTTP server answering with `handler`; closed after the test. */
async function localServer(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return `http://127.0.0.1:${server.address().port}`;
}

const transport = createTransport({ lib: http, protocol: 'http:' });

test('transport: an answer too large is cut before it is read in full', async (t) => {
  let written = 0;
  const base = await localServer(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    const chunk = Buffer.alloc(64 * 1024, 32);
    const pump = () => {
      while (written < 8 * 1024 * 1024 && res.write(chunk)) written += chunk.length;
      if (written < 8 * 1024 * 1024) res.once('drain', pump);
      else res.end();
    };
    pump();
  });
  await assert.rejects(transport(`${base}/x`, { maxBytes: 100_000 }), (err) => err.kind === 'size');
  const declared = await localServer(t, (req, res) => {
    res.writeHead(200, { 'content-length': '5000000' });
    res.end();
  });
  await assert.rejects(
    transport(`${declared}/x`, { maxBytes: 100_000 }),
    (err) => err.kind === 'size',
  );
});

test('transport: a silent server times out; an abort settles at once; https only', async (t) => {
  const base = await localServer(t, () => {});
  const started = performance.now();
  await assert.rejects(transport(`${base}/x`, { timeout: 300 }), (err) => err.kind === 'timeout');
  assert.ok(performance.now() - started < 3000);
  const controller = new AbortController();
  const pending = transport(`${base}/x`, { timeout: 10_000, signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (err) => err.kind === 'aborted');
  await assert.rejects(createTransport()('http://127.0.0.1/x'), /only HTTPS/);
});

test('transport: headers sent as given, the answer with its Date header', async (t) => {
  let seen;
  const base = await localServer(t, (req, res) => {
    seen = req.headers;
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end('{"name":"Unauthorized","message":"","code":0,"status":401}');
  });
  const res = await transport(`${base}/api/v3/data/summary?system_id=1`, {
    headers: { Authorization: `Bearer ${tokenOf(1)}` },
  });
  assert.equal(seen.authorization, `Bearer ${tokenOf(1)}`);
  assert.equal(res.status, 401);
  assert.ok(Number.isFinite(Date.parse(res.headers.date)));
});
