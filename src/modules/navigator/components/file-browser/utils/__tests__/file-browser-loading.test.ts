// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import { shouldShowLoadingSkeleton } from '../file-browser-loading';

describe('shouldShowLoadingSkeleton', () => {
  it('keeps columns mounted while opening a folder (no skeleton flash)', () => {
    expect(shouldShowLoadingSkeleton(true, 'columns', 'D:/work')).toBe(false);
  });

  it('shows skeleton on the very first columns load', () => {
    expect(shouldShowLoadingSkeleton(true, 'columns', '')).toBe(true);
  });

  it('keeps skeleton behavior for list and grid', () => {
    expect(shouldShowLoadingSkeleton(true, 'list', 'D:/work')).toBe(true);
    expect(shouldShowLoadingSkeleton(true, 'grid', 'D:/work')).toBe(true);
    expect(shouldShowLoadingSkeleton(false, 'columns', 'D:/work')).toBe(false);
  });
});
