# Solar optimizer monitoring (Tigo Energy Intelligence data)

> **Read first: the API needs a paid subscription.** Tigo Energy opens its API
> only to accounts with an **EI Premium** subscription (about 20 US$ a year per
> site up to 35 modules, with a one-month trial, see the
> [EI pricing](https://www.tigoenergy.com/ei/pricing)). With the free EI Basic
> plan, nothing can be read: the status says so (HTTP 403).

Unofficial integration, not affiliated with, endorsed by nor supported by Tigo
Energy, Inc. Tigo, Tigo Energy and Energy Intelligence are trademarks of Tigo
Energy, Inc.; they are only used here to say where the data comes from.

It reads the solar systems of your Tigo Energy Intelligence (EI) account through
the official **REST API v3** (`api2.tigoenergy.com`), **read only**: it never
changes anything on your system. It was written from the public description of
the API and checked against a fake server built from it: **never tested with a
real device** nor a real account yet. Feedback is welcome.

## What you get

One device per system of the account (10 at most), named "Solar – <name of the
system>":

| Feature                   | Source (API)          | Notes                                                                            |
| ------------------------- | --------------------- | -------------------------------------------------------------------------------- |
| Solar power (W)           | `last_power_dc`       | DC power of the last update                                                      |
| Solar production (index)  | `lifetime_energy_dc`  | lifetime total in kWh, for the energy dashboard; checked before Gladys counts it |
| Solar production (30 min) | computed by Gladys    | from the index                                                                   |
| Production today (kWh)    | `daily_energy_dc`     | a plain value, counted by nobody                                                 |
| Recent alerts             | `recent_alerts_count` | read with the list of systems, every 15 minutes                                  |
| System status             | `status`              | the text the cloud gives ("Active"...)                                           |

- A value is published only when its update time (`updated_on`) is new and less
  than 2 hours old by the clock of the Tigo server. At night, or when the
  gateway is offline, nothing new comes: the last values stay and the status
  says how old the data is. An unknown value is never published as 0.
- The **production index** never goes down nor jumps on its own: a drop, or a rise
  faster than the "Maximum power of a system", is held back (the last good value
  is sent again) and shown in the status, until you click **Accept the held
  indexes**. A value of 0 is never published.

## Configuration

1. **User name (e-mail)** and **Password** of your Tigo EI account. The password
   is kept by Gladys in its database, never shown again, and sent only to Tigo
   Energy at the login. The session token it gives is kept in memory only,
   never in a file. Neither ever goes into the logs.
2. **Refresh interval**: 5 minutes by default (1 minute at least). Each read
   asks one summary per system, 1 second apart; the list of systems is read every
   15 minutes. The Tigo cloud updates its data every few minutes.
3. **Maximum power of a system** (kW): the margin of the index check.
4. Save, then add the devices from the **Discovery** tab.

## Limits and safety

- Tigo's API Terms cap the calls at 100 a minute per account: this integration
  sends a few per read, at most 4,000 a day. A "slow down" answer (HTTP 429)
  pauses everything for the time asked (15 minutes without one, 6 hours at
  most), a server error (5xx) for 5 to 60 minutes; both pauses survive a
  restart.
- A refused user name or password (HTTP 401 at the login) stops every request
  until you enter other ones, or click **Test the connection** to try them again
  once. A refused session (401 right after a login) or a refused access (403)
  is never taken as a wrong password: tried again later, at most every hour.
- A system that cannot be read waits on its own; the others go on.

## Data and terms

- Data: Tigo Energy. The status of the integration says so.
- You use the API with your own account: by using it you accept the
  [Tigo API Terms](https://www.tigoenergy.com/api-terms-and-conditions). Your
  data goes only between your Gladys and Tigo Energy.
- The newer "v4" API that some community clients use is the one of the Tigo
  mobile app: it is not used here.
