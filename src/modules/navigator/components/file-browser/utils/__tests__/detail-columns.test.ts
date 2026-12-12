// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import {
  clampDetailColumnWidth,
  DETAIL_COLUMN_DEFAULT_WIDTHS,
  DETAIL_NAME_MIN_WIDTH,
  resolveDetailColumnWidths,
  resolveVisibleDetailColumns,
} from '../detail-columns';

describe('detail columns', () => {
  it('defaults leave the filename the majority of the 520px destination', () => {
    const widths = resolveDetailColumnWidths(undefined);
    const infoTotal = widths.age + widths.size + widths.modified;

    expect(widths).toEqual(DETAIL_COLUMN_DEFAULT_WIDTHS);
    expect(520 - infoTotal).toBeGreaterThan(250);
  });

  it('clamps saved widths to per-column bounds', () => {
    expect(clampDetailColumnWidth('age', 10)).toBe(40);
    expect(clampDetailColumnWidth('modified', 999)).toBe(200);
    expect(resolveDetailColumnWidths({ size: 90 })).toEqual({
      age: 52,
      size: 90,
      modified: 118,
    });
  });

  it('shows every info column at the standard 520px destination', () => {
    const visible = resolveVisibleDetailColumns(
      520,
      {
        age: true,
        size: true,
        modified: true,
      },
      DETAIL_COLUMN_DEFAULT_WIDTHS,
    );

    expect(visible).toEqual({
      age: true,
      size: true,
      modified: true,
    });
  });

  it('hides Modified, then Size, then Age before the name truncates', () => {
    const all = {
      age: true,
      size: true,
      modified: true,
    };

    expect(resolveVisibleDetailColumns(430, all, DETAIL_COLUMN_DEFAULT_WIDTHS))
      .toEqual({
        age: true,
        size: true,
        modified: false,
      });
    expect(resolveVisibleDetailColumns(340, all, DETAIL_COLUMN_DEFAULT_WIDTHS))
      .toEqual({
        age: true,
        size: false,
        modified: false,
      });
    expect(resolveVisibleDetailColumns(240, all, DETAIL_COLUMN_DEFAULT_WIDTHS))
      .toEqual({
        age: false,
        size: false,
        modified: false,
      });
    expect(DETAIL_NAME_MIN_WIDTH).toBe(180);
  });

  it('keeps user-hidden columns hidden at any width', () => {
    const visible = resolveVisibleDetailColumns(
      900,
      {
        age: false,
        size: true,
        modified: false,
      },
      DETAIL_COLUMN_DEFAULT_WIDTHS,
    );

    expect(visible).toEqual({
      age: false,
      size: true,
      modified: false,
    });
  });
});
