// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

/**
 * FLIP plan for the OneCommander page-slide feel in Miller columns.
 *
 * The column layout always sums to the pane width (fixed 520px
 * destination, ancestors share the rest), so a horizontal scroll
 * animation has nowhere to scroll: navigation used to relayout
 * instantly and flash to the final page. Instead every column animates
 * its width from the previous layout to the next one simultaneously:
 * surviving columns compress/expand and slide, the entering destination
 * grows in from the right edge, and exiting columns shrink out as
 * ghosts. The summed width stays constant through the animation, so
 * the strip never jumps.
 */
export interface ColumnRect {
  path: string;
  left: number;
  width: number;
}

export type ColumnFlipKind = 'survive' | 'enter' | 'exit';

export interface ColumnFlipItem {
  path: string;
  kind: ColumnFlipKind;
  fromWidth: number;
  toWidth: number;
  /** Horizontal offset the column starts displaced by (enter/exit slide). */
  fromTranslateX: number;
  fromOpacity: number;
  toOpacity: number;
}

// Frame analysis of OneCommander reference recording: a page-slide
// runs ~450-500ms with a gentle ease-out; 280ms easeOutQuint moved
// most of the distance in the first frames and read as a jump/flash
// in the Sigma recording (destination swapped between 15fps frames).
export const COLUMN_FLIP_DURATION_MS = 440;
export const COLUMN_FLIP_EASING = 'cubic-bezier(0.25, 0.8, 0.25, 1)';
/** How far entering/exiting columns slide sideways, page-turn style. */
export const COLUMN_FLIP_SLIDE_PX = 96;

/**
 * Whether a navigation should page-slide: deeper, shallower, and
 * sibling moves share a common ancestor prefix. Unrelated jumps (tab
 * switch to another drive/root) snap instead of sliding across.
 */
export function shouldAnimateColumnFlip(
  previousPaths: string[] | null | undefined,
  nextPaths: string[] | null | undefined,
): boolean {
  if (!previousPaths?.length || !nextPaths?.length) {
    return false;
  }

  if (previousPaths.join('\0') === nextPaths.join('\0')) {
    return false;
  }

  return previousPaths[0] === nextPaths[0];
}

export function resolveColumnFlipPlan(
  previous: ColumnRect[],
  next: ColumnRect[],
): ColumnFlipItem[] {
  const previousByPath = new Map(previous.map(rect => [rect.path, rect]));
  const nextPaths = new Set(next.map(rect => rect.path));
  const plan: ColumnFlipItem[] = [];

  for (const rect of next) {
    const before = previousByPath.get(rect.path);

    if (before) {
      plan.push({
        path: rect.path,
        kind: 'survive',
        fromWidth: before.width,
        toWidth: rect.width,
        fromTranslateX: 0,
        fromOpacity: 1,
        toOpacity: 1,
      });
    }
    else {
      plan.push({
        path: rect.path,
        kind: 'enter',
        fromWidth: 0,
        toWidth: rect.width,
        fromTranslateX: COLUMN_FLIP_SLIDE_PX,
        // No fade-in: OneCommander slides the new page in solid. Fading
        // from transparent read as a flash on double-click open.
        fromOpacity: 1,
        toOpacity: 1,
      });
    }
  }

  for (const rect of previous) {
    if (!nextPaths.has(rect.path)) {
      plan.push({
        path: rect.path,
        kind: 'exit',
        fromWidth: rect.width,
        toWidth: 0,
        fromTranslateX: 0,
        fromOpacity: 1,
        toOpacity: 0,
      });
    }
  }

  return plan;
}

/** Exit items also slide sideways as they shrink out. */
export function columnFlipKeyframes(item: ColumnFlipItem): Keyframe[] {
  const toTranslateX = item.kind === 'exit' ? COLUMN_FLIP_SLIDE_PX : 0;

  return [
    {
      flexBasis: `${item.fromWidth}px`,
      width: `${item.fromWidth}px`,
      opacity: item.fromOpacity,
      transform: `translateX(${item.fromTranslateX}px)`,
    },
    {
      flexBasis: `${item.toWidth}px`,
      width: `${item.toWidth}px`,
      opacity: item.toOpacity,
      transform: `translateX(${toTranslateX}px)`,
    },
  ];
}
