// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

/**
 * Files that can receive a drag-and-drop and be launched with the dropped
 * paths as arguments, like dropping a file onto a .bat in Explorer /
 * OneCommander. Dropping onto anything else keeps the copy/move behavior.
 */
export const EXECUTABLE_DROP_EXTENSIONS = ['bat', 'cmd', 'exe', 'ps1'] as const;

export type ExecutableDropExtension = typeof EXECUTABLE_DROP_EXTENSIONS[number];

export function getExecutableDropExtension(path: string): ExecutableDropExtension | null {
  const fileName = path.split(/[\\/]/).at(-1) ?? '';
  const dotIndex = fileName.lastIndexOf('.');

  if (dotIndex <= 0 || dotIndex === fileName.length - 1) {
    return null;
  }

  const extension = fileName.slice(dotIndex + 1).toLowerCase();
  return (EXECUTABLE_DROP_EXTENSIONS as readonly string[]).includes(extension)
    ? extension as ExecutableDropExtension
    : null;
}

export function isExecutableDropTarget(path: string): boolean {
  return getExecutableDropExtension(path) !== null;
}
