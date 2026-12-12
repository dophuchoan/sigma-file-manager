// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

/**
 * Full settings backup bundle: one JSON file carrying every persisted
 * user-data store verbatim, so moving to another machine keeps all
 * settings, tabs (both dual panes, aliases), favorites/tags/history and
 * extension settings. Caches, thumbnails and logs are not user data and
 * are excluded. Store contents are kept as parsed JSON exactly as the
 * LazyStore files hold them; import writes them back unchanged, so a
 * round-trip is lossless.
 */
export const SETTINGS_BACKUP_FORMAT = 'sigma-settings-backup';
export const SETTINGS_BACKUP_VERSION = 1;

/** Persisted user-data files included in a backup, by bundle key. */
export const SETTINGS_BACKUP_FILES = {
  userSettings: 'user-settings.json',
  workspaces: 'user-workspaces.json',
  userStats: 'user-stats.json',
  extensions: 'user-extensions.json',
} as const;

export type SettingsBackupFileKey = keyof typeof SETTINGS_BACKUP_FILES;

export interface SettingsBackupBundle {
  format: typeof SETTINGS_BACKUP_FORMAT;
  version: number;
  appVersion: string;
  exportedAt: string;
  files: Partial<Record<SettingsBackupFileKey, unknown>>;
}

export interface SettingsBackupSummary {
  exportedAt: string;
  appVersion: string;
  fileKeys: SettingsBackupFileKey[];
  tabCount: number;
  favoriteCount: number;
  settingsSectionCount: number;
}

export function createSettingsBackupBundle(
  files: Partial<Record<SettingsBackupFileKey, unknown>>,
  appVersion: string,
  exportedAt: Date = new Date(),
): SettingsBackupBundle {
  return {
    format: SETTINGS_BACKUP_FORMAT,
    version: SETTINGS_BACKUP_VERSION,
    appVersion,
    exportedAt: exportedAt.toISOString(),
    files,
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

  const files: SettingsBackupBundle['files'] = {};

  for (const key of Object.keys(SETTINGS_BACKUP_FILES) as SettingsBackupFileKey[]) {
    if (key in parsed.files) {
      if (!isRecord(parsed.files[key])) {
        throw new Error('invalid-backup-files');
      }

      files[key] = parsed.files[key];
    }
  }

  if (Object.keys(files).length === 0) {
    throw new Error('invalid-backup-files');
  }

  return {
    format: SETTINGS_BACKUP_FORMAT,
    version: parsed.version,
    appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : '',
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : '',
    files,
  };
}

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
  return {
    exportedAt: bundle.exportedAt,
    appVersion: bundle.appVersion,
    fileKeys: Object.keys(bundle.files) as SettingsBackupFileKey[],
    tabCount: countTabs(bundle.files.workspaces),
    favoriteCount: countFavorites(bundle.files.userStats),
    settingsSectionCount: isRecord(bundle.files.userSettings)
      ? Object.keys(bundle.files.userSettings).length
      : 0,
  };
}
