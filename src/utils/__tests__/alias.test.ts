// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import { normalizeAlias, resolveAliasDisplayName } from '../alias';

describe('alias', () => {
  it('trims and keeps a real alias', () => {
    expect(normalizeAlias('  Work  ')).toBe('Work');
    expect(resolveAliasDisplayName('Work', 'ONYX')).toBe('Work');
  });

  it('empty alias clears back to the folder name', () => {
    expect(normalizeAlias('')).toBeUndefined();
    expect(normalizeAlias('   ')).toBeUndefined();
    expect(normalizeAlias(undefined)).toBeUndefined();
    expect(resolveAliasDisplayName('', 'ONYX')).toBe('ONYX');
    expect(resolveAliasDisplayName(undefined, 'ONYX')).toBe('ONYX');
  });
});
