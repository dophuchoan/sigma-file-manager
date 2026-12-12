// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DUAL_LAYOUT_SETTINGS,
  resolveDualLayoutSettings,
} from '../dual-layout-settings';

describe('resolveDualLayoutSettings', () => {
  it('defaults keep the current look when the key is missing', () => {
    expect(resolveDualLayoutSettings(undefined)).toEqual(DEFAULT_DUAL_LAYOUT_SETTINGS);
    expect(resolveDualLayoutSettings(null)).toEqual(DEFAULT_DUAL_LAYOUT_SETTINGS);
    expect(resolveDualLayoutSettings({})).toEqual(DEFAULT_DUAL_LAYOUT_SETTINGS);
  });

  it('clamps numeric settings to their ranges', () => {
    const resolved = resolveDualLayoutSettings({
      iconSize: 99,
      rowHeight: 1,
      destinationWidth: 2000,
      maxAncestorColumns: 0,
      animationDurationMs: Number.NaN,
    });

    expect(resolved.iconSize).toBe(28);
    expect(resolved.rowHeight).toBe(22);
    expect(resolved.destinationWidth).toBe(720);
    expect(resolved.maxAncestorColumns).toBe(2);
    expect(resolved.animationDurationMs).toBe(DEFAULT_DUAL_LAYOUT_SETTINGS.animationDurationMs);
  });

  it('keeps valid values and booleans', () => {
    const resolved = resolveDualLayoutSettings({
      iconSize: 22,
      destinationWidth: 640,
      animationEnabled: false,
      recursiveAgeEnabled: false,
    });

    expect(resolved.iconSize).toBe(22);
    expect(resolved.destinationWidth).toBe(640);
    expect(resolved.animationEnabled).toBe(false);
    expect(resolved.recursiveAgeEnabled).toBe(false);
    expect(resolved.ageBadgesEnabled).toBe(true);
  });
});
