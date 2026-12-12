<!-- SPDX-License-Identifier: GPL-3.0-or-later
License: GNU GPLv3 or later. See the license file in the project root for more information.
Copyright © 2021 - present Aleksey Hoffman. All rights reserved.
-->

<script setup lang="ts">
import { computed } from 'vue';
import { getEntryAge } from './utils/entry-age';

const props = defineProps<{
  modifiedTime: number;
}>();

const age = computed(() => getEntryAge(props.modifiedTime, Date.now()));
</script>

<template>
  <span
    v-if="age"
    class="file-browser-entry-age-badge"
    :class="`file-browser-entry-age-badge--${age.bucket}`"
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
