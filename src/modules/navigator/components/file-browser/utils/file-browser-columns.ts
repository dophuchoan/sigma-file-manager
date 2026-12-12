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

/**
 * Minimum width of a full ancestor column. Ancestors shrink to this
 * before older ones collapse to strips or hide entirely; the
 * destination column never gives up width to keep ancestors wider.
 */
export const COLUMN_ANCESTOR_MIN_WIDTH = 110;

/** Width of a collapsed older-ancestor strip (vertical label, click to go). */
export const COLUMN_COLLAPSED_WIDTH = 34;

/**
 * Preferred width of the current (destination) column, reserved FIRST
 * whenever the pane allows, independent of depth. Ancestor columns
 * share only the width that remains.
 */
export const COLUMN_CURRENT_WIDTH = 520;

/**
 * Usable floor for the destination column. It shrinks below its
 * preferred width only when the pane itself is narrower than that
 * width, and ancestors collapse/hide before it goes below this floor
 * (a pane narrower than the floor gives the destination everything).
 */
export const COLUMN_CURRENT_NARROW_MIN_WIDTH = 320;

/** At most this many nearest ancestors stay full; older ones collapse. */
export const COLUMN_MAX_FULL_ANCESTORS = 4;

export type ColumnLayoutState = 'hidden' | 'collapsed' | 'ancestor' | 'current';

export interface ColumnLayoutItem {
  state: ColumnLayoutState;
  /** Fixed rendered width of this column (0 when hidden). */
  width: number;
}

export interface ColumnLayoutOptions {
  destinationWidth?: number;
  maxAncestorColumns?: number;
  stripWidth?: number;
}

/**
 * Decides, per Miller column, whether it is hidden, collapsed to a slim
 * strip, a full ancestor, or the current destination column, and at
 * what width.
 *
 * Destination-first rule (OneCommander style): the destination column
 * is reserved first at its preferred width and always sits fully
 * visible at the pane's right edge. Ancestors share the remaining
 * width: nearest ones stay full (shrinking to
 * {@link COLUMN_ANCESTOR_MIN_WIDTH}), older ones collapse to strips,
 * and the oldest hide entirely before the destination shrinks. Only a
 * pane narrower than the preferred destination width shrinks it, down
 * to {@link COLUMN_CURRENT_NARROW_MIN_WIDTH} plus one nearest strip;
 * below that the destination takes the whole pane alone. The summed
 * width never exceeds a measured pane, so resizing live can never cut
 * the destination off on the right.
 *
 * Examples: depth 7 on 1400px -> [34, 34, 203, 203, 203, 203, 520];
 * depth 7 on 900px -> [34, 34, 34, 34, 122, 122, 520]; depth 4 on
 * 560px -> [hidden, hidden, 40, 520]; depth 7 on 480px ->
 * [hidden x5, 34, 446]; depth 7 on 300px -> [hidden x6, 300].
 *
 * `containerWidth` <= 0 means "not measured yet": assume the nearest
 * three ancestors full at the default width and let the first
 * ResizeObserver pass correct it.
 */
export function resolveColumnLayout(
  columnCount: number,
  containerWidth: number,
  options: ColumnLayoutOptions = {},
): ColumnLayoutItem[] {
  const destinationWidth = options.destinationWidth ?? COLUMN_CURRENT_WIDTH;
  const maxAncestorColumns = options.maxAncestorColumns ?? COLUMN_MAX_FULL_ANCESTORS;
  const stripWidth = options.stripWidth ?? COLUMN_COLLAPSED_WIDTH;

  if (columnCount <= 0) {
    return [];
  }

  const ancestorCount = columnCount - 1;
  const measured = Number.isFinite(containerWidth) && containerWidth > 0;

  if (!measured) {
    const fullAncestors = Math.min(3, ancestorCount);

    return Array.from({ length: columnCount }, (_, index) => {
      if (index === columnCount - 1) {
        return {
          state: 'current' as const,
          width: destinationWidth,
        };
      }

      return index >= ancestorCount - fullAncestors
        ? {
            state: 'ancestor' as const,
            width: COLUMN_ANCESTOR_WIDTH,
          }
        : {
            state: 'collapsed' as const,
            width: stripWidth,
          };
    });
  }

  // Reserve the destination first. It only shrinks when the pane is
  // narrower than its preferred width, keeping one nearest strip
  // beside it down to the usable floor.
  let currentWidth: number;

  if (containerWidth >= destinationWidth || ancestorCount === 0) {
    currentWidth = Math.min(destinationWidth, containerWidth);
  }
  else if (containerWidth >= COLUMN_CURRENT_NARROW_MIN_WIDTH + stripWidth) {
    currentWidth = containerWidth - stripWidth;
  }
  else {
    currentWidth = containerWidth;
  }

  const budget = Math.max(0, containerWidth - currentWidth);
  const maxFull = Math.min(maxAncestorColumns, ancestorCount);

  // Choose full/strip counts inside the ancestor budget: maximize how
  // many ancestors stay visible, then how many of them are full. When
  // at least one full ancestor fits, the nearest one always stays
  // full instead of trading it for extra strips.
  let fullAncestors = 0;
  let stripAncestors = 0;
  let bestScore = -1;

  for (let full = 0; full <= maxFull; full++) {
    const fullWidth = full * COLUMN_ANCESTOR_MIN_WIDTH;

    if (fullWidth > budget) {
      break;
    }

    if (full === 0 && budget >= COLUMN_ANCESTOR_MIN_WIDTH && ancestorCount > 0) {
      continue;
    }

    const strips = Math.min(
      ancestorCount - full,
      Math.floor((budget - fullWidth) / stripWidth),
    );
    const score = (full + strips) * 100 + full;

    if (score > bestScore) {
      bestScore = score;
      fullAncestors = full;
      stripAncestors = strips;
    }
  }

  const hiddenAncestors = ancestorCount - fullAncestors - stripAncestors;
  const ancestorWidths: number[] = [];

  if (fullAncestors > 0) {
    // Full ancestors share what the strips leave; leftover pixels from
    // integer division go to the nearest ancestors.
    const remaining = budget - stripAncestors * stripWidth;
    const baseWidth = Math.floor(remaining / fullAncestors);
    const leftover = remaining - baseWidth * fullAncestors;

    for (let index = 0; index < fullAncestors; index++) {
      ancestorWidths.push(baseWidth + (index >= fullAncestors - leftover ? 1 : 0));
    }
  }

  const stripWidths: number[] = Array.from(
    { length: stripAncestors },
    () => stripWidth,
  );

  if (fullAncestors === 0 && stripAncestors > 0) {
    // No full ancestor to absorb the leftover budget: widen the
    // nearest strip so the strip still fills up to the destination.
    stripWidths[stripAncestors - 1] += budget - stripAncestors * stripWidth;
  }

  let stripIndex = 0;
  let fullIndex = 0;

  return Array.from({ length: columnCount }, (_, index) => {
    if (index === columnCount - 1) {
      return {
        state: 'current' as const,
        width: currentWidth,
      };
    }

    if (index < hiddenAncestors) {
      return {
        state: 'hidden' as const,
        width: 0,
      };
    }

    if (index < hiddenAncestors + stripAncestors) {
      const width = stripWidths[stripIndex] ?? stripWidth;
      stripIndex++;
      return {
        state: 'collapsed' as const,
        width,
      };
    }

    const width = ancestorWidths[fullIndex] ?? COLUMN_ANCESTOR_WIDTH;
    fullIndex++;
    return {
      state: 'ancestor' as const,
      width,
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
