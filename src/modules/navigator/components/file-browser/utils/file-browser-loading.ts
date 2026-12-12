// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

/**
 * Whether the skeleton loading view replaces the file browser.
 *
 * Columns layout must stay mounted while the next folder loads:
 * readDir sets isLoading before currentPath changes, so swapping in
 * the skeleton unmounted the whole columns view on every uncached
 * folder open — skeleton flash, then a fresh columns mount with
 * containerWidth reset, and the FLIP page-slide never ran. The
 * columns view holds previous destination entries during load.
 * Only the very first load (no current path yet) shows skeleton.
 */
export function shouldShowLoadingSkeleton(
  isLoading: boolean,
  layout: 'list' | 'grid' | 'columns' | undefined,
  currentPath: string,
): boolean {
  return isLoading && (layout !== 'columns' || !currentPath);
}
