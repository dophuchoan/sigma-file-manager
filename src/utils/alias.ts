// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

/**
 * OneCommander-style aliases: a display name for a tab or a favorite.
 * The alias never renames the real folder. An empty alias clears it and
 * the display falls back to the current folder name.
 */
export function normalizeAlias(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function resolveAliasDisplayName(
  alias: string | null | undefined,
  fallbackName: string,
): string {
  return normalizeAlias(alias) ?? fallbackName;
}
