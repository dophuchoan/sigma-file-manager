// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { normalizePathForComparison, replacePathPrefix } from '@/utils/file-operation-paths';
import { isRecord } from '@/stores/schemas/schema-utils';
import { isListSortColumn } from '@/modules/navigator/components/file-browser/utils/file-browser-sort-columns';
import {
  isNavigatorGrouping,
  type ListSortColumn,
  type ListSortDirection,
  type NavigatorFolderLayoutName,
  type NavigatorFolderSettings,
  type NavigatorGrouping,
  type NavigatorLayout,
  type UserSettingsNavigator,
} from '@/types/user-settings';

export type NavigatorOptionsTarget = 'global' | { folder: string };

export type NavigatorFolderSettingsPatch = Partial<NavigatorFolderSettings>;

const NAVIGATOR_FOLDER_SETTING_FIELDS = {
  layout: true,
  listSortColumn: true,
  listSortDirection: true,
  gridSortColumn: true,
  gridSortDirection: true,
  showHiddenFiles: true,
  grouping: true,
} satisfies Record<keyof NavigatorFolderSettings, true>;

const NAVIGATOR_FOLDER_SETTING_KEYS = Object.keys(
  NAVIGATOR_FOLDER_SETTING_FIELDS,
) as Array<keyof NavigatorFolderSettings>;

export type StoredNavigatorFolderSettingsMap = Record<string, Record<string, unknown>>;

export function getNavigatorFolderLayoutName(
  layoutName: NavigatorLayout['type']['name'],
): NavigatorFolderLayoutName {
  if (layoutName === 'grid' || layoutName === 'columns') {
    return layoutName;
  }

  return 'list';
}

export function toNavigatorFolderLayoutType(
  layoutName: NavigatorFolderLayoutName,
): NavigatorLayout['type'] {
  const titleByLayoutName = {
    list: 'listLayout',
    grid: 'gridLayout',
    columns: 'columnsLayout',
  } as const;

  return {
    title: titleByLayoutName[layoutName],
    name: layoutName,
  };
}

function isListSortDirection(value: unknown): value is ListSortDirection {
  return value === 'asc' || value === 'desc';
}

function isNavigatorFolderLayoutName(value: unknown): value is NavigatorFolderLayoutName {
  return value === 'list' || value === 'grid' || value === 'columns';
}

function resolveFolderLayoutName(value: unknown, fallback: NavigatorFolderLayoutName): NavigatorFolderLayoutName {
  if (value === 'compact-list') {
    return 'list';
  }

  if (isNavigatorFolderLayoutName(value)) {
    return value;
  }

  return fallback;
}

function resolveSortColumn(
  value: unknown,
  fallback: ListSortColumn | null,
): ListSortColumn | null {
  if (value === undefined) {
    return fallback;
  }

  if (value === null) {
    return null;
  }

  if (typeof value === 'string' && isListSortColumn(value)) {
    return value;
  }

  return fallback;
}

function resolveSortDirection(value: unknown, fallback: ListSortDirection): ListSortDirection {
  return isListSortDirection(value) ? value : fallback;
}

function resolveBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function resolveGrouping(value: unknown, fallback: NavigatorGrouping): NavigatorGrouping {
  return isNavigatorGrouping(value) ? value : fallback;
}

export function createNavigatorFolderSettingsSnapshot(
  navigator: UserSettingsNavigator,
): NavigatorFolderSettings {
  return {
    layout: getNavigatorFolderLayoutName(navigator.layout.type.name),
    listSortColumn: navigator.listSortColumn,
    listSortDirection: navigator.listSortDirection,
    gridSortColumn: navigator.gridSortColumn,
    gridSortDirection: navigator.gridSortDirection,
    showHiddenFiles: navigator.showHiddenFiles,
    grouping: navigator.grouping,
  };
}

function mergeFolderSettingsWithGlobal(
  folderSettings: Record<string, unknown>,
  navigator: UserSettingsNavigator,
): NavigatorFolderSettings {
  const globalSnapshot = createNavigatorFolderSettingsSnapshot(navigator);

  return {
    layout: resolveFolderLayoutName(folderSettings.layout, globalSnapshot.layout),
    listSortColumn: resolveSortColumn(folderSettings.listSortColumn, globalSnapshot.listSortColumn),
    listSortDirection: resolveSortDirection(folderSettings.listSortDirection, globalSnapshot.listSortDirection),
    gridSortColumn: resolveSortColumn(folderSettings.gridSortColumn, globalSnapshot.gridSortColumn),
    gridSortDirection: resolveSortDirection(folderSettings.gridSortDirection, globalSnapshot.gridSortDirection),
    showHiddenFiles: resolveBoolean(folderSettings.showHiddenFiles, globalSnapshot.showHiddenFiles),
    grouping: resolveGrouping(folderSettings.grouping, globalSnapshot.grouping),
  };
}

export function getStoredNavigatorFolderSettingsMap(
  navigator: UserSettingsNavigator,
): StoredNavigatorFolderSettingsMap {
  if (!isRecord(navigator.folderSettings)) {
    return {};
  }

  const storedMap: StoredNavigatorFolderSettingsMap = {};

  for (const [path, folderSettings] of Object.entries(navigator.folderSettings)) {
    if (!isRecord(folderSettings)) {
      continue;
    }

    const comparisonPath = normalizePathForComparison(path);

    if (!comparisonPath) {
      continue;
    }

    storedMap[comparisonPath] = folderSettings;
  }

  return storedMap;
}

function lookupStoredNavigatorFolderSettings(
  navigator: UserSettingsNavigator,
  path: string,
): Record<string, unknown> | null {
  const comparisonPath = normalizePathForComparison(path);

  if (!comparisonPath || !isRecord(navigator.folderSettings)) {
    return null;
  }

  const directMatch = navigator.folderSettings[comparisonPath];

  if (isRecord(directMatch)) {
    return directMatch;
  }

  for (const [storedPath, folderSettings] of Object.entries(navigator.folderSettings)) {
    if (!isRecord(folderSettings)) {
      continue;
    }

    if (normalizePathForComparison(storedPath) === comparisonPath) {
      return folderSettings;
    }
  }

  return null;
}

export function navigatorFolderSettingsDifferFromDefaults(
  effective: NavigatorFolderSettings,
  defaults: NavigatorFolderSettings,
): boolean {
  return NAVIGATOR_FOLDER_SETTING_KEYS.some(key => effective[key] !== defaults[key]);
}

export function createNavigatorFolderSettingsOverrideSnapshot(
  navigator: UserSettingsNavigator,
  path: string,
  patch: NavigatorFolderSettingsPatch,
): Record<string, unknown> | null {
  const writeSnapshot = createNavigatorFolderSettingsWriteSnapshot(navigator, path, patch);
  const effective = mergeFolderSettingsWithGlobal(writeSnapshot, navigator);
  const defaults = createNavigatorFolderSettingsSnapshot(navigator);
  const overrides: Record<string, unknown> = {};

  for (const key of NAVIGATOR_FOLDER_SETTING_KEYS) {
    // An explicitly chosen layout is always stored, even when it equals
    // the global default: in true dual the pane default (top Columns /
    // bottom List) must not override a layout the user picked for this
    // folder, which only works if the choice stays explicit.
    if (effective[key] !== defaults[key]
      || (key === 'layout' && isNavigatorFolderLayoutName(writeSnapshot.layout))) {
      overrides[key] = effective[key];
    }
  }

  return Object.keys(overrides).length > 0 ? overrides : null;
}

export function hasNavigatorFolderSettings(
  navigator: UserSettingsNavigator,
  path: string,
): boolean {
  const storedSettings = lookupStoredNavigatorFolderSettings(navigator, path);

  if (!storedSettings) {
    return false;
  }

  return navigatorFolderSettingsDifferFromDefaults(
    mergeFolderSettingsWithGlobal(storedSettings, navigator),
    createNavigatorFolderSettingsSnapshot(navigator),
  );
}

/**
 * Layout is inherited from the nearest ancestor folder that has an explicit
 * layout override. Without this, choosing Columns (or Grid) for a folder and
 * then double-clicking into a subfolder silently reverted to the global
 * layout, because the subfolder itself has no override. An explicit layout
 * on the folder itself (or a nearer ancestor) always wins, so choosing
 * List/Grid inside a Columns subtree still works.
 */
function lookupInheritedNavigatorFolderLayout(
  navigator: UserSettingsNavigator,
  path: string,
): NavigatorFolderLayoutName | null {
  const comparisonPath = normalizePathForComparison(path);

  if (!comparisonPath || !isRecord(navigator.folderSettings)) {
    return null;
  }

  let inheritedLayout: NavigatorFolderLayoutName | null = null;
  let inheritedDepth = -1;

  for (const [storedPath, folderSettings] of Object.entries(navigator.folderSettings)) {
    if (!isRecord(folderSettings) || !isNavigatorFolderLayoutName(folderSettings.layout)) {
      continue;
    }

    const storedComparisonPath = normalizePathForComparison(storedPath);
    const ancestorPrefix = storedComparisonPath.endsWith('/')
      ? storedComparisonPath
      : `${storedComparisonPath}/`;
    const isSelfOrAncestor = comparisonPath === storedComparisonPath
      || comparisonPath.startsWith(ancestorPrefix);

    if (isSelfOrAncestor && storedComparisonPath.length > inheritedDepth) {
      inheritedLayout = folderSettings.layout;
      inheritedDepth = storedComparisonPath.length;
    }
  }

  return inheritedLayout;
}

export function resolveNavigatorFolderSettings(
  navigator: UserSettingsNavigator,
  path: string,
): NavigatorFolderSettings {
  const storedSettings = lookupStoredNavigatorFolderSettings(navigator, path);
  const inheritedLayout = lookupInheritedNavigatorFolderLayout(navigator, path);

  if (!storedSettings) {
    const snapshot = createNavigatorFolderSettingsSnapshot(navigator);

    return inheritedLayout
      ? {
          ...snapshot,
          layout: inheritedLayout,
        }
      : snapshot;
  }

  const merged = mergeFolderSettingsWithGlobal(storedSettings, navigator);

  // The folder's own explicit layout wins; only fill in from an ancestor
  // when this folder's stored settings carry no layout of their own.
  if (!isNavigatorFolderLayoutName(storedSettings.layout) && inheritedLayout) {
    return {
      ...merged,
      layout: inheritedLayout,
    };
  }

  return merged;
}

/**
 * Layout rendered by one pane. True dual panes are independent: an
 * explicit layout chosen for the folder (or inherited from an ancestor)
 * always wins in either pane, so the bottom pane honors Columns and the
 * top pane honors List/Grid. Only when the folder has no explicit layout
 * does the dual preset default apply (top Columns, bottom List); outside
 * dual the global layout applies as before.
 */
export function resolveNavigatorPaneLayout(
  navigator: UserSettingsNavigator,
  path: string,
  paneIndex: number,
  dualLayout: boolean,
): NavigatorFolderLayoutName {
  const explicitLayout = lookupInheritedNavigatorFolderLayout(navigator, path);

  if (explicitLayout) {
    return explicitLayout;
  }

  if (dualLayout && !navigator.layoutDefaultExplicit) {
    return paneIndex === 0 ? 'columns' : 'list';
  }

  return resolveNavigatorFolderSettings(navigator, path).layout;
}

export function createNavigatorFolderSettingsWriteSnapshot(
  navigator: UserSettingsNavigator,
  path: string,
  patch: NavigatorFolderSettingsPatch,
): Record<string, unknown> {
  const storedSettings = lookupStoredNavigatorFolderSettings(navigator, path) ?? {};

  return {
    ...storedSettings,
    ...patch,
  };
}

function folderSettingsKeyExists(
  folderSettings: StoredNavigatorFolderSettingsMap,
  path: string,
  excludedPath: string,
): boolean {
  const comparablePath = normalizePathForComparison(path);
  const comparableExcludedPath = normalizePathForComparison(excludedPath);

  return Object.keys(folderSettings).some((existingPath) => {
    const comparableExistingPath = normalizePathForComparison(existingPath);
    return comparableExistingPath === comparablePath
      && comparableExistingPath !== comparableExcludedPath;
  });
}

export function remapNavigatorFolderSettingsPaths(
  folderSettings: StoredNavigatorFolderSettingsMap,
  oldPath: string,
  newPath: string,
): StoredNavigatorFolderSettingsMap | null {
  let didChange = false;
  const nextMap: StoredNavigatorFolderSettingsMap = {};

  for (const [path, settings] of Object.entries(folderSettings)) {
    const remappedPath = replacePathPrefix(path, oldPath, newPath);

    if (remappedPath === null || remappedPath === path) {
      nextMap[path] = settings;
      continue;
    }

    didChange = true;

    if (folderSettingsKeyExists(folderSettings, remappedPath, path)) {
      continue;
    }

    nextMap[remappedPath] = settings;
  }

  return didChange ? nextMap : null;
}

export function removeNavigatorFolderSettingsPaths(
  folderSettings: StoredNavigatorFolderSettingsMap,
  deletedPaths: string[],
): StoredNavigatorFolderSettingsMap | null {
  const deletedPrefixes = deletedPaths
    .map(path => normalizePathForComparison(path))
    .filter(path => path.length > 0);

  if (deletedPrefixes.length === 0) {
    return null;
  }

  let didChange = false;
  const nextMap: StoredNavigatorFolderSettingsMap = {};

  for (const [path, settings] of Object.entries(folderSettings)) {
    const comparisonPath = normalizePathForComparison(path);
    const isDeleted = deletedPrefixes.some(deletedPath => (
      comparisonPath === deletedPath || comparisonPath.startsWith(`${deletedPath}/`)
    ));

    if (isDeleted) {
      didChange = true;
      continue;
    }

    nextMap[path] = settings;
  }

  return didChange ? nextMap : null;
}
