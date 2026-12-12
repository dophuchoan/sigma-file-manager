// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

/**
 * Custom requestAnimationFrame scroll animation for Miller columns.
 * Native `behavior: 'smooth'` felt jerky here: the browser retargets it
 * unpredictably when column widths relayout mid-scroll and rapid clicks
 * stack competing scrolls. One rAF loop with easeOutCubic, duration
 * scaled by distance, cancelled/retargeted from the current position,
 * gives a single continuous motion with no jump.
 */
export function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function scrollAnimationDuration(distancePx: number): number {
  const distance = Math.abs(distancePx);

  if (distance < 2) {
    return 0;
  }

  // 180ms for a short hop, up to 320ms for a long slide across columns.
  return Math.round(Math.min(320, Math.max(180, 180 + distance * 0.12)));
}

interface ScrollAnimationState {
  frameId: number;
  target: number;
}

const activeAnimations = new WeakMap<HTMLElement, Map<'left' | 'top', ScrollAnimationState>>();

export function cancelScrollAnimation(element: HTMLElement, axis: 'left' | 'top'): void {
  const byAxis = activeAnimations.get(element);
  const state = byAxis?.get(axis);

  if (state) {
    cancelAnimationFrame(state.frameId);
    byAxis?.delete(axis);
  }
}

export function animateScrollTo(
  element: HTMLElement,
  axis: 'left' | 'top',
  target: number,
  options: { reducedMotion?: boolean } = {},
): void {
  cancelScrollAnimation(element, axis);

  const start = axis === 'left' ? element.scrollLeft : element.scrollTop;
  const distance = target - start;
  const duration = options.reducedMotion ? 0 : scrollAnimationDuration(distance);

  if (duration === 0) {
    if (axis === 'left') {
      element.scrollLeft = target;
    }
    else {
      element.scrollTop = target;
    }

    return;
  }

  let byAxis = activeAnimations.get(element);

  if (!byAxis) {
    byAxis = new Map();
    activeAnimations.set(element, byAxis);
  }

  const startTime = performance.now();
  const state: ScrollAnimationState = {
    frameId: 0,
    target,
  };
  byAxis.set(axis, state);

  function step(now: number) {
    // Retargeted or cancelled by a newer navigation: stop silently,
    // the newer animation continues from wherever we are now.
    if (byAxis?.get(axis) !== state) {
      return;
    }

    const progress = Math.min(1, (now - startTime) / duration);
    const value = start + distance * easeOutCubic(progress);

    if (axis === 'left') {
      element.scrollLeft = value;
    }
    else {
      element.scrollTop = value;
    }

    if (progress < 1) {
      state.frameId = requestAnimationFrame(step);
    }
    else {
      byAxis?.delete(axis);
    }
  }

  state.frameId = requestAnimationFrame(step);
}
