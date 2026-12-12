// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

export type ColumnHeaderClickZone
  = | 'path-editor'
    | 'ancestor'
    | 'sort'
    | 'resize'
    | 'other';

// Clicking the empty/background area of the column header row opens the
// inline path editor. Existing header behaviors keep priority: the
// ancestor column name expands that level, destination AGE/SIZE/
// MODIFIED (and name) headers sort, resize handles drag.
export function classifyColumnHeaderClick(target: EventTarget | null): ColumnHeaderClickZone {
  if (!(target instanceof Element)) {
    return 'other';
  }

  if (target.closest('.file-browser-columns-view__detail-resize-handle')) {
    return 'resize';
  }

  if (target.closest('.file-browser-columns-view__detail-header')) {
    return 'sort';
  }

  const ancestorHeader = target.closest(
    '.file-browser-columns-view__column-header--ancestor',
  );

  if (ancestorHeader) {
    return target.closest('.file-browser-columns-view__column-header-name')
      ? 'ancestor'
      : 'path-editor';
  }

  if (target.closest('.file-browser-columns-view__column-header--current')) {
    return 'path-editor';
  }

  return 'other';
}
