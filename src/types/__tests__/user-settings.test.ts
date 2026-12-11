// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPLIT_ORIENTATION,
  isSplitOrientation,
  resolveDualLayout,
  resolveSplitOrientation,
} from '@/types/user-settings';

describe('split orientation', () => {
  it('defaults to side by side for existing users', () => {
    expect(DEFAULT_SPLIT_ORIENTATION).toBe('vertical');
  });

  it('accepts the two known orientations', () => {
    expect(isSplitOrientation('vertical')).toBe(true);
    expect(isSplitOrientation('horizontal')).toBe(true);
    expect(resolveSplitOrientation('vertical')).toBe('vertical');
    expect(resolveSplitOrientation('horizontal')).toBe('horizontal');
  });

  it('falls back to vertical for missing or invalid values', () => {
    for (const value of [undefined, null, '', 'diagonal', 42, true, {}, []]) {
      expect(isSplitOrientation(value)).toBe(false);
      expect(resolveSplitOrientation(value)).toBe('vertical');
    }
  });
});

describe('dual layout preset', () => {
  it('is off by default and only true enables it', () => {
    expect(resolveDualLayout(true)).toBe(true);

    for (const value of [undefined, null, false, '', 'true', 1, {}, []]) {
      expect(resolveDualLayout(value)).toBe(false);
    }
  });
});
