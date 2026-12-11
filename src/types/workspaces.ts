// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import type { DirEntry } from '@/types/dir-entry';

export type Workspace = {
  id: number;
  isPrimary: boolean;
  isCurrent: boolean;
  name: string;
  actions: TabAction[];
  tabGroups: TabGroup[];
  currentTabGroupIndex: number;
  currentTabIndex: number;
  // True-dual (OneCommander style): the bottom pane owns an independent
  // tab strip. These fields are additive: builds without true dual
  // (v6 and earlier) ignore them on load and keep showing the top pane
  // from `tabGroups`, so no schema version bump is needed.
  secondaryTabGroups?: TabGroup[];
  secondaryCurrentTabGroupIndex?: number;
  // 0 = top/primary pane, 1 = bottom/secondary pane (true dual only).
  activePaneIndex?: number;
};

/** 0 = top (primary) pane, 1 = bottom (secondary) pane in true dual. */
export type DualPaneIndex = 0 | 1;

export type Tab = {
  id: string;
  name: string;
  // OneCommander-style tab alias: display name only, never renames the
  // folder. Additive field; older builds ignore it. Kept while the tab
  // navigates to other folders; empty/absent = current folder name.
  alias?: string;
  path: string;
  type: 'directory' | 'file' | 'search';
  paneWidth: number;
  filterQuery: string;
  dirEntries: DirEntry[];
  selectedDirEntries: DirEntry[];
};

export type TabGroup = Tab[];

export type TabAction = {
  name: string;
  path: string;
};
