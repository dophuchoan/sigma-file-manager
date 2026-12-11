// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import {
  COLUMN_COLLAPSED_WIDTH,
  COLUMN_CURRENT_WIDTH,
  COLUMN_CURRENT_NARROW_MIN_WIDTH,
  getColumnAncestorPaths,
  isActiveColumnEntry,
  resolveColumnLayout,
  sortColumnEntries,
} from '../file-browser-columns';

function createEntry(partial: Partial<DirEntry>): DirEntry {
  return {
    name: 'entry',
    ext: null,
    path: '/entry',
    size: 0,
    item_count: null,
    modified_time: 0,
    accessed_time: 0,
    created_time: 0,
    mime: null,
    is_file: false,
    is_dir: false,
    is_symlink: false,
    is_hidden: false,
    ...partial,
  };
}

describe('getColumnAncestorPaths', () => {
  it('derives the chain for a deep Windows path', () => {
    expect(getColumnAncestorPaths('D:/work/project/src')).toEqual([
      'D:/',
      'D:/work',
      'D:/work/project',
      'D:/work/project/src',
    ]);
  });

  it('handles a Windows drive root and trailing slashes', () => {
    expect(getColumnAncestorPaths('C:/')).toEqual(['C:/']);
    expect(getColumnAncestorPaths('C:\\Users\\laura\\')).toEqual([
      'C:/',
      'C:/Users',
      'C:/Users/laura',
    ]);
  });

  it('derives the chain for Unix paths', () => {
    expect(getColumnAncestorPaths('/')).toEqual(['/']);
    expect(getColumnAncestorPaths('/home/user/docs')).toEqual([
      '/',
      '/home',
      '/home/user',
      '/home/user/docs',
    ]);
  });

  it('stops at the UNC share root', () => {
    expect(getColumnAncestorPaths('//server/share/dir')).toEqual([
      '//server/share',
      '//server/share/dir',
    ]);
  });

  it('returns null for virtual locations and empty paths', () => {
    expect(getColumnAncestorPaths('sfm://locations')).toBeNull();
    expect(getColumnAncestorPaths('//wsl.localhost')).toBeNull();
    expect(getColumnAncestorPaths('')).toBeNull();
  });
});

describe('sortColumnEntries', () => {
  it('puts folders first, then files, each by name', () => {
    const entries = [
      createEntry({
        name: 'b.txt',
        is_file: true,
      }),
      createEntry({
        name: 'zeta',
        is_dir: true,
      }),
      createEntry({
        name: 'a.txt',
        is_file: true,
      }),
      createEntry({
        name: 'Alpha',
        is_dir: true,
      }),
    ];

    expect(sortColumnEntries(entries, false).map(entry => entry.name)).toEqual([
      'Alpha',
      'zeta',
      'a.txt',
      'b.txt',
    ]);
  });

  it('drops hidden entries unless they are shown', () => {
    const entries = [
      createEntry({
        name: '.hidden',
        is_dir: true,
        is_hidden: true,
      }),
      createEntry({
        name: 'visible',
        is_dir: true,
      }),
    ];

    expect(sortColumnEntries(entries, false).map(entry => entry.name)).toEqual(['visible']);
    expect(sortColumnEntries(entries, true).map(entry => entry.name)).toEqual(['.hidden', 'visible']);
  });
});

describe('isActiveColumnEntry', () => {
  it('matches the folder leading to the next column', () => {
    expect(isActiveColumnEntry('D:/work', 'D:/work/')).toBe(true);
    expect(isActiveColumnEntry('D:/other', 'D:/work')).toBe(false);
  });
});

describe('resolveColumnLayout', () => {
  function states(columnCount: number, containerWidth: number) {
    return resolveColumnLayout(columnCount, containerWidth).map(item => item.state);
  }

  function totalWidth(columnCount: number, containerWidth: number) {
    return resolveColumnLayout(columnCount, containerWidth)
      .reduce((sum, item) => sum + item.width, 0);
  }

  it('returns nothing for no columns and a lone current column at the root', () => {
    expect(resolveColumnLayout(0, 1200)).toEqual([]);
    expect(resolveColumnLayout(1, 1200)).toEqual([
      {
        state: 'current',
        width: COLUMN_CURRENT_WIDTH,
      },
    ]);
  });

  it('keeps shallow paths fully expanded in a wide pane', () => {
    expect(states(3, 1200)).toEqual(['ancestor', 'ancestor', 'current']);
    // Ancestors share the width the fixed destination column leaves.
    expect(resolveColumnLayout(3, 1200).map(item => item.width)).toEqual([340, 340, 520]);
  });

  it('keeps the destination column fixed at any depth on a 1400px pane', () => {
    expect(resolveColumnLayout(2, 1400).map(item => item.width)).toEqual([880, 520]);
    expect(resolveColumnLayout(4, 1400).map(item => item.width)).toEqual([293, 293, 294, 520]);
    expect(resolveColumnLayout(7, 1400).map(item => item.width))
      .toEqual([52, 52, 194, 194, 194, 194, 520]);

    for (const depth of [2, 3, 4, 5, 6, 7, 10]) {
      expect(resolveColumnLayout(depth, 1400).at(-1)?.width).toBe(COLUMN_CURRENT_WIDTH);
      expect(totalWidth(depth, 1400)).toBe(1400);
    }
  });

  it('collapses older ancestors of a deep path, nearest ones stay full', () => {
    // C:/Sandbox/Sandbox/NukeBox/user/all/ONYX = 7 columns in a 1100px pane.
    expect(states(7, 1100)).toEqual([
      'collapsed',
      'collapsed',
      'collapsed',
      'ancestor',
      'ancestor',
      'ancestor',
      'current',
    ]);
    expect(resolveColumnLayout(7, 1100)[0].width).toBe(COLUMN_COLLAPSED_WIDTH);
    expect(totalWidth(7, 1100)).toBeLessThanOrEqual(1100);
  });

  it('never keeps more than four ancestors full, however wide the pane', () => {
    expect(states(10, 2400).filter(state => state === 'ancestor')).toHaveLength(4);
    expect(states(10, 2400).filter(state => state === 'collapsed')).toHaveLength(5);
  });

  it('shrinks the current column toward its narrow floor before collapsing the nearest two ancestors', () => {
    const layout = resolveColumnLayout(7, 900);

    expect(layout.filter(item => item.state === 'ancestor')).toHaveLength(2);
    expect(layout.at(-1)).toEqual({
      state: 'current',
      width: 412,
    });
    expect(totalWidth(7, 900)).toBeLessThanOrEqual(900);
  });

  it('fits a split/narrow pane by collapsing ancestors, current column at its floor', () => {
    const layout = resolveColumnLayout(4, 560);

    expect(layout.at(-1)?.width).toBeGreaterThanOrEqual(COLUMN_CURRENT_NARROW_MIN_WIDTH);
    expect(totalWidth(4, 560)).toBeLessThanOrEqual(560);
  });

  it('still gives the current column the whole pane when the pane is below the floor', () => {
    expect(resolveColumnLayout(1, 300)).toEqual([{
      state: 'current',
      width: 300,
    }]);
    // Deep path in a tiny pane: strips overflow left (scrollable), but the
    // current column itself is exactly pane-width, never cut off.
    expect(resolveColumnLayout(7, 300).at(-1)).toEqual({
      state: 'current',
      width: 300,
    });
  });

  it('defaults to the nearest three ancestors full before the pane is measured', () => {
    expect(states(7, 0)).toEqual([
      'collapsed',
      'collapsed',
      'collapsed',
      'ancestor',
      'ancestor',
      'ancestor',
      'current',
    ]);
    expect(resolveColumnLayout(7, 0).at(-1)?.width).toBe(COLUMN_CURRENT_WIDTH);
  });

  it('keeps the current column fully visible across widths for a deep path', () => {
    for (const containerWidth of [480, 640, 800, 1000, 1280, 1600]) {
      const layout = resolveColumnLayout(7, containerWidth);
      const current = layout.at(-1);

      expect(current?.state).toBe('current');
      expect(current?.width).toBeGreaterThanOrEqual(
        Math.min(COLUMN_CURRENT_NARROW_MIN_WIDTH, containerWidth),
      );
      // Either everything fits, or only collapsed strips overflow to the
      // left of a current column that fits the pane on its own.
      const overflows = totalWidth(7, containerWidth) > containerWidth;
      const onlyStripsOverflow = !overflows
        || layout.slice(0, -1).every(item => item.state === 'collapsed');

      expect(onlyStripsOverflow).toBe(true);
      expect(current?.width).toBeLessThanOrEqual(containerWidth);
    }
  });
});
