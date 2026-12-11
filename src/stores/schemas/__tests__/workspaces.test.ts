// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { describe, expect, it } from 'vitest';
import { parseWorkspaces, WORKSPACES_SCHEMA_VERSION } from '@/stores/schemas/workspaces';

function tab(id: string, path: string) {
  return {
    id,
    name: path,
    path,
    type: 'directory',
    paneWidth: 100,
    filterQuery: '',
  };
}

describe('parseWorkspaces true dual compatibility', () => {
  it('loads v6 data without secondary fields', () => {
    const parsed = parseWorkspaces([{
      id: 0,
      isPrimary: true,
      isCurrent: true,
      name: 'primary',
      actions: [],
      tabGroups: [[tab('top-1', 'C:/Top'), tab('bottom-1', 'D:/Bottom')]],
      currentTabGroupIndex: 0,
      currentTabIndex: 1,
    }]);

    expect(parsed?.[0]?.tabGroups[0]?.map(entry => entry.id)).toEqual(['top-1', 'bottom-1']);
    expect(parsed?.[0]?.secondaryTabGroups).toEqual([]);
    expect(parsed?.[0]?.activePaneIndex).toBe(0);
  });

  it('loads v7 data with a secondary strip and clamps its index', () => {
    const parsed = parseWorkspaces([{
      id: 0,
      isPrimary: true,
      isCurrent: true,
      name: 'primary',
      actions: [],
      tabGroups: [[tab('top-1', 'C:/Top')]],
      currentTabGroupIndex: 0,
      currentTabIndex: 0,
      secondaryTabGroups: [[tab('bottom-1', 'D:/One')], [tab('bottom-2', 'D:/Two')]],
      secondaryCurrentTabGroupIndex: 99,
      activePaneIndex: 1,
    }]);

    expect(parsed?.[0]?.secondaryTabGroups?.map(group => group[0].id)).toEqual(['bottom-1', 'bottom-2']);
    expect(parsed?.[0]?.secondaryCurrentTabGroupIndex).toBe(1);
    expect(parsed?.[0]?.activePaneIndex).toBe(1);
  });

  it('keeps a tab alias and drops an empty one', () => {
    const parsed = parseWorkspaces([{
      id: 0,
      isPrimary: true,
      isCurrent: true,
      name: 'primary',
      actions: [],
      tabGroups: [
        [{
          ...tab('top-1', 'D:/ONYX'),
          alias: '  Work  ',
        }],
        [{
          ...tab('top-2', 'D:/TLV'),
          alias: '   ',
        }],
      ],
      currentTabGroupIndex: 0,
      currentTabIndex: 0,
      secondaryTabGroups: [[{
        ...tab('bottom-1', 'D:/Sigma'),
        alias: 'Sigma',
      }]],
      secondaryCurrentTabGroupIndex: 0,
      activePaneIndex: 0,
    }]);

    expect(parsed?.[0]?.tabGroups[0]?.[0]?.alias).toBe('Work');
    expect(parsed?.[0]?.tabGroups[1]?.[0]?.alias).toBeUndefined();
    expect(parsed?.[0]?.secondaryTabGroups?.[0]?.[0]?.alias).toBe('Sigma');
  });

  it('keeps schema version 1 so v6 can still read v7 files', () => {
    expect(WORKSPACES_SCHEMA_VERSION).toBe(1);
  });
});
