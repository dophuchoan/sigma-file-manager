// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import type { Tab } from '@/types/workspaces';
import { resolveDirectoryContents } from '@/utils/virtual-locations';
import { LOCATIONS_VIRTUAL_PATH } from '@/utils/virtual-path-constants';
import { getColumnAncestorPaths } from './file-browser-columns';
import {
  hasSharedAncestorEntries,
  setSharedAncestorEntries,
} from './shared-ancestor-entries-cache';

const prefetchedPaths = new Set<string>();

// Hovering a tab warms its destination + ancestor columns so the click
// that follows paints from cache. Only fills gaps: a tab that already
// has entries keeps them (background refresh on activation updates).
export function prefetchTabEntries(tab: Tab): void {
  if (tab.type !== 'directory' || !tab.path) {
    return;
  }

  const paths = getColumnAncestorPaths(tab.path) ?? [tab.path];

  for (const path of paths) {
    if (path === LOCATIONS_VIRTUAL_PATH || prefetchedPaths.has(path)) {
      continue;
    }

    if (path !== tab.path && hasSharedAncestorEntries(path)) {
      continue;
    }

    if (path === tab.path && tab.dirEntries.length > 0) {
      continue;
    }

    prefetchedPaths.add(path);

    void resolveDirectoryContents(path)
      .then((contents) => {
        setSharedAncestorEntries(path, contents.entries);

        if (path === tab.path && tab.dirEntries.length === 0) {
          tab.dirEntries = contents.entries;
        }
      })
      .catch(() => {
        prefetchedPaths.delete(path);
      });
  }
}
