<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import {
  ref, onBeforeUnmount, onMounted, computed, watch, nextTick,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { Tab, TabDraggable } from '.';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '@/components/ui/tooltip';
import { ContextMenuShortcut } from '@/components/ui/context-menu';
import { useWorkspacesStore } from '@/stores/storage/workspaces';
import { useShortcutsStore } from '@/stores/runtime/shortcuts';
import { useUserDirectories } from '@/modules/home/composables/use-user-directories';
import { useHorizontalScrollFade } from '@/composables/use-horizontal-scroll-fade';
import { getScrollLeftToRevealInFadedContainer } from '@/composables/get-scroll-left-to-reveal-in-faded-container';
import type { Tab as TabType, TabGroup, DualPaneIndex } from '@/types/workspaces';
import { PlusIcon } from '@lucide/vue';

const { t } = useI18n();

const props = withDefaults(defineProps<{
  teleportTarget?: string;
  compact?: boolean;
  // True dual: 0 = top pane strip, 1 = bottom pane strip.
  paneIndex?: DualPaneIndex;
}>(), {
  teleportTarget: '.window-toolbar-primary-teleport-target',
  compact: false,
  paneIndex: 0,
});

const workspacesStore = useWorkspacesStore();
const shortcutsStore = useShortcutsStore();
const { userDirectories } = useUserDirectories();

const paneTabGroups = computed<TabGroup[]>(() => (
  props.paneIndex === 1
    ? (workspacesStore.currentWorkspace?.secondaryTabGroups ?? [])
    : (workspacesStore.currentWorkspace?.tabGroups ?? [])
));
const paneCurrentTabGroup = computed(() => (
  props.paneIndex === 1
    ? workspacesStore.secondaryCurrentTabGroup
    : workspacesStore.currentTabGroup
));
const tabGroupCount = computed(() => paneTabGroups.value.length);
const lastTabId = computed(() => paneTabGroups.value.at(-1)?.at(-1)?.id);
const teleportDisabled = computed(() => !props.teleportTarget);
const teleportTo = computed(() => props.teleportTarget || 'body');
const { openNewTabGroup, closeTabGroup, setTabs } = workspacesStore;

const previewEnabled = ref(true);
const scrollContainerRef = ref<HTMLElement | null>(null);
const scrollContentRef = ref<HTMLElement | null>(null);
let scrollDisableTimeoutId: number | null = null;
const { fadeWidth, scrollFadeClass, scrollFadeStyle, updateScrollFade } = useHorizontalScrollFade(scrollContainerRef, {
  scrollContentRef,
});

watch([tabGroupCount, lastTabId], ([newCount, newLastTabId], [previousCount, previousLastTabId]) => {
  nextTick(() => {
    if (newCount > previousCount && newLastTabId !== previousLastTabId) {
      scrollTabBarToEnd();
      return;
    }

    updateScrollFade();
  });
});

watch(
  [
    () => paneCurrentTabGroup.value?.[0]?.id,
    () => paneCurrentTabGroup.value?.length,
  ],
  ([currentTabId]) => {
    if (!currentTabId) {
      return;
    }

    scrollSelectedTabGroupIntoView();
  },
);

function handleScrollActivity() {
  previewEnabled.value = false;

  if (scrollDisableTimeoutId !== null) {
    clearTimeout(scrollDisableTimeoutId);
  }

  scrollDisableTimeoutId = window.setTimeout(() => {
    previewEnabled.value = true;
  }, 200);
}

function handleWheel(event: WheelEvent) {
  const container = scrollContainerRef.value;
  if (!container) return;
  container.scrollLeft += event.deltaY || event.deltaX || 0;
  handleScrollActivity();
}

function onScroll() {
  handleScrollActivity();
  updateScrollFade();
}

function scrollTabBarToEnd() {
  nextTick(() => {
    const container = scrollContainerRef.value;
    if (!container) return;

    container.scrollTo({
      left: container.scrollWidth - container.clientWidth,
      behavior: 'smooth',
    });

    updateScrollFade();
  });
}

function scrollSelectedTabGroupIntoView() {
  nextTick(() => {
    const container = scrollContainerRef.value;
    const selectedTab = container?.querySelector('.tab[is-active="true"]');

    if (!container || !(selectedTab instanceof HTMLElement)) {
      return;
    }

    const elementOffsetLeft = selectedTab.getBoundingClientRect().left
      - container.getBoundingClientRect().left
      + container.scrollLeft;

    container.scrollTo({
      left: getScrollLeftToRevealInFadedContainer({
        containerScrollLeft: container.scrollLeft,
        containerClientWidth: container.clientWidth,
        containerScrollWidth: container.scrollWidth,
        elementOffsetLeft,
        elementWidth: selectedTab.offsetWidth,
        fadeWidth,
      }),
      behavior: 'instant',
    });

    updateScrollFade();
  });
}

onMounted(() => {
  scrollSelectedTabGroupIntoView();
});

onBeforeUnmount(() => {
  if (scrollDisableTimeoutId !== null) {
    clearTimeout(scrollDisableTimeoutId);
  }
});
</script>

<template>
  <Teleport
    :to="teleportTo"
    :disabled="teleportDisabled"
  >
    <div
      class="tab-bar animate-sigma-ui-fade-in"
      :class="{ 'tab-bar--compact': compact }"
      :data-pane-index="paneIndex"
      @mousedown="workspacesStore.setActivePaneIndex(paneIndex)"
    >
      <div
        ref="scrollContainerRef"
        class="tab-bar__base-container"
        :class="scrollFadeClass"
        :style="scrollFadeStyle"
        @wheel.prevent="handleWheel"
        @scroll="onScroll"
      >
        <div
          ref="scrollContentRef"
          class="tab-bar__base"
        >
          <TabDraggable
            :items="paneTabGroups"
            :draggable-bg-color-var="'window-toolbar-color'"
            :parent-selector="`.tab-bar[data-pane-index='${paneIndex}']`"
            @set="setTabs($event as TabGroup[], paneIndex)"
            @drag-start="previewEnabled = false"
            @drag-end="previewEnabled = true"
          >
            <template #item="{ item, index }">
              <Tab
                :tab-group="(item as TabType[])"
                :tab-group-index="index"
                :pane-index="paneIndex"
                :preview-enabled="previewEnabled"
                :user-directories="userDirectories"
                @close-tab="closeTabGroup($event, paneIndex)"
              />
            </template>
          </TabDraggable>
        </div>
      </div>

      <Tooltip>
        <TooltipTrigger as-child>
          <Button
            class="tab-bar__add-tab-button"
            variant="ghost"
            size="xs"
            @click="openNewTabGroup(undefined, { paneIndex })"
          >
            <PlusIcon :size="14" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          <div class="tab-bar__tooltip">
            <div class="tab-bar__tooltip-row">
              {{ t('tabs.newTab') }}
              <ContextMenuShortcut>{{ shortcutsStore.getShortcutLabel('openNewTab') }}</ContextMenuShortcut>
            </div>
            <div class="tab-bar__tooltip-row">
              {{ t('shortcuts.duplicateCurrentTab') }}
              <ContextMenuShortcut>{{ shortcutsStore.getShortcutLabel('duplicateCurrentTab') }}</ContextMenuShortcut>
            </div>
          </div>
        </TooltipContent>
      </Tooltip>
    </div>
  </Teleport>
</template>

<style>
.tab-bar,
.tab-bar * {
  -webkit-app-region: no-drag;
}

.tab-bar {
  display: flex;
  max-width: 100%;
  height: 100%;
  align-items: center;
  gap: 4px;
}

.tab-bar__base-container {
  display: flex;
  overflow: auto;
  align-items: center;
  scrollbar-width: none;
}

.tab-bar__base {
  display: flex;
  width: fit-content;
  height: calc(var(--window-toolbar-height) - 4px);
  align-items: center;
  justify-content: center;
}

.tab-bar__add-tab-button {
  color: hsl(var(--muted-foreground));
}

.tab-bar__tooltip {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tab-bar__tooltip-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.tab-bar--compact {
  width: 100%;
  height: var(--window-toolbar-height);
  padding: 0;
}

.tab-bar--compact .tab-bar__base-container {
  overflow: auto hidden;
  min-width: 0;
  flex: 1;
}

/* Dual panes: tabs share the bar width (140-220px each) instead of a
   fixed narrow width that truncated labels like "Website Deploy".
   Only when there are too many tabs does the bar scroll. */

.tab-bar--compact .tab-bar__base {
  width: 100%;
}

.tab-bar--compact .tab-draggable {
  min-width: 0;
  flex: 1;
}

.tab-bar--compact .draggable-list--horizontal {
  display: flex;
  width: 100%;
}

.tab-bar--compact .draggable-list__item {
  min-width: 140px;
  max-width: 220px;
  flex: 1 1 180px;
}

.tab-bar--compact .item-drag-handle,
.tab-bar--compact .tab {
  width: 100%;
}
</style>
