// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

/**
 * OneCommander-style age label: a short relative age ("12 min", "10 h",
 * "6 d") with a color bucket by recency. Minutes are red/pink, hours
 * yellow, days green/teal, older muted blue-grey.
 */
export type EntryAgeBucket = 'minutes' | 'hours' | 'days' | 'weeks' | 'months' | 'years';

export interface EntryAge {
  bucket: EntryAgeBucket;
  value: number;
  unit: 'min' | 'h' | 'd' | 'w' | 'mo' | 'y';
  label: string;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function getEntryAge(modifiedTimeMs: number, nowMs: number): EntryAge | null {
  if (!modifiedTimeMs || modifiedTimeMs > nowMs) {
    return null;
  }

  const elapsedMs = nowMs - modifiedTimeMs;

  if (elapsedMs < HOUR_MS) {
    const value = Math.max(1, Math.floor(elapsedMs / MINUTE_MS));
    return { bucket: 'minutes', value, unit: 'min', label: `${value} min` };
  }

  if (elapsedMs < DAY_MS) {
    const value = Math.floor(elapsedMs / HOUR_MS);
    return { bucket: 'hours', value, unit: 'h', label: `${value} h` };
  }

  if (elapsedMs < 7 * DAY_MS) {
    const value = Math.floor(elapsedMs / DAY_MS);
    return { bucket: 'days', value, unit: 'd', label: `${value} d` };
  }

  if (elapsedMs < 30 * DAY_MS) {
    const value = Math.floor(elapsedMs / (7 * DAY_MS));
    return { bucket: 'weeks', value, unit: 'w', label: `${value} w` };
  }

  if (elapsedMs < 365 * DAY_MS) {
    const value = Math.floor(elapsedMs / (30 * DAY_MS));
    return { bucket: 'months', value, unit: 'mo', label: `${value} mo` };
  }

  const value = Math.floor(elapsedMs / (365 * DAY_MS));
  return { bucket: 'years', value, unit: 'y', label: `${value} y` };
}
