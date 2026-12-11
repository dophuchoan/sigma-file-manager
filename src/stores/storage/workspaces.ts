// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { LazyStore } from '@tauri-apps/plugin-store';
import { defineStore } from 'pinia';
import { ref, watch, computed, markRaw } from 'vue';
import { useDebounceFn } from '@vueuse/core';
import { useI18n } from 'vue-i18n';
import router from '@/router';
import { toast, ToastStatic } from '@/components/ui/toaster';
import { useNavigatorStore } from '@/stores/runtime/navigator';
import { useUserPathsStore } from '@/stores/storage/user-paths';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { UI_CONSTANTS } from '@/constants';
import clone from '@/utils/clone';
import {
  createMovedPathResolver,
  remapDirEntry,
  replacePathPrefix,
} from '@/utils/file-operation-paths';
import normalizePath, { canonicalizePath, getPathDisplayName } from '@/utils/normalize-path';
import {
  isVirtualLocationPath,
  resolveDirEntry,
  resolveDirectoryContents,
} from '@/utils/virtual-locations';
import { getPathReadTimeoutMs } from '@/utils/path-slowness';
import {
  createDefaultDirectoryResolveInput,
  resolveDefaultDirectory,
  resolveDefaultDirectoryPath,
} from '@/utils/resolve-default-directory';
import uniqueId from '@/utils/unique-id';
import { normalizeAlias } from '@/utils/alias';
import type { MovedPathPair } from '@/stores/runtime/clipboard';
import type { DirContents, DirEntry } from '@/types/dir-entry';
import type { Workspace, Tab, TabGroup, DualPaneIndex } from '@/types/workspaces';
import type { ComputedRef } from 'vue';
import {
  migrateWorkspacesStorage,
  parseWorkspaces,
  WORKSPACES_SCHEMA_VERSION,
  WORKSPACES_SCHEMA_VERSION_KEY,
} from '@/stores/schemas/workspaces';
import {
  canUseStartupStorageFastPath,
  getStartupStorageFile,
  getStartupStorageRecord,
  type StartupStorageFileBootstrap,
} from './utils/startup-storage-bootstrap';

type ClosedTabGroupHistoryEntry = {
  tabGroup: TabGroup;
  index: number;
  paneIndex?: DualPaneIndex;
};

type CurrentTabPathNavigationRequest = {
  tabId: string;
  path: string;
};

const CLOSED_TAB_GROUP_HISTORY_LIMIT = 20;

export const useWorkspacesStore = defineStore('workspaces', () => {
  const { t } = useI18n();
  const userPathsStore = useUserPathsStore();
  const userSettingsStore = useUserSettingsStore();
  const navigatorStore = useNavigatorStore();

  const workspacesStorage = ref<LazyStore | null>(null);
  const isInitialized = ref(false);
  const workspaces = ref<Workspace[]>(createDefaultWorkspaces());
  const pendingLaunchRevealQueue = ref<Array<{
    parentPath: string;
    entryPath: string;
  }>>([]);
  const closedTabGroupHistory = ref<ClosedTabGroupHistoryEntry[]>([]);
  // Most-recently-used tab group identities (first tab id of each group),
  // most recent first. Runtime-only: never persisted to user data.
  const recentlyUsedTabGroupIds = ref<string[]>([]);
  const secondaryRecentlyUsedTabGroupIds = ref<string[]>([]);
  const currentTabPathNavigationRequest = ref<CurrentTabPathNavigationRequest | null>(null);
  const pendingLaunchReveal = computed(() => pendingLaunchRevealQueue.value[0] ?? null);

  const primaryWorkspace: ComputedRef<Workspace | null> = computed(() => (
    workspaces.value?.find(workspace => workspace.isPrimary) || null
  ));

  const currentWorkspace: ComputedRef<Workspace | null> = computed(() => (
    workspaces.value?.find(workspace => workspace.isCurrent) || null
  ));

  const currentTabGroup: ComputedRef<TabGroup | null> = computed(() => (
    currentWorkspace?.value?.tabGroups[currentWorkspace?.value?.currentTabGroupIndex || 0] || null
  ));

  const secondaryTabGroups: ComputedRef<TabGroup[]> = computed(() => (
    currentWorkspace.value?.secondaryTabGroups ?? []
  ));

  const secondaryCurrentTabGroup: ComputedRef<TabGroup | null> = computed(() => (
    secondaryTabGroups.value[currentWorkspace.value?.secondaryCurrentTabGroupIndex || 0] || null
  ));

  const activePaneIndex: ComputedRef<DualPaneIndex> = computed(() => (
    currentWorkspace.value?.activePaneIndex === 1 && secondaryCurrentTabGroup.value ? 1 : 0
  ));

  const activePaneTabGroup: ComputedRef<TabGroup | null> = computed(() => (
    activePaneIndex.value === 1 ? secondaryCurrentTabGroup.value : currentTabGroup.value
  ));

  const currentTab: ComputedRef<Tab | null> = computed(() => {
    if (activePaneIndex.value === 1) {
      return secondaryCurrentTabGroup.value?.[0] || null;
    }

    return currentTabGroup?.value?.[currentWorkspace?.value?.currentTabIndex || 0] || null;
  });

  const tabs: ComputedRef<Tab[]> = computed(() => ([
    ...(currentWorkspace.value?.tabGroups?.flat() || []),
    ...(currentWorkspace.value?.secondaryTabGroups?.flat() || []),
  ]));

  watch(() => currentWorkspace?.value?.tabGroups?.length, (value) => {
    if (value === 0) {
      preloadDefaultTab();
    }
  });

  function getTabGroupIdentity(tabGroup: TabGroup | null | undefined): string | null {
    return tabGroup?.[0]?.id ?? null;
  }

  function getPaneTabGroups(workspace: Workspace | null, paneIndex: DualPaneIndex): TabGroup[] {
    if (!workspace) {
      return [];
    }

    if (paneIndex === 1) {
      workspace.secondaryTabGroups ??= [];
      return workspace.secondaryTabGroups;
    }

    return workspace.tabGroups;
  }

  function getPaneCurrentTabGroupIndex(workspace: Workspace, paneIndex: DualPaneIndex): number {
    return paneIndex === 1
      ? (workspace.secondaryCurrentTabGroupIndex || 0)
      : (workspace.currentTabGroupIndex || 0);
  }

  function getPaneCurrentTabGroup(
    workspace: Workspace | null,
    paneIndex: DualPaneIndex,
  ): TabGroup | null {
    if (!workspace) {
      return null;
    }

    return getPaneTabGroups(workspace, paneIndex)[getPaneCurrentTabGroupIndex(workspace, paneIndex)] || null;
  }

  function getPaneMruList(paneIndex: DualPaneIndex) {
    return paneIndex === 1 ? secondaryRecentlyUsedTabGroupIds : recentlyUsedTabGroupIds;
  }

  function pruneRecentlyUsedTabGroups(paneIndex: DualPaneIndex = 0) {
    const existingIds = new Set(
      getPaneTabGroups(currentWorkspace.value, paneIndex)
        .map(tabGroup => getTabGroupIdentity(tabGroup))
        .filter((id): id is string => id !== null),
    );
    const mruList = getPaneMruList(paneIndex);
    mruList.value = mruList.value.filter(id => existingIds.has(id));
  }

  function recordTabGroupUse(
    tabGroup: TabGroup | null | undefined,
    paneIndex: DualPaneIndex = 0,
  ) {
    const identity = getTabGroupIdentity(tabGroup);

    if (!identity) {
      return;
    }

    const mruList = getPaneMruList(paneIndex);
    mruList.value = [
      identity,
      ...mruList.value.filter(id => id !== identity),
    ];
  }

  function setActivePaneIndex(paneIndex: DualPaneIndex) {
    if (currentWorkspace.value) {
      currentWorkspace.value.activePaneIndex = paneIndex;
    }
  }

  // Keep the MRU list in sync when tab groups are closed, restored,
  // reordered, split, or separated outside the normal open path.
  watch(
    () => (currentWorkspace.value?.tabGroups ?? [])
      .map(tabGroup => getTabGroupIdentity(tabGroup) ?? '')
      .join('\n'),
    () => {
      pruneRecentlyUsedTabGroups();
      recordTabGroupUse(currentTabGroup.value);
    },
  );

  watch(
    () => (currentWorkspace.value?.secondaryTabGroups ?? [])
      .map(tabGroup => getTabGroupIdentity(tabGroup) ?? '')
      .join('\n'),
    () => {
      pruneRecentlyUsedTabGroups(1);
      recordTabGroupUse(secondaryCurrentTabGroup.value, 1);
    },
  );

  function getCurrentTabGroup(workspace: Workspace) {
    return workspace.tabGroups[workspace.currentTabGroupIndex || 0];
  }

  function getTabGroupIndex(
    workspace: Workspace | null,
    tabGroup: TabGroup,
    paneIndex: DualPaneIndex = 0,
  ): number | undefined {
    return getPaneTabGroups(workspace, paneIndex)
      .findIndex((_tabGroup: TabGroup) => (
        _tabGroup.some((_tab: Tab) => _tab.id === tabGroup[0].id)
      ));
  }

  function findTabGroupPane(tabGroup: TabGroup): DualPaneIndex {
    const workspace = currentWorkspace.value;

    if (workspace && getTabGroupIndex(workspace, tabGroup, 1) !== -1
      && getTabGroupIndex(workspace, tabGroup, 0) === -1) {
      return 1;
    }

    return 0;
  }

  function createDefaultWorkspaces(): Workspace[] {
    return [
      {
        id: 0,
        isPrimary: true,
        isCurrent: true,
        name: 'primary',
        actions: [],
        tabGroups: [],
        currentTabGroupIndex: 0,
        currentTabIndex: 0,
        secondaryTabGroups: [],
        secondaryCurrentTabGroupIndex: 0,
        activePaneIndex: 0,
      },
    ];
  }

  async function createNewTab(path?: string): Promise<Tab> {
    const tabPath = path || await resolveDefaultDirectory({
      ...createDefaultDirectoryResolveInput(
        userSettingsStore.userSettings.navigator?.defaultDirectory,
        userPathsStore.userPaths.homeDir,
      ),
      pathExists: candidatePath => invoke<boolean>('path_exists', { path: candidatePath }),
    });
    const tabName = getPathDisplayName(tabPath) || tabPath;

    return {
      id: uniqueId(),
      name: tabName,
      path: tabPath,
      type: 'directory',
      paneWidth: 100,
      filterQuery: '',
      dirEntries: [],
      selectedDirEntries: [],
    };
  }

  async function preloadDefaultTab() {
    await addNewTabGroup();

    if (currentTabGroup.value) {
      openTabGroup(currentTabGroup.value);
    }
  }

  function addTabGroup(tabGroup: Tab[], paneIndex: DualPaneIndex = 0) {
    if (currentWorkspace.value) {
      getPaneTabGroups(currentWorkspace.value, paneIndex).push(tabGroup);
    }
  }

  function createClosedTabSnapshot(tab: Tab): Tab {
    const tabSnapshot = clone(tab);
    tabSnapshot.id = uniqueId();
    tabSnapshot.dirEntries = [];
    tabSnapshot.selectedDirEntries = [];
    return tabSnapshot;
  }

  function createClosedTabGroupSnapshot(tabGroup: TabGroup): TabGroup {
    return tabGroup.map(createClosedTabSnapshot);
  }

  function recordClosedTabGroup(
    tabGroup: TabGroup,
    index: number,
    paneIndex: DualPaneIndex = 0,
  ) {
    if (!tabGroup.length) {
      return;
    }

    closedTabGroupHistory.value.push({
      tabGroup: createClosedTabGroupSnapshot(tabGroup),
      index,
      paneIndex,
    });

    const overflowCount = closedTabGroupHistory.value.length - CLOSED_TAB_GROUP_HISTORY_LIMIT;

    if (overflowCount > 0) {
      closedTabGroupHistory.value.splice(0, overflowCount);
    }
  }

  function recordClosedTabGroups(entries: ClosedTabGroupHistoryEntry[]) {
    entries.forEach(entry => recordClosedTabGroup(entry.tabGroup, entry.index, entry.paneIndex ?? 0));
  }

  function updateTabPath(tab: Tab, path: string) {
    tab.path = path;
    tab.name = getPathDisplayName(path) || path;
  }

  function updateTabGroupPathsAfterRename(tabGroup: TabGroup, oldPath: string, newPath: string) {
    for (const tab of tabGroup) {
      const updatedPath = replacePathPrefix(tab.path, oldPath, newPath);

      if (updatedPath !== null) {
        updateTabPath(tab, updatedPath);
      }

      tab.dirEntries = tab.dirEntries.map(entry => remapDirEntry(entry, oldPath, newPath));
      tab.selectedDirEntries = tab.selectedDirEntries.map(entry => remapDirEntry(entry, oldPath, newPath));
    }
  }

  function updateTabGroupPathsAfterMove(
    tabGroup: TabGroup,
    resolveMovedPath: (path: string) => string | null,
  ) {
    for (const tab of tabGroup) {
      const previousPath = tab.path;
      const updatedPath = resolveMovedPath(previousPath);

      if (updatedPath === null) {
        continue;
      }

      updateTabPath(tab, updatedPath);
      tab.dirEntries = tab.dirEntries.map(entry => remapDirEntry(entry, previousPath, updatedPath));
      tab.selectedDirEntries = tab.selectedDirEntries.map(
        entry => remapDirEntry(entry, previousPath, updatedPath),
      );
    }
  }

  function isPathAffectedByDeletedPath(path: string, deletedPath: string): boolean {
    return path === deletedPath || path.startsWith(deletedPath + '/');
  }

  function updateTabGroupPathsAfterDelete(tabGroup: TabGroup, deletedPaths: string[], fallbackPath: string) {
    for (const tab of tabGroup) {
      const isAffected = deletedPaths.some(deletedPath =>
        isPathAffectedByDeletedPath(tab.path, deletedPath),
      );

      if (isAffected) {
        updateTabPath(tab, fallbackPath);
      }
    }
  }

  function showClosedTabRestoredToast(path: string) {
    toast.custom(markRaw(ToastStatic), {
      componentProps: {
        data: {
          title: t('tabs.closedTabRestored'),
          description: path,
        },
      },
      duration: 2000,
    });
  }

  function showNoClosedTabToRestoreToast() {
    toast.custom(markRaw(ToastStatic), {
      componentProps: {
        data: {
          title: t('tabs.noClosedTabsToRestore'),
        },
      },
      duration: 2000,
    });
  }

  async function closeTabGroup(tabGroup: Tab[], paneIndex?: DualPaneIndex) {
    const pane = paneIndex ?? findTabGroupPane(tabGroup);
    const workspace = currentWorkspace.value;
    const paneTabGroups = getPaneTabGroups(workspace, pane);

    if (!workspace || paneTabGroups.length <= 1) {
      await closeAllTabGroups(pane);
      return;
    }

    const initialCurrentTabGroupIndex = getPaneCurrentTabGroupIndex(workspace, pane);
    const isInitialClosingTabGroupCurrent = getPaneCurrentTabGroup(workspace, pane)?.[0]?.id === tabGroup[0].id;
    const initialClosingTabGroupIndex = paneTabGroups
      .findIndex(_tabGroup => _tabGroup[0].id === tabGroup[0].id);
    const initialLastTabIndex = paneTabGroups.length - 1;

    if (initialClosingTabGroupIndex !== -1) {
      const previousTabGroupIndex = Math.max(0, initialClosingTabGroupIndex);
      recordClosedTabGroup(tabGroup, initialClosingTabGroupIndex, pane);
      paneTabGroups.splice(initialClosingTabGroupIndex, 1);
      setCurrentTabGroupAfterClosing({
        initialCurrentTabGroupIndex,
        isInitialClosingTabGroupCurrent,
        initialLastTabIndex,
        previousTabGroupIndex,
        initialClosingTabGroupIndex,
      }, pane);
    }
  }

  async function closeAllTabGroups(paneIndex: DualPaneIndex = 0) {
    if (!currentWorkspace.value) {
      return;
    }

    const workspace = currentWorkspace.value;
    const paneTabGroups = getPaneTabGroups(workspace, paneIndex);

    // The bottom strip never closes the window or goes home: closing its
    // last tab just opens a fresh default tab in that pane.
    if (paneIndex === 1) {
      recordClosedTabGroups(paneTabGroups.map((tabGroup, index) => ({
        tabGroup,
        index,
        paneIndex,
      })));
      const newTab = await createNewTab();
      workspace.secondaryTabGroups = [[newTab]];
      workspace.secondaryCurrentTabGroupIndex = 0;
      await loadTabGroupDirEntries(workspace.secondaryTabGroups[0]);
      return;
    }

    const behavior = userSettingsStore.userSettings.navigator?.lastTabCloseBehavior ?? 'createDefaultTab';

    if (behavior === 'closeWindow') {
      getCurrentWindow().close();
      return;
    }

    const closedTabGroups = workspace.tabGroups.map((tabGroup, index) => ({
      tabGroup,
      index,
    }));

    if (behavior === 'navigateToHomePage') {
      recordClosedTabGroups(closedTabGroups);
      const newTab = await createNewTab();
      const newTabGroup = [newTab];
      workspace.tabGroups = [newTabGroup];
      workspace.currentTabGroupIndex = 0;
      workspace.currentTabIndex = 0;
      await openTabGroup(newTabGroup);
      await router.push({ name: 'home' });
      return;
    }

    recordClosedTabGroups(closedTabGroups);
    const newTab = await createNewTab();
    const newTabGroup = [newTab];
    workspace.tabGroups = [newTabGroup];
    workspace.currentTabGroupIndex = 0;
    workspace.currentTabIndex = 0;
    await openTabGroup(newTabGroup);
    toast.custom(markRaw(ToastStatic), {
      componentProps: {
        data: {
          title: t('tabs.defaultTabOpened'),
        },
      },
      duration: 2000,
    });
  }

  function closeOtherTabGroups(keepTabGroup?: Tab[], paneIndex?: DualPaneIndex) {
    const workspace = currentWorkspace.value;

    if (!workspace) {
      return;
    }

    const pane = paneIndex ?? (keepTabGroup ? findTabGroupPane(keepTabGroup) : 0);
    const tabGroupToKeep = keepTabGroup || getPaneCurrentTabGroup(workspace, pane);

    if (!tabGroupToKeep) {
      return;
    }

    const closedTabGroups = getPaneTabGroups(workspace, pane)
      .map((tabGroup, index) => ({
        tabGroup,
        index,
        paneIndex: pane,
      }))
      .filter(entry => entry.tabGroup[0]?.id !== tabGroupToKeep[0]?.id);

    recordClosedTabGroups(closedTabGroups);

    const tabGroupCopy = [...tabGroupToKeep];

    if (pane === 1) {
      workspace.secondaryTabGroups = [tabGroupCopy];
      workspace.secondaryCurrentTabGroupIndex = 0;
    }
    else {
      workspace.tabGroups = [tabGroupCopy];
      workspace.currentTabGroupIndex = 0;
      workspace.currentTabIndex = 0;
    }
  }

  function tabPathDedupKey(path: string): string {
    const normalizedPath = canonicalizePath(path);
    return /^[A-Za-z]:/.test(normalizedPath) ? normalizedPath.toLowerCase() : normalizedPath;
  }

  function getSingleTabGroupsByPathDedupKey(workspace: Workspace): Map<string, {
    index: number;
    tab: Tab;
  }[]> {
    const pathToSingleTabGroups = new Map<string, {
      index: number;
      tab: Tab;
    }[]>();

    workspace.tabGroups.forEach((tabGroup, index) => {
      if (tabGroup.length !== 1) {
        return;
      }

      const tab = tabGroup[0];
      const key = tabPathDedupKey(tab.path);
      const list = pathToSingleTabGroups.get(key) ?? [];
      list.push({
        index,
        tab,
      });
      pathToSingleTabGroups.set(key, list);
    });

    return pathToSingleTabGroups;
  }

  const hasDuplicatePathTabs = computed(() => {
    if (!currentWorkspace.value) {
      return false;
    }

    for (const entries of getSingleTabGroupsByPathDedupKey(currentWorkspace.value).values()) {
      if (entries.length > 1) {
        return true;
      }
    }

    return false;
  });

  async function closeAllDuplicatePathTabs() {
    if (!currentWorkspace.value) {
      return;
    }

    const workspace = currentWorkspace.value;
    const pathToSingleTabGroups = getSingleTabGroupsByPathDedupKey(workspace);
    const indicesToRemove = new Set<number>();

    for (const entries of pathToSingleTabGroups.values()) {
      if (entries.length <= 1) {
        continue;
      }

      const sortedByIndex = [...entries].sort((left, right) => left.index - right.index);
      const keepEntry = sortedByIndex[0];

      for (const entry of sortedByIndex) {
        if (entry.index !== keepEntry.index) {
          indicesToRemove.add(entry.index);
        }
      }
    }

    if (indicesToRemove.size === 0) {
      return;
    }

    const sortedIndices = [...indicesToRemove].sort((left, right) => right - left);
    const groupsToClose = sortedIndices
      .map(index => workspace.tabGroups[index])
      .filter((group): group is Tab[] => Array.isArray(group));

    for (const tabGroup of groupsToClose) {
      await closeTabGroup(tabGroup);
    }
  }

  function setCurrentTabGroupAfterClosing(params: {
    initialCurrentTabGroupIndex: number;
    isInitialClosingTabGroupCurrent: boolean;
    initialLastTabIndex: number;
    previousTabGroupIndex: number;
    initialClosingTabGroupIndex: number;
  }, paneIndex: DualPaneIndex = 0) {
    const {
      initialCurrentTabGroupIndex,
      isInitialClosingTabGroupCurrent,
      initialLastTabIndex,
      previousTabGroupIndex,
      initialClosingTabGroupIndex,
    } = params;

    if (isInitialClosingTabGroupCurrent) {
      if (initialClosingTabGroupIndex < getPaneTabGroups(currentWorkspace.value, paneIndex).length) {
        setCurrentTabGroupIndex(previousTabGroupIndex, paneIndex);
        if (paneIndex === 0) setCurrentTabIndex(0);
      }
      else {
        setCurrentTabGroupIndex(previousTabGroupIndex - 1, paneIndex);
        if (paneIndex === 0) setCurrentTabIndex(0);
      }
    }
    else {
      if (initialClosingTabGroupIndex < initialCurrentTabGroupIndex) {
        if (initialCurrentTabGroupIndex === initialLastTabIndex) {
          setCurrentTabGroupIndex(getPaneTabGroups(currentWorkspace.value, paneIndex).length - 1, paneIndex);
          if (paneIndex === 0) setCurrentTabIndex(0);
        }
      }
    }
  }

  function closeTab(workspace: Workspace, tabGroupIndex: number, tabIndex: number) {
    const tabGroup = workspace.tabGroups[tabGroupIndex];

    if (tabGroup) {
      tabGroup.splice(tabIndex, 1);
      setCurrentTabIndex(0);
    }
  }

  async function addNewTabGroup(path?: string, paneIndex: DualPaneIndex = 0) {
    const newTab = await createNewTab(path);
    const newTabGroup = [newTab];
    addTabGroup(newTabGroup, paneIndex);
    return newTabGroup;
  }

  async function openNewTabGroup(
    path?: string,
    options?: {
      activate?: boolean;
      paneIndex?: DualPaneIndex;
    },
  ) {
    const paneIndex = options?.paneIndex ?? activePaneIndex.value;
    const newTabGroup = await addNewTabGroup(path, paneIndex);

    if (options?.activate !== false) {
      openTabGroup(newTabGroup, { paneIndex });
    }
  }

  async function openPathInCurrentTab(path: string) {
    if (!currentTab.value || !currentTabGroup.value) {
      await openNewTabGroup(path);
      return;
    }

    currentTabPathNavigationRequest.value = normalizePath(currentTab.value.path) === normalizePath(path)
      ? null
      : {
          tabId: currentTab.value.id,
          path,
        };
    updateTabPath(currentTab.value, path);
    currentTab.value.dirEntries = [];
    currentTab.value.selectedDirEntries = [];
    currentTab.value.filterQuery = '';
    await loadCurrentTabGroup();
  }

  function consumeCurrentTabPathNavigationRequest(tabId: string, path: string): boolean {
    const request = currentTabPathNavigationRequest.value;

    if (
      !request
      || request.tabId !== tabId
      || normalizePath(request.path) !== normalizePath(path)
    ) {
      return false;
    }

    currentTabPathNavigationRequest.value = null;
    return true;
  }

  async function restoreLastClosedTabGroup(paneIndex?: DualPaneIndex): Promise<boolean> {
    const workspace = currentWorkspace.value;

    if (!workspace) {
      showNoClosedTabToRestoreToast();
      return false;
    }

    // Prefer the most recent entry from the requested pane; fall back to
    // the overall most recent entry so Ctrl+Shift+T always does something.
    let historyIndex = closedTabGroupHistory.value.length - 1;

    if (paneIndex !== undefined) {
      for (let index = closedTabGroupHistory.value.length - 1; index >= 0; index -= 1) {
        if ((closedTabGroupHistory.value[index].paneIndex ?? 0) === paneIndex) {
          historyIndex = index;
          break;
        }
      }
    }

    const [historyEntry] = closedTabGroupHistory.value.splice(historyIndex, 1);

    if (!historyEntry) {
      showNoClosedTabToRestoreToast();
      return false;
    }

    const pane = historyEntry.paneIndex ?? 0;
    const paneTabGroups = getPaneTabGroups(workspace, pane);
    const restoredTabGroup = createClosedTabGroupSnapshot(historyEntry.tabGroup);
    const restoredTabGroupIndex = Math.min(
      Math.max(historyEntry.index, 0),
      paneTabGroups.length,
    );

    paneTabGroups.splice(restoredTabGroupIndex, 0, restoredTabGroup);

    if (pane === 0) {
      setCurrentTabIndex(0);
    }

    await openTabGroup(restoredTabGroup, { paneIndex: pane });
    showClosedTabRestoredToast(restoredTabGroup[0].path);
    return true;
  }

  /**
   * Selects the tab group at the given 0-based index in the current
   * workspace. Returns false when the index is out of range.
   */
  async function switchToTabGroupByIndex(
    index: number,
    paneIndex: DualPaneIndex = 0,
  ): Promise<boolean> {
    const workspace = currentWorkspace.value;

    if (!workspace || !Number.isInteger(index)) {
      return false;
    }

    const tabGroup = getPaneTabGroups(workspace, paneIndex)[index];

    if (!tabGroup) {
      return false;
    }

    if (index === getPaneCurrentTabGroupIndex(workspace, paneIndex)) {
      recordTabGroupUse(tabGroup, paneIndex);
      return true;
    }

    await openTabGroup(tabGroup, { paneIndex });
    return true;
  }

  /**
   * Switches to the most recently used tab group other than the current
   * one, so repeated calls toggle between the two latest groups.
   * Returns false when there is no previously used group to switch to.
   */
  async function switchToPreviouslyUsedTabGroup(
    paneIndex: DualPaneIndex = 0,
  ): Promise<boolean> {
    const workspace = currentWorkspace.value;

    if (!workspace || getPaneTabGroups(workspace, paneIndex).length < 2) {
      return false;
    }

    pruneRecentlyUsedTabGroups(paneIndex);

    const currentIdentity = getTabGroupIdentity(getPaneCurrentTabGroup(workspace, paneIndex));
    const previousIdentity = getPaneMruList(paneIndex).value
      .find(id => id !== currentIdentity);

    if (!previousIdentity) {
      return false;
    }

    const previousTabGroup = getPaneTabGroups(workspace, paneIndex)
      .find(tabGroup => getTabGroupIdentity(tabGroup) === previousIdentity);

    if (!previousTabGroup) {
      return false;
    }

    await openTabGroup(previousTabGroup, { paneIndex });
    return true;
  }

  function findTabGroupIndexByPath(path: string): number {
    const normalized = normalizePath(path);
    return currentWorkspace.value?.tabGroups?.findIndex(
      (tabGroup: TabGroup) => tabGroup.some(
        (tab: Tab) => normalizePath(tab.path) === normalized,
      ),
    ) ?? -1;
  }

  async function switchToAdjacentTabGroup(
    direction: 'next' | 'previous',
    paneIndex: DualPaneIndex = 0,
  ): Promise<boolean> {
    if (!currentWorkspace.value) {
      return false;
    }

    const tabGroups = getPaneTabGroups(currentWorkspace.value, paneIndex);
    const tabGroupTotal = tabGroups.length;

    if (tabGroupTotal < 2) {
      return true;
    }

    const currentIndex = getPaneCurrentTabGroupIndex(currentWorkspace.value, paneIndex);
    const offset = direction === 'next' ? 1 : -1;
    const nextIndex = (currentIndex + offset + tabGroupTotal) % tabGroupTotal;
    const nextTabGroup = tabGroups[nextIndex];

    if (!nextTabGroup) {
      return false;
    }

    await openTabGroup(nextTabGroup, { paneIndex });
    return true;
  }

  async function openOrFocusTabGroup(path: string) {
    const existingIndex = findTabGroupIndexByPath(path);

    if (existingIndex >= 0) {
      setCurrentTabGroupIndex(existingIndex);
      const tabGroup = currentWorkspace.value?.tabGroups[existingIndex];

      if (tabGroup) {
        await loadTabGroupDirEntries(tabGroup);
      }
    }
    else {
      await openNewTabGroup(path);
    }
  }

  function setTabFilterQuery(tab: Tab, filterQuery: string) {
    tab.filterQuery = filterQuery;
  }

  // OneCommander Change alias: display name only, kept while the tab
  // navigates; empty clears it back to the current folder name. The
  // persisted-workspaces watcher saves it (additive, v6-safe).
  function setTabAlias(tab: Tab, alias: string) {
    const normalized = normalizeAlias(alias);

    if (normalized) {
      tab.alias = normalized;
    }
    else {
      delete tab.alias;
    }
  }

  function setCurrentTabGroupIndex(
    newTabGroupGroupIndex: number,
    paneIndex: DualPaneIndex = 0,
  ) {
    const index = Math.max(0, newTabGroupGroupIndex);
    const workspace = currentWorkspace.value;
    const paneTabGroups = getPaneTabGroups(workspace, paneIndex);

    if (workspace && paneTabGroups[index]) {
      // Record the outgoing group before switching so the MRU list always
      // knows where Ctrl+Tab should return to, even on the first switch
      // after startup or after workspaces were loaded from storage.
      recordTabGroupUse(getPaneCurrentTabGroup(workspace, paneIndex), paneIndex);

      if (paneIndex === 1) {
        workspace.secondaryCurrentTabGroupIndex = index;
      }
      else {
        workspace.currentTabGroupIndex = index;
      }

      recordTabGroupUse(paneTabGroups[index], paneIndex);
      pruneRecentlyUsedTabGroups(paneIndex);
    }
  }

  function setCurrentTabIndex(newTabGroupIndex: number) {
    const index = Math.max(0, newTabGroupIndex);

    if (currentWorkspace.value) {
      currentWorkspace.value.currentTabIndex = index;
    }
  }

  async function setTabs(tabGroups: TabGroup[], paneIndex: DualPaneIndex = 0) {
    const workspace = currentWorkspace.value;

    if (!tabGroups.length || !workspace) {
      return;
    }

    const currentGroup = getPaneCurrentTabGroup(workspace, paneIndex);
    const currentTabGroupId = currentGroup?.[0]?.id ?? '';

    if (paneIndex === 1) {
      workspace.secondaryTabGroups = tabGroups;
    }
    else {
      workspace.tabGroups = tabGroups;
    }

    const newCurrentTabGroupIndex = tabGroups
      .findIndex(_tabGroup => _tabGroup.some(tab => tab.id === currentTabGroupId));
    setCurrentTabGroupIndex(Math.max(0, newCurrentTabGroupIndex), paneIndex);
  }

  async function loadTabGroupDirEntries(tabGroup: TabGroup, options: { timeoutMs?: number } = {}) {
    await Promise.all(tabGroup.map(async (tab: Tab) => {
      if (tab.type === 'directory') {
        const requestedPath = normalizePath(tab.path);
        const dirEntries = await getDirEntries({
          path: tab.path,
          timeoutMs: options.timeoutMs,
        });

        if (tab.type === 'directory' && normalizePath(tab.path) === requestedPath) {
          tab.dirEntries = dirEntries;
        }
      }
    }));
  }

  async function openTabGroup(
    tabGroup: TabGroup,
    options: {
      dirEntryTimeoutMs?: number;
      paneIndex?: DualPaneIndex;
    } = {},
  ) {
    try {
      const paneIndex = options.paneIndex ?? findTabGroupPane(tabGroup);
      const tabGroupIndex = getTabGroupIndex(currentWorkspace.value, tabGroup, paneIndex);

      if (typeof tabGroupIndex !== 'number' || tabGroupIndex === -1 || !checkTabGroupExists(tabGroup)) {
        throw Error('Tab doesn\'t exist');
      }

      setCurrentTabGroupIndex(tabGroupIndex, paneIndex);
      setActivePaneIndex(paneIndex);
      await loadTabGroupDirEntries(tabGroup, { timeoutMs: options.dirEntryTimeoutMs });
      updateInfoPanel(tabGroup, options);
    }
    catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw Error(`Could not open tab: ${errorMessage}`);
    }
  }

  async function updateInfoPanel(tabGroup: TabGroup, options: { dirEntryTimeoutMs?: number } = {}) {
    const dirEntry = await getDirEntry({
      path: tabGroup[0].path,
      timeoutMs: options.dirEntryTimeoutMs,
    });
    await navigatorStore.updateInfoPanel(dirEntry);
  }

  function checkTabGroupExists(tabGroup: TabGroup) {
    return tabGroup.some(tab => tabs.value.some((_tab: Tab) => _tab.id === tab.id));
  }

  async function getDirEntry(params: {
    path: string | null;
    timeoutMs?: number;
  }): Promise<DirEntry | null> {
    if (!params.path) {
      return null;
    }

    const effectiveTimeoutMs = params.timeoutMs ?? getPathReadTimeoutMs(params.path);
    return resolveDirEntry(params.path, effectiveTimeoutMs);
  }

  async function getDirEntries(params: {
    path: string;
    timeoutMs?: number;
  }): Promise<DirEntry[]> {
    try {
      if (isVirtualLocationPath(params.path)) {
        const dirContents = await resolveDirectoryContents(params.path);
        return dirContents.entries;
      }

      const effectiveTimeoutMs = params.timeoutMs ?? getPathReadTimeoutMs(params.path);
      const dirContents = await invoke<DirContents>('read_dir_with_timeout', {
        path: params.path,
        timeoutMs: effectiveTimeoutMs,
        options: {
          includeShortcutTargets: false,
          includeHardLinkCounts: false,
          includeItemCounts: false,
        },
      });
      return dirContents.entries;
    }
    catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.warn(`Failed to preload directory entries for ${params.path}: ${errorMessage}`);
      return [];
    }
  }

  async function loadCurrentTabGroup(options: { dirEntryTimeoutMs?: number } = {}) {
    const paneToRestore = activePaneIndex.value;

    if (currentTabGroup.value) {
      await openTabGroup(currentTabGroup.value, options);
    }

    setActivePaneIndex(paneToRestore);

    if (secondaryCurrentTabGroup.value) {
      await loadTabGroupDirEntries(secondaryCurrentTabGroup.value, {
        timeoutMs: options.dirEntryTimeoutMs,
      });
    }
  }

  function isTabGroupSplit(tabGroup: TabGroup) {
    return tabGroup.length > 1;
  }

  function ensureSplitView() {
    if (!currentWorkspace.value) {
      return;
    }

    const tabGroup = getCurrentTabGroup(currentWorkspace.value);

    if (tabGroup && !isTabGroupSplit(tabGroup)) {
      enableSplitView(tabGroup);
    }
  }

  /**
   * True dual: give the bottom pane its own tab strip. Existing split
   * groups (v6 dual state: [top, bottom] per group) are separated so the
   * top strip keeps the first tab of each group and the bottom strip
   * keeps the second; single-tab groups get a cloned bottom tab. Once a
   * secondary strip exists it is kept as-is (also while dual is off, so
   * re-enabling restores the bottom tabs).
   */
  function ensureTrueDual() {
    const workspace = currentWorkspace.value;

    if (!workspace) {
      return;
    }

    workspace.secondaryTabGroups ??= [];

    if (workspace.secondaryTabGroups.length > 0) {
      // Top strip must be single-tab groups in true dual; move any extra
      // split tabs to the bottom strip instead of dropping them.
      const extras: TabGroup[] = [];
      workspace.tabGroups = workspace.tabGroups.map((tabGroup) => {
        if (tabGroup.length > 1) {
          extras.push(...tabGroup.slice(1).map(tab => [tab]));
          return [tabGroup[0]];
        }

        return tabGroup;
      });
      workspace.secondaryTabGroups.push(...extras);
      return;
    }

    const secondaryTabGroups: TabGroup[] = [];
    workspace.tabGroups = workspace.tabGroups.map((tabGroup) => {
      if (tabGroup.length > 1) {
        secondaryTabGroups.push([tabGroup[1]]);
        tabGroup.slice(2).forEach(tab => secondaryTabGroups.push([tab]));
        return [tabGroup[0]];
      }

      const bottomTab = clone(tabGroup[0]);
      bottomTab.id = uniqueId();
      bottomTab.dirEntries = [];
      bottomTab.selectedDirEntries = [];
      secondaryTabGroups.push([bottomTab]);
      return tabGroup;
    });
    workspace.secondaryTabGroups = secondaryTabGroups;
    workspace.secondaryCurrentTabGroupIndex = Math.min(
      workspace.currentTabGroupIndex || 0,
      Math.max(0, secondaryTabGroups.length - 1),
    );
    workspace.currentTabIndex = 0;
    void loadTabGroupDirEntries(
      secondaryTabGroups[workspace.secondaryCurrentTabGroupIndex] ?? [],
    );
  }

  /**
   * Move a tab group to the other true-dual pane's strip. The source
   * strip keeps at least one tab (a fresh default tab replaces the last
   * moved one); the moved tab becomes current in the target pane.
   */
  async function moveTabGroupToOtherPane(
    tabGroup: TabGroup,
    fromPaneIndex: DualPaneIndex,
  ): Promise<boolean> {
    const workspace = currentWorkspace.value;

    if (!workspace || !(workspace.secondaryTabGroups?.length)) {
      return false;
    }

    const toPaneIndex: DualPaneIndex = fromPaneIndex === 1 ? 0 : 1;
    const sourceTabGroups = getPaneTabGroups(workspace, fromPaneIndex);
    const sourceIndex = sourceTabGroups.findIndex(group => group[0]?.id === tabGroup[0]?.id);

    if (sourceIndex === -1) {
      return false;
    }

    const [movedTabGroup] = sourceTabGroups.splice(sourceIndex, 1);

    if (sourceTabGroups.length === 0) {
      sourceTabGroups.push([await createNewTab(movedTabGroup[0]?.path)]);
    }

    const targetTabGroups = getPaneTabGroups(workspace, toPaneIndex);
    targetTabGroups.push(movedTabGroup);
    setCurrentTabGroupIndex(
      Math.min(getPaneCurrentTabGroupIndex(workspace, fromPaneIndex), sourceTabGroups.length - 1),
      fromPaneIndex,
    );
    await openTabGroup(movedTabGroup, { paneIndex: toPaneIndex });
    return true;
  }

  function toggleSplitView() {
    if (!currentWorkspace.value) {
      return;
    }

    const tabGroup = getCurrentTabGroup(currentWorkspace.value);

    if (isTabGroupSplit(tabGroup)) {
      disableSplitView(currentWorkspace.value, tabGroup);
    }
    else {
      enableSplitView(tabGroup);
    }
  }

  function disableSplitView(workspace: Workspace, tabGroup: TabGroup) {
    closeTab(workspace, workspace.currentTabGroupIndex, tabGroup.length - 1);
    adjustSplitViewPanes(tabGroup);
  }

  function enableSplitView(tabGroup: TabGroup) {
    const maxPaneCountReached = tabGroup.length >= UI_CONSTANTS.WORKSPACE_MAX_PANE_COUNT;

    if (tabGroup && !maxPaneCountReached) {
      splitTabGroup(tabGroup);
      adjustSplitViewPanes(tabGroup);
    }
  }

  function splitTabGroup(tabGroup: TabGroup) {
    const newTab = clone(tabGroup[0]);
    newTab.id = uniqueId();
    tabGroup.push(newTab);
  }

  function separateTabGroup(tabGroup: TabGroup) {
    const workspace = currentWorkspace.value;
    const tabGroupIndex = getTabGroupIndex(workspace, tabGroup) ?? -1;

    if (!workspace || tabGroupIndex < 0 || !isTabGroupSplit(tabGroup)) {
      return;
    }

    const separatedTabGroups = workspace.tabGroups[tabGroupIndex].map(tab => [tab]);
    const isCurrentTabGroup = workspace.currentTabGroupIndex === tabGroupIndex;
    let nextTabGroupIndex = workspace.currentTabGroupIndex;

    if (isCurrentTabGroup) {
      nextTabGroupIndex += Math.min(workspace.currentTabIndex, separatedTabGroups.length - 1);
    }
    else if (workspace.currentTabGroupIndex > tabGroupIndex) {
      nextTabGroupIndex += separatedTabGroups.length - 1;
    }

    separatedTabGroups.forEach(adjustSplitViewPanes);
    workspace.tabGroups.splice(tabGroupIndex, 1, ...separatedTabGroups);
    setCurrentTabGroupIndex(nextTabGroupIndex);

    if (isCurrentTabGroup) {
      setCurrentTabIndex(0);
    }
  }

  function adjustSplitViewPanes(tabGroup: TabGroup) {
    tabGroup.forEach((tab: Tab) => {
      tab.paneWidth = Math.round(100 / (tabGroup.length || 1));
    });
  }

  const lastRenamedPath = ref<{
    oldPath: string;
    newPath: string;
  } | null>(null);
  const pathRenameEpoch = ref(0);
  const lastMovedPaths = ref<MovedPathPair[] | null>(null);
  const lastDeletedPaths = ref<string[] | null>(null);
  const lastModifiedDirectoryPaths = ref<string[] | null>(null);

  function handleDirectoryContentsChanged(directoryPaths: string[]) {
    lastModifiedDirectoryPaths.value = directoryPaths;
  }

  function handlePathRenamed(oldPath: string, newPath: string) {
    for (const workspace of workspaces.value) {
      for (const tabGroup of [...workspace.tabGroups, ...(workspace.secondaryTabGroups ?? [])]) {
        updateTabGroupPathsAfterRename(tabGroup, oldPath, newPath);
      }
    }

    for (const historyEntry of closedTabGroupHistory.value) {
      updateTabGroupPathsAfterRename(historyEntry.tabGroup, oldPath, newPath);
    }

    pathRenameEpoch.value += 1;
    lastRenamedPath.value = {
      oldPath,
      newPath,
    };
  }

  function handlePathsMoved(movedPaths: MovedPathPair[]) {
    const resolveMovedPath = createMovedPathResolver(movedPaths);

    for (const workspace of workspaces.value) {
      for (const tabGroup of [...workspace.tabGroups, ...(workspace.secondaryTabGroups ?? [])]) {
        updateTabGroupPathsAfterMove(tabGroup, resolveMovedPath);
      }
    }

    for (const historyEntry of closedTabGroupHistory.value) {
      updateTabGroupPathsAfterMove(historyEntry.tabGroup, resolveMovedPath);
    }

    pathRenameEpoch.value += 1;
    lastMovedPaths.value = movedPaths;
  }

  function handlePathsDeleted(paths: string[]) {
    const defaultDirectoryPath = resolveDefaultDirectoryPath(
      createDefaultDirectoryResolveInput(
        userSettingsStore.userSettings.navigator?.defaultDirectory,
        userPathsStore.userPaths.homeDir,
      ),
    );

    for (const workspace of workspaces.value) {
      for (const tabGroup of [...workspace.tabGroups, ...(workspace.secondaryTabGroups ?? [])]) {
        updateTabGroupPathsAfterDelete(tabGroup, paths, defaultDirectoryPath);
      }
    }

    for (const historyEntry of closedTabGroupHistory.value) {
      updateTabGroupPathsAfterDelete(historyEntry.tabGroup, paths, defaultDirectoryPath);
    }

    lastDeletedPaths.value = paths;
  }

  async function initStorage() {
    try {
      if (!workspacesStorage.value) {
        workspacesStorage.value = new LazyStore(userPathsStore.customPaths.appUserDataWorkspacesPath);
        await workspacesStorage.value.save();
      }
    }
    catch (error) {
      console.error('Failed to initialize workspaces storage:', error);
    }
  }

  async function loadWorkspaces() {
    try {
      const storedWorkspacesValue = await workspacesStorage.value?.get<unknown>('workspaces');
      const storedCurrentTabGroupIndex = await workspacesStorage.value?.get<number>('currentTabGroupIndex');
      return applyLoadedWorkspaces(storedWorkspacesValue, storedCurrentTabGroupIndex);
    }
    catch (error) {
      console.error('Failed to load workspaces:', error);
      return false;
    }
  }

  function persistTabGroups(tabGroups: TabGroup[]) {
    return tabGroups.map(tabGroup =>
      tabGroup.map(tab => ({
        id: tab.id,
        name: tab.name,
        path: tab.path,
        type: tab.type,
        paneWidth: tab.paneWidth,
        filterQuery: tab.filterQuery,
        ...(tab.alias?.trim() ? { alias: tab.alias.trim() } : {}),
      })),
    );
  }

  // NOTE: secondary* / activePaneIndex are additive. The schema version
  // stays 1 on purpose: v6 parses this file, ignores the extra fields,
  // and shows the top strip. If v6 then saves, the bottom strip is
  // dropped (graceful degradation, top tabs untouched).
  const persistedWorkspaces = computed(() => workspaces.value.map(workspace => ({
    id: workspace.id,
    isPrimary: workspace.isPrimary,
    isCurrent: workspace.isCurrent,
    name: workspace.name,
    actions: workspace.actions,
    currentTabGroupIndex: workspace.currentTabGroupIndex,
    currentTabIndex: workspace.currentTabIndex,
    tabGroups: persistTabGroups(workspace.tabGroups),
    secondaryTabGroups: persistTabGroups(workspace.secondaryTabGroups ?? []),
    secondaryCurrentTabGroupIndex: workspace.secondaryCurrentTabGroupIndex ?? 0,
    activePaneIndex: workspace.activePaneIndex ?? 0,
  })));

  async function saveWorkspaces() {
    try {
      if (workspacesStorage.value && isInitialized.value) {
        await workspacesStorage.value.set(WORKSPACES_SCHEMA_VERSION_KEY, WORKSPACES_SCHEMA_VERSION);
        await workspacesStorage.value.set('workspaces', persistedWorkspaces.value);
        await workspacesStorage.value.set('currentTabGroupIndex', currentWorkspace.value?.currentTabGroupIndex ?? 0);
        await workspacesStorage.value.save();
      }
    }
    catch (error) {
      console.error('Failed to save workspaces:', error);
    }
  }

  const debouncedSaveWorkspaces = useDebounceFn(saveWorkspaces, UI_CONSTANTS.WORKSPACE_SAVE_DEBOUNCE_MS);

  watch(
    persistedWorkspaces,
    () => {
      debouncedSaveWorkspaces();
    },
    { deep: true },
  );

  function applyLoadedWorkspaces(
    storedWorkspacesValue: unknown,
    storedCurrentTabGroupIndex: unknown,
  ): boolean {
    const storedWorkspaces = storedWorkspacesValue ? parseWorkspaces(storedWorkspacesValue) : null;

    if (!storedWorkspaces) {
      return false;
    }

    workspaces.value = storedWorkspaces;

    if (typeof storedCurrentTabGroupIndex === 'number' && Number.isFinite(storedCurrentTabGroupIndex)) {
      setCurrentTabGroupIndex(storedCurrentTabGroupIndex);
    }

    return true;
  }

  function loadWorkspacesFromBootstrap(bootstrapFile?: StartupStorageFileBootstrap): boolean | null {
    if (!canUseStartupStorageFastPath(bootstrapFile, WORKSPACES_SCHEMA_VERSION)) {
      return null;
    }

    const bootstrapRecord = getStartupStorageRecord(bootstrapFile);

    if (!bootstrapRecord) {
      return false;
    }

    return applyLoadedWorkspaces(
      bootstrapRecord.workspaces,
      bootstrapRecord.currentTabGroupIndex,
    );
  }

  async function init(
    bootstrapFile?: StartupStorageFileBootstrap,
    options?: { loadInitialTabGroup?: boolean },
  ) {
    try {
      const resolvedBootstrapFile = bootstrapFile ?? await getStartupStorageFile('workspaces');
      await initStorage();

      let loaded = loadWorkspacesFromBootstrap(resolvedBootstrapFile);

      if (loaded === null) {
        if (workspacesStorage.value) {
          await migrateWorkspacesStorage(workspacesStorage.value);
        }

        loaded = await loadWorkspaces();
      }

      if (!loaded) {
        await preloadDefaultTab();
      }

      isInitialized.value = true;

      if (options?.loadInitialTabGroup !== false) {
        await loadCurrentTabGroup();
      }
    }
    catch (error) {
      console.error('Failed to initialize workspaces:', error);
      isInitialized.value = true;
    }
  }

  function setPendingLaunchReveal(parentPath: string, entryPath: string) {
    pendingLaunchRevealQueue.value.push({
      parentPath: normalizePath(parentPath),
      entryPath: normalizePath(entryPath),
    });
  }

  function clearPendingLaunchReveal() {
    pendingLaunchRevealQueue.value.shift();
  }

  return {
    workspaces,
    primaryWorkspace,
    currentWorkspace,
    tabs,
    currentTabGroup,
    currentTab,
    secondaryTabGroups,
    secondaryCurrentTabGroup,
    activePaneIndex,
    activePaneTabGroup,
    setActivePaneIndex,
    ensureTrueDual,
    moveTabGroupToOtherPane,
    closedTabGroupHistory,
    pendingLaunchReveal,
    init,
    addNewTabGroup,
    openNewTabGroup,
    openPathInCurrentTab,
    consumeCurrentTabPathNavigationRequest,
    restoreLastClosedTabGroup,
    switchToAdjacentTabGroup,
    switchToTabGroupByIndex,
    switchToPreviouslyUsedTabGroup,
    recentlyUsedTabGroupIds,
    openOrFocusTabGroup,
    preloadDefaultTab,
    getDirEntry,
    loadCurrentTabGroup,
    openTabGroup,
    closeTabGroup,
    closeAllTabGroups,
    closeOtherTabGroups,
    closeAllDuplicatePathTabs,
    hasDuplicatePathTabs,
    setCurrentTabIndex,
    setTabs,
    toggleSplitView,
    ensureSplitView,
    separateTabGroup,
    setTabFilterQuery,
    setTabAlias,
    setPendingLaunchReveal,
    clearPendingLaunchReveal,
    lastRenamedPath,
    pathRenameEpoch,
    handlePathRenamed,
    lastDeletedPaths,
    handlePathsMoved,
    lastMovedPaths,
    handlePathsDeleted,
    lastModifiedDirectoryPaths,
    handleDirectoryContentsChanged,
  };
});
