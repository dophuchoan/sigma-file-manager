<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import {
  computed, markRaw, nextTick, onActivated, onBeforeUnmount, onMounted, ref, watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronRightIcon } from '@lucide/vue';
import type { DirEntry } from '@/types/dir-entry';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import type { ListSortColumn } from '@/types/user-settings';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { persistNavigatorOptions } from '@/modules/navigator/utils/persist-navigator-folder-settings';
import { getNextNavigatorSortDirection } from './utils/file-browser-sort-columns';
import {
  clampDetailColumnWidth,
  resolveDetailColumnWidths,
  resolveVisibleDetailColumns,
  type DetailColumnId,
} from './utils/detail-columns';
import { resolveNavigatorFolderSettings } from '@/modules/navigator/utils/resolve-navigator-folder-settings';
import { invoke } from '@tauri-apps/api/core';
import { toast, ToastStatic } from '@/components/ui/toaster';
import { resolveDirectoryContents } from '@/utils/virtual-locations';
import { classifyColumnHeaderClick } from './utils/column-header-path-editor';
import { getPathDisplayName } from '@/utils/normalize-path';
import { LOCATIONS_VIRTUAL_PATH } from '@/utils/virtual-path-constants';
import {
  setSharedAncestorEntries,
  sharedAncestorEntriesCache,
} from './utils/shared-ancestor-entries-cache';
import QuickAccessDriveRows from '@/modules/nav-sidebar/components/quick-access-drive-rows.vue';
import FileBrowserEntryIcon from './file-browser-entry-icon.vue';
import FileBrowserEntryAgeBadge from './file-browser-entry-age-badge.vue';
import { useRecursiveAgeStore } from '@/stores/runtime/recursive-age';
import { useUserStatsStore } from '@/stores/storage/user-stats';
import { resolveDualLayoutSettings } from '@/modules/navigator/utils/dual-layout-settings';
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
  COLUMN_FLIP_EASING,
  columnFlipKeyframes,
  resolveColumnFlipPlan,
  shouldAnimateColumnFlip,
  type ColumnRect,
} from './utils/column-flip';
import {
  getColumnAncestorPaths,
  isActiveColumnEntry,
  resolveColumnLayout,
  resolveColumnWheelAction,
  resolveMinimalRevealScrollTop,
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
// Shared across tabs/panes (OneCommander keep-alive model): switching
// tabs must not re-read every ancestor directory.
const ancestorEntriesCache = sharedAncestorEntriesCache;
let loadGeneration = 0;
// Per-column vertical scroll, preserved across destination<->ancestor
// transitions so returning to a folder shows it exactly as left.
const columnScrollTops = new Map<string, number>();

function handleColumnEntriesScroll(column: MillerColumn, event: Event) {
  columnScrollTops.set(column.path, (event.currentTarget as HTMLElement).scrollTop);
}

let resizeObserver: ResizeObserver | null = null;

const columnPaths = computed(() => getColumnAncestorPaths(ctx.currentPath.value));
const isColumnsSupported = computed(() => columnPaths.value !== null);

const showHiddenFiles = computed(() => resolveNavigatorFolderSettings(
  userSettingsStore.userSettings.navigator,
  ctx.currentPath.value,
).showHiddenFiles);

const dualSettings = computed(() => resolveDualLayoutSettings(
  userSettingsStore.userSettings.navigator.dualLayoutSettings,
));
const flipDurationMs = computed(() => (
  dualSettings.value.animationEnabled ? dualSettings.value.animationDurationMs : 0
));
const recursiveAgeStore = useRecursiveAgeStore();
const userStatsStore = useUserStatsStore();
// Destination folder settings drive EVERY column (same sort/grouping).
const appliedFolderSettings = computed(() => resolveNavigatorFolderSettings(
  userSettingsStore.userSettings.navigator,
  ctx.currentPath.value,
));
const detailSortColumn = computed(() => appliedFolderSettings.value.listSortColumn);
const detailSortDirection = computed(() => appliedFolderSettings.value.listSortDirection);
const columnsStyle = computed(() => ({
  '--dual-icon-size': `${dualSettings.value.iconSize}px`,
  '--dual-row-height': `${dualSettings.value.rowHeight}px`,
  '--dual-font-size': `${dualSettings.value.fontSize}px`,
  '--dual-destination-width': `${dualSettings.value.destinationWidth}px`,
}));

function displayPathsFor(paths: string[]): string[] {
  // At a drive root (D:/) prepend a This PC / Locations column listing
  // all drives with capacity bars, OneCommander style: the drives column
  // fills the remaining width and the destination stays fixed at right
  // instead of one column stretching across the whole pane.
  const isDriveRoot = paths.length === 1 && /^[A-Za-z]:\/$/.test(paths[0]);
  return isDriveRoot ? [LOCATIONS_VIRTUAL_PATH, ...paths] : paths;
}

// Destination entries snapshot: while the next folder loads, the entry
// pipeline empties, which flashed an empty destination column before
// the new entries popped in. Keep showing the previous destination
// entries (non-interactive) until the new ones arrive, so the page
// slide carries real content the whole way.
const settledCurrentEntries = ref<DirEntry[]>([]);
// Header name held with the entries: the destination header used to
// switch to the new folder name instantly while held entries still
// showed the old folder, a visible mismatch flash at slide start.
const settledCurrentPath = ref('');
// While a page-slide runs, keep showing the previous destination
// entries even after the new folder loads: swapping content mid-slide
// (double-click open loads fast) popped/flashed inside the moving
// column. The hold releases when the slide ends.
const flipEntriesHold = ref(false);
let flipEntriesHoldTimer: ReturnType<typeof setTimeout> | null = null;

function holdEntriesForFlip() {
  flipEntriesHold.value = true;

  if (flipEntriesHoldTimer) {
    clearTimeout(flipEntriesHoldTimer);
  }

  flipEntriesHoldTimer = setTimeout(() => {
    flipEntriesHold.value = false;
    flipEntriesHoldTimer = null;
    settledCurrentEntries.value = ctx.entries.value;
    settledCurrentPath.value = ctx.currentPath.value;
  }, flipDurationMs.value);
}

watch(
  () => [ctx.isLoading.value, ctx.entries.value] as const,
  ([isLoading, entries]) => {
    if (flipEntriesHold.value && settledCurrentEntries.value.length > 0) {
      return;
    }

    if (!isLoading || entries.length > 0) {
      settledCurrentEntries.value = entries;
      settledCurrentPath.value = ctx.currentPath.value;
    }
  },
  { immediate: true },
);

const displayedCurrentEntries = computed<DirEntry[]>(() => (
  (ctx.isLoading.value && ctx.entries.value.length === 0)
  || (flipEntriesHold.value && settledCurrentEntries.value.length > 0
    && ctx.entries.value !== settledCurrentEntries.value)
    ? settledCurrentEntries.value
    : ctx.entries.value
));

function displayedColumnPath(column: MillerColumn): string {
  return column.isCurrent && isShowingStaleEntries.value && settledCurrentPath.value
    ? settledCurrentPath.value
    : column.path;
}

const isShowingStaleEntries = computed(() => (
  displayedCurrentEntries.value === settledCurrentEntries.value
  && settledCurrentEntries.value.length > 0
  && ctx.entries.value !== settledCurrentEntries.value
));

// Persistent columns, OneCommander model: existing columns keep
// their entry list identity across navigation so Vue does not
// re-render their rows. sortColumnEntries used to allocate a new
// array on every recompute, invalidating every ancestor column.
const sortedAncestorCache = new Map<string, {
  source: DirEntry[];
  signature: string;
  sorted: DirEntry[];
}>();

function ancestorSortSignature(): string {
  const recursive = dualSettings.value.recursiveAgeEnabled
    && detailSortColumn.value === 'modified'
    ? recursiveAgeStore.revision
    : 0;
  return [
    showHiddenFiles.value,
    detailSortColumn.value ?? 'name',
    detailSortDirection.value,
    recursive,
  ].join('|');
}

function sortedAncestorEntries(path: string): DirEntry[] {
  const source = ancestorEntriesCache.get(path) ?? [];
  const signature = ancestorSortSignature();
  const cached = sortedAncestorCache.get(path);

  if (cached && cached.source === source && cached.signature === signature) {
    return cached.sorted;
  }

  const sorted = sortColumnEntries(source, {
    showHiddenFiles: showHiddenFiles.value,
    column: detailSortColumn.value,
    direction: detailSortDirection.value,
    tagContext: {
      tags: userStatsStore.tags,
      taggedItems: userStatsStore.taggedItems,
      getModifiedTime: dualSettings.value.recursiveAgeEnabled
        ? entry => recursiveAgeStore.getEffectiveModifiedTime(entry)
        : undefined,
    },
  });
  sortedAncestorCache.set(path, {
    source,
    signature,
    sorted,
  });
  return sorted;
}

const columns = computed<MillerColumn[]>(() => {
  const paths = columnPaths.value;

  if (!paths) {
    return [];
  }

  const displayPaths = displayPathsFor(paths);

  // OneCommander layout: the destination column has a fixed width pinned
  // to the pane's right edge at any depth, full ancestors share the
  // remaining width equally, older ones collapse to slim strips (see util).
  const layout = resolveColumnLayout(displayPaths.length, containerWidth.value, {
    destinationWidth: dualSettings.value.destinationWidth,
    maxAncestorColumns: dualSettings.value.maxAncestorColumns,
    stripWidth: dualSettings.value.stripWidth,
  });

  return displayPaths.map((path, index) => {
    const isCurrent = index === displayPaths.length - 1;

    return {
      path,
      isDrives: path === LOCATIONS_VIRTUAL_PATH,
      // Every column uses the destination sort settings; only the
      // current column additionally applies the filter query.
      entries: isCurrent
        ? displayedCurrentEntries.value
        : sortedAncestorEntries(path),
      isCurrent,
      nextColumnPath: displayPaths[index + 1] ?? null,
      state: layout[index].state,
      width: layout[index].width,
    };
  });
});

// Hidden oldest ancestors (narrow pane, destination reserved first)
// are not rendered at all: rendering them at width 0 would still let
// their min-content push the destination off the right edge.
const visibleColumns = computed(() => columns.value.filter(
  column => column.state !== 'hidden',
));

// The current column width is fixed by the layout util, so detail columns
// drop out based on that width alone (narrow pane) instead of depth.
const currentColumnWidth = computed(() => columns.value.at(-1)?.width ?? 0);
// Group-by is kept in Columns: the destination column renders the same
// sections (kind / modified / none, per the folder grouping setting) as
// list view, and ancestor columns use the same grouping.
const currentColumnSections = computed<FileBrowserEntrySection[]>(() => {
  void recursiveAgeStore.revision;
  return getFileBrowserEntrySections(
    displayedCurrentEntries.value,
    ctx.grouping.value,
    Date.now(),
    entry => recursiveAgeStore.getEffectiveModifiedTime(entry),
    detailSortColumn.value,
  );
});

function columnSections(column: MillerColumn): FileBrowserEntrySection[] {
  if (column.isCurrent) {
    return currentColumnSections.value;
  }

  // Same group-by as destination: transitioning a folder to ancestor
  // must not change its section order either.
  void recursiveAgeStore.revision;
  return getFileBrowserEntrySections(
    column.entries,
    ctx.grouping.value,
    Date.now(),
    entry => recursiveAgeStore.getEffectiveModifiedTime(entry),
    detailSortColumn.value,
  );
}

// Detail columns (Age/Size/Modified) in the destination column:
// filename first — name flexes with a generous minimum, info columns
// have tuned default widths, are drag-resizable, can be hidden from
// the header context menu, and drop out (Modified, Size, Age) before
// the name truncates on narrow panes. Widths/visibility persist in
// user-settings, so the settings-only backup carries them.
const detailWidths = computed(() => resolveDetailColumnWidths(
  userSettingsStore.userSettings.navigator.detailColumnWidths,
));
const detailVisibility = computed(() => {
  const visibility = userSettingsStore.userSettings.navigator.listColumnVisibility;

  return {
    age: visibility.age !== false,
    size: visibility.size,
    modified: visibility.modified,
  };
});
const visibleDetail = computed(() => resolveVisibleDetailColumns(
  currentColumnWidth.value,
  detailVisibility.value,
  detailWidths.value,
));
const showEntryAge = computed(() => visibleDetail.value.age && dualSettings.value.ageBadgesEnabled);
const showEntrySize = computed(() => visibleDetail.value.size);
const showEntryModified = computed(() => visibleDetail.value.modified);

async function handleDetailHeaderSort(column: ListSortColumn) {
  if (detailSortColumn.value === column) {
    await persistNavigatorOptions({ folder: ctx.currentPath.value }, {
      listSortDirection: getNextNavigatorSortDirection(detailSortDirection.value),
    });
    return;
  }

  await persistNavigatorOptions({ folder: ctx.currentPath.value }, {
    listSortColumn: column,
    listSortDirection: 'asc',
  });
}

async function toggleDetailColumn(columnId: DetailColumnId) {
  await userSettingsStore.set(
    `navigator.listColumnVisibility.${columnId}`,
    !detailVisibility.value[columnId],
  );
}

async function resetDetailColumnWidth(columnId: DetailColumnId) {
  const saved = { ...userSettingsStore.userSettings.navigator.detailColumnWidths };
  delete saved[columnId];
  await userSettingsStore.set('navigator.detailColumnWidths', saved);
}

// Dragging a separator resizes the info column to its right: moving
// left widens it (name gives room), moving right narrows it (name
// gains). Preview is local; the width persists on release. The drag
// stops propagation so it never triggers sort or navigation.
const detailResizePreview = ref<Partial<Record<DetailColumnId, number>>>({});

function detailWidthStyle(columnId: DetailColumnId) {
  const width = detailResizePreview.value[columnId] ?? detailWidths.value[columnId];
  return { width: `${width}px` };
}

function handleDetailResizePointerDown(columnId: DetailColumnId, event: PointerEvent) {
  if (event.button !== 0) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  const handle = event.currentTarget as HTMLElement;
  const startX = event.clientX;
  const startWidth = detailWidths.value[columnId];
  const pointerId = event.pointerId;

  handle.setPointerCapture(pointerId);
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';

  function onMove(moveEvent: PointerEvent) {
    if (moveEvent.pointerId !== pointerId) {
      return;
    }

    detailResizePreview.value = {
      ...detailResizePreview.value,
      [columnId]: clampDetailColumnWidth(columnId, startWidth - (moveEvent.clientX - startX)),
    };
  }

  async function onEnd(endEvent: PointerEvent) {
    if (endEvent.pointerId !== pointerId) {
      return;
    }

    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onEnd);
    handle.removeEventListener('pointercancel', onEnd);
    document.body.style.removeProperty('cursor');
    document.body.style.removeProperty('user-select');

    const preview = detailResizePreview.value[columnId];
    detailResizePreview.value = {};

    if (endEvent.type !== 'pointercancel' && preview !== undefined) {
      await userSettingsStore.set('navigator.detailColumnWidths', {
        ...userSettingsStore.userSettings.navigator.detailColumnWidths,
        [columnId]: preview,
      });
    }
  }

  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onEnd);
  handle.addEventListener('pointercancel', onEnd);
}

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
  const missingPaths = paths.slice(0, -1).filter(path => path !== LOCATIONS_VIRTUAL_PATH && !ancestorEntriesCache.has(path));

  await Promise.all(missingPaths.map(async (path) => {
    try {
      const contents = await resolveDirectoryContents(path);

      if (generation !== loadGeneration) {
        return;
      }

      setSharedAncestorEntries(path, contents.entries);

      if (dualSettings.value.recursiveAgeEnabled) {
        recursiveAgeStore.requestForEntries(contents.entries);
      }
    }
    catch {
      // Unreadable ancestor (permissions, removed drive): render it empty
      // instead of failing the whole columns view.
      if (generation === loadGeneration) {
        setSharedAncestorEntries(path, []);
      }
    }
  }));
}

function prefersReducedMotion(): boolean {
  if (!dualSettings.value.animationEnabled) {
    return true;
  }

  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

// --- OneCommander page-slide (FLIP) -------------------------------------
// The layout always sums to the pane width, so there is no scroll
// distance to animate: the old rAF scroll left columns relayouting
// instantly, which read as a flash then a page swap. Instead, capture
// column rects before navigation renders, then animate every column's
// width from the old layout to the new one in the same frame Vue
// commits the DOM (nextTick, before paint): surviving columns slide
// and compress/expand, the entering destination grows in from the
// right edge, exiting columns shrink out as ghost clones.
interface PendingColumnFlip {
  previousRects: ColumnRect[];
  ghosts: Map<string, HTMLElement>;
}

let pendingFlip: PendingColumnFlip | null = null;
let flipAnimations: Animation[] = [];

function columnElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(
    ':scope > .file-browser-columns-view__column',
  )];
}

function captureColumnRects(container: HTMLElement): ColumnRect[] {
  const containerRect = container.getBoundingClientRect();

  return columnElements(container)
    .map(element => ({
      path: element.dataset.columnPath ?? '',
      left: element.getBoundingClientRect().left - containerRect.left + container.scrollLeft,
      width: element.getBoundingClientRect().width,
    }))
    .filter(rect => rect.path);
}

function cancelColumnFlip(removeGhosts = true) {
  flipAnimations.forEach(animation => animation.cancel());
  flipAnimations = [];

  if (removeGhosts && containerRef.value) {
    containerRef.value
      .querySelectorAll(':scope > .file-browser-columns-view__column--ghost')
      .forEach(ghost => ghost.remove());
  }
}

function capturePendingFlip(nextPaths: string[]) {
  const container = containerRef.value;

  if (!container || prefersReducedMotion()) {
    pendingFlip = null;
    return;
  }

  // Capture first (rects include any in-flight animation's current
  // widths, so rapid clicks retarget from the visual position), then
  // cancel the old animation and lift exiting columns out as clones.
  const previousRects = captureColumnRects(container);
  const nextDisplayPathsList = displayPathsFor(nextPaths);
  const nextLayout = resolveColumnLayout(
    nextDisplayPathsList.length,
    containerWidth.value,
    {
      destinationWidth: dualSettings.value.destinationWidth,
      maxAncestorColumns: dualSettings.value.maxAncestorColumns,
      stripWidth: dualSettings.value.stripWidth,
    },
  );
  const nextDisplayPaths = new Set(
    nextDisplayPathsList.filter((_, index) => nextLayout[index].state !== 'hidden'),
  );
  const ghosts = new Map<string, HTMLElement>();

  for (const element of columnElements(container)) {
    const path = element.dataset.columnPath ?? '';

    if (path && !nextDisplayPaths.has(path)) {
      const clone = element.cloneNode(true) as HTMLElement;
      clone.classList.add('file-browser-columns-view__column--ghost');
      clone.removeAttribute('data-column-path');
      clone.setAttribute('aria-hidden', 'true');
      clone.querySelectorAll('[tabindex]').forEach(node => node.setAttribute('tabindex', '-1'));
      clone.querySelectorAll('[data-ancestor-active], [data-selected]')
        .forEach((node) => {
          node.removeAttribute('data-ancestor-active');
          node.removeAttribute('data-selected');
        });
      ghosts.set(path, clone);
    }
  }

  cancelColumnFlip();
  holdEntriesForFlip();
  pendingFlip = previousRects.length
    ? {
        previousRects,
        ghosts,
      }
    : null;
}

function runPendingFlip(container: HTMLElement): boolean {
  const pending = pendingFlip;
  pendingFlip = null;

  if (!pending || typeof container.animate !== 'function') {
    return false;
  }

  const elements = columnElements(container);
  const nextRects = captureColumnRects(container);
  const plan = resolveColumnFlipPlan(pending.previousRects, nextRects);
  const previousOrder = new Map(pending.previousRects.map((rect, index) => [rect.path, index]));

  // Insert exit ghosts at their previous position in the strip so the
  // width interpolation keeps the summed width constant.
  for (const item of plan) {
    if (item.kind !== 'exit') {
      continue;
    }

    const ghost = pending.ghosts.get(item.path);

    if (!ghost) {
      continue;
    }

    ghost.style.flex = `0 0 ${item.fromWidth}px`;
    ghost.style.width = `${item.fromWidth}px`;
    ghost.style.marginInlineStart = '0';
    const reference = elements.find(element => (
      (previousOrder.get(element.dataset.columnPath ?? '') ?? Infinity)
      > (previousOrder.get(item.path) ?? Infinity)
    ));
    container.insertBefore(ghost, reference ?? null);
  }

  const elementByPath = new Map(
    elements.map(element => [element.dataset.columnPath ?? '', element]),
  );

  flipAnimations = plan.flatMap((item) => {
    const element = item.kind === 'exit'
      ? pending.ghosts.get(item.path)
      : elementByPath.get(item.path);

    if (!element || (Math.abs(item.fromWidth - item.toWidth) < 0.5 && item.kind === 'survive')) {
      return [];
    }

    const animation = element.animate(columnFlipKeyframes(item), {
      duration: flipDurationMs.value,
      easing: COLUMN_FLIP_EASING,
      fill: 'backwards',
    });

    if (item.kind === 'exit') {
      animation.finished
        .then(() => element.remove())
        .catch(() => element.remove());
    }

    return [animation];
  });

  flipAnimations.forEach((animation) => {
    animation.finished
      .catch(() => {})
      .finally(() => {
        flipAnimations = flipAnimations.filter(item => item !== animation);
      });
  });

  return flipAnimations.length > 0;
}

function scrollToCurrentColumn(smooth = false) {
  // Sequence: Vue renders the new columns (nextTick), the browser lays
  // them out (one rAF), only then measure and start ONE rAF scroll
  // animation. Measuring/scrolling in the same frame as the width
  // relayout was the visible jolt; native behavior:'smooth' retargeted
  // unpredictably on top of it.
  nextTick(() => {
    const container = containerRef.value;

    // Page-slide FLIP must start in this microtask, before the browser
    // paints the final layout, or the first frame flashes the new page.
    const flipped = !!(container && smooth && runPendingFlip(container));

    if (!flipped) {
      pendingFlip = null;
    }

    requestAnimationFrame(() => {
      const container = containerRef.value;

      if (!container) {
        return;
      }

      const reducedMotion = prefersReducedMotion();
      const animate = smooth && !reducedMotion;

      // Restore each column's saved vertical scroll first (same order
      // now, so the saved position is still the same entries), then
      // minimal-reveal the active folder only if it is outside the
      // viewport: visible entries never scroll-jump.
      container
        .querySelectorAll<HTMLElement>('.file-browser-columns-view__column')
        .forEach((columnElement) => {
          const path = columnElement.dataset.columnPath ?? '';
          const entries = columnElement.querySelector<HTMLElement>(
            '.file-browser-columns-view__column-entries',
          );
          const saved = columnScrollTops.get(path);

          if (entries && saved !== undefined
            && Math.abs(entries.scrollTop - saved) > 0.5) {
            entries.scrollTop = saved;
          }
        });
      container
        .querySelectorAll<HTMLElement>('[data-ancestor-active="true"]')
        .forEach((element) => {
          const entries = element.parentElement;

          if (!entries) {
            return;
          }

          const elementRect = element.getBoundingClientRect();
          const entriesRect = entries.getBoundingClientRect();
          const target = resolveMinimalRevealScrollTop({
            scrollTop: entries.scrollTop,
            viewportTop: entriesRect.top,
            viewportBottom: entriesRect.bottom,
            entryTop: elementRect.top,
            entryBottom: elementRect.bottom,
          });

          if (target !== null) {
            animateScrollTo(entries, 'top', target, { reducedMotion: !animate });
          }
        });

      // Destination column pinned fully visible at the right edge. With
      // the FLIP slide the widths already sum to the pane, so this is a
      // no-jump snap; without it (resize, unrelated jump) snap or rAF
      // scroll as before.
      animateScrollTo(
        container,
        'left',
        container.scrollWidth - container.clientWidth,
        { reducedMotion: !animate || flipped },
      );
    });
  });
}

watch(columnPaths, (paths, previousPaths) => {
  if (!paths) {
    return;
  }

  void loadAncestorColumns(paths);
  // Page-slide on related navigation (deeper, shallower, sibling):
  // capture the old column rects now, while the DOM still shows the
  // previous page, then FLIP to the new layout after render.
  const animate = shouldAnimateColumnFlip(previousPaths, paths);

  if (animate) {
    capturePendingFlip(paths);
  }
  else {
    pendingFlip = null;
    cancelColumnFlip();
  }

  scrollToCurrentColumn(animate);
}, { immediate: true });

// Seed the ancestor cache with the current destination entries: on
// navigating deeper, the old destination becomes an ancestor column,
// and without this it rendered EMPTY during the slide (its entries
// only ever came through the navigator pipeline, never the ancestor
// cache) then popped in when the async ancestor load finished — a
// second flash inside the moving strip.
watch(() => ctx.entries.value, (entries) => {
  const paths = columnPaths.value;

  if (paths && entries.length > 0) {
    setSharedAncestorEntries(ctx.currentPath.value, entries);
  }

  if (paths && paths.length > 1) {
    void loadAncestorColumns(paths);
  }
});

// Prefetch a folder's entries on hover so opening it (and its later
// life as an ancestor column) has content ready before the slide.
function handleEntryMouseEnter(entry: DirEntry) {
  if (!entry.is_dir || ancestorEntriesCache.has(entry.path)) {
    return;
  }

  void resolveDirectoryContents(entry.path)
    .then((contents) => {
      setSharedAncestorEntries(entry.path, contents.entries);
    })
    .catch(() => {});
}

// Re-pin the destination column whenever the pane resizes (info panel
// toggled, split view dragged, window resized): the layout recomputes
// which ancestors collapse, then we scroll fully right again.
function syncContainerWidth() {
  const container = containerRef.value;

  if (!container) {
    return;
  }

  // Measure the visible viewport (clientWidth), never scrollWidth:
  // the strip is horizontally scrollable, so content width stays at
  // the maximized layout while the window shrinks and the destination
  // ends up off-screen right with scrollLeft 0.
  const width = container.clientWidth;

  if (width > 0 && Math.abs(width - containerWidth.value) > 0.5) {
    const shrank = width < containerWidth.value;
    containerWidth.value = width;

    if (shrank && flipAnimations.length) {
      cancelColumnFlip();
      flipEntriesHold.value = false;
    }

    // Always re-pin after relayout, grow or shrink: finished FLIP
    // animations stay in the array, so gating on its length skipped
    // the snap and left the destination outside the viewport.
    scrollToCurrentColumn();
  }
  else if (width > 0) {
    container.scrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
  }
}

watch(containerRef, (container) => {
  resizeObserver?.disconnect();
  resizeObserver = null;

  if (!container) {
    return;
  }

  syncContainerWidth();

  if (typeof ResizeObserver === 'undefined') {
    return;
  }

  resizeObserver = new ResizeObserver(syncContainerWidth);
  resizeObserver.observe(container);
});

// KeepAlive tabs deactivate without unmounting; on return the pane may
// have a different width than when the tab was left.
onActivated(syncContainerWidth);
onMounted(() => window.addEventListener('resize', syncContainerWidth));
onBeforeUnmount(() => window.removeEventListener('resize', syncContainerWidth));

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  cancelColumnFlip();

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

// Ancestor folders navigate on the FIRST click, so the second click of
// a double-click lands on whatever destination entry is now under the
// cursor and repaints selection (or opens deeper). Swallow destination
// mouseups for a beat after an ancestor navigation.
let lastAncestorNavigationAt = 0;

function handleCurrentEntryMouseUp(entry: DirEntry, event: MouseEvent) {
  if (Date.now() - lastAncestorNavigationAt < 350) {
    return;
  }

  ctx.onEntryMouseUp(entry, event);
}

function handleAncestorEntryClick(entry: DirEntry, column: MillerColumn) {
  lastAncestorNavigationAt = Date.now();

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
  lastAncestorNavigationAt = Date.now();
  // Clicking a collapsed strip navigates to that folder; it becomes the
  // destination column and the chain re-expands around it.
  void ctx.navigateToPath(column.path);
}

// Inline path editor over the header row: clicking exactly the
// destination folder-name text (or empty ancestor header area) opens
// it prefilled with the path, selected and ready to copy. Enter
// navigates, Esc/blur cancels. Empty destination header area sorts by
// name; ancestor name, detail sort headers and resize handles keep
// their own clicks.
const isPathEditorOpen = ref(false);
const pathEditorDraft = ref('');
const pathEditorInputRef = ref<HTMLInputElement | null>(null);
let pathEditorSubmitting = false;

function openPathEditor(path?: string) {
  pathEditorDraft.value = path ?? ctx.currentPath.value;
  isPathEditorOpen.value = true;
  void nextTick(() => {
    pathEditorInputRef.value?.focus();
    pathEditorInputRef.value?.select();
  });
}

function closePathEditor() {
  isPathEditorOpen.value = false;
}

// Context-menu "Edit path" on empty column area: only the pane that
// opened the menu (matched by its destination path) shows the editor,
// prefilled with that column's path.
function handleEditPathRequest(event: Event) {
  const detail = (event as CustomEvent<{
    path?: string;
    currentPath?: string;
  }>).detail;

  if (detail?.currentPath !== ctx.currentPath.value) {
    return;
  }

  openPathEditor(detail?.path);
}

onMounted(() => {
  window.addEventListener('sigma:columns-edit-path', handleEditPathRequest);
});

onBeforeUnmount(() => {
  window.removeEventListener('sigma:columns-edit-path', handleEditPathRequest);
});

function handleHeaderRowClick(event: MouseEvent): boolean {
  if (classifyColumnHeaderClick(event.target) === 'path-editor') {
    event.preventDefault();
    event.stopPropagation();
    openPathEditor();
    return true;
  }

  // Clicks on the destination header background itself (padding/gaps
  // outside every cell) sort by name, same as the empty name area.
  if (event.target === event.currentTarget
    && (event.currentTarget as HTMLElement).classList.contains(
      'file-browser-columns-view__column-header--current',
    )) {
    handleDetailHeaderSort('name');
    return true;
  }

  return false;
}

async function submitPathEditor() {
  const target = pathEditorDraft.value.trim();

  if (!target || pathEditorSubmitting) {
    return;
  }

  if (target === ctx.currentPath.value) {
    closePathEditor();
    return;
  }

  pathEditorSubmitting = true;

  try {
    await resolveDirectoryContents(target);
    closePathEditor();
    await ctx.navigateToPath(target);
  }
  catch {
    // Not a directory: a pasted file path opens the file, anything
    // else is invalid and the editor stays open for correction.
    let isFile = false;

    try {
      isFile = await invoke<boolean>('path_exists', { path: target });
    }
    catch {
      isFile = false;
    }

    if (isFile) {
      closePathEditor();
      await ctx.openFile(target);
      return;
    }

    toast.custom(markRaw(ToastStatic), {
      componentProps: {
        data: {
          title: t('fileBrowser.invalidPath'),
          description: target,
        },
      },
      duration: 3000,
    });
    pathEditorInputRef.value?.focus();
    pathEditorInputRef.value?.select();
  }
  finally {
    pathEditorSubmitting = false;
  }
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
    lastAncestorNavigationAt = Date.now();
    void ctx.navigateToPath(column.path);
  }
}
</script>

<template>
  <FileBrowserListView v-if="!isColumnsSupported" />
  <div
    v-else
    class="file-browser-columns-view-wrap"
  >
    <div
      ref="containerRef"
      class="file-browser-columns-view"
      :style="columnsStyle"
      data-e2e-root="file-browser-columns"
      @contextmenu.self="ctx.handleBackgroundContextMenu(ctx.currentPath.value, 'columns')"
      @wheel="handleColumnsWheel"
    >
      <section
        v-for="column in visibleColumns"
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
        @contextmenu.self="ctx.handleBackgroundContextMenu(column.path, 'columns')"
      >
        <button
          v-if="column.state === 'collapsed'"
          type="button"
          class="file-browser-columns-view__collapsed-strip"
          :title="column.path"
          @click="handleCollapsedColumnClick(column)"
          @contextmenu="ctx.handleBackgroundContextMenu(column.path, 'columns')"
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
            @click="handleHeaderRowClick($event) || handleAncestorColumnClick(column)"
            @contextmenu="ctx.handleBackgroundContextMenu(column.path, 'columns')"
          >
            <span class="file-browser-columns-view__column-header-name">
              {{ column.isDrives ? t('locations') : getPathDisplayName(column.path) }}
            </span>
          </button>
          <ContextMenu v-else>
            <ContextMenuTrigger as-child>
              <header
                class="file-browser-columns-view__column-header file-browser-columns-view__column-header--current"
                :title="displayedColumnPath(column)"
                @click="handleHeaderRowClick"
              >
                <div
                  class="file-browser-columns-view__detail-header file-browser-columns-view__detail-header--name"
                  @click="handleDetailHeaderSort('name')"
                >
                  <button
                    type="button"
                    class="file-browser-columns-view__column-header-name file-browser-columns-view__destination-name-text"
                    :title="`${displayedColumnPath(column)}\n${t('fileBrowser.editPathTooltip')}`"
                    @click.stop="openPathEditor(displayedColumnPath(column))"
                  >
                    {{ getPathDisplayName(displayedColumnPath(column)) }}
                  </button>
                  <button
                    type="button"
                    class="file-browser-columns-view__detail-header-sort-area"
                    :aria-label="t('fileBrowser.sortByName')"
                    @click.stop="handleDetailHeaderSort('name')"
                  >
                    <ArrowUpIcon
                      v-if="detailSortColumn === 'name' && detailSortDirection === 'asc'"
                      :size="12"
                    />
                    <ArrowDownIcon
                      v-else-if="detailSortColumn === 'name' && detailSortDirection === 'desc'"
                      :size="12"
                    />
                  </button>
                </div>
                <span
                  v-if="showEntryAge"
                  class="file-browser-columns-view__detail-cell"
                  :style="detailWidthStyle('age')"
                  @click="handleDetailHeaderSort('modified')"
                >
                  <span
                    class="file-browser-columns-view__detail-resize-handle"
                    @pointerdown="handleDetailResizePointerDown('age', $event)"
                    @dblclick.stop="resetDetailColumnWidth('age')"
                    @click.stop
                  />
                  <button
                    type="button"
                    class="file-browser-columns-view__detail-header"
                    @click.stop="handleDetailHeaderSort('modified')"
                  >
                    {{ t('fileBrowser.age') }}
                    <ArrowUpIcon
                      v-if="detailSortColumn === 'modified' && detailSortDirection === 'asc'"
                      :size="12"
                    />
                    <ArrowDownIcon
                      v-else-if="detailSortColumn === 'modified' && detailSortDirection === 'desc'"
                      :size="12"
                    />
                  </button>
                </span>
                <span
                  v-if="showEntrySize"
                  class="file-browser-columns-view__detail-cell"
                  :style="detailWidthStyle('size')"
                  @click="handleDetailHeaderSort('size')"
                >
                  <span
                    class="file-browser-columns-view__detail-resize-handle"
                    @pointerdown="handleDetailResizePointerDown('size', $event)"
                    @dblclick.stop="resetDetailColumnWidth('size')"
                    @click.stop
                  />
                  <button
                    type="button"
                    class="file-browser-columns-view__detail-header file-browser-columns-view__detail-header--end"
                    @click.stop="handleDetailHeaderSort('size')"
                  >
                    {{ t('fileBrowser.size') }}
                    <ArrowUpIcon
                      v-if="detailSortColumn === 'size' && detailSortDirection === 'asc'"
                      :size="12"
                    />
                    <ArrowDownIcon
                      v-else-if="detailSortColumn === 'size' && detailSortDirection === 'desc'"
                      :size="12"
                    />
                  </button>
                </span>
                <span
                  v-if="showEntryModified"
                  class="file-browser-columns-view__detail-cell"
                  :style="detailWidthStyle('modified')"
                  @click="handleDetailHeaderSort('modified')"
                >
                  <span
                    class="file-browser-columns-view__detail-resize-handle"
                    @pointerdown="handleDetailResizePointerDown('modified', $event)"
                    @dblclick.stop="resetDetailColumnWidth('modified')"
                    @click.stop
                  />
                  <button
                    type="button"
                    class="file-browser-columns-view__detail-header"
                    @click.stop="handleDetailHeaderSort('modified')"
                  >
                    {{ t('fileBrowser.modified') }}
                    <ArrowUpIcon
                      v-if="detailSortColumn === 'modified' && detailSortDirection === 'asc'"
                      :size="12"
                    />
                    <ArrowDownIcon
                      v-else-if="detailSortColumn === 'modified' && detailSortDirection === 'desc'"
                      :size="12"
                    />
                  </button>
                </span>
              </header>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem @select="toggleDetailColumn('age')">
                <CheckIcon
                  :size="14"
                  :class="{ 'file-browser-columns-view__detail-check--off': !detailVisibility.age }"
                />
                {{ t('fileBrowser.age') }}
              </ContextMenuItem>
              <ContextMenuItem @select="toggleDetailColumn('size')">
                <CheckIcon
                  :size="14"
                  :class="{ 'file-browser-columns-view__detail-check--off': !detailVisibility.size }"
                />
                {{ t('fileBrowser.size') }}
              </ContextMenuItem>
              <ContextMenuItem @select="toggleDetailColumn('modified')">
                <CheckIcon
                  :size="14"
                  :class="{ 'file-browser-columns-view__detail-check--off': !detailVisibility.modified }"
                />
                {{ t('fileBrowser.modified') }}
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
          <div
            class="file-browser-columns-view__column-entries"
            :class="{
              'file-browser-columns-view__column-entries--stale': column.isCurrent
                && isShowingStaleEntries,
            }"
            @scroll="handleColumnEntriesScroll(column, $event)"
            @click.self="handleAncestorColumnClick(column, $event)"
            @contextmenu.self="ctx.handleBackgroundContextMenu(column.path, 'columns')"
          >
            <QuickAccessDriveRows
              v-if="column.isDrives"
              :active-path="ctx.currentPath.value"
              @open="ctx.navigateToPath($event)"
              @contextmenu="ctx.handleBackgroundContextMenu(column.path, 'columns')"
            />
            <template
              v-for="section in columnSections(column)"
              :key="section.id"
            >
              <div
                v-if="section.showHeader && section.labelKey"
                class="file-browser-columns-view__section-header"
                @contextmenu="ctx.handleBackgroundContextMenu(column.path, 'columns')"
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
                :data-selected="ctx.isEntrySelected(entry) ? 'true' : undefined"
                :data-drop-target="entry.is_dir || isExecutableDropTarget(entry.path) || undefined"
                :data-drop-kind="isExecutableDropTarget(entry.path) ? 'executable' : undefined"
                @mouseenter="handleEntryMouseEnter(entry)"
                @mousedown="column.isCurrent ? ctx.onEntryMouseDown(entry, $event) : undefined"
                @mouseup="column.isCurrent ? handleCurrentEntryMouseUp(entry, $event) : undefined"
                @click="!column.isCurrent ? handleAncestorEntryClick(entry, column) : undefined"
                @dblclick="!column.isCurrent ? handleAncestorEntryDoubleClick(entry) : undefined"
                @focus="column.isCurrent ? ctx.handleEntryFocus(entry, $event) : undefined"
                @contextmenu="ctx.handleEntryContextMenu(entry)"
              >
                <FileBrowserEntryIcon
                  :entry="entry"
                  :size="column.isCurrent ? dualSettings.iconSize : Math.max(12, dualSettings.iconSize - 2)"
                  class="file-browser-columns-view__entry-icon"
                  :class="{ 'file-browser-columns-view__entry-icon--folder': entry.is_dir }"
                />
                <span class="file-browser-columns-view__entry-name">{{ entry.name }}</span>
                <template v-if="column.isCurrent">
                  <span
                    v-if="showEntryAge"
                    class="file-browser-columns-view__entry-age"
                    :style="detailWidthStyle('age')"
                  >
                    <FileBrowserEntryAgeBadge
                      :modified-time="entry.modified_time"
                      :path="entry.path"
                      :is-dir="entry.is_dir"
                    />
                  </span>
                  <span
                    v-if="showEntrySize"
                    class="file-browser-columns-view__entry-size"
                    :style="detailWidthStyle('size')"
                  >
                    {{ getEntrySizeDisplay(entry) }}
                  </span>
                  <span
                    v-if="showEntryModified"
                    class="file-browser-columns-view__entry-modified"
                    :style="detailWidthStyle('modified')"
                    :title="entry.modified_time > 0 ? formatDate(entry.modified_time) : undefined"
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
    <div
      v-if="isPathEditorOpen"
      class="file-browser-columns-view__path-editor"
    >
      <input
        ref="pathEditorInputRef"
        v-model="pathEditorDraft"
        type="text"
        spellcheck="false"
        autocomplete="off"
        :aria-label="t('fileBrowser.editPathTooltip')"
        @keydown.enter.prevent="submitPathEditor"
        @keydown.esc.prevent="closePathEditor"
        @blur="closePathEditor"
        @click.stop
        @wheel.stop
      >
    </div>
  </div>
</template>

<style scoped>
.file-browser-columns-view-wrap {
  position: relative;
  container-type: inline-size;
  display: flex;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  min-height: 0;
  flex: 1;
  flex-direction: column;
}

.file-browser-columns-view__path-editor {
  position: absolute;
  z-index: 40;
  top: 0;
  right: 0;
  left: 0;
  display: flex;
  height: 30px;
  align-items: center;
  padding: 2px 6px;
  background-color: hsl(var(--background));
  box-shadow: inset 0 -1px 0 hsl(var(--border) / 70%);
}

.file-browser-columns-view__path-editor input {
  width: 100%;
  height: 24px;
  padding: 0 8px;
  border: 1px solid hsl(var(--primary) / 60%);
  border-radius: var(--radius-sm);
  background-color: hsl(var(--background));
  color: hsl(var(--foreground));
  font-size: 13px;
  outline: none;
}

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

/* Structural guarantee: the destination column sticks to the right
   edge of the scrollport above the ancestors, so it stays visible
   even if pane measurement or scrollLeft is wrong. Ancestors scroll
   and compress underneath it. */
.file-browser-columns-view__column--current {
  position: sticky;
  z-index: 6;
  right: 0;
  max-width: min(var(--dual-destination-width, 520px), 100cqw);
  background-color: hsl(var(--background));
  box-shadow: -1px 0 0 hsl(var(--border) / 60%);
  border-inline-end: none;
}

.file-browser-columns-view__column--ghost {
  position: relative;
  z-index: 0;
  right: auto;
  pointer-events: none;
}

.file-browser-columns-view__column-entries--stale {
  pointer-events: none;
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
  font-size: var(--dual-font-size, 12px);
  font-weight: 700;
  gap: 8px;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  white-space: nowrap;
}

.file-browser-columns-view__column-header--current {
  border-bottom: 1px solid hsl(var(--border) / 60%);
  cursor: pointer;
  padding-inline: 12px;
}

button.file-browser-columns-view__column-header--ancestor {
  width: 100%;
  border: none;
  background: none;
  cursor: text;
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
  max-width: 100%;
  flex: 0 1 auto;
  cursor: pointer;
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

  /* Reserve the scrollbar gutter so content width does not jump
     when a column gains/loses its scrollbar during navigation. */
  scrollbar-gutter: stable;
}

.file-browser-columns-view__entry {
  position: relative;
  display: flex;
  min-height: var(--dual-row-height, 26px);
  align-items: center;
  padding: 3px 6px;
  border-radius: var(--radius-sm);
  color: hsl(var(--foreground));
  cursor: default;
  font-size: var(--dual-font-size, 12px);
  gap: 6px;
  transition: background-color 0.15s ease, box-shadow 0.15s ease;
  user-select: none;
}

.file-browser-columns-view__entry--current {
  padding: 5px 8px;
  font-size: 13px;
  gap: 6px;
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

.file-browser-columns-view__entry--current .file-browser-columns-view__entry-name {
  /* Filename first: generous minimum, flexes before info columns,
     but never wider than the destination column itself. */
  min-width: min(180px, calc(100% - 40px));
}

.file-browser-columns-view__entry-name {
  overflow: hidden;
  min-width: 0;
  flex: 1;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-browser-columns-view__entry-age {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
}

.file-browser-columns-view__entry-age :deep(.file-browser-entry-age-badge) {
  overflow: hidden;
  width: 100%;
  min-width: 0;
  text-overflow: ellipsis;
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
  width: 118px;
  flex-shrink: 0;
  color: hsl(var(--muted-foreground));
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-browser-columns-view__detail-header {
  display: inline-flex;
  overflow: hidden;
  min-width: 0;
  align-items: center;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  cursor: pointer;
  font: inherit;
  gap: 3px;
  letter-spacing: inherit;
  text-transform: inherit;
  white-space: nowrap;
}

.file-browser-columns-view__detail-header:hover {
  color: hsl(var(--foreground));
}

.file-browser-columns-view__detail-header:focus-visible {
  outline: 2px solid hsl(var(--ring) / 50%);
  outline-offset: 1px;
}

.file-browser-columns-view__detail-header--name {
  min-width: 0;
  flex: 1;
  text-align: start;
}

/* Exactly the folder-name text edits the path; the empty area after
   it (sort-area button) sorts by name. */

.file-browser-columns-view__destination-name-text {
  overflow: hidden;
  min-width: 0;
  flex: 0 1 auto;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  cursor: text;
  font: inherit;
  letter-spacing: inherit;
  text-align: start;
  text-overflow: ellipsis;
  text-transform: inherit;
  white-space: nowrap;
}

.file-browser-columns-view__destination-name-text:hover {
  color: hsl(var(--foreground));
  text-decoration: underline;
  text-underline-offset: 2px;
}

.file-browser-columns-view__destination-name-text:focus-visible {
  outline: 2px solid hsl(var(--ring) / 50%);
  outline-offset: 1px;
}

.file-browser-columns-view__detail-header-sort-area {
  display: inline-flex;
  min-width: 24px;
  flex: 1;
  align-items: center;
  align-self: stretch;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  cursor: pointer;
  font: inherit;
}

.file-browser-columns-view__detail-header-sort-area:focus-visible {
  outline: 2px solid hsl(var(--ring) / 50%);
  outline-offset: 1px;
}

.file-browser-columns-view__detail-header--end {
  width: 100%;
  justify-content: flex-end;
}

.file-browser-columns-view__detail-cell {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}

.file-browser-columns-view__detail-resize-handle {
  position: absolute;
  z-index: 2;
  top: -4px;
  bottom: -4px;
  left: -6px;
  width: 7px;
  border-radius: 2px;
  cursor: col-resize;
  opacity: 0;
  touch-action: none;
  transition: opacity 0.15s ease;
}

.file-browser-columns-view__column-header--current:hover
  .file-browser-columns-view__detail-resize-handle {
  opacity: 1;
}

.file-browser-columns-view__detail-resize-handle::after {
  position: absolute;
  top: 15%;
  bottom: 15%;
  left: calc(50% - 1px);
  width: 2px;
  border-radius: 1px;
  background-color: hsl(var(--border));
  content: '';
}

.file-browser-columns-view__detail-resize-handle:hover::after {
  background-color: hsl(var(--primary));
}

.file-browser-columns-view__detail-check--off {
  opacity: 0;
}

.file-browser-columns-view__entry-chevron {
  flex-shrink: 0;
  color: hsl(var(--muted-foreground) / 70%);
}

/* Subtle Sigma scrollbars, matching the ScrollArea look (translucent
   border-token thumb, transparent track) instead of the thick white
   native bars the per-column overflow exposed. Native wheel scrolling
   is untouched; only the chrome is styled. */

.file-browser-columns-view,
.file-browser-columns-view__column-entries {
  scrollbar-color: hsl(var(--border) / 70%) transparent;
  scrollbar-width: thin;
}

.file-browser-columns-view::-webkit-scrollbar,
.file-browser-columns-view__column-entries::-webkit-scrollbar {
  width: 10px;
  height: 10px;
}

.file-browser-columns-view::-webkit-scrollbar-track,
.file-browser-columns-view__column-entries::-webkit-scrollbar-track {
  background: transparent;
}

.file-browser-columns-view::-webkit-scrollbar-thumb,
.file-browser-columns-view__column-entries::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: var(--radius-full);
  background-clip: padding-box;
  background-color: hsl(var(--border) / 70%);
}

.file-browser-columns-view::-webkit-scrollbar-thumb:hover,
.file-browser-columns-view__column-entries::-webkit-scrollbar-thumb:hover {
  border-width: 1px;
  background-color: hsl(var(--muted-foreground) / 60%);
}

.file-browser-columns-view::-webkit-scrollbar-button,
.file-browser-columns-view__column-entries::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}

.file-browser-columns-view::-webkit-scrollbar-corner,
.file-browser-columns-view__column-entries::-webkit-scrollbar-corner {
  background: transparent;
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
