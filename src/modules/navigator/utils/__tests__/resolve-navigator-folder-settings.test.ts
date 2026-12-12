// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import type { NavigatorFolderSettings, UserSettingsNavigator } from '@/types/user-settings';
import { normalizePathForComparison } from '@/utils/file-operation-paths';
import * as pathComparisonCache from '@/utils/path-comparison-volume-cache';
import {
  createNavigatorFolderSettingsSnapshot,
  createNavigatorFolderSettingsWriteSnapshot,
  getStoredNavigatorFolderSettingsMap,
  hasNavigatorFolderSettings,
  remapNavigatorFolderSettingsPaths,
  removeNavigatorFolderSettingsPaths,
  createNavigatorFolderSettingsOverrideSnapshot,
  resolveNavigatorFolderSettings,
  resolveNavigatorPaneLayout,
} from '../resolve-navigator-folder-settings';

function createNavigator(overrides: Partial<UserSettingsNavigator> = {}): UserSettingsNavigator {
  return {
    lastTabCloseBehavior: 'createDefaultTab',
    defaultDirectory: {
      kind: 'userHome',
      customPath: '',
    },
    boldActiveTabTitle: false,
    splitViewMode: 'split',
    splitOrientation: 'vertical',
    dualLayout: false,
    layout: {
      type: {
        title: 'listLayout',
        name: 'list',
      },
      dirItemOptions: {
        title: { height: 32 },
        directory: { height: 48 },
        file: { height: 48 },
      },
    },
    infoPanel: {
      show: false,
      dynamicSize: false,
      widthPx: null,
      previewHeightPx: null,
      showFullSizeImagePreview: false,
      muteVideoPreviewByDefault: false,
      autoplayVideoPreview: false,
      autoPreviewFileTypes: {
        image: true,
        video: true,
        audio: true,
        pdf: true,
        text: true,
      },
      autoPreviewMaxSizeMb: 25,
    },
    navigationPanel: {
      show: false,
      widthPx: null,
    },
    showHiddenFiles: false,
    folderSettings: {},
    folderIconTheme: 'sigma',
    fileIconTheme: 'sigma',
    listColumnVisibility: {
      kind: true,
      links: false,
      linkTarget: false,
      linkStatus: false,
      items: true,
      size: true,
      modified: true,
      created: false,
      tags: false,
    },
    listColumnFillWidth: true,
    listColumnWidths: {},
    listColumnFlexWeights: {},
    listColumnOrder: ['items', 'size', 'modified', 'created', 'tags', 'kind', 'links', 'linkStatus'],
    listSortColumn: null,
    listSortDirection: 'asc',
    gridSortColumn: 'name',
    gridSortDirection: 'asc',
    enableBoxSelection: false,
    increaseFileViewGaps: false,
    grouping: 'kind',
    ...overrides,
  };
}

function createFolderSettings(
  overrides: Partial<NavigatorFolderSettings> = {},
): NavigatorFolderSettings {
  return {
    layout: 'grid',
    listSortColumn: 'modified',
    listSortDirection: 'desc',
    gridSortColumn: 'size',
    gridSortDirection: 'asc',
    showHiddenFiles: true,
    grouping: 'modified',
    ...overrides,
  };
}

describe('resolve navigator folder settings', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns a global snapshot when the path has no folder settings', () => {
    const navigator = createNavigator({
      showHiddenFiles: true,
      listSortColumn: 'size',
    });

    expect(resolveNavigatorFolderSettings(navigator, 'C:/Users/aleks/Documents')).toEqual({
      layout: 'list',
      listSortColumn: 'size',
      listSortDirection: 'asc',
      gridSortColumn: 'name',
      gridSortDirection: 'asc',
      showHiddenFiles: true,
      grouping: 'kind',
    });
    expect(hasNavigatorFolderSettings(navigator, 'C:/Users/aleks/Documents')).toBe(false);
  });

  it('ignores a stored folder snapshot that matches the defaults', () => {
    const navigator = createNavigator({
      folderSettings: {
        'C:/Users/aleks/Documents': {
          layout: 'list',
          listSortColumn: null,
          listSortDirection: 'asc',
          gridSortColumn: 'name',
          gridSortDirection: 'asc',
          showHiddenFiles: false,
          grouping: 'kind',
        },
      },
    });

    expect(hasNavigatorFolderSettings(navigator, 'C:/Users/aleks/Documents')).toBe(false);
    expect(resolveNavigatorFolderSettings(navigator, 'C:/Users/aleks/Documents').layout).toBe('list');
  });

  it('counts an override when only one sort field differs from the default', () => {
    const navigator = createNavigator({
      folderSettings: {
        'C:/Users/aleks/Documents': {
          gridSortDirection: 'desc',
        } as unknown as NavigatorFolderSettings,
      },
    });

    expect(hasNavigatorFolderSettings(navigator, 'C:/Users/aleks/Documents')).toBe(true);
    expect(resolveNavigatorFolderSettings(navigator, 'C:/Users/aleks/Documents').gridSortDirection).toBe('desc');
  });

  it('resolves a matching folder snapshot without cloning the full navigator', () => {
    const folderSettings = createFolderSettings();
    const navigator = createNavigator({
      folderSettings: {
        'C:/Users/aleks/Documents': folderSettings,
      },
    });

    expect(resolveNavigatorFolderSettings(navigator, 'C:\\Users\\aleks\\Documents\\')).toEqual({
      layout: 'grid',
      listSortColumn: 'modified',
      listSortDirection: 'desc',
      gridSortColumn: 'size',
      gridSortDirection: 'asc',
      showHiddenFiles: true,
      grouping: 'modified',
    });
  });

  it('falls back to the current global value for invalid or missing folder fields', () => {
    const navigator = createNavigator({
      showHiddenFiles: true,
      splitViewMode: 'linked',
      listSortColumn: 'size',
      folderSettings: {
        'C:/Users/aleks/Documents': {
          layout: 'not-a-layout',
          showHiddenFiles: 'yes',
          listSortColumn: 'modified',
          grouping: 'name',
        } as unknown as NavigatorFolderSettings,
      },
    });

    const resolved = resolveNavigatorFolderSettings(navigator, 'C:/Users/aleks/Documents');

    expect(resolved.layout).toBe('list');
    expect(resolved.showHiddenFiles).toBe(true);
    expect(resolved.listSortColumn).toBe('modified');
    expect(resolved.grouping).toBe('kind');
  });

  it('resolves the columns layout from folder and global settings', () => {
    const folderNavigator = createNavigator({
      folderSettings: {
        'C:/Users/aleks/Documents': createFolderSettings({ layout: 'columns' }),
      },
    });

    expect(resolveNavigatorFolderSettings(folderNavigator, 'C:/Users/aleks/Documents').layout)
      .toBe('columns');

    const globalNavigator = createNavigator();
    globalNavigator.layout.type = {
      title: 'columnsLayout',
      name: 'columns',
    };

    expect(resolveNavigatorFolderSettings(globalNavigator, 'C:/Users/aleks').layout)
      .toBe('columns');
  });

  it('inherits the columns layout into subfolders when navigating deeper', () => {
    // Regression: choosing Columns for a folder, then double-clicking into
    // a subfolder (which has no override of its own) reverted to the global
    // list layout.
    const navigator = createNavigator({
      folderSettings: {
        'D:/work': { layout: 'columns' } as unknown as NavigatorFolderSettings,
      },
    });

    expect(resolveNavigatorFolderSettings(navigator, 'D:/work/project').layout).toBe('columns');
    expect(resolveNavigatorFolderSettings(navigator, 'D:/work/project/src').layout).toBe('columns');
    // Outside the subtree the global layout still applies.
    expect(resolveNavigatorFolderSettings(navigator, 'D:/other').layout).toBe('list');
    // A sibling sharing a name prefix is not a descendant.
    expect(resolveNavigatorFolderSettings(navigator, 'D:/workshop').layout).toBe('list');
  });

  it('lets the nearest explicit layout win over an inherited one', () => {
    const navigator = createNavigator({
      folderSettings: {
        'D:/work': { layout: 'columns' } as unknown as NavigatorFolderSettings,
        'D:/work/project': { layout: 'list' } as unknown as NavigatorFolderSettings,
        'D:/work/project/src': {
          showHiddenFiles: true,
        } as unknown as NavigatorFolderSettings,
      },
    });

    expect(resolveNavigatorFolderSettings(navigator, 'D:/work/project').layout).toBe('list');
    // Stored settings without a layout still inherit from the nearest ancestor.
    const inherited = resolveNavigatorFolderSettings(navigator, 'D:/work/project/src');
    expect(inherited.layout).toBe('list');
    expect(inherited.showHiddenFiles).toBe(true);
  });

  it('honors an explicit folder layout in either true-dual pane', () => {
    // Regression (v7): bottom pane menu showed Columns selected but the
    // pane rendered List because the dual preset coerced bottom Columns
    // to List and forced the top pane to Columns.
    const navigator = createNavigator({
      folderSettings: {
        'D:/bottom': { layout: 'columns' } as unknown as NavigatorFolderSettings,
        'D:/top': { layout: 'grid' } as unknown as NavigatorFolderSettings,
      },
    });

    expect(resolveNavigatorPaneLayout(navigator, 'D:/bottom', 1, true)).toBe('columns');
    expect(resolveNavigatorPaneLayout(navigator, 'D:/top', 0, true)).toBe('grid');
    // Inherited explicit layout wins in the bottom pane too.
    expect(resolveNavigatorPaneLayout(navigator, 'D:/bottom/sub', 1, true)).toBe('columns');
  });

  it('uses the dual preset default only without an explicit layout', () => {
    const navigator = createNavigator();

    expect(resolveNavigatorPaneLayout(navigator, 'D:/any', 0, true)).toBe('columns');
    expect(resolveNavigatorPaneLayout(navigator, 'D:/any', 1, true)).toBe('list');
    // Outside dual the global layout applies to both panes.
    expect(resolveNavigatorPaneLayout(navigator, 'D:/any', 0, false)).toBe('list');
    expect(resolveNavigatorPaneLayout(navigator, 'D:/any', 1, false)).toBe('list');
  });

  it('applies an explicitly saved default layout in the bottom dual pane', () => {
    const base = createNavigator();
    const navigator = createNavigator({
      layout: {
        ...base.layout,
        type: {
          title: 'columnsLayout',
          name: 'columns',
        },
      },
      layoutDefaultExplicit: true,
    });

    // Future folders without overrides open Columns in both panes.
    expect(resolveNavigatorPaneLayout(navigator, 'D:/future', 1, true)).toBe('columns');
    expect(resolveNavigatorPaneLayout(navigator, 'D:/future', 0, true)).toBe('columns');
  });

  it('stores an explicitly chosen layout even when it equals the global default', () => {
    const navigator = createNavigator();

    expect(createNavigatorFolderSettingsOverrideSnapshot(
      navigator,
      'D:/any',
      { layout: 'list' },
    )).toEqual({ layout: 'list' });
  });

  it('canonicalizes slashes and trailing slashes when looking up a path', () => {
    const folderSettings = createFolderSettings({ layout: 'grid' });
    const navigator = createNavigator({
      folderSettings: {
        'C:/Users/aleks/Documents': folderSettings,
      },
    });

    expect(resolveNavigatorFolderSettings(navigator, 'C:\\Users\\aleks\\Documents\\').layout).toBe('grid');
    expect(hasNavigatorFolderSettings(navigator, 'C:/Users/aleks/Documents/')).toBe(true);
  });

  it('drops non-object folder entries when reading the stored map', () => {
    const navigator = createNavigator({
      folderSettings: {
        'C:/valid': createFolderSettings(),
        'C:/invalid': 'nope',
      } as unknown as UserSettingsNavigator['folderSettings'],
    });

    expect(Object.keys(getStoredNavigatorFolderSettingsMap(navigator))).toEqual([
      normalizePathForComparison('C:/valid'),
    ]);
  });

  it('does not fill stored maps from current global values', () => {
    const navigator = createNavigator({
      showHiddenFiles: true,
      folderSettings: {
        'C:/Users/aleks/Documents': {
          layout: 'grid',
        } as unknown as NavigatorFolderSettings,
      },
    });

    expect(getStoredNavigatorFolderSettingsMap(navigator)).toEqual({
      [normalizePathForComparison('C:/Users/aleks/Documents')]: {
        layout: 'grid',
      },
    });
  });

  it('matches folder settings when only the Windows path case differs', () => {
    const folderSettings = createFolderSettings({ layout: 'grid' });
    const navigator = createNavigator({
      folderSettings: {
        'C:/Users/aleks/Documents': folderSettings,
      },
    });

    expect(resolveNavigatorFolderSettings(navigator, 'c:/users/aleks/documents').layout).toBe('grid');
    expect(hasNavigatorFolderSettings(navigator, 'c:\\USERS\\aleks\\Documents')).toBe(true);
  });

  it('creates a snapshot from the current global folder fields', () => {
    const navigator = createNavigator({
      showHiddenFiles: true,
      listSortColumn: 'size',
      layout: {
        type: {
          title: 'gridLayout',
          name: 'grid',
        },
        dirItemOptions: {
          title: { height: 32 },
          directory: { height: 48 },
          file: { height: 48 },
        },
      },
    });

    expect(createNavigatorFolderSettingsSnapshot(navigator)).toEqual({
      layout: 'grid',
      listSortColumn: 'size',
      listSortDirection: 'asc',
      gridSortColumn: 'name',
      gridSortDirection: 'asc',
      showHiddenFiles: true,
      grouping: 'kind',
    });
  });

  it('keeps compact-list inheriting by writing only the patched fields', () => {
    const navigator = createNavigator({
      layout: {
        type: {
          title: 'compactListLayout',
          name: 'compact-list',
        },
        dirItemOptions: {
          title: { height: 32 },
          directory: { height: 48 },
          file: { height: 48 },
        },
      },
    });

    expect(createNavigatorFolderSettingsWriteSnapshot(
      navigator,
      'C:/Users/aleks/Documents',
      { showHiddenFiles: true },
    )).toEqual({
      showHiddenFiles: true,
    });
  });

  it('builds a write snapshot from stored fields plus the patch', () => {
    const navigator = createNavigator({
      showHiddenFiles: false,
      folderSettings: {
        'C:/Users/aleks/Documents': {
          layout: 'grid',
          showHiddenFiles: true,
        } as unknown as NavigatorFolderSettings,
      },
    });

    expect(createNavigatorFolderSettingsWriteSnapshot(
      navigator,
      'C:/Users/aleks/Documents',
      { listSortColumn: 'size' },
    )).toEqual({
      layout: 'grid',
      showHiddenFiles: true,
      listSortColumn: 'size',
    });
  });

  it('remaps folder settings when a path is renamed', () => {
    const documentsSettings = createFolderSettings({ layout: 'grid' });
    const nestedSettings = createFolderSettings({ layout: 'list' });
    const otherSettings = { layout: 'grid' };
    const remapped = remapNavigatorFolderSettingsPaths(
      {
        'C:/Users/aleks/Old': documentsSettings,
        'C:/Users/aleks/Old/Nested': nestedSettings,
        'C:/Users/aleks/Other': otherSettings,
      },
      'C:\\Users\\aleks\\Old\\',
      'C:/Users/aleks/New',
    );

    expect(remapped).toEqual({
      'C:/Users/aleks/New': documentsSettings,
      'C:/Users/aleks/New/Nested': nestedSettings,
      'C:/Users/aleks/Other': otherSettings,
    });
  });

  it('updates the stored key when only letter case changes', () => {
    vi.spyOn(pathComparisonCache, 'shouldFoldPathCaseForComparison').mockReturnValue(true);
    const notesSettings = createFolderSettings({ layout: 'grid' });
    const remapped = remapNavigatorFolderSettingsPaths(
      {
        'c:/users/aleks/notes': notesSettings,
      },
      'C:/Users/aleks/Notes',
      'C:/Users/aleks/notes',
    );

    expect(remapped).toEqual({
      'C:/Users/aleks/notes': notesSettings,
    });
  });

  it('skips remapping onto a path that already has folder settings', () => {
    const sourceSettings = createFolderSettings({ layout: 'list' });
    const destinationSettings = createFolderSettings({ layout: 'grid' });
    const remapped = remapNavigatorFolderSettingsPaths(
      {
        'C:/Users/aleks/Old': sourceSettings,
        'C:/Users/aleks/New': destinationSettings,
      },
      'C:/Users/aleks/Old',
      'C:/Users/aleks/New',
    );

    expect(remapped).toEqual({
      'C:/Users/aleks/New': destinationSettings,
    });
  });

  it('removes folder settings for deleted paths and their children', () => {
    const remainingSettings = createFolderSettings({ layout: 'list' });
    const remaining = removeNavigatorFolderSettingsPaths(
      {
        'C:/Users/aleks/Deleted': createFolderSettings(),
        'C:/Users/aleks/Deleted/Nested': createFolderSettings(),
        'C:/Users/aleks/Keep': remainingSettings,
      },
      ['C:\\Users\\aleks\\Deleted'],
    );

    expect(remaining).toEqual({
      'C:/Users/aleks/Keep': remainingSettings,
    });
  });
});
