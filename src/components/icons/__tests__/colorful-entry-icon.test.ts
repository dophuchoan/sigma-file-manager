// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import { getEntryIconCategory } from '../colorful-entry-icon';

describe('colorful entry icon category', () => {
  it('maps directories to the filled folder icon', () => {
    expect(getEntryIconCategory(true, null)).toBe('folder');
    expect(getEntryIconCategory(true, 'zip')).toBe('folder');
  });

  it('maps file extensions to readable categories', () => {
    expect(getEntryIconCategory(false, 'png')).toBe('image');
    expect(getEntryIconCategory(false, '.MP4')).toBe('video');
    expect(getEntryIconCategory(false, 'flac')).toBe('audio');
    expect(getEntryIconCategory(false, '7z')).toBe('archive');
    expect(getEntryIconCategory(false, 'tsx')).toBe('code');
    expect(getEntryIconCategory(false, 'pdf')).toBe('document');
    expect(getEntryIconCategory(false, 'exe')).toBe('executable');
    expect(getEntryIconCategory(false, 'md')).toBe('text');
  });

  it('falls back to generic for unknown or missing extensions', () => {
    expect(getEntryIconCategory(false, 'ofx')).toBe('generic');
    expect(getEntryIconCategory(false, null)).toBe('generic');
    expect(getEntryIconCategory(false, '')).toBe('generic');
  });
});
