<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useTimeoutFn, useEventListener } from '@vueuse/core';
import { useWorkspacesStore } from '@/stores/storage/workspaces';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import type { Tab, DualPaneIndex } from '@/types/workspaces';
import type { Component } from 'vue';
import {
  CopyPlusIcon,
  FolderIcon,
  PencilIcon,
  HardDriveIcon,
  Layers,
  SearchIcon,
  UngroupIcon,
  XIcon,
  XLineTopIcon,
} from '@lucide/vue';
import {
  canonicalizePath,
  getPathDisplayName,
  getPathDisplayValue,
  isUnixFilesystemRoot,
  isWindowsDriveRootPath,
} from '@/utils/normalize-path';
import { getIconComponent, type UserDirectory } from '@/modules/home/composables/use-user-directories';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useShortcutsStore, type ShortcutId } from '@/stores/runtime/shortcuts';
import { useFileBrowserDragSession } from '@/modules/navigator/components/file-browser/composables/use-file-browser-drag-session';
import { resolveAliasDisplayName } from '@/utils/alias';
import { prefetchTabEntries } from '@/modules/navigator/components/file-browser/utils/tab-prefetch';

interface Props {
  tabGroup: Tab[];
  tabGroupIndex?: number;
  previewEnabled: boolean;
  userDirectories: UserDirectory[];
  paneIndex?: DualPaneIndex;
}

interface Emits {
  (event: 'close-tab', value: Tab[]): void;
}

const props = withDefaults(defineProps<Props>(), {
  tabGroup: () => ([]),
  tabGroupIndex: -1,
  paneIndex: 0,
});

const emit = defineEmits<Emits>();

const { t } = useI18n();
const workspacesStore = useWorkspacesStore();
const shortcutsStore = useShortcutsStore();
const userSettingsStore = useUserSettingsStore();
const dragSession = useFileBrowserDragSession();
const activeFileBrowserDragState = dragSession.dragState;

const showTabPreview = true;
const NAVIGATOR_TAB_WIDTH = 168;
const LONG_PRESS_DELAY = 500;
const LONG_PRESS_MOVE_THRESHOLD = 10;
const TAB_DRAG_HOVER_OPEN_DELAY = 500;

const tabRef = ref<HTMLElement | null>(null);
const isEditingAlias = ref(false);
const aliasDraft = ref('');
const aliasInputRef = ref<HTMLInputElement | null>(null);
const isDropdownOpen = ref(false);
const isLongPressing = ref(false);
const isPressing = ref(false);
const isDragOver = ref(false);
const startPosition = ref({
  x: 0,
  y: 0,
});

const { start: startLongPressTimer, stop: stopLongPressTimer } = useTimeoutFn(() => {
  isLongPressing.value = true;
  isDropdownOpen.value = true;
}, LONG_PRESS_DELAY, { immediate: false });

useEventListener(document, 'pointermove', (event: PointerEvent) => {
  if (!isPressing.value) return;

  const deltaX = Math.abs(event.clientX - startPosition.value.x);
  const deltaY = Math.abs(event.clientY - startPosition.value.y);
  const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

  if (distance > LONG_PRESS_MOVE_THRESHOLD) {
    stopLongPressTimer();
  }
});

useEventListener(document, 'pointerup', () => {
  isPressing.value = false;
  stopLongPressTimer();
});

useEventListener(document, 'pointercancel', () => {
  isPressing.value = false;
  stopLongPressTimer();
});

function handlePointerDown(event: PointerEvent) {
  if (event.pointerType !== 'touch') return;

  isPressing.value = true;
  startPosition.value = {
    x: event.clientX,
    y: event.clientY,
  };
  startLongPressTimer();
}

const isActive = computed(() => {
  const paneCurrentTabGroup = props.paneIndex === 1
    ? workspacesStore.secondaryCurrentTabGroup
    : workspacesStore.currentTabGroup;
  return props.tabGroup?.[0]?.id === paneCurrentTabGroup?.[0]?.id;
});

const canCloseAllDuplicateTabs = computed(() => props.paneIndex === 0 && workspacesStore.hasDuplicatePathTabs);
const dropTargetTab = computed(() => props.tabGroup.find(tab => tab.type === 'directory'));
const isFileBrowserDragActive = computed(() => activeFileBrowserDragState.value.isActive);
const isTabPreviewDisabled = computed(() =>
  !(props.previewEnabled && showTabPreview) || isDropdownOpen.value || isFileBrowserDragActive.value
  || isEditingAlias.value,
);
const canDropOnTab = computed(() => isFileBrowserDragActive.value && !!dropTargetTab.value?.path);

const { start: startDragHoverOpenTimer, stop: stopDragHoverOpenTimer } = useTimeoutFn(() => {
  if (!isFileBrowserDragActive.value || isActive.value || props.tabGroup.length === 0) {
    return;
  }

  workspacesStore.openTabGroup(props.tabGroup, { paneIndex: props.paneIndex });
}, TAB_DRAG_HOVER_OPEN_DELAY, { immediate: false });

function getTabFolderName(tab: Tab | undefined): string {
  if (!tab) {
    return '';
  }

  return getPathDisplayName(tab.path, t) || getPathDisplayName(tab.name, t) || tab.name || tab.path;
}

// OneCommander tab alias wins over the folder name and is kept while
// the tab navigates; tooltip still shows the real folder + path.
function getTabDisplayName(tab: Tab | undefined): string {
  return resolveAliasDisplayName(tab?.alias, getTabFolderName(tab));
}

async function startAliasEdit() {
  const tab = props.tabGroup[0];

  if (!tab) {
    return;
  }

  aliasDraft.value = tab.alias ?? getTabFolderName(tab);
  isEditingAlias.value = true;
  await nextTick();
  aliasInputRef.value?.focus();
  aliasInputRef.value?.select();
}

function commitAliasEdit() {
  if (!isEditingAlias.value) {
    return;
  }

  isEditingAlias.value = false;
  const tab = props.tabGroup[0];

  if (tab) {
    // Empty (or the folder name itself) clears the alias.
    const draft = aliasDraft.value.trim();
    workspacesStore.setTabAlias(tab, draft === getTabFolderName(tab) ? '' : draft);
  }
}

function cancelAliasEdit() {
  isEditingAlias.value = false;
}

function getTabIcon(tab: Tab): Component {
  if (tab.type === 'search') {
    return SearchIcon;
  }

  if (isWindowsDriveRootPath(tab.path) || isUnixFilesystemRoot(tab.path)) {
    return HardDriveIcon;
  }

  const tabPath = canonicalizePath(tab.path);
  const userDirectory = props.userDirectories.find(directory => canonicalizePath(directory.path) === tabPath);

  return userDirectory ? getIconComponent(userDirectory.iconName) : FolderIcon;
}

const tabIcons = computed(() => props.tabGroup.map(getTabIcon));

// Small order note matching the Ctrl+1..Ctrl+9 shortcuts. Groups past
// the ninth have no number shortcut, so they get no badge.
const shortcutNumber = computed(() => {
  const number = (props.tabGroupIndex ?? -1) + 1;
  return number >= 1 && number <= 9 ? number : null;
});

const shortcutLabel = computed(() => (
  shortcutNumber.value
    ? shortcutsStore.getShortcutLabel(`switchToTabGroup${shortcutNumber.value}` as ShortcutId)
    : ''
));

function tabOnClick(tabGroup: Tab[]) {
  if (isLongPressing.value) {
    isLongPressing.value = false;
    return;
  }

  workspacesStore.openTabGroup(tabGroup, { paneIndex: props.paneIndex });
}

function handleContextMenu(event: MouseEvent) {
  event.preventDefault();
  isDropdownOpen.value = true;
}

function handleTabMouseDown(event: MouseEvent) {
  if (event.button === 1) {
    event.preventDefault();
    event.stopPropagation();
    emit('close-tab', props.tabGroup);
  }
}

let tabPrefetchTimer: ReturnType<typeof setTimeout> | null = null;

function handleTabMouseEnter() {
  // Warm the tab's entries/ancestor columns on hover intent so the
  // click paints from cache instead of reloading the tab.
  if (!isActive.value && props.tabGroup.length > 0) {
    if (tabPrefetchTimer) {
      clearTimeout(tabPrefetchTimer);
    }

    tabPrefetchTimer = setTimeout(() => {
      tabPrefetchTimer = null;
      props.tabGroup.forEach(tab => prefetchTabEntries(tab));
    }, 120);
  }

  if (!isFileBrowserDragActive.value || props.tabGroup.length === 0) {
    return;
  }

  isDragOver.value = canDropOnTab.value;

  if (isActive.value) {
    return;
  }

  startDragHoverOpenTimer();
}

function handleTabMouseLeave() {
  isDragOver.value = false;
  stopDragHoverOpenTimer();

  if (tabPrefetchTimer) {
    clearTimeout(tabPrefetchTimer);
    tabPrefetchTimer = null;
  }
}

function handleTabMouseUp(event: MouseEvent) {
  if (!canDropOnTab.value || !dropTargetTab.value?.path) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  isDragOver.value = false;
  stopDragHoverOpenTimer();
  dragSession.dropOn(dropTargetTab.value.path, event.shiftKey ? 'copy' : undefined);
}

async function duplicateTab() {
  const path = props.tabGroup[0]?.path;

  if (!path) {
    return;
  }

  await workspacesStore.openNewTabGroup(path, { paneIndex: props.paneIndex });
}

const canMoveToOtherPane = computed(() => (
  (workspacesStore.currentWorkspace?.secondaryTabGroups?.length ?? 0) > 0
  && props.tabGroup.length === 1
));

function moveToOtherPane() {
  void workspacesStore.moveTabGroupToOtherPane(props.tabGroup, props.paneIndex);
}

function separateTabs() {
  workspacesStore.separateTabGroup(props.tabGroup);
}

function closeOtherTabs() {
  workspacesStore.closeOtherTabGroups(props.tabGroup, props.paneIndex);
}

function closeAllDuplicateTabs() {
  if (canCloseAllDuplicateTabs.value) {
    workspacesStore.closeAllDuplicatePathTabs();
  }
}

function closeAllTabs() {
  workspacesStore.closeAllTabGroups(props.paneIndex);
}

onBeforeUnmount(() => {
  isDragOver.value = false;
  stopDragHoverOpenTimer();
});
</script>

<template>
  <DropdownMenu
    v-model:open="isDropdownOpen"
  >
    <Tooltip
      :disabled="isTabPreviewDisabled"
      :key="isTabPreviewDisabled ? 'disabled' : 'enabled'"
    >
      <TooltipTrigger as-child>
        <DropdownMenuTrigger
          as-child
          :disabled="true"
        >
          <div
            v-if="tabGroup.length"
            ref="tabRef"
            v-wave
            class="tab"
            :class="{ 'tab--active-title-bold': userSettingsStore.userSettings.navigator.boldActiveTabTitle }"
            :style="{
              '--tab-width': `${props.tabGroup.length === 2 ? NAVIGATOR_TAB_WIDTH * 2 : NAVIGATOR_TAB_WIDTH}px`
            }"
            :is-active="isActive"
            :data-drag-over="isDragOver || undefined"
            @click.stop="tabOnClick(props.tabGroup)"
            @mousedown="handleTabMouseDown"
            @mouseup="handleTabMouseUp"
            @contextmenu="handleContextMenu"
            @pointerdown="handlePointerDown"
            @mouseenter="handleTabMouseEnter"
            @mouseleave="handleTabMouseLeave"
          >
            <span
              v-if="shortcutNumber"
              class="tab__shortcut-number"
              aria-hidden="true"
            >{{ shortcutNumber }}</span>
            <template
              v-for="(tab, index) in props.tabGroup"
              :key="tab.id"
            >
              <span
                v-if="index > 0"
                class="tab__divider"
              />
              <div class="tab__segment">
                <component
                  :is="tabIcons[index]"
                  :size="14"
                  class="tab__icon"
                />
                <input
                  v-if="isEditingAlias && index === 0"
                  ref="aliasInputRef"
                  v-model="aliasDraft"
                  class="tab__alias-input"
                  type="text"
                  @click.stop
                  @mousedown.stop
                  @keydown.enter.prevent="commitAliasEdit"
                  @keydown.esc.prevent="cancelAliasEdit"
                  @blur="commitAliasEdit"
                >
                <span
                  v-else
                  class="tab__title"
                >
                  {{ getTabDisplayName(tab) }}
                </span>
              </div>
            </template>

            <button
              class="tab__close-button"
              x-small
              icon
              @click.stop="emit('close-tab', props.tabGroup)"
            >
              <XIcon :size="14" />
            </button>
          </div>
        </DropdownMenuTrigger>
      </TooltipTrigger>
      <DropdownMenuContent
        align="start"
        class="tab__dropdown-menu"
      >
        <DropdownMenuItem @select="startAliasEdit">
          <PencilIcon
            class="tab__menu-button-icon"
            :size="14"
          />
          {{ t('tabs.changeAlias') }}
        </DropdownMenuItem>
        <DropdownMenuItem
          class="tab__menu-item-with-shortcut"
          @select="duplicateTab"
        >
          <CopyPlusIcon
            class="tab__menu-button-icon"
            :size="14"
          />
          {{ t('tabs.duplicateTab') }}
          <DropdownMenuShortcut v-if="shortcutsStore.getShortcutLabel('duplicateCurrentTab')">
            {{ shortcutsStore.getShortcutLabel('duplicateCurrentTab') }}
          </DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          v-if="canMoveToOtherPane"
          @select="moveToOtherPane"
        >
          <UngroupIcon
            class="tab__menu-button-icon"
            :size="14"
          />
          {{ t('tabs.moveTabToOtherPane') }}
        </DropdownMenuItem>
        <DropdownMenuItem
          v-if="props.tabGroup.length > 1"
          @select="separateTabs"
        >
          <UngroupIcon
            class="tab__menu-button-icon"
            :size="14"
          />
          {{ t('tabs.separateTabs') }}
        </DropdownMenuItem>
        <DropdownMenuItem @select="closeOtherTabs">
          <XLineTopIcon
            class="tab__menu-button-icon"
            :size="14"
          />
          {{ t('tabs.closeOtherTabs') }}
        </DropdownMenuItem>
        <DropdownMenuItem @select="closeAllTabs">
          <XIcon
            class="tab__menu-button-icon"
            :size="14"
          />
          {{ t('tabs.closeAllTabs') }}
        </DropdownMenuItem>
        <DropdownMenuItem
          :disabled="!canCloseAllDuplicateTabs"
          @select="closeAllDuplicateTabs"
        >
          <Layers
            class="tab__menu-button-icon"
            :size="14"
          />
          {{ t('tabs.closeDuplicateTabs') }}
        </DropdownMenuItem>
      </DropdownMenuContent>
      <TooltipContent
        side="bottom"
        class="tab__tooltip-content"
      >
        <span>
          <div
            v-for="(tab, index) in props.tabGroup"
            :key="index"
          >
            <div class="tab__tooltip-title">
              {{ getTabDisplayName(tab) }}
            </div>
            <div
              v-if="tab.alias"
              class="tab__tooltip-subtitle"
            >
              {{ getTabFolderName(tab) }}
            </div>
            <div class="tab__tooltip-subtitle">
              {{ getPathDisplayValue(tab.path) }}
            </div>
          </div>
          <div
            v-if="shortcutLabel"
            class="tab__tooltip-shortcut"
          >
            {{ shortcutLabel }}
          </div>
        </span>
      </TooltipContent>
    </Tooltip>
  </DropdownMenu>
</template>

<style>
.tab {
  position: relative;
  display: flex;
  overflow: hidden;
  width: var(--tab-width);
  min-width: 0;
  height: var(--tab-segment-height);
  align-items: center;
  padding: 0 28px 0 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  -webkit-app-region: no-drag;
  background-color: transparent;
  color: hsl(var(--foreground) / 82%);
  cursor: pointer;
  gap: 8px;
  transition: border-color 0.15s ease, background-color 0.15s ease;
  user-select: none;

  --tab-accent: color-mix(in oklch, hsl(var(--primary)), white 35%);
}

.tab:hover {
  background-color: hsl(var(--foreground) / 5%);
}

.tab[is-active="true"] {
  border-color: hsl(var(--primary) / 55%);
  background-color: hsl(var(--primary) / 16%);
  color: hsl(var(--foreground) / 90%);
}

.tab[is-active="true"]::after {
  position: absolute;
  top: 50%;
  left: 3px;
  width: 2px;
  height: 10px;
  border-radius: 1px;
  margin-top: -5px;
  background-color: var(--tab-accent);
  content: "";
}

.tab[is-active="true"] .tab__icon {
  color: var(--tab-accent);
}

.tab[is-active="true"].tab--active-title-bold .tab__title {
  font-weight: 700;
}

.tab[data-drag-over] {
  background-color: var(--drop-target-background);
  outline: var(--drop-target-outline);
  outline-offset: var(--drop-target-outline-offset);
}

.tab__shortcut-number {
  display: inline-flex;
  min-width: 14px;
  height: 14px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  padding: 0 3px;
  border-radius: 4px;
  background-color: hsl(var(--foreground) / 8%);
  color: hsl(var(--muted-foreground));
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
}

.tab[is-active="true"] .tab__shortcut-number {
  background-color: hsl(var(--primary) / 22%);
  color: var(--tab-accent);
}

.tab__segment {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 6px;
}

.tab__icon {
  flex-shrink: 0;
  opacity: 0.9;
}

.tab__divider {
  --tab-divider-color: hsl(var(--foreground) / 38%);

  width: 11px;
  height: 24px;
  flex-shrink: 0;
  background-color: var(--tab-divider-color);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 11 24'%3E%3Cdefs%3E%3ClinearGradient id='top' x2='0' y2='1'%3E%3Cstop offset='0' stop-opacity='0'/%3E%3Cstop offset='1'/%3E%3C/linearGradient%3E%3ClinearGradient id='bottom' x2='0' y2='1'%3E%3Cstop offset='0'/%3E%3Cstop offset='1' stop-opacity='0'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='5' y='0' width='1' height='7' fill='url(%23top)'/%3E%3Crect x='5' y='17' width='1' height='7' fill='url(%23bottom)'/%3E%3Cpath d='M5.5 7.5 10 12 5.5 16.5 1 12Z' fill='none' stroke='%23000'/%3E%3Cpath d='M5.5 10.5 7 12 5.5 13.5 4 12Z'/%3E%3C/svg%3E") center / 11px 24px no-repeat;
}

.tab[is-active="true"] .tab__divider {
  --tab-divider-color: var(--tab-accent);
}

.tab__title {
  overflow: hidden;
  min-width: 0;
  flex: 1;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab[is-active="true"] .tab__title {
  font-weight: 600;
}

.tab__alias-input {
  width: 100%;
  min-width: 0;
  padding: 1px 4px;
  border: 1px solid hsl(var(--primary) / 60%);
  border-radius: var(--radius-sm);
  background-color: hsl(var(--background));
  color: hsl(var(--foreground));
  font-size: 12px;
  outline: none;
}

.tab__close-button {
  position: absolute;
  right: 3px;
  display: flex;
  width: 22px;
  height: 22px;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: inherit;
  opacity: 0.5;
}

.tab:hover .tab__close-button,
.tab[is-active="true"] .tab__close-button {
  opacity: 0.9;
}

.tab__close-button:focus-visible {
  opacity: 1;
  outline: 2px solid hsl(var(--ring) / 50%);
  outline-offset: var(--ring-outline-offset);
}

.tab__close-button:hover {
  background-color: hsl(var(--primary) / 20%);
}

.tab__tooltip-title {
  overflow: hidden;
  color: hsl(var(--foreground));
  font-size: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab__tooltip-subtitle {
  overflow: hidden;
  color: hsl(var(--foreground) / 50%);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab__tooltip-shortcut {
  margin-top: 6px;
  color: hsl(var(--foreground) / 50%);
  font-size: 12px;
}

.tab__tooltip-content {
  min-width: 200px;
  max-width: 400px;
}

.tab__dropdown-menu {
  min-width: 220px;
}

.tab__menu-item-with-shortcut {
  gap: 8px;
}

.tab__menu-button {
  color: hsl(var(--muted-foreground));
}

.tab__menu-button-icon {
  margin-right: 8px;
}
</style>
