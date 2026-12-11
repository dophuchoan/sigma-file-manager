// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import type { DirEntry } from '@/types/dir-entry';
import normalizePath, {
  canonicalizePath,
  getParentPath,
  isUncShareRootPath,
} from '@/utils/normalize-path';
import { isVirtualDirectoryPath } from '@/utils/virtual-path-constants';

/**
 * Derives the Miller-column folder chain for a directory path, from the
 * filesystem root down to the path itself.
 *
 * Examples:
 * - `D:/work/project/src` -> `['D:/', 'D:/work', 'D:/work/project', 'D:/work/project/src']`
 * - `/home/user/docs` -> `['/', '/home', '/home/user', '/home/user/docs']`
 * - `//server/share/dir` -> `['//server/share', '//server/share/dir']`
 *
 * Returns `null` for empty or virtual locations (locations page, WSL host),
 * where columns cannot be derived and the caller should fall back to the
 * list layout.
 */
export function getColumnAncestorPaths(path: string): string[] | null {
  const normalizedPath = normalizePath(path ?? '');

  if (!normalizedPath || isVirtualDirectoryPath(normalizedPath)) {
    return null;
  }

  const canonicalPath = canonicalizePath(normalizedPath);

  if (!canonicalPath) {
    return null;
  }

  const rootPath = /^[A-Za-z]:$/.test(canonicalPath) ? `${canonicalPath}/` : canonicalPath;
  const chain: string[] = [rootPath];
  let currentPath = rootPath;

  while (!isUncShareRootPath(currentPath)) {
    const parentPath = getParentPath(currentPath);

    if (!parentPath || parentPath === currentPath) {
      break;
    }

    chain.unshift(parentPath);
    currentPath = parentPath;
  }

  return chain;
}

/**
 * Sorts ancestor-column entries the OneCommander way: folders first, then
 * files, each group by name. Hidden entries are dropped unless shown.
 * The last (current folder) column keeps the navigator's configured
 * sorting/filtering instead of using this.
 */
export function sortColumnEntries(entries: DirEntry[], showHiddenFiles: boolean): DirEntry[] {
  return entries
    .filter(entry => showHiddenFiles || !entry.is_hidden)
    .sort((left, right) => {
      if (left.is_dir !== right.is_dir) {
        return left.is_dir ? -1 : 1;
      }

      return left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    });
}

/**
 * Whether an entry in an ancestor column is the folder that leads to the
 * next column (and should be highlighted as the active path segment).
 */
export function isActiveColumnEntry(entryPath: string, nextColumnPath: string): boolean {
  return canonicalizePath(entryPath) === canonicalizePath(nextColumnPath);
}

/** Width of a full (nearest) ancestor column. Compact, OneCommander style. */
export const COLUMN_ANCESTOR_WIDTH = 164;

/** Width of a collapsed older-ancestor strip (vertical label, click to go). */
export const COLUMN_COLLAPSED_WIDTH = 52;

/** Preferred minimum width of the current (destination) column. */
export const COLUMN_CURRENT_MIN_WIDTH = 420;

/**
 * Floor for the current column in a narrow pane (split view, info panel
 * open). The current column shrinks toward this before the nearest
 * ancestors are collapsed, so it always fits fully at the right edge.
 */
export const COLUMN_CURRENT_NARROW_MIN_WIDTH = 320;

/** At most this many nearest ancestors stay full; older ones collapse. */
export const COLUMN_MAX_FULL_ANCESTORS = 4;

/** Keep at least this many nearest ancestors full when space allows. */
export const COLUMN_MIN_FULL_ANCESTORS = 2;

export type ColumnLayoutState = 'collapsed' | 'ancestor' | 'current';

export interface ColumnLayoutItem {
  state: ColumnLayoutState;
  /**
   * Fixed width for ancestor/collapsed columns. For the current column this
   * is its minimum width; the view lets it flex-grow to fill the pane.
   */
  width: number;
}

/**
 * Decides, per Miller column, whether it is collapsed to a slim strip, a
 * full ancestor, or the current destination column, and at what width.
 *
 * Priorities, in order:
 * 1. The current column is at least {@link COLUMN_CURRENT_MIN_WIDTH} wide
 *    (it flex-grows beyond that to the pane's right edge).
 * 2. The nearest {@link COLUMN_MIN_FULL_ANCESTORS} ancestors stay full,
 *    shrinking the current column toward
 *    {@link COLUMN_CURRENT_NARROW_MIN_WIDTH} before collapsing them.
 * 3. Older ancestors beyond the nearest {@link COLUMN_MAX_FULL_ANCESTORS}
 *    collapse to strips, so a deep path never pushes the destination
 *    column off the right edge; strips overflow to the left instead.
 *
 * `containerWidth` <= 0 means "not measured yet": assume the nearest three
 * ancestors full and let the first ResizeObserver pass correct it.
 */
export function resolveColumnLayout(columnCount: number, containerWidth: number): ColumnLayoutItem[] {
  if (columnCount <= 0) {
    return [];
  }

  const ancestorCount = columnCount - 1;
  const measured = Number.isFinite(containerWidth) && containerWidth > 0;

  let fullAncestors: number;
  let currentMinWidth: number;

  if (!measured) {
    fullAncestors = Math.min(3, ancestorCount);
    currentMinWidth = COLUMN_CURRENT_MIN_WIDTH;
  }
  else {
    function ancestorWidth(full: number): number {
      return (ancestorCount - full) * COLUMN_COLLAPSED_WIDTH + full * COLUMN_ANCESTOR_WIDTH;
    }

    function fits(full: number, currentMin: number): boolean {
      return ancestorWidth(full) + currentMin <= containerWidth;
    }

    function largestFitting(currentMin: number): number | null {
      for (let full = Math.min(COLUMN_MAX_FULL_ANCESTORS, ancestorCount); full >= 0; full--) {
        if (fits(full, currentMin)) {
          return full;
        }
      }

      return null;
    }

    const preferred = largestFitting(COLUMN_CURRENT_MIN_WIDTH);
    const minFull = Math.min(COLUMN_MIN_FULL_ANCESTORS, ancestorCount);

    if (preferred !== null && preferred >= minFull) {
      fullAncestors = preferred;
    }
    else {
      // Preserve the nearest ancestors by letting the current column shrink
      // toward its narrow floor; never trade its width for more than the
      // minimum full ancestors, though.
      const narrow = largestFitting(COLUMN_CURRENT_NARROW_MIN_WIDTH);
      fullAncestors = narrow === null
        ? 0
        : Math.max(preferred ?? 0, Math.min(narrow, minFull));
    }

    const remaining = containerWidth - ancestorWidth(fullAncestors);
    currentMinWidth = containerWidth < COLUMN_CURRENT_NARROW_MIN_WIDTH
      ? containerWidth
      : Math.min(
          COLUMN_CURRENT_MIN_WIDTH,
          Math.max(COLUMN_CURRENT_NARROW_MIN_WIDTH, remaining),
        );
  }

  return Array.from({ length: columnCount }, (_, index) => {
    if (index === columnCount - 1) {
      return {
        state: 'current' as const,
        width: currentMinWidth,
      };
    }

    // Full ancestors are the ones nearest the current column (rightmost).
    return index >= ancestorCount - fullAncestors
      ? {
          state: 'ancestor' as const,
          width: COLUMN_ANCESTOR_WIDTH,
        }
      : {
          state: 'collapsed' as const,
          width: COLUMN_COLLAPSED_WIDTH,
        };
  });
}
