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
import type { ListSortColumn, ListSortDirection } from '@/types/user-settings';
import { isAlwaysHiddenWindowsSystemEntry } from '@/utils/is-always-hidden-windows-system-entry';
import {
  sortFileBrowserEntries,
  type FileBrowserEntrySortTagContext,
} from './file-browser-sort';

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

export interface ColumnEntrySortOptions {
  showHiddenFiles: boolean;
  column?: ListSortColumn | null;
  direction?: ListSortDirection;
  tagContext?: FileBrowserEntrySortTagContext;
}

/**
 * Sorts ancestor-column entries with the SAME settings as the
 * destination column (sort field/direction, recursive Age via
 * tagContext.getModifiedTime), so a folder keeps identical order when
 * it transitions destination -> ancestor and back. The old
 * folders-first-by-name ancestor sort made Downloads resort itself
 * the moment a child folder opened. Hidden filtering matches the
 * destination pipeline (hidden flag and dotfiles).
 */
export function sortColumnEntries(
  entries: DirEntry[],
  options: boolean | ColumnEntrySortOptions,
): DirEntry[] {
  const resolved: ColumnEntrySortOptions = typeof options === 'boolean'
    ? { showHiddenFiles: options }
    : options;
  const visible = entries.filter(entry => (
    !isAlwaysHiddenWindowsSystemEntry(entry.path, entry.name)
    && (resolved.showHiddenFiles || (!entry.is_hidden && !entry.name.startsWith('.')))
  ));

  return sortFileBrowserEntries(
    visible,
    resolved.column ?? 'name',
    resolved.direction ?? 'asc',
    resolved.tagContext,
  );
}

/**
 * Minimal vertical reveal: returns the scrollTop that brings an entry
 * just inside the viewport (nearest edge), or null when the entry is
 * already fully visible and scrolling must not move at all. Selecting
 * a visible entry must never scroll-jump.
 */
export function resolveMinimalRevealScrollTop(input: {
  scrollTop: number;
  viewportTop: number;
  viewportBottom: number;
  entryTop: number;
  entryBottom: number;
  stickyHeaderHeight?: number;
}): number | null {
  const visibleTop = input.viewportTop + (input.stickyHeaderHeight ?? 0);

  if (input.entryTop < visibleTop) {
    return input.scrollTop + input.entryTop - visibleTop;
  }

  if (input.entryBottom > input.viewportBottom) {
    return input.scrollTop + input.entryBottom - input.viewportBottom;
  }

  return null;
}

/**
 * Whether an entry in an ancestor column is the folder that leads to the
 * next column (and should be highlighted as the active path segment).
 */
export function isActiveColumnEntry(entryPath: string, nextColumnPath: string): boolean {
  return canonicalizePath(entryPath) === canonicalizePath(nextColumnPath);
}

/** Default width of a full ancestor column before the pane is measured. */
export const COLUMN_ANCESTOR_WIDTH = 164;

/** Minimum width of a full ancestor column; older ones collapse below this. */
export const COLUMN_ANCESTOR_MIN_WIDTH = 140;

/** Width of a collapsed older-ancestor strip (vertical label, click to go). */
export const COLUMN_COLLAPSED_WIDTH = 34;

/**
 * Fixed width of the current (destination) column. It does not flex with
 * depth: a shallow path and a deep path show the destination at the same
 * size pinned to the right edge, and the ancestor columns share whatever
 * width remains. This keeps the eye's focus area stable while navigating.
 */
export const COLUMN_CURRENT_WIDTH = 520;

/**
 * Floor for the current column in a narrow pane (split view, info panel
 * open). The current column shrinks from {@link COLUMN_CURRENT_WIDTH}
 * toward this before the nearest ancestors are collapsed, so it always
 * fits fully at the right edge.
 */
export const COLUMN_CURRENT_NARROW_MIN_WIDTH = 380;

/** At most this many nearest ancestors stay full; older ones collapse. */
export const COLUMN_MAX_FULL_ANCESTORS = 4;

/** Keep at least this many nearest ancestors full when space allows. */
export const COLUMN_MIN_FULL_ANCESTORS = 2;

export type ColumnLayoutState = 'collapsed' | 'ancestor' | 'current';

export interface ColumnLayoutItem {
  state: ColumnLayoutState;
  /** Fixed rendered width of this column. */
  width: number;
}

/**
 * Decides, per Miller column, whether it is collapsed to a slim strip, a
 * full ancestor, or the current destination column, and at what width.
 *
 * Width rule (OneCommander style):
 * 1. The current column is fixed at {@link COLUMN_CURRENT_WIDTH} whenever
 *    the pane allows, independent of depth.
 * 2. Full ancestor columns share the remaining width equally (nearest
 *    {@link COLUMN_MAX_FULL_ANCESTORS} at most, each at least
 *    {@link COLUMN_ANCESTOR_MIN_WIDTH}); older ancestors collapse to
 *    {@link COLUMN_COLLAPSED_WIDTH} strips.
 * 3. In a narrow pane the current column shrinks toward
 *    {@link COLUMN_CURRENT_NARROW_MIN_WIDTH} before the nearest
 *    {@link COLUMN_MIN_FULL_ANCESTORS} ancestors collapse.
 *
 * Examples on a 1400px pane: depth 2 -> [880, 520], depth 4 ->
 * [293, 293, 294, 520], depth 7 -> [34, 34, 203, 203, 203, 203, 520].
 *
 * `containerWidth` <= 0 means "not measured yet": assume the nearest three
 * ancestors full at the default width and let the first ResizeObserver
 * pass correct it.
 */
export interface ColumnLayoutOptions {
  destinationWidth?: number;
  maxAncestorColumns?: number;
  stripWidth?: number;
}

export function resolveColumnLayout(
  columnCount: number,
  containerWidth: number,
  options: ColumnLayoutOptions = {},
): ColumnLayoutItem[] {
  const destinationWidth = options.destinationWidth ?? COLUMN_CURRENT_WIDTH;
  const maxAncestorColumns = options.maxAncestorColumns ?? COLUMN_MAX_FULL_ANCESTORS;
  const stripWidth = options.stripWidth ?? COLUMN_COLLAPSED_WIDTH;
  const narrowMinWidth = Math.min(COLUMN_CURRENT_NARROW_MIN_WIDTH, destinationWidth);

  if (columnCount <= 0) {
    return [];
  }

  const ancestorCount = columnCount - 1;
  const measured = Number.isFinite(containerWidth) && containerWidth > 0;

  let fullAncestors: number;
  let currentWidth: number;
  let ancestorWidths: number[] = [];

  if (!measured) {
    fullAncestors = Math.min(3, ancestorCount);
    currentWidth = destinationWidth;
    ancestorWidths = Array.from({ length: fullAncestors }, () => COLUMN_ANCESTOR_WIDTH);
  }
  else if (ancestorCount === 0) {
    fullAncestors = 0;
    currentWidth = Math.min(destinationWidth, containerWidth);
  }
  else {
    const maxFull = Math.min(maxAncestorColumns, ancestorCount);
    const minFull = Math.min(COLUMN_MIN_FULL_ANCESTORS, ancestorCount);

    function ancestorMinWidth(full: number): number {
      return (ancestorCount - full) * stripWidth
        + full * COLUMN_ANCESTOR_MIN_WIDTH;
    }

    function largestFitting(current: number): number | null {
      for (let full = maxFull; full >= 0; full--) {
        if (ancestorMinWidth(full) + current <= containerWidth) {
          return full;
        }
      }

      return null;
    }

    const preferred = largestFitting(destinationWidth);

    if (preferred !== null && preferred >= minFull) {
      fullAncestors = preferred;
      currentWidth = destinationWidth;
    }
    else {
      // Preserve the nearest ancestors by shrinking the current column
      // toward its narrow floor; never trade its width for more than the
      // minimum full ancestors, though.
      const narrow = largestFitting(narrowMinWidth);
      fullAncestors = narrow === null
        ? 0
        : Math.max(preferred ?? 0, Math.min(narrow, minFull));
      currentWidth = Math.min(
        destinationWidth,
        Math.max(
          Math.min(narrowMinWidth, containerWidth),
          containerWidth - ancestorMinWidth(fullAncestors),
        ),
      );
    }

    // Full ancestors share the remaining width equally; the few leftover
    // pixels from integer division go to the nearest ancestors.
    if (fullAncestors > 0) {
      const remaining = containerWidth - currentWidth
        - (ancestorCount - fullAncestors) * stripWidth;
      const baseWidth = Math.max(
        COLUMN_ANCESTOR_MIN_WIDTH,
        Math.floor(remaining / fullAncestors),
      );
      const leftover = remaining - baseWidth * fullAncestors;
      ancestorWidths = Array.from({ length: fullAncestors }, (_, index) => (
        baseWidth + (index >= fullAncestors - leftover ? 1 : 0)
      ));
    }
  }

  let fullIndex = 0;

  return Array.from({ length: columnCount }, (_, index) => {
    if (index === columnCount - 1) {
      return {
        state: 'current' as const,
        width: currentWidth,
      };
    }

    // Full ancestors are the ones nearest the current column (rightmost).
    if (index >= ancestorCount - fullAncestors) {
      const width = ancestorWidths[fullIndex] ?? COLUMN_ANCESTOR_WIDTH;
      fullIndex++;
      return {
        state: 'ancestor' as const,
        width,
      };
    }

    return {
      state: 'collapsed' as const,
      width: stripWidth,
    };
  });
}

export interface ColumnWheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  shiftKey: boolean;
}

export interface ColumnWheelAction {
  /** `column`: scroll only the hovered column vertically. `container`: scroll columns horizontally. */
  axis: 'column' | 'container';
  delta: number;
}

/**
 * Normalizes a wheel event over Miller columns. Vertical wheel scrolls
 * only the column under the cursor; Shift+wheel and horizontal wheel
 * (trackpad) scroll the column container horizontally. Line/page delta
 * modes are converted to pixels so Firefox-style events match Chrome.
 */
export function resolveColumnWheelAction(
  input: ColumnWheelInput,
  pageHeight: number,
): ColumnWheelAction {
  const unit = input.deltaMode === 1 ? 16 : input.deltaMode === 2 ? Math.max(pageHeight, 1) : 1;
  const deltaX = input.deltaX * unit;
  const deltaY = input.deltaY * unit;

  if (input.shiftKey) {
    return {
      axis: 'container',
      delta: deltaX || deltaY,
    };
  }

  if (Math.abs(deltaX) > Math.abs(deltaY)) {
    return {
      axis: 'container',
      delta: deltaX,
    };
  }

  return {
    axis: 'column',
    delta: deltaY,
  };
}
