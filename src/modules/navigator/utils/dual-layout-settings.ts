// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

/**
 * Dual top/bottom (Miller columns) layout settings.
 *
 * Single namespace `navigator.dualLayoutSettings` in user-settings so
 * the settings-only backup carries it and upstream review stays small:
 * one optional object, resolved here with defaults + clamping, so old
 * settings files without the key keep the current look.
 */
export interface DualLayoutSettings {
  /** Entry icon size in px (ancestor columns render 2px smaller). */
  iconSize: number;
  /** Entry row height in px (compact to comfortable). */
  rowHeight: number;
  /** Entry/header font size in px. */
  fontSize: number;
  /** Fixed destination column width in px. */
  destinationWidth: number;
  /** Max full ancestor columns before older ones collapse to strips. */
  maxAncestorColumns: number;
  /** Collapsed ancestor strip width in px. */
  stripWidth: number;
  /** Column slide (page-turn) animation on/off. */
  animationEnabled: boolean;
  /** Column slide duration in ms. */
  animationDurationMs: number;
  /** Age badges in the destination column. */
  ageBadgesEnabled: boolean;
  /** Folder age from newest descendant instead of own mtime. */
  recursiveAgeEnabled: boolean;
}

export const DEFAULT_DUAL_LAYOUT_SETTINGS: DualLayoutSettings = {
  iconSize: 18,
  rowHeight: 26,
  fontSize: 12,
  destinationWidth: 520,
  maxAncestorColumns: 4,
  stripWidth: 34,
  animationEnabled: true,
  animationDurationMs: 440,
  ageBadgesEnabled: true,
  recursiveAgeEnabled: true,
};

export const DUAL_LAYOUT_SETTING_RANGES = {
  iconSize: {
    min: 14,
    max: 28,
  },
  rowHeight: {
    min: 22,
    max: 40,
  },
  fontSize: {
    min: 11,
    max: 16,
  },
  destinationWidth: {
    min: 380,
    max: 720,
  },
  maxAncestorColumns: {
    min: 2,
    max: 6,
  },
  stripWidth: {
    min: 28,
    max: 52,
  },
  animationDurationMs: {
    min: 150,
    max: 700,
  },
} as const;

function clampNumber(
  value: unknown,
  fallback: number,
  range: {
    min: number;
    max: number;
  },
): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(range.max, Math.max(range.min, Math.round(numeric)));
}

function resolveBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function resolveDualLayoutSettings(
  value: Partial<DualLayoutSettings> | undefined | null,
): DualLayoutSettings {
  const input = value ?? {};
  const defaults = DEFAULT_DUAL_LAYOUT_SETTINGS;

  return {
    iconSize: clampNumber(input.iconSize, defaults.iconSize, DUAL_LAYOUT_SETTING_RANGES.iconSize),
    rowHeight: clampNumber(input.rowHeight, defaults.rowHeight, DUAL_LAYOUT_SETTING_RANGES.rowHeight),
    fontSize: clampNumber(input.fontSize, defaults.fontSize, DUAL_LAYOUT_SETTING_RANGES.fontSize),
    destinationWidth: clampNumber(
      input.destinationWidth,
      defaults.destinationWidth,
      DUAL_LAYOUT_SETTING_RANGES.destinationWidth,
    ),
    maxAncestorColumns: clampNumber(
      input.maxAncestorColumns,
      defaults.maxAncestorColumns,
      DUAL_LAYOUT_SETTING_RANGES.maxAncestorColumns,
    ),
    stripWidth: clampNumber(input.stripWidth, defaults.stripWidth, DUAL_LAYOUT_SETTING_RANGES.stripWidth),
    animationEnabled: resolveBoolean(input.animationEnabled, defaults.animationEnabled),
    animationDurationMs: clampNumber(
      input.animationDurationMs,
      defaults.animationDurationMs,
      DUAL_LAYOUT_SETTING_RANGES.animationDurationMs,
    ),
    ageBadgesEnabled: resolveBoolean(input.ageBadgesEnabled, defaults.ageBadgesEnabled),
    recursiveAgeEnabled: resolveBoolean(input.recursiveAgeEnabled, defaults.recursiveAgeEnabled),
  };
}
