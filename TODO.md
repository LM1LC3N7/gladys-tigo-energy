# TODO — Tigo Energy Intelligence

Handoff document: what is done, what was decided, what comes next. Keep it up
to date at the end of every milestone.

## Status

- [x] **Milestone 1 — core** (2026-12-10): the systems of one Tigo EI account
      read through the official REST API v3 with the user's own credentials,
      read only. Login in HTTP Basic -> Bearer token (memory only), list of
      systems every 15 min, one summary per system every 5 min (2 s apart,
      never under 30 s per system); power, guarded lifetime production index,
      production of the day, recent alerts and status text when the cloud gives
      them; pauses (429, 5xx, daily budget) and refused credentials kept in
      `/data`; Test and Accept buttons; docs en/fr; cover with the authorized
      logo. Tested against a fake cloud only (Node 22 and 24).
- [x] **Review r1** (2026-12-10): new credentials saved during the save after a
      login 401 never refused (generation checked, the credentials sent
      captured); a 401 on one system's summary spaces it alone (one login per
      cycle at most, the account only when no call accepts the token); notice
      of API Terms 4.1 in the docs, README and manifest; official PDF cited,
      `status`/`recent_alerts_count` marked undocumented and declared only once
      seen; interval stretched to 30 s per system (budget); logo on the cover;
      "Tigo – " device prefix (attribution).
- [ ] **Milestone 2 — real account**: run against an EI Premium account (a
      one-month trial is enough), check the shapes below, turn the answers
      (anonymized) into fixtures, fix what differs.
- [ ] **Later**: per-module power (`data/aggregate`, CSV, param `Pin`), only if
      a user asks (a request per parameter, 1-minute rows: heavier on the quota).

## To check on a real account

- The units of `data/summary`: Wh for the energies and W for the power (the
  official PDF says so; a fixture of PyTigo has a daily 105 kWh on a 12 kW
  system, so it may be synthetic).
- Whether the list of systems carries `status` and `recent_alerts_count` (not
  in the official PDF): the features are declared only once seen.
- `updated_on` always carries its offset (a date without one is unreadable here:
  nothing published, status "without a readable date").
- What an EI Basic account gets: assumed a login 403 ("no Premium", taken as
  `denied`: never refused credentials, retried at the latest every hour), not
  a fact; a 401 at the login would show "password refused" and the lifetime of a token
  (`expires`; renewed a day before, or past half its life when shorter).
- Whether `last_power_dc` drops to 0 at night or keeps the last value (the value
  is published only while `updated_on` is less than 2 hours old).
- The real rate limits of v3: the PDF lists `X-Rate-Limit-Limit`,
  `-Remaining` and `-Reset` (not read yet; the v4 host sends
  `x-ratelimit-limit: 10`): the requests are 2 s apart in a cycle.

## Decisions

- **Version 0.1.0** set by hand (package.json, lock, manifest, `docker_image`);
  never written in `src/` (read from package.json) nor in the tests.
- **API v3 on `api2.tigoenergy.com`**, the documented public API: the official
  PDF "Tigo REST API V3" (© 2019 Tigo Energy, 31 pages), attached to the support
  article "How To use the Tigo Energy API"
  (`https://support.tigoenergy.com/hc/en-us/article_attachments/360041622173`,
  public, read 2026-12-10; the article itself is behind Cloudflare). The v4 documentation announced in July 2026 sits
  in the same Premium-only Developer section: **not readable**, so not used. The
  v4 that community clients use (`mapi.tigoenergy.com`, login `type=8`) is the
  API of the mobile app: using it would imitate the app (forbidden without Louis).
  Checked live on 2026-12-10: `api2…/api/v3/systems` and `/api/v4/systems`
  answer 401 without a token (the API is open and not withdrawn).
- **Sources**: the official PDF above for the paths, login, token and fields
  (`users/login` Basic -> `user.auth`/`user.expires`; `systems` with `page`,
  `limit`; `data/summary` energies in Wh, power in W, `updated_on` with its
  offset); `status` and `recent_alerts_count` are not in it (read by PyTigo
  0.4.6, MIT, and tigosolar-online, Apache-2.0, read only,
  THIRD_PARTY_NOTICES.md): declared only once the list carries them.
- **API Terms** (effective 2024-06-17, read 2026-12-10): third-party
  applications for Subscribers allowed (2.2), each user with his own token
  (3.2), 100 requests/min per account (4.4 (vi)), attribution of the data
  displayed (3.7: "Data: Tigo Energy" in the status, the "Tigo – " device
  prefix on the dashboards, the docs), marks only to identify the origin of the
  data (2.2 (b)), the users told that their data leaves the service and that
  Tigo is not responsible for its privacy, security or integrity (4.1: docs
  en/fr, README, manifest `intro`). 3.3 (no application that "replicates" Tigo
  services): low risk, Home Assistant has the same integrations. 4.3/4.4: see
  "Open questions for Louis".
- **Logo: permitted**, the authorized logo that section 3.1 of the API Terms
  shows on the public terms page
  (`https://www.tigoenergy.com/api-terms-and-conditions`, image
  `…/6765cd9cb40aec37b2d1074c_Tigo%20logo%20-%20no%20background.avif` on the
  site's own Webflow host), AVIF converted to PNG, otherwise unchanged
  (`assets/logo.png`), put top right of the cover by `logo-cover.sh`. Holder
  read on that page: Tigo Energy, Inc. Trademark notice in README, docs/en.md,
  docs/fr.md and THIRD_PARTY_NOTICES.md.
- **The brand only to attribute the data** (2.2 (b), 3.7): devices "Tigo –
  <system>" (the attribution on the dashboards); store name "Solar optimizer
  monitoring", features and actions without the brand (test in
  `test/manifest.test.js`). The lesson of wave 1 (no brand) targets terms that
  exclude the marks, not these ones. Repository name kept.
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
  false); the alerts as a plain integer. Both come from the list of systems,
  undocumented: declared only once the list carries them.
- **Per-system isolation of a 401**: a 401 on a summary while a token of the
  cycle works elsewhere is that system's (`system_denied`, spaced up to 1 h);
  one new login per cycle at most; when no call of the cycle accepts the token
  it is the account's (`token_denied`).
- **Daily budget** 4,000 requests (about 400 a day at the default pace with one
  system). The interval in use is never under 30 s per system (about 2,900
  summaries + 96 lists a day at most: 3 systems at 60 s read every 90 s, 10
  systems every 5 min), so the budget is never spent by a setting; reached
  (a fault), every path waits for the next UTC day.
- **`countries`: none** (worldwide service), `gladys_version >=5.1.0` (the
  `energy-production-sensor` and `text` categories exist since 4.66 / 4.24).
- **No `keywords`** in the manifest (rule of the store).
- **Template dead code removed** (camera, light, plug, motion, switch, weather
  station, scenes, widgets, weather and their tests).
- **`ws`** of the template lock (8.21.1, GHSA-37g9-w4hg-h9qr): `npm audit fix` in
  the lock only.

## Open questions for Louis

- **API Terms 4.3/4.4 vs Apache-2.0** (to settle before any publication): any
  application published for other subscribers must carry "Mandatory Service
  Terms", two of which contradict an Apache-2.0 release: (iv) the subscriber
  may not modify the application nor make derivative works without Tigo's
  written consent; (v) all rights in the application belong exclusively to
  Tigo. Do we publish an Apache-2.0 module anyway — you hold no Tigo account
  and make no API call, each subscriber uses it for his own use with his own
  credentials — or do we first write to Tigo for an agreement on a read-only
  open-source integration? Precedents (not permissions): PyTigo (MIT),
  tigosolar-online (Apache-2.0), other Home Assistant integrations. Nothing
  changed for it.
