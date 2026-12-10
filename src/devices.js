// -----------------------------------------------------------------------------
// A Tigo system -> one Gladys device and its states (pure).
//
// One device per system of the account (`system:<system_id>`, the id the
// cloud gives it, never its name), read only:
//   - `power`: the last DC power of the system (`last_power_dc`, W),
//     `energy-production-sensor` / `power`;
//   - `production_index`: the lifetime DC production (`lifetime_energy_dc`,
//     Wh -> kWh), `energy-production-sensor` / `index`, through the index
//     guard (src/guard.js): never 0, never a drop nor a jump without the user;
//   - `production_30min`: its `thirty-minutes-production` feature, declared
//     here (the core derives it for a consumption index only): its id and
//     `energy_parent_id` are UUID v5 of the external ids, never published;
//   - `daily_production`: the production of the day (`daily_energy_dc`), a
//     plain sensor (`unknown` / `decimal`, the unit in the name) counted by
//     nobody;
//   - `alerts`: the recent alerts of the system (`recent_alerts_count`), a
//     plain integer;
//   - `status`: the status the cloud gives the system ("Active"...), a text.
//   These two are NOT in the official documentation of the API v3 (community
//   clients read them): declared only once the list of systems carries them,
//   so a device never shows a feature that stays empty for ever.
// No energy is ever taken for a consumption: the production index is not an
// `energy-sensor`. Units are only those the core lists, fixed at creation.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as TY,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { LIMITS } from './constants.js';
import { DEVICE_PREFIX, FEATURE_NAMES, word } from './i18n.js';

/** Namespace of the feature ids of this integration (random, fixed forever). */
const ID_NAMESPACE = Buffer.from('a41c6e0f2b9d47c38e5f19d2c0b7a634', 'hex');

/** A deterministic UUID (version 5, RFC 9562) of a name. */
export function uuidOf(name) {
  const hash = createHash('sha1').update(ID_NAMESPACE).update(String(name), 'utf8').digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const KIND = 'system';

/**
 * The features of a system, by role. `index`: the one Gladys counts
 * (guarded); `derived`: computed by the core from its `parent`; `from`: the
 * list of systems (not the summary).
 */
export const FEATURES = {
  power: {
    category: C.ENERGY_PRODUCTION_SENSOR,
    type: TY.ENERGY_PRODUCTION_SENSOR.POWER,
    unit: U.WATT,
    min: 0,
    max: LIMITS.powerMax,
  },
  production_index: {
    category: C.ENERGY_PRODUCTION_SENSOR,
    type: TY.ENERGY_PRODUCTION_SENSOR.INDEX,
    unit: U.KILOWATT_HOUR,
    min: 0,
    max: LIMITS.energyMax,
    index: true,
  },
  production_30min: {
    category: C.ENERGY_PRODUCTION_SENSOR,
    type: TY.ENERGY_PRODUCTION_SENSOR.THIRTY_MINUTES_PRODUCTION,
    unit: U.KILOWATT_HOUR,
    min: 0,
    max: LIMITS.energyMax,
    derived: true,
    parent: 'production_index',
  },
  daily_production: {
    category: C.UNKNOWN,
    type: TY.SENSOR.DECIMAL,
    min: 0,
    max: LIMITS.energyMax,
  },
  alerts: {
    category: C.UNKNOWN,
    type: TY.SENSOR.INTEGER,
    min: 0,
    max: LIMITS.alertsMax,
    from: 'systems',
    field: 'alerts',
  },
  status: {
    category: C.TEXT,
    type: TY.TEXT.TEXT,
    min: 0,
    max: 0,
    from: 'systems',
    field: 'status',
    text: true,
  },
};

/** The summary values behind each role (the others come from the list of systems). */
const SUMMARY_FIELDS = { power: 'power', production_index: 'lifetime', daily_production: 'daily' };

export const deviceIds = (gladys, systemId) => gladys.externalIds(KIND, systemId);

const PARENTS = new Set(
  Object.values(FEATURES)
    .filter((spec) => spec.derived)
    .map((spec) => spec.parent),
);

/**
 * The name of a device: "Tigo – <name>" (30 characters at most), the id
 * without a name. The prefix attributes the data shown on the dashboards to
 * Tigo (API Terms 3.7), the use of the marks section 2.2 (b) allows.
 */
export function deviceName(system, language) {
  return `${word(DEVICE_PREFIX, language)}${system.name ?? system.id}`.slice(0, 30).trimEnd();
}

/**
 * The Gladys device of a system, its names in `language`. A feature of the
 * list of systems (`from`) only when the list carries its value.
 */
export function buildDevice(gladys, system, language) {
  const ids = deviceIds(gladys, system.id);
  const roles = Object.entries(FEATURES).filter(
    ([, spec]) => !spec.field || system[spec.field] !== undefined,
  );
  return {
    name: deviceName(system, language),
    external_id: ids.device,
    should_poll: false,
    params: [{ name: 'system_id', value: system.id }],
    features: roles.map(([role, spec]) => ({
      name: word(FEATURE_NAMES[role], language),
      external_id: ids.feature(role),
      ...(spec.derived || PARENTS.has(role) ? { id: uuidOf(ids.feature(role)) } : {}),
      ...(spec.derived ? { energy_parent_id: uuidOf(ids.feature(spec.parent)) } : {}),
      category: spec.category,
      type: spec.type,
      ...(spec.unit ? { unit: spec.unit } : {}),
      min: spec.min,
      max: spec.max,
      read_only: true,
      has_feedback: false,
      keep_history: !spec.text,
    })),
  };
}

const inBounds = (value, spec) =>
  typeof value === 'number' && Number.isFinite(value) && value >= spec.min && value <= spec.max;

/**
 * The states of the summary of a system, the index left out (it passes the
 * guard): `[[featureId, value]]`, only the values known and within the
 * bounds (an unknown value is never 0).
 */
export function summaryStates(gladys, systemId, values) {
  const ids = deviceIds(gladys, systemId);
  const states = [];
  for (const [role, field] of Object.entries(SUMMARY_FIELDS)) {
    if (FEATURES[role].index) continue;
    const value = values?.[field];
    if (inBounds(value, FEATURES[role])) states.push([ids.feature(role), { state: value }]);
  }
  return states;
}

/** The states from the list of systems (alerts, status), the known ones only. */
export function systemStates(gladys, system) {
  const ids = deviceIds(gladys, system.id);
  const states = [];
  if (inBounds(system.alerts, FEATURES.alerts) && Number.isInteger(system.alerts)) {
    states.push([ids.feature('alerts'), { state: system.alerts }]);
  }
  if (typeof system.status === 'string' && system.status) {
    states.push([ids.feature('status'), { text: system.status }]);
  }
  return states;
}
