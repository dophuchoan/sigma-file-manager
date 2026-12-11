// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import type { QuickAccessSectionId } from '@/types/user-settings';

export const DEFAULT_QUICK_ACCESS_SECTION_ORDER: QuickAccessSectionId[] = [
  'favorites',
  'drives',
  'tagged',
];

function isQuickAccessSectionId(value: unknown): value is QuickAccessSectionId {
  return value === 'favorites' || value === 'drives' || value === 'tagged';
}

export function normalizeQuickAccessSectionOrder(order: unknown): QuickAccessSectionId[] {
  const seen = new Set<QuickAccessSectionId>();
  const nextOrder: QuickAccessSectionId[] = [];

  if (Array.isArray(order)) {
    for (const value of order) {
      if (!isQuickAccessSectionId(value) || seen.has(value)) {
        continue;
      }

      seen.add(value);
      nextOrder.push(value);
    }
  }

  for (const sectionId of DEFAULT_QUICK_ACCESS_SECTION_ORDER) {
    if (seen.has(sectionId)) {
      continue;
    }

    // Orders saved before the Drives section existed are
    // ['favorites', 'tagged']; insert Drives at its default position
    // (before Tagged) instead of appending it below a long tag list.
    if (sectionId === 'drives') {
      const taggedIndex = nextOrder.indexOf('tagged');

      if (taggedIndex >= 0) {
        nextOrder.splice(taggedIndex, 0, sectionId);
        seen.add(sectionId);
        continue;
      }
    }

    nextOrder.push(sectionId);
  }

  return nextOrder;
}
