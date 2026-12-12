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
  it('round-trips every store verbatim', () => {
    const bundle = createSettingsBackupBundle(files, '2.3.0', new Date('2026-12-12T07:52:00Z'));
    const parsed = parseSettingsBackupBundle(JSON.stringify(bundle));

    expect(parsed.files).toEqual(files);
    expect(parsed.appVersion).toBe('2.3.0');
    expect(parsed.exportedAt).toBe('2026-12-12T07:52:00.000Z');
  });

  it('summarizes tabs across both panes and favorites', () => {
    const summary = summarizeSettingsBackup(createSettingsBackupBundle(files, '2.3.0'));

    expect(summary.tabCount).toBe(3);
    expect(summary.favoriteCount).toBe(1);
    expect(summary.settingsSectionCount).toBe(2);
    expect(summary.fileKeys).toHaveLength(4);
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
