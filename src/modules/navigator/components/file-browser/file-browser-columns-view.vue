<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { ChevronRightIcon } from '@lucide/vue';
import type { DirEntry } from '@/types/dir-entry';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { resolveNavigatorFolderSettings } from '@/modules/navigator/utils/resolve-navigator-folder-settings';
import { resolveDirectoryContents } from '@/utils/virtual-locations';
import { getPathDisplayName } from '@/utils/normalize-path';
import FileBrowserEntryIcon from './file-browser-entry-icon.vue';
import FileBrowserListView from './file-browser-list-view.vue';
import { useFileBrowserContext } from './composables/use-file-browser-context';
import {
  getColumnAncestorPaths,
  isActiveColumnEntry,
  sortColumnEntries,
} from './utils/file-browser-columns';

interface MillerColumn {
  path: string;
  entries: DirEntry[];
  isCurrent: boolean;
  nextColumnPath: string | null;
}

const ctx = useFileBrowserContext();
const userSettingsStore = useUserSettingsStore();

const containerRef = ref<HTMLElement | null>(null);
const ancestorEntriesCache = ref(new Map<string, DirEntry[]>());
let loadGeneration = 0;

const columnPaths = computed(() => getColumnAncestorPaths(ctx.currentPath.value));
const isColumnsSupported = computed(() => columnPaths.value !== null);

const showHiddenFiles = computed(() => resolveNavigatorFolderSettings(
  userSettingsStore.userSettings.navigator,
  ctx.currentPath.value,
).showHiddenFiles);

const columns = computed<MillerColumn[]>(() => {
  const paths = columnPaths.value;

  if (!paths) {
    return [];
  }

  return paths.map((path, index) => {
    const isCurrent = index === paths.length - 1;

    return {
      path,
      // The current folder column reuses the navigator entry pipeline
      // (configured sorting, filter query, hidden files). Ancestor columns
      // are folders-first by name, OneCommander style.
      entries: isCurrent
        ? ctx.entries.value
        : sortColumnEntries(ancestorEntriesCache.value.get(path) ?? [], showHiddenFiles.value),
      isCurrent,
      nextColumnPath: paths[index + 1] ?? null,
    };
  });
});

async function loadAncestorColumns(paths: string[]) {
  const generation = ++loadGeneration;
  const missingPaths = paths.slice(0, -1).filter(path => !ancestorEntriesCache.value.has(path));

  await Promise.all(missingPaths.map(async (path) => {
    try {
      const contents = await resolveDirectoryContents(path);

      if (generation !== loadGeneration) {
        return;
      }

      const nextCache = new Map(ancestorEntriesCache.value);
      nextCache.set(path, contents.entries);
      ancestorEntriesCache.value = nextCache;
    }
    catch {
      // Unreadable ancestor (permissions, removed drive): render it empty
      // instead of failing the whole columns view.
      if (generation === loadGeneration) {
        const nextCache = new Map(ancestorEntriesCache.value);
        nextCache.set(path, []);
        ancestorEntriesCache.value = nextCache;
      }
    }
  }));
}

function scrollToCurrentColumn() {
  nextTick(() => {
    const container = containerRef.value;

    if (!container) {
      return;
    }

    container.scrollLeft = container.scrollWidth;

    // Keep the active folder visible inside each ancestor column.
    container
      .querySelectorAll<HTMLElement>('[data-ancestor-active="true"]')
      .forEach(element => element.scrollIntoView({ block: 'nearest' }));
  });
}

watch(columnPaths, (paths) => {
  if (!paths) {
    return;
  }

  void loadAncestorColumns(paths);
  scrollToCurrentColumn();
}, { immediate: true });

// Entries may change on disk while staying in the same folder; drop the
// ancestor cache whenever the current folder is refreshed.
watch(() => ctx.entries.value, () => {
  const paths = columnPaths.value;

  if (paths && paths.length > 1) {
    void loadAncestorColumns(paths);
  }
});

function handleAncestorEntryClick(entry: DirEntry, column: MillerColumn) {
  if (entry.is_dir) {
    // OneCommander feel: a single click on a folder in an ancestor column
    // navigates into it and rebuilds the columns to its right.
    if (!isActiveColumnEntry(entry.path, column.nextColumnPath ?? '')) {
      void ctx.navigateToPath(entry.path);
    }

    return;
  }

  // A file in an ancestor column: go to its folder, then select it there so
  // the info/preview panel shows it.
  ctx.requestFocusEntryAfterRefresh(column.path, entry.path);
  void ctx.navigateToPath(column.path);
}

function handleAncestorEntryDoubleClick(entry: DirEntry) {
  if (!entry.is_dir) {
    void ctx.openFile(entry.path);
  }
}
</script>

<template>
  <FileBrowserListView v-if="!isColumnsSupported" />
  <div
    v-else
    ref="containerRef"
    class="file-browser-columns-view"
    data-e2e-root="file-browser-columns"
    @contextmenu.self="ctx.handleBackgroundContextMenu"
  >
    <section
      v-for="column in columns"
      :key="column.path"
      class="file-browser-columns-view__column"
      :class="{ 'file-browser-columns-view__column--current': column.isCurrent }"
      :data-column-path="column.path"
    >
      <header class="file-browser-columns-view__column-header">
        {{ getPathDisplayName(column.path) }}
      </header>
      <div class="file-browser-columns-view__column-entries">
        <div
          v-for="entry in column.entries"
          :key="entry.path"
          role="button"
          tabindex="0"
          class="file-browser-columns-view__entry"
          :class="{
            'file-browser-columns-view__entry--dir': entry.is_dir,
            'file-browser-columns-view__entry--hidden': entry.is_hidden,
          }"
          :data-entry-path="column.isCurrent ? entry.path : undefined"
          :data-ancestor-active="!column.isCurrent
            && column.nextColumnPath
            && isActiveColumnEntry(entry.path, column.nextColumnPath)
            ? 'true'
            : undefined"
          :data-selected="column.isCurrent && ctx.isEntrySelected(entry) ? 'true' : undefined"
          :data-drop-target="entry.is_dir || undefined"
          @mousedown="column.isCurrent ? ctx.onEntryMouseDown(entry, $event) : undefined"
          @mouseup="column.isCurrent ? ctx.onEntryMouseUp(entry, $event) : undefined"
          @click="!column.isCurrent ? handleAncestorEntryClick(entry, column) : undefined"
          @dblclick="!column.isCurrent ? handleAncestorEntryDoubleClick(entry) : undefined"
          @focus="column.isCurrent ? ctx.handleEntryFocus(entry, $event) : undefined"
          @contextmenu="column.isCurrent
            ? ctx.handleEntryContextMenu(entry)
            : $event.preventDefault()"
        >
          <FileBrowserEntryIcon
            :entry="entry"
            :size="16"
            class="file-browser-columns-view__entry-icon"
            :class="{ 'file-browser-columns-view__entry-icon--folder': entry.is_dir }"
          />
          <span class="file-browser-columns-view__entry-name">{{ entry.name }}</span>
          <ChevronRightIcon
            v-if="entry.is_dir"
            :size="14"
            class="file-browser-columns-view__entry-chevron"
          />
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.file-browser-columns-view {
  display: flex;
  overflow: auto hidden;
  width: 100%;
  height: 100%;
  min-height: 0;
  flex: 1;
  align-items: stretch;
  animation: sigma-ui-fade-in 0.2s ease-out;
}

.file-browser-columns-view__column {
  display: flex;
  overflow: hidden;
  width: 240px;
  min-width: 240px;
  flex-direction: column;
  border-inline-end: 1px solid hsl(var(--border) / 60%);
}

.file-browser-columns-view__column--current {
  width: 300px;
  min-width: 300px;
  background-color: hsl(var(--foreground) / 2%);
}

.file-browser-columns-view__column-header {
  overflow: hidden;
  flex-shrink: 0;
  padding: 8px 12px 6px;
  color: hsl(var(--muted-foreground));
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}

.file-browser-columns-view__column-entries {
  min-height: 0;
  flex: 1;
  padding: 0 4px 8px;
  overflow-y: auto;
}

.file-browser-columns-view__entry {
  position: relative;
  display: flex;
  align-items: center;
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  color: hsl(var(--foreground));
  cursor: default;
  font-size: 13px;
  gap: 8px;
  user-select: none;
}

.file-browser-columns-view__entry:hover {
  background-color: hsl(var(--foreground) / 5%);
}

.file-browser-columns-view__entry:focus-visible {
  outline: 2px solid hsl(var(--ring) / 50%);
  outline-offset: -2px;
}

.file-browser-columns-view__entry--hidden {
  opacity: 0.5;
}

.file-browser-columns-view__entry[data-selected] {
  background-color: hsl(var(--primary) / 14%);
  box-shadow: inset 0 0 0 1px hsl(var(--primary) / 40%);
}

.file-browser-columns-view__entry[data-ancestor-active="true"] {
  background-color: hsl(var(--primary) / 22%);
  color: hsl(var(--foreground));
  font-weight: 600;
}

.file-browser-columns-view__entry-icon {
  flex-shrink: 0;
  color: hsl(var(--muted-foreground));
}

.file-browser-columns-view__entry-icon--folder {
  color: hsl(var(--primary));
}

.file-browser-columns-view__entry-name {
  overflow: hidden;
  min-width: 0;
  flex: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-browser-columns-view__entry-chevron {
  flex-shrink: 0;
  color: hsl(var(--muted-foreground) / 70%);
}
</style>
