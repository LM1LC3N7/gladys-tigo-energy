# gladys-tigo-energy

[Gladys Assistant](https://gladysassistant.com) external integration for the
solar systems of a **Tigo Energy Intelligence** account, **read only**, through
the official REST API v3 and your own credentials: DC power, lifetime
production (a guarded energy index), production of the day, recent alerts and
status.

> **The Tigo API needs an EI Premium subscription** (about 20 US$ a year per site
> up to 35 modules, one-month trial). Unofficial, not affiliated with Tigo Energy,
> Inc. Never tested with a real account nor a real system yet: tested against a
> fake server built from the public description of the API only.

Tigo, Tigo Energy and Energy Intelligence are trademarks of Tigo Energy, Inc.,
used here only to say where the data comes from. Data: Tigo Energy. Using the
API, you accept the [Tigo API Terms](https://www.tigoenergy.com/api-terms-and-conditions).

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
