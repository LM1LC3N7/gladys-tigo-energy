# Third-party notices

This integration is licensed under the Apache License 2.0 (see `LICENSE`).

It contains **no code ported from another project**. The official Tigo Energy
Intelligence REST API v3 documentation sits in the Developer section of the EI
portal, open to Premium subscribers only, and could not be read for this
version. The paths, the login in HTTP Basic, the Bearer token and the field
names of the answers were therefore cross-checked with two open-source clients,
read only, no code copied:

- **PyTigo** 0.4.6 (commit 8908d40, 2026-12-02), by Blind Badger Studios, MIT
  License, <https://github.com/BlindBadgerStudios/PyTigo>: the cloud client of
  `api2.tigoenergy.com/api/v3` (`users/login`, `systems`, `data/summary`), said
  verified by its author against a live account.

  > MIT License — Copyright (c) 2026 Blind Badger Studios. Permission is hereby
  > granted, free of charge, to any person obtaining a copy of this software and
  > associated documentation files (the "Software"), to deal in the Software
  > without restriction, including without limitation the rights to use, copy,
  > modify, merge, publish, distribute, sublicense, and/or sell copies of the
  > Software, and to permit persons to whom the Software is furnished to do so,
  > subject to the following conditions: The above copyright notice and this
  > permission notice shall be included in all copies or substantial portions of
  > the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.

- **tigosolar-online** (commit f708617, 2026-10-09, archived), by Bobsilvio,
  Apache License 2.0, <https://github.com/Bobsilvio/tigosolar-online>: its v3
  client (`api/v3.py`). Its v4 client targets the API of the Tigo mobile app
  (`mapi.tigoenergy.com`): not used.

The `src/guard.js` file comes from gladys-p1-monitor, gladys-sungrow and
gladys-solar-manager (same author, Apache-2.0).

Runtime dependency: `@gladysassistant/integration-sdk` (Apache-2.0), with its
own notices in its package.

Tigo, Tigo Energy and Energy Intelligence are trademarks of Tigo Energy, Inc.
They are used only to say where the data comes from (API Terms, section 2.2).
This integration is unofficial and is not affiliated with, endorsed or
sponsored by Tigo Energy, Inc. Data: Tigo Energy.
