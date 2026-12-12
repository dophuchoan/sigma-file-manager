// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import {
  COLUMN_FLIP_SLIDE_PX,
  columnFlipKeyframes,
  resolveColumnFlipPlan,
  shouldAnimateColumnFlip,
} from '../column-flip';

describe('column FLIP page slide', () => {
  it('deeper: destination survives as ancestor, new column enters from right', () => {
    const plan = resolveColumnFlipPlan(
      [
        {
          path: 'D:/',
          left: 0,
          width: 880,
        },
        {
          path: 'D:/work',
          left: 880,
          width: 520,
        },
      ],
      [
        {
          path: 'D:/',
          left: 0,
          width: 440,
        },
        {
          path: 'D:/work',
          left: 440,
          width: 440,
        },
        {
          path: 'D:/work/src',
          left: 880,
          width: 520,
        },
      ],
    );

    expect(plan).toEqual([
      {
        path: 'D:/',
        kind: 'survive',
        fromWidth: 880,
        toWidth: 440,
        fromTranslateX: 0,
        fromOpacity: 1,
        toOpacity: 1,
      },
      {
        path: 'D:/work',
        kind: 'survive',
        fromWidth: 520,
        toWidth: 440,
        fromTranslateX: 0,
        fromOpacity: 1,
        toOpacity: 1,
      },
      {
        path: 'D:/work/src',
        kind: 'enter',
        fromWidth: 0,
        toWidth: 520,
        fromTranslateX: COLUMN_FLIP_SLIDE_PX,
        fromOpacity: 1,
        toOpacity: 1,
      },
    ]);
    // Summed width is constant through the slide: no strip jump.
    const from = plan.reduce((sum, item) => sum + item.fromWidth, 0);
    const to = plan.reduce((sum, item) => sum + item.toWidth, 0);
    expect(from).toBe(to);
  });

  it('shallower: deeper columns exit as shrinking ghosts', () => {
    const plan = resolveColumnFlipPlan(
      [
        {
          path: 'D:/',
          left: 0,
          width: 440,
        },
        {
          path: 'D:/work',
          left: 440,
          width: 440,
        },
        {
          path: 'D:/work/src',
          left: 880,
          width: 520,
        },
      ],
      [
        {
          path: 'D:/',
          left: 0,
          width: 880,
        },
        {
          path: 'D:/work',
          left: 880,
          width: 520,
        },
      ],
    );

    const exit = plan.find(item => item.kind === 'exit');
    expect(exit).toMatchObject({
      path: 'D:/work/src',
      fromWidth: 520,
      toWidth: 0,
      toOpacity: 0,
    });
    expect(columnFlipKeyframes(exit!)[1].transform).toBe(`translateX(${COLUMN_FLIP_SLIDE_PX}px)`);
  });

  it('animates only related navigations sharing a root prefix', () => {
    expect(shouldAnimateColumnFlip(['D:/', 'D:/a'], ['D:/', 'D:/a', 'D:/a/b'])).toBe(true);
    expect(shouldAnimateColumnFlip(['D:/', 'D:/a', 'D:/a/b'], ['D:/', 'D:/a'])).toBe(true);
    expect(shouldAnimateColumnFlip(['D:/', 'D:/a'], ['D:/', 'D:/b'])).toBe(true);
    expect(shouldAnimateColumnFlip(['D:/', 'D:/a'], ['C:/', 'C:/x'])).toBe(false);
    expect(shouldAnimateColumnFlip(['D:/', 'D:/a'], ['D:/', 'D:/a'])).toBe(false);
    expect(shouldAnimateColumnFlip(null, ['D:/'])).toBe(false);
    expect(shouldAnimateColumnFlip(['D:/'], null)).toBe(false);
  });
});
