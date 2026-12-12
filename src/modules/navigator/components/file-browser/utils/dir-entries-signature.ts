// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import type { DirEntry } from '@/types/dir-entry';

// Cheap identity check for directory contents: when a background
// refresh (tab re-activation, watcher) returns the same entries, the
// caller keeps the existing array identity so Vue does not re-render
// every row of an already-painted tab.
export function getDirEntriesSignature(entries: DirEntry[]): string {
  let signature = `${entries.length}`;

  for (const entry of entries) {
    signature += `|${entry.path}:${entry.is_dir ? 'd' : 'f'}:${entry.size}:${entry.modified_time}:${entry.item_count ?? ''}`;
  }

  return signature;
}

export function areDirEntriesEquivalent(
  current: DirEntry[] | undefined,
  next: DirEntry[],
): boolean {
  if (!current) {
    return false;
  }

  if (current === next) {
    return true;
  }

  if (current.length !== next.length) {
    return false;
  }

  return getDirEntriesSignature(current) === getDirEntriesSignature(next);
}
