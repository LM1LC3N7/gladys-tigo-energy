// -----------------------------------------------------------------------------
// The integration: the solar systems of one Tigo Energy Intelligence account,
// read through the official REST API v3 with the user's own credentials
// (the API needs an EI Premium subscription), read only.
//
// - One cycle every interval (5 minutes by default): a login when there is no
//   token (or it expires within a day by the server's clock), the list of
//   systems every 15 minutes, then the summary of each system (10 at most),
//   requests 2 seconds apart. The interval is never under 30 s per system
//   (the daily budget of 4,000 requests holds whatever the settings).
//   Summary values are published only when their source time
//   (`updated_on`) is new and less than 2 hours old by the
//   server's clock; the lifetime production passes the index guard
//   (src/guard.js). The new source times and guard states are saved to /data
//   BEFORE anything is published.
// - One request at a time; 429 (Retry-After), 5xx and the daily budget pause
//   every path, kept in /data; other failures double the interval up to 30
//   minutes (1 hour for a 403). Never sooner than the interval: the time of
//   each attempt is saved before the read, a restart waits from it.
// - A 401 of the login is refused credentials: nothing more is sent with them
//   (two 8-bit prints of a salted hash in /data, the credentials themselves in
//   memory only) until others are saved or the Test button tries them once. A
//   401 of a data path is the token: one new login per cycle, one retry; a
//   401 again right after a login, or any 403, is never refused credentials.
//   A 401 on the summary of one system while a token works in the same cycle
//   (or another system reads with it) spaces that system alone; only when no
//   call of the cycle accepts the token is it the account (`token_denied`).
// - A system whose summary fails (403, 404, an unreadable answer) is spaced
//   on its own (doubled up to 1 hour); the others go on.
// - A failure is judged against the credentials the cycle sent: new ones
//   saved meanwhile are never taken for refused ones.
// - Two clocks: `monotonic` paces the reads and the pauses (a wall clock set
//   back or forward never stops nor hurries them); `now` (wall) only dates
//   what /data keeps. The index guard is fed the source time of the summary.
// - /data unreadable (not missing): nothing is sent, read again every 10 s,
//   one read at a time, never waited for without a bound.
// -----------------------------------------------------------------------------

import { createHmac, randomBytes } from 'node:crypto';
import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { readLogin, readSummary, readSystems } from './api.js';
import { normalizeConfig } from './config.js';
import { INDEX_SLACK_KWH, LIMITS, MINUTE, TIMINGS } from './constants.js';
import { buildDevice, deviceIds, summaryStates, systemStates } from './devices.js';
import { IndexGuard } from './guard.js';
import { TigoError, errorReason, httpsTransport, networkError } from './http.js';
import { SOURCE, T, age, join } from './i18n.js';
import { parseLogin, parseSummary, parseSystems } from './model.js';
import { StatePublisher } from './publisher.js';
import { FileStore, dayOf, normalizeMemory } from './store.js';

/** The longest each pause may last, re-applied at every use (monotonic). */
const PAUSE_MAX = {
  rate: TIMINGS.rateLimitMax,
  unavailable: TIMINGS.unavailable.at(-1),
  budget: 25 * 60 * MINUTE,
};
const PAUSE_MESSAGES = { rate: T.rateLimited, unavailable: T.unavailable, budget: T.budget };
const PROBLEMS = {
  missing_user: T.missingUser,
  bad_user: T.badUser,
  missing_password: T.missingPassword,
  bad_password: T.badPassword,
};
/** Errors that stop the whole cycle (the account, not one system). */
const ACCOUNT_ERRORS = new Set([
  'refused',
  'token_denied',
  'rate_limited',
  'unavailable',
  'budget',
  'aborted',
  'network',
  'timeout',
  'size',
]);
/** The fields of a Gladys feature that a publication carries. */
const FEATURE_FIELDS = [
  'id',
  'energy_parent_id',
  'name',
  'external_id',
  'category',
  'type',
  'unit',
  'min',
  'max',
  'read_only',
  'has_feedback',
  'keep_history',
];

/** The credentials as one string (memory only): a change of either is new credentials. */
export const credentialsOf = (config) => `${config.user}\n${config.password}`;

/**
 * Two 8-bit prints of the credentials under two labels: after a restart,
 * other credentials are taken for the refused ones only if both coincide
 * (1/65,536). In a running process the refused ones are compared in full.
 */
export const prints = (salt, secret) =>
  ['a', 'b'].map((label) => createHmac('sha256', salt).update(`${label}\n${secret}`).digest()[0]);

/** Resolves `fallback` after `ms` if `promise` is slower (never an unbounded wait). */
function within(promise, ms, timers, fallback) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => timers.clearTimeout(timer)),
    new Promise((resolve) => {
      timer = timers.setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

/** The value Gladys holds for a feature of a created device, when it says so. */
function lastValueOf(device, featureId) {
  const feature = (device?.features ?? []).find((f) => f.external_id === featureId);
  const value = feature?.last_value;
  const at = Date.parse(feature?.last_value_changed ?? '');
  return typeof value === 'number' && Number.isFinite(value) && Number.isFinite(at)
    ? { value, at }
    : undefined;
}

export class TigoApp {
  constructor({
    gladys,
    logger = createLogger({ name: 'tigo-energy' }),
    transport = httpsTransport,
    now = Date.now,
    monotonic = () => performance.now(),
    timers = globalThis,
    store = new FileStore(),
    salt = () => randomBytes(16).toString('hex'),
  }) {
    this.gladys = gladys;
    this.logger = logger;
    this.rawTransport = transport;
    this.now = now;
    this.monotonic = monotonic;
    this.timers = timers;
    this.store = store;
    this.newSalt = salt;
    this.bootKey = undefined;
    this.publisher = new StatePublisher({ gladys, logger, now: monotonic, timers });
    this.config = normalizeConfig();
    this.memory = normalizeMemory(null, now());
    /** /data read once: nothing is sent before. */
    this.loaded = false;
    this.loading = undefined;
    this.generation = 0;
    this.timer = undefined;
    this.storeTimer = undefined;
    this.configTimer = undefined;
    this.configFailures = 0;
    this.started = false;
    /** Set by stop() for good: no timer and no request after it. */
    this.closed = false;
    this.running = undefined;
    this.inflight = undefined;
    /** The wait between two requests: `{ timer, resolve }` while it runs (cut by stop()). */
    this.gapWait = undefined;
    this.lastRequestAt = undefined;
    /** The refused credentials, this process only (the prints stay in /data). */
    this.refusedKey = undefined;
    /** A pause of every path: `{ kind, due (monotonic) }`. */
    this.pause = undefined;
    this.lastStatus = undefined;
    this.lastTestAt = -Infinity;
    /** Every device published in this run, by external id: a publication never shrinks. */
    this.known = new Map();
    this.published = undefined;
    this.badges = new Map();
    this.reset();
  }

  /** Forgets the state of this run tied to the credentials (pauses stay). */
  reset() {
    this.token = undefined;
    /** `{ expires (server ms), serverAt (server ms), mono }` when the login was dated. */
    this.tokenExpiry = undefined;
    /** The systems of the last list, or undefined before the first one. */
    this.systems = undefined;
    this.systemsAt = undefined;
    /** By system id: `{ values, t, age, mono }`, the last summary published. */
    this.latest = new Map();
    /** By system id: `{ count, due (monotonic), reason }`, a system spaced on its own. */
    this.systemFailures = new Map();
    /** By system id: 'stale' | 'no_time', with `ages` for the stale ones. */
    this.notes = new Map();
    this.ages = new Map();
    this.guards = new Map();
    this.failures = 0;
    this.backoffDue = undefined;
    this.lastReadAt = undefined;
    /** undefined | 'refused' | 'denied' | 'token_denied' | 'failed' */
    this.problem = undefined;
    this.problemReason = '';
    this.okOnce = false;
  }

  /**
   * The interval in use: the one set, never under `perSystem` per system of
   * the last list (3 systems at 60 s would spend the daily budget by evening).
   */
  get pollMs() {
    const systems = Math.max(1, this.systems?.length ?? 1);
    return Math.max(this.config.pollMs, systems * TIMINGS.perSystem);
  }

  get blocked() {
    return this.config.problem !== undefined || this.isRefused(credentialsOf(this.config));
  }

  // --- Lifecycle -------------------------------------------------------------

  /**
   * Connected to Gladys. The first time, start; after a reconnection, the
   * configuration is read again and what Gladys keeps in memory only is sent
   * again (status, Discovery, badges). Pauses, refusals and guards stay.
   * getConfig() failing is tried again without end (5, 10, 30, 60 s).
   */
  async connected() {
    if (this.closed) return;
    this.clearConfigTimer();
    let raw;
    try {
      raw = await this.gladys.getConfig();
    } catch (err) {
      if (this.closed) return;
      this.logger.warn(`Reading the configuration failed: ${err?.message ?? err}`);
      const steps = TIMINGS.configRetry;
      const wait = steps[Math.min(this.configFailures, steps.length - 1)];
      this.configFailures += 1;
      this.configTimer = this.timers.setTimeout(() => {
        this.configTimer = undefined;
        this.connected().catch((e) => this.logger.error('Start failed', e));
      }, wait);
      await this.setStatus(false, T.configUnread, { force: true });
      return;
    }
    // stop() while getConfig() was running: nothing starts.
    if (this.closed) return;
    this.configFailures = 0;
    if (!this.started) {
      this.started = true;
      await this.start(raw);
      return;
    }
    await this.configUpdated(raw);
    // Gladys may have restarted: every cache of what it holds is dropped.
    this.published = undefined;
    this.badges = new Map();
    this.gladys.forgetPublishedStates?.();
    await this.publishStatus({ force: true });
    await this.publishDevices();
    await this.publishBadges();
  }

  async start(raw = {}) {
    if (this.closed) return;
    this.config = normalizeConfig(raw);
    // The credentials at start: the prints of /data are compared with these
    // ones only, even when /data is read later (unreadable at first) and the
    // user saved others meanwhile (those are then compared in full).
    this.bootKey = this.config.problem === undefined ? credentialsOf(this.config) : undefined;
    this.publisher.start();
    await this.ensureLoaded();
    if (this.closed) return;
    await this.publishStatus();
    this.schedule();
  }

  /**
   * Stops every timer and the request in flight, for good (`closed`: no timer
   * nor request after it, even from a read or a getConfig() still running);
   * the last save waits 2 s at most.
   */
  async stop() {
    this.closed = true;
    this.generation += 1;
    this.clearTimer();
    this.clearConfigTimer();
    this.cutGap();
    if (this.storeTimer) {
      this.timers.clearTimeout(this.storeTimer);
      this.storeTimer = undefined;
    }
    this.publisher.stop();
    this.inflight?.abort();
    if (this.loaded) {
      await within(
        this.store.save(this.memory).catch(() => {}),
        TIMINGS.stopSave,
        this.timers,
        undefined,
      );
    }
  }

  clearTimer() {
    if (this.timer) {
      this.timers.clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  clearConfigTimer() {
    if (this.configTimer) {
      this.timers.clearTimeout(this.configTimer);
      this.configTimer = undefined;
    }
  }

  /** New credentials: a fresh run; new interval: rescheduled; new language: renamed. */
  async configUpdated(raw = {}) {
    const next = normalizeConfig(raw);
    const previous = this.config;
    if (next.user !== previous.user || next.password !== previous.password) {
      this.generation += 1;
      this.clearTimer();
      this.cutGap();
      this.inflight?.abort();
      this.config = next;
      this.reset();
      this.lastStatus = undefined;
      await this.publishStatus();
      await this.publishBadges();
      this.schedule();
      return;
    }
    this.config = next;
    if (next.maxKw !== previous.maxKw) this.guards = new Map();
    if (next.pollMs !== previous.pollMs) this.schedule();
    if (next.language !== previous.language) {
      this.published = undefined;
      this.known = new Map();
      await this.publishDevices();
    }
  }

  // --- /data -------------------------------------------------------------------

  /** Starts a read of /data unless one is running; applies it when it succeeds. */
  startLoad() {
    if (this.loaded || this.loading) return this.loading;
    this.loading = Promise.resolve()
      .then(() => this.store.load())
      .then(
        (raw) => {
          this.loading = undefined;
          if (!this.loaded) this.applyMemory(raw);
        },
        (err) => {
          this.loading = undefined;
          this.logger.warn(`Reading /data failed: ${err?.message ?? 'error'}`);
        },
      );
    return this.loading;
  }

  /** Waits for /data at most `storeRetry`; otherwise says so and tries again every 10 s. */
  async ensureLoaded() {
    if (this.loaded) return true;
    await within(this.startLoad(), TIMINGS.storeRetry, this.timers, undefined);
    if (this.loaded) return true;
    if (!this.storeTimer && !this.closed) {
      // Not tied to a generation: new credentials saved meanwhile never stop the retries.
      this.storeTimer = this.timers.setTimeout(async () => {
        this.storeTimer = undefined;
        if (this.closed) return;
        if (await this.ensureLoaded()) {
          await this.publishStatus();
          this.schedule();
        }
      }, TIMINGS.storeRetry);
    }
    return false;
  }

  applyMemory(raw) {
    const now = this.now();
    const mono = this.monotonic();
    this.memory = normalizeMemory(raw, now);
    this.loaded = true;
    const pause = this.memory.pause;
    if (pause) {
      const left = Math.min(pause.until - now, PAUSE_MAX[pause.kind]);
      this.pause = { kind: pause.kind, due: mono + left };
    }
    // The last attempt brought onto the monotonic clock: a restart never reads sooner.
    if (this.memory.lastAttemptAt !== null) {
      this.lastReadAt = mono - (now - this.memory.lastAttemptAt);
    }
    if (this.memory.refused && this.bootKey && this.printsMatch(this.bootKey)) {
      this.refusedKey = this.bootKey;
    }
  }

  async save() {
    if (!this.loaded) return false;
    try {
      await this.store.save(this.memory);
      return true;
    } catch (err) {
      this.logger.warn(`Saving /data failed: ${err?.message ?? 'error'}`);
      return false;
    }
  }

  // --- Refused credentials ---------------------------------------------------------

  printsMatch(key) {
    const refused = this.memory.refused;
    if (!refused || !key) return false;
    const fp = prints(refused.salt, key);
    return fp[0] === refused.fp[0] && fp[1] === refused.fp[1];
  }

  isRefused(key) {
    if (!this.memory.refused || !key) return false;
    if (this.refusedKey !== undefined) return key === this.refusedKey;
    return this.printsMatch(key);
  }

  /** `key`: the credentials the refused login sent (captured when the cycle started). */
  async refuse(key) {
    const salt = this.newSalt();
    this.memory.refused = { salt, fp: prints(salt, key) };
    this.refusedKey = key;
    this.token = undefined;
    this.clearTimer();
    await this.save();
    this.logger.warn(
      'The Tigo cloud refused the user name or password (HTTP 401): stopped until they change',
    );
  }

  // --- Pacing --------------------------------------------------------------------

  /** The rest of the pause (ms), capped at every use. */
  pauseLeft(mono) {
    if (!this.pause) return 0;
    const left = Math.min(Math.max(0, this.pause.due - mono), PAUSE_MAX[this.pause.kind]);
    if (left <= 0) this.pause = undefined;
    return left;
  }

  /** The monotonic time from which the next cycle may start, from the caller's clock read. */
  dueAt(mono) {
    let due = this.lastReadAt === undefined ? mono : this.lastReadAt + this.pollMs;
    if (this.backoffDue !== undefined) due = Math.max(due, this.backoffDue);
    return Math.max(due, mono + this.pauseLeft(mono));
  }

  schedule() {
    this.clearTimer();
    if (this.closed || !this.loaded || this.blocked) return;
    const mono = this.monotonic();
    const wait = Math.max(0, this.dueAt(mono) - mono);
    const generation = this.generation;
    this.timer = this.timers.setTimeout(() => {
      this.timer = undefined;
      if (generation === this.generation && !this.closed) this.tick();
    }, wait);
  }

  /** One cycle unless one is running; the next one is scheduled after it. */
  tick({ force = false } = {}) {
    if (this.closed) return Promise.resolve();
    if (this.running) return this.running;
    this.running = this.cycle({ force })
      .catch((err) => this.logger.error('Read cycle failed', err))
      .finally(() => {
        this.running = undefined;
        this.schedule();
      });
    return this.running;
  }

  /** One more request today; refused once the daily budget is spent. */
  countRequest() {
    const day = dayOf(this.now());
    if (this.memory.requests.day !== day) this.memory.requests = { day, count: 0 };
    if (this.memory.requests.count >= LIMITS.dailyRequests) {
      throw new TigoError('budget', 'daily number of requests reached');
    }
    this.memory.requests.count += 1;
  }

  /** Ends the wait between two requests at once (stop, new credentials). */
  cutGap() {
    if (!this.gapWait) return;
    this.timers.clearTimeout(this.gapWait.timer);
    const { resolve } = this.gapWait;
    this.gapWait = undefined;
    resolve();
  }

  /** Waits until the previous request started `requestGap` ago (monotonic). */
  async spaceRequests() {
    if (this.lastRequestAt === undefined) return;
    const left = this.lastRequestAt + TIMINGS.requestGap - this.monotonic();
    if (left <= 0) return;
    await new Promise((resolve) => {
      const timer = this.timers.setTimeout(() => {
        this.gapWait = undefined;
        resolve();
      }, left);
      this.gapWait = { timer, resolve };
    });
  }

  /** The transport: spaced, counted in the budget, abortable by stop(), errors made safe. */
  async transport(url, options) {
    const generation = this.generation;
    await this.spaceRequests();
    // The last check before a request: nothing leaves after stop() or new credentials.
    if (this.closed || generation !== this.generation) {
      throw new TigoError('aborted', 'stopped');
    }
    this.countRequest();
    this.lastRequestAt = this.monotonic();
    const controller = new AbortController();
    this.inflight = controller;
    try {
      return await this.rawTransport(url, { ...options, signal: controller.signal });
    } catch (err) {
      throw controller.signal.aborted
        ? new TigoError('aborted', 'request aborted')
        : networkError(err);
    } finally {
      if (this.inflight === controller) this.inflight = undefined;
    }
  }

  options() {
    return { now: this.now(), timeout: TIMINGS.requestTimeout };
  }

  get send() {
    return (u, o) => this.transport(u, o);
  }

  // --- Token ---------------------------------------------------------------------

  /**
   * Whether the token is near its end by the server's clock: within a day,
   * or past half of its life when it is shorter (a short token never makes a
   * login per request). Never without a readable date.
   */
  tokenExpiring(mono) {
    const e = this.tokenExpiry;
    if (!e) return false;
    const serverNow = e.serverAt + Math.max(0, mono - e.mono);
    const margin = Math.min(TIMINGS.tokenMargin, (e.expires - e.serverAt) / 2);
    return serverNow >= e.expires - margin;
  }

  /** A login: the token in memory only; refused credentials lifted by a success. */
  async login() {
    let answer;
    let parsed;
    try {
      answer = await readLogin(this.send, { ...this.config, ...this.options() });
      parsed = parseLogin(answer.json);
    } catch (err) {
      // An error of the login is the account's, never one system's.
      if (err instanceof TigoError) err.login = true;
      throw err;
    }
    const { token, expires } = parsed;
    this.token = token;
    if (this.run) this.run.loggedIn = true;
    // Dated by the server's Date header only; an expiry already past by it is
    // unreadable (kept until a 401, never a login per request).
    this.tokenExpiry =
      expires !== undefined && answer.dated && expires > answer.serverNow
        ? { expires, serverAt: answer.serverNow, mono: this.monotonic() }
        : undefined;
    if (this.memory.refused) {
      this.memory.refused = null;
      this.refusedKey = undefined;
      this.logger.info('The Tigo cloud accepted the user name and password');
      await this.save();
    }
  }

  /**
   * `call(token)` with a valid token: a login first when there is none (or
   * it expires soon). A 401 with an older token: one new login (one per
   * cycle at most), one retry. A 401 with a token of this cycle's login:
   * `token_denied` (never refused credentials) — except for the summary of
   * one system (`system`): `system_denied`, that system alone, judged at the
   * end of the cycle (the account only when no call accepted the token).
   */
  async authed(call, { system = false } = {}) {
    const run = this.run ?? (this.run = this.newRun());
    if (!this.token || this.tokenExpiring(this.monotonic())) {
      this.token = undefined;
      await this.login();
    }
    let token = this.token;
    try {
      const result = await call(token);
      run.accepted = token;
      return result;
    } catch (err) {
      if (err?.kind !== 'expired') throw err;
    }
    // This token reads another path of this cycle: the 401 is this system's.
    if (system && run.accepted === token) {
      throw new TigoError('system_denied', 'token refused for this system', { status: 401 });
    }
    if (!run.loggedIn) {
      this.token = undefined;
      await this.login();
      token = this.token;
      try {
        const result = await call(token);
        run.accepted = token;
        return result;
      } catch (err) {
        if (err?.kind !== 'expired') throw err;
      }
    }
    if (system) {
      throw new TigoError('system_denied', 'token refused for this system', { status: 401 });
    }
    this.token = undefined;
    throw new TigoError('token_denied', 'new token refused', { status: 401 });
  }

  /** The state of one cycle: a login made, the token a call accepted, the systems denied. */
  newRun() {
    return { loggedIn: false, accepted: undefined, denied: [] };
  }

  // --- The read cycle --------------------------------------------------------------

  /**
   * The list of systems when due, then the summary of each system. `force`:
   * the Test button on refused credentials (one try, the pause still applies).
   */
  async cycle({ force = false } = {}) {
    const generation = this.generation;
    if (this.closed || !this.loaded || this.config.problem) return;
    // The credentials this cycle sends: a refusal is theirs, never those saved meanwhile.
    const key = credentialsOf(this.config);
    if (!force && this.isRefused(key)) return;
    const mono = this.monotonic();
    if (this.pauseLeft(mono) > 0) return;
    if (!force && this.dueAt(mono) > mono) return;
    this.lastReadAt = mono;
    // The attempt is in /data before the request: a restart never reads sooner.
    this.memory.lastAttemptAt = this.now();
    await this.save();
    if (generation !== this.generation) return;
    /** States to publish once /data holds what they depend on. */
    const outgoing = [];
    const run = this.newRun();
    this.run = run;
    try {
      if (this.systems === undefined || mono >= this.systemsAt + TIMINGS.systemsEvery) {
        await this.readSystemsList(generation, outgoing, mono);
      }
      if (generation !== this.generation) return;
      for (const system of this.systems ?? []) {
        await this.readSystem(generation, system, outgoing);
        if (generation !== this.generation) return;
      }
      if (run.denied.length > 0 && run.accepted === undefined) {
        // No call of the cycle accepted the token: the account's, not the systems'.
        for (const { id, failure } of run.denied) {
          if (failure) this.systemFailures.set(id, failure);
          else this.systemFailures.delete(id);
        }
        this.token = undefined;
        throw new TigoError('token_denied', 'new token refused', { status: 401 });
      }
    } catch (err) {
      if (generation !== this.generation) return;
      // What was read before the failure is saved, then published (never lost:
      // its source time is in /data, it would not be published again).
      if ((await this.save()) && generation === this.generation) {
        for (const [featureId, value] of outgoing) this.publisher.push(featureId, value);
      }
      // New credentials saved during that save: this failure is not theirs.
      if (generation !== this.generation) return;
      await this.failed(err, key);
      return;
    } finally {
      if (this.run === run) this.run = undefined;
    }
    if (generation !== this.generation) return;
    // Reset only by a readable cycle: an unreadable one keeps doubling the wait.
    this.failures = 0;
    this.backoffDue = undefined;
    this.problem = undefined;
    this.okOnce = true;
    // The source times and guard states first: a restart never publishes twice.
    const saved = await this.save();
    if (generation !== this.generation) return;
    if (saved) {
      for (const [featureId, value] of outgoing) this.publisher.push(featureId, value);
    }
    await this.flush();
    await this.publishStatus();
    await this.publishBadges();
  }

  /** The list of systems: the devices offered, the alerts and status of the created ones. */
  async readSystemsList(generation, outgoing, mono) {
    const answer = await this.authed((token) =>
      readSystems(this.send, { token, ...this.options() }),
    );
    if (generation !== this.generation) return;
    const systems = parseSystems(answer.json);
    this.systems = systems;
    // Dated by the start of the cycle: the next list comes at the cycle 15 minutes later.
    this.systemsAt = mono;
    this.memory.lastSystemsAt = this.now();
    const ids = new Set(systems.map((s) => s.id));
    for (const id of [...this.latest.keys()]) if (!ids.has(id)) this.latest.delete(id);
    for (const id of [...this.systemFailures.keys()]) {
      if (!ids.has(id)) this.systemFailures.delete(id);
    }
    await this.publishDevices();
    const created = this.createdFeatures();
    for (const system of systems) {
      for (const [featureId, value] of systemStates(this.gladys, system)) {
        if (created.has(featureId)) outgoing.push([featureId, value]);
      }
    }
  }

  /** The summary of one system; its own failure spaces it, never the others. */
  async readSystem(generation, system, outgoing) {
    const mono = this.monotonic();
    const failure = this.systemFailures.get(system.id);
    if (failure && mono < failure.due) return;
    let answer;
    let parsed;
    try {
      answer = await this.authed(
        (token) => readSummary(this.send, system.id, { token, ...this.options() }),
        { system: true },
      );
      if (generation !== this.generation) return;
      parsed = parseSummary(answer.json);
    } catch (err) {
      if (ACCOUNT_ERRORS.has(err?.kind) || err?.login) throw err;
      if (err?.kind === 'system_denied') this.run?.denied.push({ id: system.id, failure });
      const count = (failure?.count ?? 0) + 1;
      const wait = Math.min(this.pollMs * 2 ** Math.min(count, 10), TIMINGS.deniedMax);
      this.systemFailures.set(system.id, {
        count,
        due: this.monotonic() + Math.max(this.pollMs, wait),
      });
      this.logger.warn(`Reading the summary of system ${system.id} failed: ${errorReason(err)}`);
      return;
    }
    this.systemFailures.delete(system.id);
    const { t, values } = parsed;
    const serverNow = answer.serverNow;
    if (t === undefined || t > serverNow + TIMINGS.futureSkew) {
      this.notes.set(system.id, 'no_time');
      return;
    }
    const ageMs = Math.max(0, serverNow - t);
    if (ageMs > TIMINGS.staleAfter) {
      this.notes.set(system.id, 'stale');
      this.ages.set(system.id, ageMs);
      return;
    }
    this.notes.delete(system.id);
    this.ages.delete(system.id);
    const last = this.memory.summaries[system.id]?.t;
    if (last !== undefined && t <= last && last <= serverNow + TIMINGS.futureSkew) {
      // The same or an older source time: nothing new, never published as new.
      return;
    }
    this.memory.summaries[system.id] = { t, changedAt: this.now() };
    this.latest.set(system.id, { values, t, age: ageMs, mono: this.monotonic() });
    outgoing.push(...this.statesOf(system.id));
  }

  /**
   * The states of the last summary of a system, for the created features,
   * only while fresh (2 hours by its source time); the index through its guard.
   */
  statesOf(systemId, created = this.createdDevices()) {
    const latest = this.latest.get(systemId);
    if (!latest) return [];
    if (latest.age + Math.max(0, this.monotonic() - latest.mono) >= TIMINGS.staleAfter) return [];
    const ids = deviceIds(this.gladys, systemId);
    const device = created.get(ids.device);
    if (!device) return [];
    const features = new Set((device.features ?? []).map((f) => f.external_id));
    const states = summaryStates(this.gladys, systemId, latest.values).filter(([id]) =>
      features.has(id),
    );
    const indexId = ids.feature('production_index');
    const value = latest.values.lifetime;
    if (features.has(indexId) && typeof value === 'number' && Number.isFinite(value)) {
      const guard = this.guardOf(indexId, device, systemId);
      const plausible = guard.accept(value, latest.t);
      this.memory.indexes[indexId] = guard.state();
      if (!plausible && guard.held) {
        this.logger.warn(
          `System ${systemId}: production index ${guard.held.direction === 'down' ? 'drop' : 'jump'} held back: the "Accept the held indexes" button takes it`,
        );
      }
      // While a value is held, the last accepted one is sent again; never 0.
      const sent = plausible ? value : guard.held ? guard.last?.value : undefined;
      if (typeof sent === 'number' && Number.isFinite(sent) && sent > 0) {
        states.push([indexId, { state: sent }]);
      }
    }
    return states;
  }

  guardOf(featureId, device, systemId) {
    let entry = this.guards.get(featureId);
    if (!entry) {
      const loadedAt = this.latest.get(systemId)?.t;
      const guard = new IndexGuard(
        lastValueOf(device, featureId),
        this.memory.indexes[featureId],
        loadedAt,
        { maxKw: this.config.maxKw, slackKwh: INDEX_SLACK_KWH },
      );
      entry = { guard, systemId };
      this.guards.set(featureId, entry);
    }
    return entry.guard;
  }

  /** A failed cycle: a refusal (of `key`, the credentials sent), a pause, or a longer wait. */
  async failed(err, key) {
    if (err.kind === 'aborted') return;
    this.logger.warn(`Reading the Tigo cloud failed: ${errorReason(err)}`);
    if (err.kind === 'refused') {
      this.problem = 'refused';
      await this.refuse(key);
    } else if (['rate_limited', 'unavailable', 'budget'].includes(err.kind)) {
      this.failures += 1;
      this.problem = undefined;
      await this.setPause(err);
    } else {
      this.failures += 1;
      const denied = err.kind === 'denied' || err.kind === 'token_denied';
      this.problem = err.kind === 'denied' ? 'denied' : denied ? 'token_denied' : 'failed';
      this.problemReason = errorReason(err);
      const limit = denied ? TIMINGS.deniedMax : TIMINGS.backoffMax;
      const wait = Math.min(this.pollMs * 2 ** Math.min(this.failures, 10), limit);
      this.backoffDue = this.monotonic() + Math.max(this.pollMs, wait);
    }
    await this.publishStatus();
    await this.publishBadges();
  }

  /** A 429, a 5xx or the daily budget: a pause of every path, kept in /data. */
  async setPause(err) {
    const now = this.now();
    let kind;
    let wait;
    if (err.kind === 'rate_limited') {
      kind = 'rate';
      wait = Math.min(
        TIMINGS.rateLimitMax,
        Math.max(TIMINGS.rateLimitMin, err.retryAfter ?? TIMINGS.rateLimitDefault),
      );
    } else if (err.kind === 'budget') {
      kind = 'budget';
      wait = (dayOf(now) + 1) * 86_400_000 - now + MINUTE;
    } else {
      kind = 'unavailable';
      const steps = TIMINGS.unavailable;
      wait = Math.max(
        this.pollMs,
        steps[Math.min(Math.max(0, this.failures - 1), steps.length - 1)],
      );
    }
    const mono = this.monotonic();
    const due = mono + wait;
    if (!this.pause || due > this.pause.due) this.pause = { kind, due };
    this.memory.pause = { kind: this.pause.kind, until: now + (this.pause.due - mono) };
    await this.save();
  }

  // --- Status ----------------------------------------------------------------------

  async setStatus(connected, message, { force = false } = {}) {
    const key = JSON.stringify([connected, message ?? null]);
    if (!force && key === this.lastStatus) return;
    this.lastStatus = key;
    await this.gladys
      .setConnectionStatus(connected, message)
      .catch((err) => this.logger.warn(`setConnectionStatus failed: ${err.message}`));
  }

  get lastMessage() {
    return JSON.parse(this.lastStatus ?? '[false,null]')[1] ?? undefined;
  }

  /** The name of the device of a system, for the status. */
  systemName(systemId) {
    const system = (this.systems ?? []).find((s) => s.id === systemId);
    return system?.name ?? systemId;
  }

  /** The status from what is known now (one message, both languages). */
  statusNow() {
    if (this.config.problem) return [false, PROBLEMS[this.config.problem]];
    if (!this.loaded) return [false, T.storeUnreadable];
    if (this.isRefused(credentialsOf(this.config))) return [false, T.refused];
    const mono = this.monotonic();
    const left = this.pauseLeft(mono);
    if (left > 0) return [false, PAUSE_MESSAGES[this.pause.kind](age(left))];
    if (this.problem === 'denied') return [false, T.denied];
    if (this.problem === 'token_denied') return [false, T.tokenDenied];
    if (this.problem === 'failed') {
      return [false, join(T.failed(this.problemReason), T.nextRead(age(this.dueAt(mono) - mono)))];
    }
    if (!this.okOnce) return [false, T.connecting];
    const systems = this.systems ?? [];
    if (systems.length === 0) return [false, T.noSystem];
    const failing = systems.filter((s) => this.systemFailures.has(s.id)).length;
    if (failing === systems.length) {
      return [false, join(T.systemFailed(failing), SOURCE)];
    }
    const notes = [T.ok(systems.length - failing)];
    if (failing > 0) notes.push(T.systemFailed(failing));
    const ids = systems.map((s) => s.id).filter((id) => !this.systemFailures.has(id));
    if (ids.some((id) => this.notes.get(id) === 'no_time')) notes.push(T.noTime);
    const stale = ids.filter((id) => this.notes.get(id) === 'stale');
    if (stale.length > 0)
      notes.push(T.stale(age(Math.max(...stale.map((id) => this.ages.get(id))))));
    const held = [...this.guards.values()]
      .filter((e) => e.guard.held)
      .map((e) => this.systemName(e.systemId));
    if (held.length > 0) notes.push(T.held(held));
    notes.push(SOURCE);
    return [true, join(...notes)];
  }

  async publishStatus({ force = false } = {}) {
    const [connected, message] = this.statusNow();
    await this.setStatus(connected, message, { force });
  }

  get unreachable() {
    return (
      !this.okOnce || this.blocked || Boolean(this.problem) || this.pauseLeft(this.monotonic()) > 0
    );
  }

  // --- Gladys ------------------------------------------------------------------------

  createdDevices() {
    return new Map((this.gladys.devices ?? []).map((d) => [d.external_id, d]));
  }

  createdFeatures() {
    return new Set(
      (this.gladys.devices ?? []).flatMap((d) => (d.features ?? []).map((f) => f.external_id)),
    );
  }

  /**
   * The devices of the systems of the last list, merged so that nothing ever
   * disappears: a created device keeps its features as Gladys has them, plus
   * any new one.
   */
  async publishDevices() {
    if (this.config.problem || !this.systems) return;
    const created = this.createdDevices();
    const list = [];
    for (const system of this.systems) {
      const fresh = buildDevice(this.gladys, system, this.config.language);
      const previous = this.known.get(fresh.external_id);
      const mine = created.get(fresh.external_id);
      const features = new Map();
      for (const f of mine?.features ?? []) {
        features.set(
          f.external_id,
          Object.fromEntries(
            FEATURE_FIELDS.filter((k) => f[k] !== undefined && f[k] !== null).map((k) => [k, f[k]]),
          ),
        );
      }
      for (const f of [...(previous?.features ?? []), ...fresh.features]) {
        if (!features.has(f.external_id)) features.set(f.external_id, f);
      }
      const device = { ...fresh, features: [...features.values()] };
      this.known.set(fresh.external_id, device);
      list.push(device);
    }
    const json = JSON.stringify(list);
    if (list.length === 0 || json === this.published) return;
    try {
      await this.gladys.publishDiscoveredDevices(list);
      this.published = json;
    } catch (err) {
      this.logger.warn(`Publishing the discovered devices failed: ${err.message}`);
    }
  }

  /** The "Accept the held indexes" button: every index held, as shown now. */
  async acceptIndex() {
    const names = [];
    const values = [];
    for (const entry of this.guards.values()) {
      const taken = entry.guard.acceptHeld();
      if (taken) {
        names.push(this.systemName(entry.systemId));
        values.push(taken.to);
      }
    }
    if (names.length === 0) return T.accept.nothing;
    this.logger.info(`${names.length} held index(es) accepted by the user`);
    return T.accept.done(names, values);
  }

  async flush() {
    await this.publisher
      .flush()
      .catch((err) => this.logger.warn(`Sending to Gladys failed: ${err.message}`));
  }

  /** One badge per created device of a listed system: cloud, or unreachable. */
  async publishBadges() {
    if (this.config.problem || !this.systems) return;
    const transport = this.unreachable ? DEVICE_TRANSPORTS.UNREACHABLE : DEVICE_TRANSPORTS.CLOUD;
    const mine = new Set(this.systems.map((s) => deviceIds(this.gladys, s.id).device));
    const entries = [];
    for (const device of this.gladys.devices ?? []) {
      if (!mine.has(device.external_id)) continue;
      if (this.badges.get(device.external_id) !== transport) {
        entries.push({ external_id: device.external_id, transport });
      }
    }
    if (entries.length === 0) return;
    try {
      await this.gladys.publishTransports(entries);
      for (const entry of entries) this.badges.set(entry.external_id, entry.transport);
    } catch (err) {
      this.logger.warn(`Transport badges failed: ${err.message}`);
    }
  }

  /** A device created: its index starts from what Gladys holds (no state of a deleted one). */
  async deviceCreated(device) {
    if (device?.external_id) {
      for (const f of device.features ?? []) {
        delete this.memory.indexes[f.external_id];
        this.guards.delete(f.external_id);
      }
    }
    await this.deviceUpdated(device);
  }

  /** A device updated (new features): the last fresh values right away, saved first. */
  async deviceUpdated(device) {
    if (!device?.external_id) return;
    this.badges.delete(device.external_id);
    const system = (this.systems ?? []).find(
      (s) => deviceIds(this.gladys, s.id).device === device.external_id,
    );
    if (!system) return;
    const created = this.createdDevices();
    created.set(device.external_id, device);
    const states = [...systemStates(this.gladys, system), ...this.statesOf(system.id, created)];
    const features = new Set((device.features ?? []).map((f) => f.external_id));
    if (!(await this.save())) return;
    for (const [featureId, value] of states) {
      if (features.has(featureId)) this.publisher.push(featureId, value);
    }
    await this.flush();
    await this.publishBadges();
  }

  async deviceDeleted(device) {
    if (!device?.external_id) return;
    this.badges.delete(device.external_id);
    this.publisher.forget(device.external_id);
    let changed = false;
    for (const id of [...this.guards.keys()]) {
      if (id.startsWith(`${device.external_id}:`)) this.guards.delete(id);
    }
    for (const id of Object.keys(this.memory.indexes)) {
      if (id.startsWith(`${device.external_id}:`)) {
        delete this.memory.indexes[id];
        changed = true;
      }
    }
    if (changed) await this.save();
  }

  /** The Discovery tab asks for a scan: the devices known now (never a read). */
  async scan() {
    this.published = undefined;
    await this.publishDevices();
  }

  /**
   * The "Test the connection" button: never sooner than the interval nor
   * during a pause; once per click (30 s apart) on refused credentials.
   */
  async testConnection() {
    if (this.config.problem) return PROBLEMS[this.config.problem];
    if (!(await this.ensureLoaded())) return T.storeUnreadable;
    const mono = this.monotonic();
    const left = this.pauseLeft(mono);
    if (left > 0) return PAUSE_MESSAGES[this.pause.kind](age(left));
    if (this.running) return T.busy;
    if (this.isRefused(credentialsOf(this.config))) {
      if (mono - this.lastTestAt < TIMINGS.testCooldown) return join(T.cooldown, T.refused);
      this.lastTestAt = mono;
      await this.tick({ force: true });
      return this.lastMessage ?? T.refused;
    }
    const due = this.dueAt(mono);
    if (due > mono) {
      const next = T.nextRead(age(due - mono));
      const last = this.lastMessage;
      return last ? join(last, next) : next;
    }
    await this.tick();
    return this.lastMessage ?? T.connecting;
  }
}
