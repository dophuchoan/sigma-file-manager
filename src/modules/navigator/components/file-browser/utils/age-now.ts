// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { onScopeDispose, ref, type Ref } from 'vue';

/**
 * Shared ticking clock for Age badges (OneCommander-style): labels roll
 * over minute -> hour -> day without navigation or re-render of the list.
 * One interval for every badge, paused while the window is hidden,
 * refreshed immediately when it becomes visible again.
 */
export const AGE_TICK_MS = 15_000;

const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;
let subscribers = 0;

function tick(): void {
  now.value = Date.now();
}

function onVisibilityChange(): void {
  if (document.visibilityState === 'visible') {
    tick();
  }
}

function start(): void {
  if (timer !== null) {
    return;
  }

  tick();
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      tick();
    }
  }, AGE_TICK_MS);
  document.addEventListener('visibilitychange', onVisibilityChange);
}

function stop(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }

  document.removeEventListener('visibilitychange', onVisibilityChange);
}

export function useAgeNow(): Ref<number> {
  subscribers += 1;
  start();

  onScopeDispose(() => {
    subscribers -= 1;

    if (subscribers <= 0) {
      subscribers = 0;
      stop();
    }
  });

  return now;
}
