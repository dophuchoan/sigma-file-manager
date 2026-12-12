// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import { toRaw } from 'vue';
import type { DirEntry } from '@/types/dir-entry';
import { areDirEntriesEquivalent } from '../dir-entries-signature';
import {
  SHARED_ANCESTOR_CACHE_LIMIT,
  setSharedAncestorEntries,
  sharedAncestorEntriesCache,
} from '../shared-ancestor-entries-cache';

function entry(path: string, overrides: Partial<DirEntry> = {}): DirEntry {
  return {
    name: path.split('/').pop() ?? path,
    path,
    is_dir: true,
    is_file: false,
    is_hidden: false,
    is_symlink: false,
    size: 0,
    created_time: 0,
    modified_time: 100,
    accessed_time: 0,
    item_count: 3,
    ext: null,
    mime: null,
    ...overrides,
  };
}

describe('areDirEntriesEquivalent', () => {
  it('treats a re-read with identical contents as equivalent (identity kept)', () => {
    const painted = [entry('D:/work/a'), entry('D:/work/b')];
    const reread = [entry('D:/work/a'), entry('D:/work/b')];

    expect(areDirEntriesEquivalent(painted, reread)).toBe(true);
  });

  it('detects changed, added and resized entries', () => {
    const painted = [entry('D:/work/a')];

    expect(areDirEntriesEquivalent(painted, [entry('D:/work/a', { modified_time: 200 })])).toBe(false);
    expect(areDirEntriesEquivalent(painted, [entry('D:/work/a'), entry('D:/work/b')])).toBe(false);
    expect(areDirEntriesEquivalent(undefined, painted)).toBe(false);
  });
});

describe('sharedAncestorEntriesCache', () => {
  it('is shared and LRU-capped', () => {
    sharedAncestorEntriesCache.clear();

    for (let index = 0; index < SHARED_ANCESTOR_CACHE_LIMIT + 5; index++) {
      setSharedAncestorEntries(`D:/cache/${index}`, [entry(`D:/cache/${index}/child`)]);
    }

    expect(sharedAncestorEntriesCache.size).toBe(SHARED_ANCESTOR_CACHE_LIMIT);
    expect(sharedAncestorEntriesCache.has('D:/cache/0')).toBe(false);
    expect(sharedAncestorEntriesCache.has(`D:/cache/${SHARED_ANCESTOR_CACHE_LIMIT + 4}`)).toBe(true);
  });

  it('keeps identity when setting the same array again', () => {
    sharedAncestorEntriesCache.clear();
    const entries = [entry('D:/work/a')];
    setSharedAncestorEntries('D:/work', entries);
    setSharedAncestorEntries('D:/work', entries);

    expect(toRaw(sharedAncestorEntriesCache.get('D:/work'))).toBe(entries);
    expect(sharedAncestorEntriesCache.size).toBe(1);
  });
});
