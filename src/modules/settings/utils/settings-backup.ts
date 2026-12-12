// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

/**
 * Settings-only backup bundle: one JSON file carrying the settings
 * stores verbatim, so moving to another machine keeps every setting
 * (preferences, layout default, dual panes, shortcuts, theme,
 * grouping, extension settings).
 *
 * Tabs/workspaces and favorites/tags/history are deliberately NOT
 * backed up: they are path-based, and another machine has different
 * drives and folders, so restoring them there is wrong. Importing an
 * old v1 bundle that still contains them applies only the settings
 * part and reports the path-based data as skipped; the current
 * machine's tabs are never touched.
 */
export const SETTINGS_BACKUP_FORMAT = 'sigma-settings-backup';
export const SETTINGS_BACKUP_VERSION = 2;

/** Settings files included in a backup, by bundle key. */
export const SETTINGS_BACKUP_FILES = {
  userSettings: 'user-settings.json',
  extensions: 'user-extensions.json',
} as const;

export type SettingsBackupFileKey = keyof typeof SETTINGS_BACKUP_FILES;

/** Path-based keys present in old v1 bundles; always skipped on import. */
export const SETTINGS_BACKUP_SKIPPED_KEYS = ['workspaces', 'userStats'] as const;

export interface SettingsBackupBundle {
  format: typeof SETTINGS_BACKUP_FORMAT;
  version: number;
  appVersion: string;
  exportedAt: string;
  files: Partial<Record<SettingsBackupFileKey, unknown>>;
  /** Path-based keys found in an old bundle and skipped (not exported). */
  skippedKeys?: string[];
}

export interface SettingsBackupSummary {
  exportedAt: string;
  appVersion: string;
  fileKeys: SettingsBackupFileKey[];
  settingsSectionCount: number;
  hasExtensionSettings: boolean;
  /** Tabs/favorites from an old bundle that import will skip. */
  skippedTabCount: number;
  skippedFavoriteCount: number;
}

export function createSettingsBackupBundle(
  files: Partial<Record<string, unknown>>,
  appVersion: string,
  exportedAt: Date = new Date(),
): SettingsBackupBundle {
  // Settings only, even if the caller hands over every store: tabs and
  // favorites are path-based and must not travel to another machine.
  const settingsFiles: SettingsBackupBundle['files'] = {};

  for (const key of Object.keys(SETTINGS_BACKUP_FILES) as SettingsBackupFileKey[]) {
    if (files[key] !== undefined) {
      settingsFiles[key] = files[key];
    }
  }

  return {
    format: SETTINGS_BACKUP_FORMAT,
    version: SETTINGS_BACKUP_VERSION,
    appVersion,
    exportedAt: exportedAt.toISOString(),
    files: settingsFiles,
  };
}

export function settingsBackupFileName(exportedAt: Date = new Date()): string {
  function pad(value: number): string {
    return String(value).padStart(2, '0');
  }

  const stamp = [
    exportedAt.getFullYear(),
    pad(exportedAt.getMonth() + 1),
    pad(exportedAt.getDate()),
  ].join('') + `-${pad(exportedAt.getHours())}${pad(exportedAt.getMinutes())}`;

  return `sigma-backup-${stamp}.json`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseSettingsBackupBundle(text: string): SettingsBackupBundle {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  }
  catch {
    throw new Error('invalid-backup-json');
  }

  if (!isRecord(parsed) || parsed.format !== SETTINGS_BACKUP_FORMAT) {
    throw new Error('invalid-backup-format');
  }

  if (typeof parsed.version !== 'number' || parsed.version > SETTINGS_BACKUP_VERSION) {
    throw new Error('unsupported-backup-version');
  }

  if (!isRecord(parsed.files)) {
    throw new Error('invalid-backup-files');
  }

  const parsedFiles: Record<string, unknown> = parsed.files;

  const files: SettingsBackupBundle['files'] = {};

  for (const key of Object.keys(SETTINGS_BACKUP_FILES) as SettingsBackupFileKey[]) {
    if (key in parsedFiles) {
      if (!isRecord(parsedFiles[key])) {
        throw new Error('invalid-backup-files');
      }

      files[key] = parsedFiles[key];
    }
  }

  if (Object.keys(files).length === 0) {
    throw new Error('invalid-backup-files');
  }

  // Old v1 bundles also carried tabs/favorites. Keep their counts for
  // the import summary, but never apply them on this machine.
  const skippedKeys = SETTINGS_BACKUP_SKIPPED_KEYS.filter(key => key in parsedFiles);
  const bundle: SettingsBackupBundle = {
    format: SETTINGS_BACKUP_FORMAT,
    version: parsed.version,
    appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : '',
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : '',
    files,
  };

  if (skippedKeys.length > 0) {
    bundle.skippedKeys = [...skippedKeys];
    skippedCounts.set(bundle, {
      tabs: countTabs(parsedFiles.workspaces),
      favorites: countFavorites(parsedFiles.userStats),
    });
  }

  return bundle;
}

const skippedCounts = new WeakMap<SettingsBackupBundle, {
  tabs: number;
  favorites: number;
}>();

function countTabs(workspacesFile: unknown): number {
  if (!isRecord(workspacesFile) || !Array.isArray(workspacesFile.workspaces)) {
    return 0;
  }

  let count = 0;

  for (const workspace of workspacesFile.workspaces) {
    if (!isRecord(workspace)) {
      continue;
    }

    for (const stripKey of ['tabGroups', 'secondaryTabGroups']) {
      const groups = workspace[stripKey];

      if (Array.isArray(groups)) {
        for (const group of groups) {
          // A tab group is an array of tabs (one per split pane).
          if (Array.isArray(group)) {
            count += group.length;
          }
        }
      }
    }
  }

  return count;
}

function countFavorites(userStatsFile: unknown): number {
  if (!isRecord(userStatsFile)) {
    return 0;
  }

  // Favorites live under a few historical key shapes; count any array
  // whose key mentions favorites, at the top level of the stats store.
  let count = 0;

  for (const [key, value] of Object.entries(userStatsFile)) {
    if (/favorite/i.test(key) && Array.isArray(value)) {
      count += value.length;
    }
  }

  return count;
}

export function summarizeSettingsBackup(bundle: SettingsBackupBundle): SettingsBackupSummary {
  const skipped = skippedCounts.get(bundle);

  return {
    exportedAt: bundle.exportedAt,
    appVersion: bundle.appVersion,
    fileKeys: Object.keys(bundle.files) as SettingsBackupFileKey[],
    settingsSectionCount: isRecord(bundle.files.userSettings)
      ? Object.keys(bundle.files.userSettings).length
      : 0,
    hasExtensionSettings: bundle.files.extensions !== undefined,
    skippedTabCount: skipped?.tabs ?? 0,
    skippedFavoriteCount: skipped?.favorites ?? 0,
  };
}
