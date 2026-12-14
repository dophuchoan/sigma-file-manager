<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed, watchEffect } from 'vue';
import { getEntryAge } from './utils/entry-age';
import { useAgeNow } from './utils/age-now';
import { useRecursiveAgeStore } from '@/stores/runtime/recursive-age';
import { useUserSettingsStore } from '@/stores/storage/user-settings';
import { resolveDualLayoutSettings } from '@/modules/navigator/utils/dual-layout-settings';

const props = defineProps<{
  modifiedTime: number;
  path?: string;
  isDir?: boolean;
}>();

const recursiveAgeStore = useRecursiveAgeStore();
const userSettingsStore = useUserSettingsStore();
const recursiveEnabled = computed(() => resolveDualLayoutSettings(
  userSettingsStore.userSettings.navigator.dualLayoutSettings,
).recursiveAgeEnabled);

// Folder badges show the newest descendant activity once the async
// recursive lookup lands; before that, the folder's own age shows.
const recursiveInfo = computed(() => (
  props.isDir && props.path && recursiveEnabled.value
    ? recursiveAgeStore.getInfo(props.path)
    : undefined
));
const effectiveModifiedTime = computed(() => Math.max(
  props.modifiedTime,
  recursiveInfo.value?.newestTime ?? 0,
));
const now = useAgeNow();
const age = computed(() => getEntryAge(effectiveModifiedTime.value, now.value));
// Mounted badge = visible folder: keep its recursive age fresh.
watchEffect((onCleanup) => {
  if (props.isDir && props.path && recursiveEnabled.value) {
    onCleanup(recursiveAgeStore.registerVisible(props.path));
  }
});

const title = computed(() => {
  const info = recursiveInfo.value;

  if (!info || info.newestTime <= props.modifiedTime) {
    return undefined;
  }

  return `${info.newestPath}\n${new Date(info.newestTime).toLocaleString()}`;
});
</script>

<template>
  <span
    v-if="age"
    class="file-browser-entry-age-badge"
    :class="`file-browser-entry-age-badge--${age.bucket}`"
    :title="title"
  >{{ age.label }}</span>
</template>

<style scoped>
.file-browser-entry-age-badge {
  display: inline-flex;
  width: 52px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}

.file-browser-entry-age-badge--minutes {
  background-color: hsl(4deg 88% 66%);
  color: hsl(4deg 70% 16%);
}

.file-browser-entry-age-badge--hours {
  background-color: hsl(45deg 96% 56%);
  color: hsl(36deg 80% 16%);
}

.file-browser-entry-age-badge--days {
  background-color: hsl(142deg 58% 52%);
  color: hsl(150deg 65% 13%);
}

.file-browser-entry-age-badge--weeks {
  background-color: hsl(186deg 62% 52%);
  color: hsl(196deg 70% 14%);
}

.file-browser-entry-age-badge--months,
.file-browser-entry-age-badge--years {
  background-color: hsl(216deg 38% 62%);
  color: hsl(220deg 45% 16%);
}
</style>
