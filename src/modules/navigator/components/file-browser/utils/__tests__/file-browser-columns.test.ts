// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import {
  getColumnAncestorPaths,
  isActiveColumnEntry,
  sortColumnEntries,
} from '../file-browser-columns';

function createEntry(partial: Partial<DirEntry>): DirEntry {
  return {
    name: 'entry',
    ext: null,
    path: '/entry',
    size: 0,
    item_count: null,
    modified_time: 0,
    accessed_time: 0,
    created_time: 0,
    mime: null,
    is_file: false,
    is_dir: false,
    is_symlink: false,
    is_hidden: false,
    ...partial,
  };
}

describe('getColumnAncestorPaths', () => {
  it('derives the chain for a deep Windows path', () => {
    expect(getColumnAncestorPaths('D:/work/project/src')).toEqual([
      'D:/',
      'D:/work',
      'D:/work/project',
      'D:/work/project/src',
    ]);
  });

  it('handles a Windows drive root and trailing slashes', () => {
    expect(getColumnAncestorPaths('C:/')).toEqual(['C:/']);
    expect(getColumnAncestorPaths('C:\\Users\\laura\\')).toEqual([
      'C:/',
      'C:/Users',
      'C:/Users/laura',
    ]);
  });

  it('derives the chain for Unix paths', () => {
    expect(getColumnAncestorPaths('/')).toEqual(['/']);
    expect(getColumnAncestorPaths('/home/user/docs')).toEqual([
      '/',
      '/home',
      '/home/user',
      '/home/user/docs',
    ]);
  });

  it('stops at the UNC share root', () => {
    expect(getColumnAncestorPaths('//server/share/dir')).toEqual([
      '//server/share',
      '//server/share/dir',
    ]);
  });

  it('returns null for virtual locations and empty paths', () => {
    expect(getColumnAncestorPaths('sfm://locations')).toBeNull();
    expect(getColumnAncestorPaths('//wsl.localhost')).toBeNull();
    expect(getColumnAncestorPaths('')).toBeNull();
  });
});

describe('sortColumnEntries', () => {
  it('puts folders first, then files, each by name', () => {
    const entries = [
      createEntry({
        name: 'b.txt',
        is_file: true,
      }),
      createEntry({
        name: 'zeta',
        is_dir: true,
      }),
      createEntry({
        name: 'a.txt',
        is_file: true,
      }),
      createEntry({
        name: 'Alpha',
        is_dir: true,
      }),
    ];

    expect(sortColumnEntries(entries, false).map(entry => entry.name)).toEqual([
      'Alpha',
      'zeta',
      'a.txt',
      'b.txt',
    ]);
  });

  it('drops hidden entries unless they are shown', () => {
    const entries = [
      createEntry({
        name: '.hidden',
        is_dir: true,
        is_hidden: true,
      }),
      createEntry({
        name: 'visible',
        is_dir: true,
      }),
    ];

    expect(sortColumnEntries(entries, false).map(entry => entry.name)).toEqual(['visible']);
    expect(sortColumnEntries(entries, true).map(entry => entry.name)).toEqual(['.hidden', 'visible']);
  });
});

describe('isActiveColumnEntry', () => {
  it('matches the folder leading to the next column', () => {
    expect(isActiveColumnEntry('D:/work', 'D:/work/')).toBe(true);
    expect(isActiveColumnEntry('D:/other', 'D:/work')).toBe(false);
  });
});
