// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import type { DetailColumnWidths } from '@/types/user-settings';

export type DetailColumnId = 'age' | 'size' | 'modified';

export const DETAIL_COLUMN_IDS: readonly DetailColumnId[] = ['age', 'size', 'modified'];

/**
 * Destination-column detail widths tuned so the filename keeps the
 * majority of the fixed 520px column: 52 + 72 + 118 = 242px of info,
 * leaving ~250px for icon + name after padding/gaps. Long names only
 * ellipsize past that, and info columns drop out before the name does
 * on narrow panes (see resolveVisibleDetailColumns).
 */
export const DETAIL_COLUMN_DEFAULT_WIDTHS: Record<DetailColumnId, number> = {
  age: 52,
  size: 72,
  modified: 118,
};

export const DETAIL_COLUMN_MIN_WIDTHS: Record<DetailColumnId, number> = {
  age: 40,
  size: 48,
  modified: 76,
};

export const DETAIL_COLUMN_MAX_WIDTHS: Record<DetailColumnId, number> = {
  age: 96,
  size: 140,
  modified: 200,
};

/** Filename keeps at least this much room before info columns hide. */
export const DETAIL_NAME_MIN_WIDTH = 180;

export function clampDetailColumnWidth(columnId: DetailColumnId, width: number): number {
  if (!Number.isFinite(width)) {
    return DETAIL_COLUMN_DEFAULT_WIDTHS[columnId];
  }

  return Math.min(
    DETAIL_COLUMN_MAX_WIDTHS[columnId],
    Math.max(DETAIL_COLUMN_MIN_WIDTHS[columnId], Math.round(width)),
  );
}

export function resolveDetailColumnWidths(
  savedWidths: DetailColumnWidths | undefined,
): Record<DetailColumnId, number> {
  return {
    age: clampDetailColumnWidth('age', savedWidths?.age ?? DETAIL_COLUMN_DEFAULT_WIDTHS.age),
    size: clampDetailColumnWidth('size', savedWidths?.size ?? DETAIL_COLUMN_DEFAULT_WIDTHS.size),
    modified: clampDetailColumnWidth(
      'modified',
      savedWidths?.modified ?? DETAIL_COLUMN_DEFAULT_WIDTHS.modified,
    ),
  };
}

export interface DetailColumnVisibility {
  age: boolean;
  size: boolean;
  modified: boolean;
}

/**
 * Filename first: on a narrow destination column, info columns hide in
 * order Modified, then Size, then Age, so the name keeps its minimum
 * width instead of truncating. User-hidden columns stay hidden at any
 * width.
 */
export function resolveVisibleDetailColumns(
  columnWidth: number,
  visibility: DetailColumnVisibility,
  widths: Record<DetailColumnId, number>,
): DetailColumnVisibility {
  const visible = { ...visibility };
  // Icon (18) + row padding (16) + gaps (6 per visible column + name gap).
  const chromeWidth = 18 + 16 + 6;

  function infoWidth() {
    return DETAIL_COLUMN_IDS
      .filter(columnId => visible[columnId])
      .reduce((sum, columnId) => sum + widths[columnId] + 6, 0);
  }

  for (const columnId of ['modified', 'size', 'age'] as const) {
    if (columnWidth - chromeWidth - infoWidth() >= DETAIL_NAME_MIN_WIDTH) {
      break;
    }

    visible[columnId] = false;
  }

  return visible;
}
