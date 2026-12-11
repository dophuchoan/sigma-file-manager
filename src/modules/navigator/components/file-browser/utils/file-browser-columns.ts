// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import type { DirEntry } from '@/types/dir-entry';
import normalizePath, {
  canonicalizePath,
  getParentPath,
  isUncShareRootPath,
} from '@/utils/normalize-path';
import { isVirtualDirectoryPath } from '@/utils/virtual-path-constants';

/**
 * Derives the Miller-column folder chain for a directory path, from the
 * filesystem root down to the path itself.
 *
 * Examples:
 * - `D:/work/project/src` -> `['D:/', 'D:/work', 'D:/work/project', 'D:/work/project/src']`
 * - `/home/user/docs` -> `['/', '/home', '/home/user', '/home/user/docs']`
 * - `//server/share/dir` -> `['//server/share', '//server/share/dir']`
 *
 * Returns `null` for empty or virtual locations (locations page, WSL host),
 * where columns cannot be derived and the caller should fall back to the
 * list layout.
 */
export function getColumnAncestorPaths(path: string): string[] | null {
  const normalizedPath = normalizePath(path ?? '');

  if (!normalizedPath || isVirtualDirectoryPath(normalizedPath)) {
    return null;
  }

  const canonicalPath = canonicalizePath(normalizedPath);

  if (!canonicalPath) {
    return null;
  }

  const rootPath = /^[A-Za-z]:$/.test(canonicalPath) ? `${canonicalPath}/` : canonicalPath;
  const chain: string[] = [rootPath];
  let currentPath = rootPath;

  while (!isUncShareRootPath(currentPath)) {
    const parentPath = getParentPath(currentPath);

    if (!parentPath || parentPath === currentPath) {
      break;
    }

    chain.unshift(parentPath);
    currentPath = parentPath;
  }

  return chain;
}

/**
 * Sorts ancestor-column entries the OneCommander way: folders first, then
 * files, each group by name. Hidden entries are dropped unless shown.
 * The last (current folder) column keeps the navigator's configured
 * sorting/filtering instead of using this.
 */
export function sortColumnEntries(entries: DirEntry[], showHiddenFiles: boolean): DirEntry[] {
  return entries
    .filter(entry => showHiddenFiles || !entry.is_hidden)
    .sort((left, right) => {
      if (left.is_dir !== right.is_dir) {
        return left.is_dir ? -1 : 1;
      }

      return left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    });
}

/**
 * Whether an entry in an ancestor column is the folder that leads to the
 * next column (and should be highlighted as the active path segment).
 */
export function isActiveColumnEntry(entryPath: string, nextColumnPath: string): boolean {
  return canonicalizePath(entryPath) === canonicalizePath(nextColumnPath);
}
