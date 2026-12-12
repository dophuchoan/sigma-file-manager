// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('backup dialog capabilities', () => {
  it('allows every dialog command the backup flow uses', () => {
    const capability = JSON.parse(
      fs.readFileSync(path.resolve('src-tauri/capabilities/default.json'), 'utf8'),
    ) as { permissions: Array<string | { identifier: string }> };
    const identifiers = capability.permissions.map(
      permission => typeof permission === 'string' ? permission : permission.identifier,
    );

    // Export uses save, import uses open, and the import confirmation
    // (plugin-dialog confirm()) invokes the message command. Missing
    // any of these makes Tauri reject the call with an ACL error.
    expect(identifiers).toContain('dialog:allow-save');
    expect(identifiers).toContain('dialog:allow-open');
    expect(identifiers).toContain('dialog:allow-message');
  });
});
