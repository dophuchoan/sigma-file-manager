// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import type { DirEntry } from '@/types/dir-entry';
import { sortFileBrowserEntries } from '../file-browser-sort';
import {
  COLUMN_CURRENT_WIDTH,
  COLUMN_CURRENT_NARROW_MIN_WIDTH,
  getColumnAncestorPaths,
  isActiveColumnEntry,
  resolveColumnLayout,
  resolveColumnWheelAction,
  resolveMinimalRevealScrollTop,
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
  it('uses the destination sort settings, not folders-first by name', () => {
    const entries = [
      createEntry({
        name: 'old-folder',
        path: '/old-folder',
        is_dir: true,
        modified_time: 100,
      }),
      createEntry({
        name: 'new.txt',
        path: '/new.txt',
        is_file: true,
        modified_time: 300,
      }),
      createEntry({
        name: 'mid-folder',
        path: '/mid-folder',
        is_dir: true,
        modified_time: 200,
      }),
    ];
    const ancestor = sortColumnEntries(entries, {
      showHiddenFiles: false,
      column: 'modified',
      direction: 'desc',
    });
    const destination = sortFileBrowserEntries(entries, 'modified', 'desc');

    expect(ancestor.map(entry => entry.name)).toEqual(destination.map(entry => entry.name));
    expect(ancestor.map(entry => entry.name)).toEqual(['new.txt', 'mid-folder', 'old-folder']);
  });

  it('applies recursive Age times when sorting by modified', () => {
    const entries = [
      createEntry({
        name: 'parent',
        path: '/parent',
        is_dir: true,
        modified_time: 100,
      }),
      createEntry({
        name: 'recent.txt',
        path: '/recent.txt',
        is_file: true,
        modified_time: 200,
      }),
    ];
    const sorted = sortColumnEntries(entries, {
      showHiddenFiles: false,
      column: 'modified',
      direction: 'desc',
      tagContext: {
        tags: [],
        taggedItems: [],
        getModifiedTime: entry => (entry.name === 'parent' ? 999 : entry.modified_time),
      },
    });

    expect(sorted.map(entry => entry.name)).toEqual(['parent', 'recent.txt']);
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

describe('resolveMinimalRevealScrollTop', () => {
  const base = {
    scrollTop: 500,
    viewportTop: 100,
    viewportBottom: 600,
  };

  it('does not scroll when the entry is already visible', () => {
    expect(resolveMinimalRevealScrollTop({
      ...base,
      entryTop: 200,
      entryBottom: 230,
    })).toBeNull();
  });

  it('scrolls the minimum amount to the nearest edge', () => {
    expect(resolveMinimalRevealScrollTop({
      ...base,
      entryTop: 80,
      entryBottom: 110,
    })).toBe(480);
    expect(resolveMinimalRevealScrollTop({
      ...base,
      entryTop: 590,
      entryBottom: 630,
    })).toBe(530);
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
      .toEqual([34, 34, 203, 203, 203, 203, 520]);

    for (const depth of [2, 3, 4, 5, 6, 7, 10]) {
      expect(resolveColumnLayout(depth, 1400).at(-1)?.width).toBe(COLUMN_CURRENT_WIDTH);
      expect(totalWidth(depth, 1400)).toBe(1400);
    }
  });

  it('collapses older ancestors of a deep path, nearest ones stay full', () => {
    // C:/Sandbox/Sandbox/NukeBox/user/all/ONYX = 7 columns in a 1100px pane.
    // Destination reserved first (520), ancestors share the other 580:
    // four full at 128 and two strips, nothing hidden.
    expect(states(7, 1100)).toEqual([
      'collapsed',
      'collapsed',
      'ancestor',
      'ancestor',
      'ancestor',
      'ancestor',
      'current',
    ]);
    expect(resolveColumnLayout(7, 1100).map(item => item.width))
      .toEqual([34, 34, 128, 128, 128, 128, 520]);
    expect(totalWidth(7, 1100)).toBe(1100);
  });

  it('never keeps more than four ancestors full, however wide the pane', () => {
    expect(states(10, 2400).filter(state => state === 'ancestor')).toHaveLength(4);
    expect(states(10, 2400).filter(state => state === 'collapsed')).toHaveLength(5);
  });

  it('reserves the destination first and shrinks ancestors before it', () => {
    // 900px deep path: destination keeps its full 520, ancestors
    // shrink to 122 and older ones strip, instead of the destination
    // giving up width to keep ancestors at their old minimum.
    const layout = resolveColumnLayout(7, 900);

    expect(layout.map(item => item.width)).toEqual([34, 34, 34, 34, 122, 122, 520]);
    expect(layout.at(-1)?.width).toBe(COLUMN_CURRENT_WIDTH);
    expect(totalWidth(7, 900)).toBe(900);
  });

  it('hides the oldest ancestors before shrinking the destination', () => {
    // 560px: destination 520 plus one nearest strip, older hidden.
    expect(resolveColumnLayout(4, 560)).toEqual([
      {
        state: 'hidden',
        width: 0,
      },
      {
        state: 'hidden',
        width: 0,
      },
      {
        state: 'collapsed',
        width: 40,
      },
      {
        state: 'current',
        width: 520,
      },
    ]);
    // 700px: nearest ancestor stays full at 112, older ones strip.
    expect(resolveColumnLayout(4, 700).map(item => item.width))
      .toEqual([34, 34, 112, 520]);
    expect(totalWidth(4, 700)).toBe(700);
  });

  it('shrinks the destination only when the pane is narrower than it', () => {
    // 480px pane: destination 446 plus one nearest strip, rest hidden.
    expect(resolveColumnLayout(7, 480).map(item => item.width))
      .toEqual([0, 0, 0, 0, 0, 34, 446]);
    expect(states(7, 480)).toEqual([
      'hidden', 'hidden', 'hidden', 'hidden', 'hidden', 'collapsed', 'current',
    ]);
    // Floor: 354px = 320 destination + 34 strip; below that the
    // destination takes the whole pane alone, never cut off.
    expect(resolveColumnLayout(7, 354).at(-1)?.width)
      .toBe(COLUMN_CURRENT_NARROW_MIN_WIDTH);
    expect(resolveColumnLayout(7, 353).at(-1)?.width).toBe(353);
    expect(states(7, 353).filter(state => state !== 'hidden')).toEqual(['current']);
  });

  it('still gives the current column the whole pane when the pane is below the floor', () => {
    expect(resolveColumnLayout(1, 300)).toEqual([{
      state: 'current',
      width: 300,
    }]);
    expect(resolveColumnLayout(7, 300).at(-1)).toEqual({
      state: 'current',
      width: 300,
    });
    expect(totalWidth(7, 300)).toBe(300);
  });

  it('respects a custom destination width when space allows', () => {
    const options = { destinationWidth: 720 };

    expect(resolveColumnLayout(4, 1000, options).at(-1)?.width).toBe(720);
    expect(resolveColumnLayout(4, 800, options).map(item => item.width))
      .toEqual([0, 34, 46, 720]);
    // Pane narrower than the setting: shrink toward the floor with
    // one strip, oldest ancestors hidden.
    expect(resolveColumnLayout(4, 700, options).map(item => item.width))
      .toEqual([0, 0, 34, 666]);
    const small = { destinationWidth: 380 };
    expect(resolveColumnLayout(4, 500, small).map(item => item.width))
      .toEqual([0, 0, 120, 380]);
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

  it('keeps the destination fully visible at every width and depth', () => {
    for (const depth of [1, 2, 3, 4, 7, 12]) {
      for (let containerWidth = 240; containerWidth <= 2000; containerWidth += 37) {
        const layout = resolveColumnLayout(depth, containerWidth);
        const current = layout.at(-1);

        expect(current?.state).toBe('current');
        // Never wider than the pane, never below the usable floor
        // unless the pane itself is, and the strip never overflows:
        // live resize cannot cut the destination off on the right.
        expect(current?.width).toBeLessThanOrEqual(containerWidth);
        expect(current?.width).toBeGreaterThanOrEqual(
          Math.min(COLUMN_CURRENT_NARROW_MIN_WIDTH, containerWidth),
        );
        expect(totalWidth(depth, containerWidth)).toBeLessThanOrEqual(containerWidth);
        // Hidden ancestors are always the oldest prefix; the visible
        // ancestors are the nearest suffix.
        const firstVisible = layout.findIndex(item => item.state !== 'hidden');
        expect(layout.slice(firstVisible).every(item => item.state !== 'hidden'))
          .toBe(true);
      }
    }
  });
});

describe('resolveColumnWheelAction', () => {
  it('scrolls only the hovered column on vertical wheel', () => {
    expect(resolveColumnWheelAction(
      {
        deltaX: 0,
        deltaY: 120,
        deltaMode: 0,
        shiftKey: false,
      },
      600,
    )).toEqual({
      axis: 'column',
      delta: 120,
    });
  });

  it('scrolls the container horizontally on shift+wheel and trackpad horizontal', () => {
    expect(resolveColumnWheelAction(
      {
        deltaX: 0,
        deltaY: -120,
        deltaMode: 0,
        shiftKey: true,
      },
      600,
    )).toEqual({
      axis: 'container',
      delta: -120,
    });
    expect(resolveColumnWheelAction(
      {
        deltaX: 80,
        deltaY: 10,
        deltaMode: 0,
        shiftKey: false,
      },
      600,
    )).toEqual({
      axis: 'container',
      delta: 80,
    });
  });

  it('normalizes line and page delta modes to pixels', () => {
    expect(resolveColumnWheelAction(
      {
        deltaX: 0,
        deltaY: 3,
        deltaMode: 1,
        shiftKey: false,
      },
      600,
    )).toEqual({
      axis: 'column',
      delta: 48,
    });
    expect(resolveColumnWheelAction(
      {
        deltaX: 0,
        deltaY: 1,
        deltaMode: 2,
        shiftKey: false,
      },
      600,
    )).toEqual({
      axis: 'column',
      delta: 600,
    });
  });
});
