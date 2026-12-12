// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { reactive } from 'vue';
import type { DirEntry } from '@/types/dir-entry';

// OneCommander model: column contents are kept alive across tabs, not
// rebuilt per FileBrowser instance. This cache is shared by every pane
// and tab, so switching back to a tab (or opening a sibling tab under
// the same ancestors) paints ancestor columns instantly instead of
// re-reading every ancestor directory. LRU-capped to bound memory.
export const SHARED_ANCESTOR_CACHE_LIMIT = 96;

export const sharedAncestorEntriesCache = reactive(new Map<string, DirEntry[]>());

export function setSharedAncestorEntries(path: string, entries: DirEntry[]): void {
  if (sharedAncestorEntriesCache.get(path) === entries) {
    return;
  }

  // delete+set moves the path to the most-recently-used end.
  sharedAncestorEntriesCache.delete(path);
  sharedAncestorEntriesCache.set(path, entries);

  while (sharedAncestorEntriesCache.size > SHARED_ANCESTOR_CACHE_LIMIT) {
    const oldest = sharedAncestorEntriesCache.keys().next().value;

    if (oldest === undefined) {
      break;
    }

    sharedAncestorEntriesCache.delete(oldest);
  }
}

// After a file operation inside (or on) a directory that may be shown
// as an ancestor column, drop its cached entries (and its parent's, for
// rename/delete of the directory itself) so the column reloads instead
// of showing stale rows.
export function invalidateSharedAncestorEntries(paths: string[]): void {
  for (const path of paths) {
    sharedAncestorEntriesCache.delete(path);

    const trimmed = path.replace(/[/\\]+$/, '');
    const separatorIndex = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));

    if (separatorIndex > 0) {
      sharedAncestorEntriesCache.delete(trimmed.slice(0, separatorIndex));
    }
  }
}

export function hasSharedAncestorEntries(path: string): boolean {
  return sharedAncestorEntriesCache.has(path);
}
