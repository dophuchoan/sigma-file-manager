// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import { getEntryAge } from '../entry-age';

const NOW = Date.UTC(2026, 11, 12, 12, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('getEntryAge', () => {
  it('buckets minutes red, hours yellow, days green, older muted', () => {
    expect(getEntryAge(NOW - 12 * MIN, NOW)).toMatchObject({ bucket: 'minutes', label: '12 min' });
    expect(getEntryAge(NOW - 30_000, NOW)).toMatchObject({ bucket: 'minutes', label: '1 min' });
    expect(getEntryAge(NOW - 10 * HOUR, NOW)).toMatchObject({ bucket: 'hours', label: '10 h' });
    expect(getEntryAge(NOW - 6 * DAY, NOW)).toMatchObject({ bucket: 'days', label: '6 d' });
    expect(getEntryAge(NOW - 15 * DAY, NOW)).toMatchObject({ bucket: 'weeks', label: '2 w' });
    expect(getEntryAge(NOW - 90 * DAY, NOW)).toMatchObject({ bucket: 'months', label: '3 mo' });
    expect(getEntryAge(NOW - 800 * DAY, NOW)).toMatchObject({ bucket: 'years', label: '2 y' });
  });

  it('returns null for missing or future timestamps', () => {
    expect(getEntryAge(0, NOW)).toBeNull();
    expect(getEntryAge(NOW + MIN, NOW)).toBeNull();
  });
});
