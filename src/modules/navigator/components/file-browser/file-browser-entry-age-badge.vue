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
  background-color: hsl(350 85% 82%);
  color: hsl(350 65% 28%);
}

.file-browser-entry-age-badge--hours {
  background-color: hsl(48 90% 78%);
  color: hsl(38 70% 26%);
}

.file-browser-entry-age-badge--days {
  background-color: hsl(150 55% 74%);
  color: hsl(155 60% 22%);
}

.file-browser-entry-age-badge--weeks {
  background-color: hsl(190 45% 76%);
  color: hsl(200 55% 26%);
}

.file-browser-entry-age-badge--months,
.file-browser-entry-age-badge--years {
  background-color: hsl(220 18% 76%);
  color: hsl(220 25% 30%);
}
</style>
