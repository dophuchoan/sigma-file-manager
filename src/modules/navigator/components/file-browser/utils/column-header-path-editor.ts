// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

export type ColumnHeaderClickZone
  = | 'path-editor'
    | 'ancestor'
    | 'sort'
    | 'resize'
    | 'other';

// Destination header hit zones are precise: clicking exactly the
// folder-name text opens the inline path editor, while the empty area
// around it sorts by name. AGE/SIZE/MODIFIED headers sort their own
// columns and resize handles drag. Ancestor headers keep their zones:
// the name expands that level, empty area opens the path editor.
export function classifyColumnHeaderClick(target: EventTarget | null): ColumnHeaderClickZone {
  if (!(target instanceof Element)) {
    return 'other';
  }

  if (target.closest('.file-browser-columns-view__detail-resize-handle')) {
    return 'resize';
  }

  if (target.closest('.file-browser-columns-view__destination-name-text')) {
    return 'path-editor';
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
    // Empty destination header background sorts by name.
    return 'sort';
  }

  return 'other';
}
