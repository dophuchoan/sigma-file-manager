// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import { easeOutCubic, scrollAnimationDuration } from '../smooth-scroll';

describe('smooth scroll animation', () => {
  it('easeOutCubic starts fast and lands exactly', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });

  it('duration scales with distance within 180-320ms', () => {
    expect(scrollAnimationDuration(0)).toBe(0);
    expect(scrollAnimationDuration(50)).toBe(186);
    expect(scrollAnimationDuration(500)).toBe(240);
    expect(scrollAnimationDuration(5000)).toBe(320);
    expect(scrollAnimationDuration(-500)).toBe(240);
  });
});
