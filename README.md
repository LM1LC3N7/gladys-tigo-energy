# gladys-tigo-energy

[Gladys Assistant](https://gladysassistant.com) external integration for the
solar systems of a **Tigo Energy Intelligence** account, **read only**, through
the official REST API v3 and your own credentials: DC power, lifetime
production (a guarded energy index), production of the day, and the recent
alerts and status when the cloud gives them (not in the official documentation).

> **The Tigo API needs an EI Premium subscription** (about 20 US$ a year per site
> up to 35 modules, one-month trial). Unofficial, not affiliated with Tigo Energy,
> Inc. Never tested with a real account nor a real system yet: tested against a
> fake server built from the official "Tigo REST API V3" documentation only.

> **Your data leaves the Tigo service.** This integration transmits the data of
> your systems outside the Tigo service, to your Gladys; Tigo Energy, Inc. is not
> responsible for the privacy, security or integrity of that data (Tigo API
> Terms, section 4.1).

Tigo, Tigo Energy, Energy Intelligence and the Tigo logo are trademarks of Tigo
Energy, Inc. This integration is unofficial and is not affiliated with, endorsed
or sponsored by Tigo Energy, Inc.; the marks are used only to say where the data
comes from (the cover shows the logo the API Terms authorize, section 3.1).
Data: Tigo Energy. Using the API, you accept the
[Tigo API Terms](https://www.tigoenergy.com/api-terms-and-conditions).

- User documentation: [English](docs/en.md), [français](docs/fr.md).
- Changes: [CHANGELOG.md](CHANGELOG.md). Work in progress and decisions:
  [TODO.md](TODO.md). Rules for contributors: [CLAUDE.md](CLAUDE.md).

## Development

```bash
npm install
npm test               # node --test (fake Gladys, fake cloud, virtual and real clocks)
npm run lint
npm run format:check
node scripts/mutants.mjs   # mutation check of the guards (scripts/mutants.json)
```

The tests never touch the network: the Tigo cloud is faked (synthetic answers,
never a captured one), and the test credentials and tokens are built at run
time.

## Release

Actions → **Release** (patch, minor or major): the workflow bumps the version in
`package.json`, the lock and the manifest, moves `[Unreleased]` in the
changelog, tags, builds the multi-arch image and publishes the GitHub Release.

## License

Apache-2.0, see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
