// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import {
  createSettingsBackupBundle,
  parseSettingsBackupBundle,
  settingsBackupFileName,
  summarizeSettingsBackup,
} from '../settings-backup';

const files = {
  userSettings: {
    theme: 'dark',
    navigator: { dualLayout: true },
  },
  workspaces: {
    workspaces: [{
      tabGroups: [[{
        path: 'D:/a',
        alias: 'Alpha',
      }], [{ path: 'D:/b' }]],
      secondaryTabGroups: [[{ path: 'D:/c' }]],
    }],
  },
  userStats: {
    favorites: [{
      path: 'D:/a',
      alias: 'Alpha',
    }],
    taggedItems: [],
  },
  extensions: { enabled: ['sigma.clipboard'] },
};

describe('settings backup', () => {
  it('exports settings only, never tabs or favorites', () => {
    const bundle = createSettingsBackupBundle(files, '2.3.0', new Date('2026-12-12T07:52:00Z'));
    const parsed = parseSettingsBackupBundle(JSON.stringify(bundle));

    expect(parsed.files).toEqual({
      userSettings: files.userSettings,
      extensions: files.extensions,
    });
    expect(JSON.stringify(bundle)).not.toContain('workspaces');
    expect(JSON.stringify(bundle)).not.toContain('D:/a');
    expect(parsed.appVersion).toBe('2.3.0');
    expect(parsed.exportedAt).toBe('2026-12-12T07:52:00.000Z');
  });

  it('summarizes settings sections and extension settings', () => {
    const summary = summarizeSettingsBackup(createSettingsBackupBundle(files, '2.3.0'));

    expect(summary.settingsSectionCount).toBe(2);
    expect(summary.hasExtensionSettings).toBe(true);
    expect(summary.skippedTabCount).toBe(0);
    expect(summary.skippedFavoriteCount).toBe(0);
    expect(summary.fileKeys).toEqual(['userSettings', 'extensions']);
  });

  it('imports old v1 bundles settings-only, skipping tabs and favorites', () => {
    const parsed = parseSettingsBackupBundle(JSON.stringify({
      format: 'sigma-settings-backup',
      version: 1,
      appVersion: '2.3.0',
      exportedAt: '2026-12-12T07:52:00.000Z',
      files,
    }));

    expect(parsed.files).toEqual({
      userSettings: files.userSettings,
      extensions: files.extensions,
    });
    expect(parsed.skippedKeys).toEqual(['workspaces', 'userStats']);

    const summary = summarizeSettingsBackup(parsed);
    expect(summary.skippedTabCount).toBe(3);
    expect(summary.skippedFavoriteCount).toBe(1);
    expect(summary.settingsSectionCount).toBe(2);
  });

  it('rejects non-backup and future-version files', () => {
    expect(() => parseSettingsBackupBundle('not json')).toThrow('invalid-backup-json');
    expect(() => parseSettingsBackupBundle('{"format":"other"}')).toThrow('invalid-backup-format');
    expect(() => parseSettingsBackupBundle(JSON.stringify({
      format: 'sigma-settings-backup',
      version: 99,
      files,
    }))).toThrow('unsupported-backup-version');
    expect(() => parseSettingsBackupBundle(JSON.stringify({
      format: 'sigma-settings-backup',
      version: 1,
      files: {},
    }))).toThrow('invalid-backup-files');
  });

  it('names the export file with a timestamp', () => {
    expect(settingsBackupFileName(new Date(2026, 11, 12, 7, 52))).toBe('sigma-backup-20261212-0752.json');
  });
});
