# TODO — Tigo Energy Intelligence

Handoff document: what is done, what was decided, what comes next. Keep it up
to date at the end of every milestone.

## Status

- [x] **Milestone 1 — core** (2026-12-10): the systems of one Tigo EI account
      read through the official REST API v3 with the user's own credentials,
      read only. Login in HTTP Basic -> Bearer token (memory only), list of
      systems every 15 min, one summary per system every 5 min (1 s apart);
      power, guarded lifetime production index, production of the day, recent
      alerts, status text; pauses (429, 5xx, daily budget) and refused
      credentials kept in `/data`; Test and Accept buttons; docs en/fr; cover
      without logo. Tested against a fake cloud only (Node 22 and 24).
- [ ] **Milestone 2 — real account**: run against an EI Premium account (a
      one-month trial is enough), check the shapes below, turn the answers
      (anonymized) into fixtures, fix what differs.
- [ ] **Later**: per-module power (`data/aggregate`, CSV, param `Pin`), only if
      a user asks (a request per parameter, 1-minute rows: heavier on the quota).

## To check on a real account

- The units of `data/summary`: Wh for the energies and W for the power (as
  PyTigo and tigosolar-online read them; a fixture of PyTigo has a daily 105 kWh
  on a 12 kW system, so it may be synthetic).
- `updated_on` always carries its offset (a date without one is unreadable here:
  nothing published, status "without a readable date").
- Whether a login 403 really means "no Premium" (taken as `denied`: never refused
  credentials, retried at most every hour) and the lifetime of a token
  (`expires`; renewed a day before, or past half its life when shorter).
- Whether `last_power_dc` drops to 0 at night or keeps the last value (the value
  is published only while `updated_on` is less than 2 hours old).
- The real rate limits of v3 (no header seen without a token; the v4 host sends
  `x-ratelimit-limit: 10`): the requests are 1 s apart in a cycle.

## Decisions

- **Version 0.1.0** set by hand (package.json, lock, manifest, `docker_image`);
  never written in `src/` (read from package.json) nor in the tests.
- **API v3 on `api2.tigoenergy.com`**, the documented public API (support
  article "How To use the Tigo Energy API", 403 from the VM; Developer section of
  the EI portal, Premium only). The v4 documentation announced in July 2026 sits
  in the same Premium-only Developer section: **not readable**, so not used. The
  v4 that community clients use (`mapi.tigoenergy.com`, login `type=8`) is the
  API of the mobile app: using it would imitate the app (forbidden without Louis).
  Checked live on 2026-12-10: `api2…/api/v3/systems` and `/api/v4/systems`
  answer 401 without a token (the API is open and not withdrawn).
- **No official documentation read**: the paths and shapes come from PyTigo
  0.4.6 (MIT, 2026-12-02, verified live by its author) and tigosolar-online
  (Apache-2.0, archived), read only (THIRD_PARTY_NOTICES.md). Said in the docs
  ("written from the public description of the API, fake server").
- **API Terms** (effective 2024-06-17, read 2026-12-10): third-party
  applications for Subscribers allowed (2.2), each user with his own token
  (3.2), 100 requests/min per account (4.4 (vi)), attribution of the data
  displayed (3.7: "Data: Tigo Energy" in the status and the docs), marks only to
  identify the origin of the data (2.2 (b)). Open points for Louis, not blocking
  for a read-only module used by each subscriber with his own account: 3.3 (no
  application that "replicates" Tigo services — Home Assistant has the same
  integrations), 4.3/4.4 (Mandatory Service Terms in the terms of an
  application: the docs send the user to the Tigo API Terms).
- **Logo: none.** The API Terms allow the Company Marks "only to identify that
  the Service Data originates from the Services", following guidelines and an
  authorized logo (section 3.1) that are not public: a cover is not that use.
  Cover without logo; trademark notice in README, docs/en.md, docs/fr.md and
  THIRD_PARTY_NOTICES.md.
- **No brand in a displayed name** (same clause): store name "Solar optimizer
  monitoring", devices "Solar – <system>" / "Solaire – <système>", features and
  actions without the brand (test in `test/manifest.test.js`). The brand stays
  in the description, the docs and the attribution. Repository name kept.
- **Credentials**: user name + password (the only login of the API), the password
  a `secret`; the token in memory only (never in `/data`: a restart logs in once,
  paced by the saved attempt time). Login 401 = refused credentials (two 8-bit
  prints of a salted HMAC in `/data`, full comparison in memory; new ones always
  tried); data-path 401 = one new login and one retry; 401 right after a login,
  or any 403 = never refused credentials (`token_denied` / `denied`, interval
  doubled up to 1 hour).
- **Token expiry** compared with the server's `Date` only (an undated login, or
  an expiry already past by it, keeps the token until a 401).
- **Per-system isolation**: a 403, 404 or unreadable summary spaces that system
  alone (doubled up to 1 hour); a 429, 5xx, network error, timeout or the budget
  stops the cycle (the account). What was read before the failure is saved, then
  published.
- **Freshness**: a summary is published only when `updated_on` (with its offset)
  is newer than the one saved in `/data` and less than 2 hours old by the server
  `Date`; saved before publication. Status stays "connected" at night with the
  age of the data.
- **Index**: `lifetime_energy_dc` (Wh -> kWh) is an `energy-production-sensor` /
  `index` through the guard of gladys-p1-monitor (margin = "Maximum power of a
  system", 36 kW by default); its `thirty-minutes-production` declared with UUID
  v5 ids. The production of the day is a plain sensor (never an index).
- **Status of the system** published as a `text` feature (`keep_history`
  false); the alerts as a plain integer. Both come from the list of systems.
- **Daily budget** 4,000 requests (about 400 a day at the default pace with one
  system); reached, every path waits for the next UTC day.
- **`countries`: none** (worldwide service), `gladys_version >=5.1.0` (the
  `energy-production-sensor` and `text` categories exist since 4.66 / 4.24).
- **No `keywords`** in the manifest (rule of the store).
- **Template dead code removed** (camera, light, plug, motion, switch, weather
  station, scenes, widgets, weather and their tests).
- **`ws`** of the template lock (8.21.1, GHSA-37g9-w4hg-h9qr): `npm audit fix` in
  the lock only.
