# Third-party notices

This integration is licensed under the Apache License 2.0 (see `LICENSE`).

It contains **no code ported from another project**. The paths, the login in
HTTP Basic, the Bearer token, the field names of the answers and their units
follow the official documentation, **"Tigo REST API V3"** ("Provided by Tigo.
© Copyright 2019 by Tigo Energy, Inc.", 31 pages), a public PDF attached to the
help-center article "How To use the Tigo Energy API"
(<https://support.tigoenergy.com/hc/en-us/article_attachments/360041622173>,
read on 2026-12-10); nothing of it is copied here. The `status` and
`recent_alerts_count` fields of the list of systems are not in that document:
they come from two open-source clients, which were also used to cross-check the
rest, read only, no code copied:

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

Tigo, Tigo Energy, Energy Intelligence and the Tigo logo are trademarks of Tigo
Energy, Inc. This integration is unofficial and is not affiliated with, endorsed
or sponsored by Tigo Energy, Inc. The marks are used only to say where the data
comes from (API Terms, section 2.2 (b)): the "Tigo – " prefix of the devices,
the status and the docs. The logo on the cover (`assets/logo.png`) is the
authorized logo shown under section 3.1 of the
[Tigo API Terms](https://www.tigoenergy.com/api-terms-and-conditions),
downloaded from that page (AVIF converted to PNG, otherwise unchanged).
Data: Tigo Energy.
