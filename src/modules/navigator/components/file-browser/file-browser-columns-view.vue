<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import {
  computed, nextTick, onBeforeUnmount, ref, watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { ChevronRightIcon } from '@lucide/vue';
import type { DirEntry } from '@/types/dir-entry';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { resolveNavigatorFolderSettings } from '@/modules/navigator/utils/resolve-navigator-folder-settings';
import { resolveDirectoryContents } from '@/utils/virtual-locations';
import { getPathDisplayName } from '@/utils/normalize-path';
import { LOCATIONS_VIRTUAL_PATH } from '@/utils/virtual-path-constants';
import QuickAccessDriveRows from '@/modules/nav-sidebar/components/quick-access-drive-rows.vue';
import FileBrowserEntryIcon from './file-browser-entry-icon.vue';
import FileBrowserEntryAgeBadge from './file-browser-entry-age-badge.vue';
import FileBrowserGridSectionBar from './file-browser-grid-section-bar.vue';
import FileBrowserListView from './file-browser-list-view.vue';
import {
  getFileBrowserEntrySections,
  type FileBrowserEntrySection,
} from './file-browser-entry-groups';
import { useFileBrowserContext } from './composables/use-file-browser-context';
import { formatBytes, formatDate } from './utils';
import { isExecutableDropTarget } from './utils/executable-drop';
import { animateScrollTo, cancelScrollAnimation } from './utils/smooth-scroll';
import {
  getColumnAncestorPaths,
  isActiveColumnEntry,
  resolveColumnLayout,
  resolveColumnWheelAction,
  sortColumnEntries,
  type ColumnLayoutState,
} from './utils/file-browser-columns';

interface MillerColumn {
  path: string;
  isDrives?: boolean;
  entries: DirEntry[];
  isCurrent: boolean;
  nextColumnPath: string | null;
  state: ColumnLayoutState;
  width: number;
}

const ctx = useFileBrowserContext();
const userSettingsStore = useUserSettingsStore();
const { t } = useI18n();

const containerRef = ref<HTMLElement | null>(null);
const containerWidth = ref(0);
const ancestorEntriesCache = ref(new Map<string, DirEntry[]>());
let loadGeneration = 0;
let resizeObserver: ResizeObserver | null = null;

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

  // At a drive root (D:/) prepend a This PC / Locations column listing
  // all drives with capacity bars, OneCommander style: the drives column
  // fills the remaining width and the destination stays fixed at right
  // instead of one column stretching across the whole pane.
  const isDriveRoot = paths.length === 1 && /^[A-Za-z]:\/$/.test(paths[0]);
  const displayPaths = isDriveRoot ? [LOCATIONS_VIRTUAL_PATH, ...paths] : paths;

  // OneCommander layout: the destination column has a fixed width pinned
  // to the pane's right edge at any depth, full ancestors share the
  // remaining width equally, older ones collapse to slim strips (see util).
  const layout = resolveColumnLayout(displayPaths.length, containerWidth.value);

  return displayPaths.map((path, index) => {
    const isCurrent = index === displayPaths.length - 1;

    return {
      path,
      isDrives: path === LOCATIONS_VIRTUAL_PATH,
      // The current folder column reuses the navigator entry pipeline
      // (configured sorting, filter query, hidden files). Ancestor columns
      // are folders-first by name, OneCommander style.
      entries: isCurrent
        ? ctx.entries.value
        : sortColumnEntries(ancestorEntriesCache.value.get(path) ?? [], showHiddenFiles.value),
      isCurrent,
      nextColumnPath: displayPaths[index + 1] ?? null,
      state: layout[index].state,
      width: layout[index].width,
    };
  });
});

// The current column width is fixed by the layout util, so detail columns
// drop out based on that width alone (narrow pane) instead of depth.
const currentColumnWidth = computed(() => columns.value.at(-1)?.width ?? 0);
// Group-by is kept in Columns: the destination column renders the same
// sections (kind / modified / none, per the folder grouping setting) as
// list view. Ancestor columns stay flat compact navigation.
const currentColumnSections = computed<FileBrowserEntrySection[]>(() => (
  getFileBrowserEntrySections(ctx.entries.value, ctx.grouping.value)
));

function columnSections(column: MillerColumn): FileBrowserEntrySection[] {
  if (column.isCurrent) {
    return currentColumnSections.value;
  }

  return [{
    id: 'all',
    showHeader: false,
    labelKey: null,
    icon: 'none',
    entries: column.entries,
    cardHeight: 'file',
    headerPaddingTop: 0,
    gridLeadingPaddingTop: 0,
  }];
}

const showEntrySize = computed(() => currentColumnWidth.value >= 340);
const showEntryModified = computed(() => currentColumnWidth.value >= 430);

function columnStyle(column: MillerColumn) {
  return {
    flex: `0 0 ${column.width}px`,
    width: `${column.width}px`,
    // Pin the fixed destination column to the right edge even when the
    // ancestors do not fill the pane (root, all ancestors collapsed).
    ...(column.isCurrent ? { marginInlineStart: 'auto' } : {}),
  };
}

function getEntrySizeDisplay(entry: DirEntry): string {
  if (entry.is_file) {
    return formatBytes(entry.size);
  }

  return entry.item_count !== null
    ? t('fileBrowser.itemCount', { count: entry.item_count })
    : '—';
}

async function loadAncestorColumns(paths: string[]) {
  const generation = ++loadGeneration;
  const missingPaths = paths.slice(0, -1).filter(path => path !== LOCATIONS_VIRTUAL_PATH && !ancestorEntriesCache.value.has(path));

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

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function scrollToCurrentColumn(smooth = false) {
  // Sequence: Vue renders the new columns (nextTick), the browser lays
  // them out (one rAF), only then measure and start ONE rAF scroll
  // animation. Measuring/scrolling in the same frame as the width
  // relayout was the visible jolt; native behavior:'smooth' retargeted
  // unpredictably on top of it.
  nextTick(() => {
    requestAnimationFrame(() => {
      const container = containerRef.value;

      if (!container) {
        return;
      }

      const reducedMotion = prefersReducedMotion();
      const animate = smooth && !reducedMotion;

      // Keep the active folder visible inside each ancestor column.
      // Adjust only that column's vertical scroll: scrollIntoView would
      // also scroll the container horizontally and pull the destination
      // column back off the right edge. Instant when already visible.
      container
        .querySelectorAll<HTMLElement>('[data-ancestor-active="true"]')
        .forEach((element) => {
          const entries = element.parentElement;

          if (!entries) {
            return;
          }

          const elementRect = element.getBoundingClientRect();
          const entriesRect = entries.getBoundingClientRect();

          if (elementRect.top < entriesRect.top) {
            animateScrollTo(
              entries,
              'top',
              entries.scrollTop + elementRect.top - entriesRect.top,
              { reducedMotion: !animate },
            );
          }
          else if (elementRect.bottom > entriesRect.bottom) {
            animateScrollTo(
              entries,
              'top',
              entries.scrollTop + elementRect.bottom - entriesRect.bottom,
              { reducedMotion: !animate },
            );
          }
        });

      // Destination column pinned fully visible at the right edge; older
      // columns overflow to the left. Rapid clicks cancel and retarget
      // the same rAF animation from its current position — no jump.
      animateScrollTo(
        container,
        'left',
        container.scrollWidth - container.clientWidth,
        { reducedMotion: !animate },
      );
    });
  });
}

watch(columnPaths, (paths, previousPaths) => {
  if (!paths) {
    return;
  }

  void loadAncestorColumns(paths);
  // Smooth-scroll on any depth change: deeper, the new destination column
  // slides in from the right; shallower (ancestor header / empty-area
  // click), the expanded ancestor settles pinned right in one motion.
  // Same-depth navigation (sibling folder) snaps, resize snaps.
  scrollToCurrentColumn(!!previousPaths && paths.length !== previousPaths.length);
}, { immediate: true });

// Entries may change on disk while staying in the same folder; drop the
// ancestor cache whenever the current folder is refreshed.
watch(() => ctx.entries.value, () => {
  const paths = columnPaths.value;

  if (paths && paths.length > 1) {
    void loadAncestorColumns(paths);
  }
});

// Re-pin the destination column whenever the pane resizes (info panel
// toggled, split view dragged, window resized): the layout recomputes
// which ancestors collapse, then we scroll fully right again.
watch(containerRef, (container) => {
  resizeObserver?.disconnect();
  resizeObserver = null;

  if (!container || typeof ResizeObserver === 'undefined') {
    return;
  }

  resizeObserver = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width ?? 0;

    if (Math.abs(width - containerWidth.value) > 0.5) {
      containerWidth.value = width;
      scrollToCurrentColumn();
    }
  });
  resizeObserver.observe(container);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();

  if (containerRef.value) {
    cancelScrollAnimation(containerRef.value, 'left');
  }
});

function handleColumnsWheel(event: WheelEvent) {
  // Wheel isolation, native-first: each column's entries element is its
  // own overflow-y scroller (height chain pinned in file-browser-content),
  // so a vertical wheel over a column scrolls ONLY that column natively
  // with correct deltaMode/trackpad handling. We only stop the event
  // chaining to the outer file-browser ScrollArea viewport. The previous
  // manual scrollTop handler consumed every wheel event while the
  // columns did not actually overflow, which killed scrolling entirely.
  if (event.ctrlKey || event.metaKey) {
    return;
  }

  const container = containerRef.value;

  if (!container) {
    return;
  }

  const action = resolveColumnWheelAction(event, container.clientHeight);

  if (action.axis === 'container') {
    // Shift+wheel / horizontal trackpad: slide the column strip.
    event.preventDefault();
    event.stopPropagation();
    container.scrollLeft += action.delta;
    return;
  }

  const target = event.target as HTMLElement | null;
  const entries = target?.closest?.('.file-browser-columns-view__column-entries');

  if (entries) {
    // Native scroll of this column only; overscroll-behavior: contain
    // plus stopPropagation keeps ancestors/destination still.
    event.stopPropagation();
    return;
  }

  // Wheel over a column header or collapsed strip: no native scroller
  // under the cursor, so scroll that column's entries manually.
  const columnEntries = target
    ?.closest?.('.file-browser-columns-view__column')
    ?.querySelector<HTMLElement>('.file-browser-columns-view__column-entries');

  event.preventDefault();
  event.stopPropagation();

  if (columnEntries) {
    columnEntries.scrollTop += action.delta;
  }
}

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

function handleCollapsedColumnClick(column: MillerColumn) {
  // Clicking a collapsed strip navigates to that folder; it becomes the
  // destination column and the chain re-expands around it.
  void ctx.navigateToPath(column.path);
}

function handleAncestorColumnClick(column: MillerColumn, event?: MouseEvent) {
  // Clicking an ancestor level itself — its header ("TMP", "D:") or the
  // empty area below its entries, not a folder entry — expands that level
  // into the wide destination column and closes the deeper columns, same
  // as a breadcrumb click. The current column keeps its existing
  // empty-area behavior (deselect etc.), so this is ancestors only.
  // Ignore clicks on the column's own scrollbar track/thumb area.
  if (event && event.target === event.currentTarget) {
    const target = event.currentTarget as HTMLElement;

    if (event.offsetX >= target.clientWidth || event.offsetY >= target.clientHeight) {
      return;
    }
  }

  if (!column.isCurrent) {
    void ctx.navigateToPath(column.path);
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
    @wheel="handleColumnsWheel"
  >
    <section
      v-for="column in columns"
      :key="column.path"
      class="file-browser-columns-view__column"
      :class="{
        'file-browser-columns-view__column--current': column.isCurrent,
        'file-browser-columns-view__column--ancestor': !column.isCurrent
          && column.state !== 'collapsed',
        'file-browser-columns-view__column--collapsed': column.state === 'collapsed',
      }"
      :style="columnStyle(column)"
      :data-column-path="column.path"
      :data-column-state="column.state"
      @click.self="handleAncestorColumnClick(column, $event)"
    >
      <button
        v-if="column.state === 'collapsed'"
        type="button"
        class="file-browser-columns-view__collapsed-strip"
        :title="column.path"
        @click="handleCollapsedColumnClick(column)"
      >
        <span class="file-browser-columns-view__collapsed-label">
          {{ getPathDisplayName(column.path) }}
        </span>
        <ChevronRightIcon
          :size="12"
          class="file-browser-columns-view__collapsed-chevron"
        />
      </button>
      <template v-else>
        <button
          v-if="!column.isCurrent"
          type="button"
          class="file-browser-columns-view__column-header file-browser-columns-view__column-header--ancestor"
          :title="column.path"
          @click="handleAncestorColumnClick(column)"
        >
          <span class="file-browser-columns-view__column-header-name">
            {{ column.isDrives ? t('locations') : getPathDisplayName(column.path) }}
          </span>
        </button>
        <header
          v-else
          class="file-browser-columns-view__column-header file-browser-columns-view__column-header--current"
          :title="column.path"
        >
          <span class="file-browser-columns-view__column-header-name">
            {{ getPathDisplayName(column.path) }}
          </span>
          <span
            v-if="showEntrySize"
            class="file-browser-columns-view__entry-size"
          >
            {{ t('fileBrowser.size') }}
          </span>
          <span
            v-if="showEntryModified"
            class="file-browser-columns-view__entry-modified"
          >
            {{ t('fileBrowser.modified') }}
          </span>
        </header>
        <div
          class="file-browser-columns-view__column-entries"
          @click.self="handleAncestorColumnClick(column, $event)"
        >
          <QuickAccessDriveRows
            v-if="column.isDrives"
            :active-path="ctx.currentPath.value"
            @open="ctx.navigateToPath($event)"
          />
          <template
            v-for="section in columnSections(column)"
            :key="section.id"
          >
            <div
              v-if="section.showHeader && section.labelKey"
              class="file-browser-columns-view__section-header"
            >
              <FileBrowserGridSectionBar
                :label="t(section.labelKey)"
                :count="section.entries.length"
                :icon="section.icon"
              />
            </div>
            <div
              v-for="entry in section.entries"
              :key="entry.path"
              role="button"
              tabindex="0"
              class="file-browser-columns-view__entry"
              :class="{
                'file-browser-columns-view__entry--dir': entry.is_dir,
                'file-browser-columns-view__entry--hidden': entry.is_hidden,
                'file-browser-columns-view__entry--current': column.isCurrent,
              }"
              :title="entry.name"
              :data-entry-path="column.isCurrent || isExecutableDropTarget(entry.path) ? entry.path : undefined"
              :data-ancestor-active="!column.isCurrent
                && column.nextColumnPath
                && isActiveColumnEntry(entry.path, column.nextColumnPath)
                ? 'true'
                : undefined"
              :data-selected="column.isCurrent && ctx.isEntrySelected(entry) ? 'true' : undefined"
              :data-drop-target="entry.is_dir || isExecutableDropTarget(entry.path) || undefined"
              :data-drop-kind="isExecutableDropTarget(entry.path) ? 'executable' : undefined"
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
                :size="column.isCurrent ? 18 : 16"
                class="file-browser-columns-view__entry-icon"
                :class="{ 'file-browser-columns-view__entry-icon--folder': entry.is_dir }"
              />
              <span class="file-browser-columns-view__entry-name">{{ entry.name }}</span>
              <template v-if="column.isCurrent">
                <FileBrowserEntryAgeBadge :modified-time="entry.modified_time" />
                <span
                  v-if="showEntrySize"
                  class="file-browser-columns-view__entry-size"
                >
                  {{ getEntrySizeDisplay(entry) }}
                </span>
                <span
                  v-if="showEntryModified"
                  class="file-browser-columns-view__entry-modified"
                >
                  {{ entry.modified_time > 0 ? formatDate(entry.modified_time) : '' }}
                </span>
              </template>
              <ChevronRightIcon
                v-else-if="entry.is_dir"
                :size="12"
                class="file-browser-columns-view__entry-chevron"
              />
            </div>
          </template>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.file-browser-columns-view {
  display: flex;
  overflow: auto hidden;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
  flex: 1;
  align-items: stretch;
  overflow-anchor: none;
  overscroll-behavior: contain;

  /* Scroll anchoring fights the rAF scroll animation when column
     widths relayout on navigation: a visible jolt. We pin the
     destination column ourselves, so anchoring must stay off. */
}

.file-browser-columns-view__column {
  display: flex;
  overflow: hidden;
  min-width: 0;
  box-sizing: border-box;
  flex-direction: column;
  border-inline-end: 1px solid hsl(var(--border) / 60%);
}

.file-browser-columns-view__column--current {
  background-color: hsl(var(--foreground) / 2%);
  border-inline-end: none;
}

.file-browser-columns-view__column--collapsed {
  background-color: hsl(var(--foreground) / 3%);
}

.file-browser-columns-view__collapsed-strip {
  display: flex;
  height: 100%;
  flex: 1;
  flex-direction: column;
  align-items: center;
  padding: 8px 0;
  border: none;
  background: none;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  font: inherit;
  gap: 6px;
}

.file-browser-columns-view__collapsed-strip:hover {
  background-color: hsl(var(--foreground) / 6%);
  color: hsl(var(--foreground));
}

.file-browser-columns-view__collapsed-strip:focus-visible {
  outline: 2px solid hsl(var(--ring) / 50%);
  outline-offset: -2px;
}

.file-browser-columns-view__collapsed-label {
  overflow: hidden;
  max-height: 100%;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
  writing-mode: vertical-rl;
}

.file-browser-columns-view__collapsed-chevron {
  flex-shrink: 0;
  color: hsl(var(--muted-foreground) / 70%);
}

.file-browser-columns-view__column-header {
  display: flex;
  overflow: hidden;
  flex-shrink: 0;
  align-items: baseline;
  padding: 6px 8px 4px;
  color: hsl(var(--foreground) / 78%);
  font-size: 12px;
  font-weight: 700;
  gap: 8px;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  white-space: nowrap;
}

.file-browser-columns-view__column-header--current {
  border-bottom: 1px solid hsl(var(--border) / 60%);
  padding-inline: 12px;
}

button.file-browser-columns-view__column-header--ancestor {
  width: 100%;
  border: none;
  background: none;
  cursor: pointer;
  font: inherit;
  text-align: start;
}

button.file-browser-columns-view__column-header--ancestor:hover {
  background-color: hsl(var(--primary) / 10%);
  color: hsl(var(--foreground));
}

button.file-browser-columns-view__column-header--ancestor:focus-visible {
  outline: 2px solid hsl(var(--ring) / 50%);
  outline-offset: -2px;
}

.file-browser-columns-view__column--ancestor
  .file-browser-columns-view__column-entries {
  cursor: pointer;
}

.file-browser-columns-view__column--ancestor:hover {
  background-color: hsl(var(--foreground) / 2%);
}

.file-browser-columns-view__column-header-name {
  overflow: hidden;
  min-width: 0;
  flex: 1;
  text-overflow: ellipsis;
}

.file-browser-columns-view__section-header {
  padding-top: 8px;
  padding-bottom: 2px;
}

.file-browser-columns-view__section-header :deep(.file-browser-grid-section-bar) {
  padding: 5px 8px;
  font-size: 11px;
}

.file-browser-columns-view__column-entries {
  overflow: hidden auto;
  min-height: 0;
  flex: 1;
  padding: 0 4px 8px;
  overflow-anchor: none;
  overscroll-behavior: contain;
}

.file-browser-columns-view__entry {
  position: relative;
  display: flex;
  align-items: center;
  padding: 3px 6px;
  border-radius: var(--radius-sm);
  color: hsl(var(--foreground));
  cursor: default;
  font-size: 12px;
  gap: 6px;
  transition: background-color 0.15s ease, box-shadow 0.15s ease;
  user-select: none;
}

.file-browser-columns-view__entry--current {
  padding: 5px 8px;
  font-size: 13px;
  gap: 8px;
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
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-browser-columns-view__entry-size {
  overflow: hidden;
  width: 72px;
  flex-shrink: 0;
  color: hsl(var(--muted-foreground));
  font-size: 11px;
  text-align: end;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-browser-columns-view__entry-modified {
  overflow: hidden;
  width: 132px;
  flex-shrink: 0;
  color: hsl(var(--muted-foreground));
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-browser-columns-view__column-header .file-browser-columns-view__entry-size,
.file-browser-columns-view__column-header .file-browser-columns-view__entry-modified {
  color: inherit;
  font-size: inherit;
}

.file-browser-columns-view__entry-chevron {
  flex-shrink: 0;
  color: hsl(var(--muted-foreground) / 70%);
}

@media (prefers-reduced-motion: reduce) {
  .file-browser-columns-view__entry {
    transition: none;
  }
}
</style>

<style scoped>
.file-browser-columns-view__entry[data-drag-over] {
  background-color: var(--drop-target-background);
  outline: var(--drop-target-outline);
  outline-offset: var(--drop-target-outline-offset);
}

.file-browser-columns-view__entry[data-drag-over][data-drop-kind='executable'] {
  background-color: hsl(38deg 92% 50% / 22%);
  outline: 2px solid hsl(38deg 92% 50% / 85%);
  outline-offset: -2px;
}
</style>
